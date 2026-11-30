// node --test tests/  — the Good Faith Estimate page's arithmetic, and the
// privacy and copy rules its spec sets (THERAPY-3e2bh.57.2 / .57.7).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const G = require("../good-faith-estimate/gfe.js");

const dir = path.join(__dirname, "..", "good-faith-estimate");
const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const pageJs = fs.readFileSync(path.join(dir, "page.js"), "utf8");
const gfeJs = fs.readFileSync(path.join(dir, "gfe.js"), "utf8");

test("money parses to cents and formats back", () => {
  assert.equal(G.parseMoney("150"), 15000);
  assert.equal(G.parseMoney("$1,200.5"), 120050);
  assert.equal(G.parseMoney("0.07"), 7);
  assert.equal(G.parseMoney("12,000"), 1200000);
  // A comma that isn't a thousands separator is refused rather than dropped.
  for (const bad of ["", "abc", "-5", "1.234", "12.3.4", "150,00", "17,5", "1,2,3", "1,0000", ",150"]) assert.equal(G.parseMoney(bad), null, bad);
  assert.equal(G.formatMoney(740000), "$7,400.00");
  assert.equal(G.formatMoney(5), "$0.05");
});

test("line charges and the total", () => {
  const t = G.lineTotals([{ quantity: "48", rate: "150" }, { quantity: "1", rate: "$200.00" }]);
  assert.deepEqual(t.lines, [720000, 20000]);
  assert.equal(t.total, 740000);
  assert.equal(t.complete, true);
  const partial = G.lineTotals([{ quantity: "2", rate: "100" }, { quantity: "", rate: "90" }, { quantity: "0", rate: "90" }]);
  assert.deepEqual(partial.lines, [20000, null, null]);
  assert.equal(partial.complete, false);
});

test("business days skip weekends", () => {
  assert.equal(G.businessDaysBetween("2026-11-30", "2026-12-03"), 3); // Mon -> Thu
  assert.equal(G.businessDaysBetween("2026-12-04", "2026-12-08"), 2); // Fri -> Tue, over a weekend
  assert.equal(G.addBusinessDays("2026-12-04", 1), "2026-12-07"); // Fri + 1 -> Mon
  assert.equal(G.addBusinessDays("2026-12-05", 1), "2026-12-07"); // Sat + 1 -> Mon
  assert.equal(G.addBusinessDays("2026-12-04", 3), "2026-12-09"); // Fri + 3 -> Wed
});

test("deadlines follow the CMS decision tree", () => {
  // 3 to 9 business days ahead: within 1 business day of booking.
  assert.deepEqual(G.deadline({ bookedOn: "2026-11-30", serviceDate: "2026-12-03" }),
    { case: "three-to-nine", ahead: 3, within: 1, due: "2026-12-01" });
  assert.equal(G.deadline({ bookedOn: "2026-11-30", serviceDate: "2026-12-11" }).case, "three-to-nine"); // 9
  // 10 or more: within 3 business days.
  assert.deepEqual(G.deadline({ bookedOn: "2026-11-30", serviceDate: "2026-12-14" }),
    { case: "ten-plus", ahead: 10, within: 3, due: "2026-12-03" });
  // Booked on a Friday, 3 business days out: due the Monday.
  assert.equal(G.deadline({ bookedOn: "2026-12-04", serviceDate: "2026-12-09" }).due, "2026-12-07");
  // Fewer than 3 ahead: no deadline.
  assert.equal(G.deadline({ bookedOn: "2026-12-04", serviceDate: "2026-12-08" }).case, "under-three");
  // Asked for: within 3 business days of the request, whatever the date.
  assert.deepEqual(G.deadline({ requested: true, bookedOn: "2026-12-04", serviceDate: "" }),
    { case: "requested", within: 3, due: "2026-12-09" });
  assert.equal(G.deadline({ bookedOn: "2026-12-04", serviceDate: "" }).case, "unscheduled");
});

test("a request that is also booked takes the earlier deadline", () => {
  // Booked Mon Dec 7 for Mon Dec 14, 5 business days ahead: the booking's 1 day beats the request's 3.
  assert.deepEqual(G.deadline({ requested: true, bookedOn: "2026-12-07", serviceDate: "2026-12-14" }),
    { requested: true, case: "three-to-nine", ahead: 5, within: 1, due: "2026-12-08" });
  // 10+ ahead: both give 3 business days, and the request is named.
  assert.deepEqual(G.deadline({ requested: true, bookedOn: "2026-12-07", serviceDate: "2026-12-31" }),
    { case: "requested", within: 3, due: "2026-12-10" });
  // Fewer than 3 ahead sets no deadline, so the request's still applies.
  assert.equal(G.deadline({ requested: true, bookedOn: "2026-12-07", serviceDate: "2026-12-08" }).case, "requested");
});

test("a first session before the booking date is out of order", () => {
  assert.deepEqual(G.deadline({ bookedOn: "2026-12-07", serviceDate: "2026-12-04" }), { case: "out-of-order" });
  assert.deepEqual(G.deadline({ requested: true, bookedOn: "2026-12-07", serviceDate: "2026-12-04" }), { case: "out-of-order" });
  assert.match(pageJs, /they look out of order/);
});

test("recurring scope: count, last date and words", () => {
  const w = G.recurringScope("weekly", "2026-12-01", "48", "2026-11-28");
  assert.equal(w.ok, true);
  assert.equal(w.last, "2027-10-26");
  assert.equal(w.words, "48 weekly sessions, from Dec 1, 2026 to Oct 26, 2027");
  assert.equal(G.recurringScope("biweekly", "2026-12-01", "27", "2026-12-01").words, "27 sessions every two weeks, from Dec 1, 2026 to Nov 30, 2027");
  assert.equal(G.recurringScope("monthly", "2027-01-31", "2", "2027-01-31").last, "2027-02-28"); // held to month end
  assert.equal(G.recurringScope("weekly", "2026-12-01", "", "2026-12-01").ok, false);
  assert.equal(G.recurringScope("weekly", "2026-12-01", "1", "2026-12-01").words, "1 weekly session, from Dec 1, 2026 to Dec 1, 2026");
});

test("a recurring span over 12 months from the date issued is refused", () => {
  const issued = "2026-12-01";
  assert.equal(G.recurringScope("weekly", "2026-12-01", "53", issued).ok, true); // ends Nov 30, 2027
  const over = G.recurringScope("weekly", "2026-12-01", "54", issued);
  assert.equal(over.ok, false);
  assert.equal(over.reason, "over-12-months");
  assert.equal(over.limit, "2027-11-30");
  assert.equal(G.recurringScope("biweekly", "2026-12-01", "28", issued).ok, false);
  assert.equal(G.recurringScope("monthly", "2026-12-01", "12", issued).ok, true);
  assert.equal(G.recurringScope("monthly", "2026-12-01", "13", issued).ok, false);
  // The window runs from the date issued, not the first session: a later start has less room.
  assert.equal(G.recurringScope("weekly", "2026-12-08", "53", issued).ok, false); // would end Dec 7, 2027
  const late = G.recurringScope("monthly", "2027-06-01", "12", "2026-11-28");
  assert.deepEqual([late.ok, late.reason, late.limit], [false, "over-12-months", "2027-11-27"]);
  // A start before the date issued is refused, and so is a missing date issued.
  assert.equal(G.recurringScope("weekly", "2026-11-30", "4", issued).reason, "before-issued");
  assert.equal(G.recurringScope("weekly", "2026-12-01", "4", "").reason, "incomplete");
  assert.match(pageJs, /past 12 months/); // the page says why, and what to do next
  assert.match(pageJs, /The estimated costs are valid for 12 months from the date of this Good Faith Estimate\./);
});

test("the table's regular sessions are checked against the recurring count", () => {
  // The 90791 intake is its own line and doesn't count toward the recurring sessions.
  assert.equal(G.regularSessions([{ code: "90791", quantity: "1" }, { code: "90837", quantity: "47" }]), 47);
  assert.equal(G.regularSessions([{ code: "90837", quantity: "40" }, { code: "90847", quantity: "8" }]), 48);
  assert.equal(G.regularSessions([{ code: "90791", quantity: "1" }]), 0);
  assert.equal(G.regularSessions([{ code: "90837", quantity: "" }]), null); // unpriced rows are reported elsewhere
  // An "Other code" row is left out beside a listed code, and counted when it's all there is.
  assert.equal(G.regularSessions([{ code: "90837", quantity: "48" }, { code: "H0004", listed: false, quantity: "2" }]), 48);
  assert.equal(G.regularSessions([{ code: "90791", quantity: "1" }, { code: "H0004", listed: false, quantity: "24" }]), 24);
  assert.equal(G.regularSessions([{ code: "90837", listed: false, quantity: "5" }, { code: "90834", quantity: "3" }]), 3);
  assert.match(pageJs, /regular sessions in the table to match the number of recurring sessions/);
  assert.match(html, /Regular sessions\? Tick Recurring so the 12-month limit is checked\./);
});

test("quick-picks fill the count and never exceed the 12-month window", () => {
  // Intake only clears Recurring and its count.
  assert.deepEqual(G.quickPick("intake", "2026-12-01", "2026-12-01"), { recurring: false, count: "" });
  assert.deepEqual(G.quickPick("twelve-weekly", "2026-12-01", "2026-12-01"), { recurring: true, frequency: "weekly", count: "12" });
  // Weekly for a year: the largest count that fits, for every start in the window and both window edges.
  for (const issued of ["2026-12-01", "2027-01-31", "2028-02-29"]) {
    for (let i = 0; i < 380; i += 3) {
      const start = new Date(Date.parse(issued + "T00:00:00Z") + i * 86400000).toISOString().slice(0, 10);
      const p = G.quickPick("weekly-year", start, issued);
      const n = G.maxSessions("weekly", start, issued);
      if (n === null) { assert.equal(p.count, "", start); continue; }
      assert.equal(p.count, String(n));
      assert.equal(G.recurringScope("weekly", start, p.count, issued).ok, true, start);
      assert.equal(G.recurringScope("weekly", start, String(n + 1), issued).ok, false, start);
    }
  }
  assert.equal(G.maxSessions("weekly", "2026-12-01", "2026-12-01"), 53);
  assert.equal(G.maxSessions("weekly", "2027-06-01", "2026-11-28"), 26);
  assert.equal(G.maxSessions("weekly", "2026-11-30", "2026-12-01"), null); // starts before the date issued
  assert.equal(G.quickPick("nothing", "2026-12-01", "2026-12-01"), null);
  // Buttons, not a preselected choice; and the hint as written.
  assert.deepEqual([...html.matchAll(/data-pick="([a-z-]+)">([^<]+)</g)].map((m) => [m[1], m[2]]),
    [["intake", "Intake only"], ["twelve-weekly", "12 weekly"], ["weekly-year", "Weekly for a year"]]);
  assert.match(html, /<small>Your best estimate of the sessions you reasonably expect, up to 12 months from the date issued \(weekly for a year is 52\)\. Haven't met yet\? You can estimate the intake alone, and give a new estimate when you schedule ongoing sessions\.<\/small>/);
  assert.doesNotMatch(html + pageJs, /many clinicians|most clinicians|full course/i);
});

test("a changed plan: the printout line and the clinician's note", () => {
  assert.match(pageJs, /"This is an estimate, not a commitment to a number of sessions\. If your plan of care changes \(how often you meet, how many sessions, or the fee\), you'll get a new estimate before those sessions\."/);
  // On screen only, in the note for the clinician beside the (f)(1) record rule.
  const note = /<p class="for-you">(.+?)<\/p>/.exec(html)[1];
  assert.match(note, /149\.610\(f\)\(1\)<\/a>\)\. If the plan changes, give the client a new estimate at least 1 business day before the changed sessions, and say what changed\. Keep the old one too\./);
  assert.doesNotMatch(pageJs, /at least 1 business day before the changed/);
});

function fakeStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test("remembering saves practice fields only, and Forget clears them", () => {
  const s = fakeStorage();
  G.savePractice(s, { name: "Sam Rivera, LCSW", npi: "1234567890", tin: "12-3456789", address: "1 Main St", state: "GA",
    phone: "555-0100", email: "sam@example.com",
    rates: { "90837": "150" }, clientName: "Client X", dob: "1990-01-01", dx: "F41.1" });
  assert.deepEqual([...s.m.keys()], [G.STORAGE_KEY]);
  const stored = JSON.parse(s.m.get(G.STORAGE_KEY));
  assert.deepEqual(Object.keys(stored).sort(), ["address", "email", "name", "npi", "phone", "rates", "state", "tin"]);
  // A tampered entry with client data loads back without it.
  s.setItem(G.STORAGE_KEY, JSON.stringify({ ...stored, dob: "1990-01-01" }));
  assert.equal("dob" in G.loadPractice(s), false);
  G.forgetPractice(s);
  assert.equal(s.m.size, 0);
  assert.equal(G.loadPractice(s), null);
});

// The copy names what is saved; the code saves what PRACTICE_FIELDS lists. Same list, or this fails.
test("the remember copy names exactly the fields the code saves", () => {
  const phrases = (list) => { // "a, b, c and d", where an item may itself hold " and "
    const items = list.split(", "), last = items.pop(), cut = last.lastIndexOf(" and ");
    return [...items, last.slice(0, cut), last.slice(cut + 5)];
  };
  const says = /Saves only (.+?), in this browser on this computer\. Nothing is sent to us\. Client details are never saved\./.exec(html);
  const banner = /Remembered on this computer: (.+?)\./.exec(html);
  assert.ok(says && banner, "both sentences are on the page as written");
  const fromCode = [...new Set(G.PRACTICE_FIELDS.map((f) => f.phrase))].sort();
  assert.deepEqual(phrases(says[1]).sort(), fromCode);
  assert.deepEqual(phrases(banner[1]).sort(), fromCode);
  assert.match(html, /<input type="checkbox" id="remember">/); // off by default: no checked attribute
  assert.match(html, /Remember my practice details on this computer/);
  // The inputs marked data-practice are the saved keys (rates come from the fee column).
  const marked = [...html.matchAll(/data-practice="([a-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(marked, G.PRACTICE_FIELDS.map((f) => f.key).filter((k) => k !== "rates").sort());
  const clientKeys = [...html.matchAll(/data-client="([a-z]+)"/g)];
  assert.ok(clientKeys.length >= 6);
});

test("page.js writes storage only through savePractice", () => {
  assert.doesNotMatch(pageJs, /setItem|sessionStorage|indexedDB|document\.cookie|caches\./);
  assert.equal((pageJs.match(/G\.savePractice\(/g) || []).length, 1);
  assert.match(pageJs, /G\.savePractice\(store, readPractice\(\)\)/);
  assert.match(pageJs, /querySelectorAll\("\[data-practice\]"\)/); // readPractice reads marked practice inputs only
});

test("nothing can be submitted, put in a URL or sent", () => {
  assert.doesNotMatch(html, /<form/i);
  assert.doesNotMatch(html, /<(input|select|textarea)[^>]*\sname=/i);
  for (const js of [pageJs, gfeJs]) {
    assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\blocation\s*[.=[]|\.hash\b|history\.|window\.open|import\(|\.src\s*=|innerHTML/);
  }
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["gfe.js", "page.js", "https://static.cloudflareinsights.com/beacon.min.js"]);
  assert.doesNotMatch(html, /<link\b(?![^>]*rel="canonical")/); // no stylesheets, fonts or preloads
  assert.doesNotMatch(html, /@import|url\(|<img|<iframe/);
  // Client fields keep out of browser autofill history.
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) assert.match(m[0], /autocomplete="off"|type="checkbox"/, m[0]);
});

test("copy: the legal lines above the form, no forbidden words, the byline and from-pablo links", () => {
  const legal = "A form to help you write a Good Faith Estimate. It follows the list in the federal rule (<a href=\"https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-B/part-149/subpart-G/section-149.610\">45 CFR 149.610</a>) of what an estimate must include, as we read it. It's general information, not legal advice. Your state may have its own rules, and what you give your client is yours to check.";
  const stays = "Everything you type stays in this browser tab. Nothing is sent to us.";
  const firstField = html.indexOf("<fieldset>");
  assert.ok(html.indexOf(legal) > 0 && html.indexOf(legal) < firstField);
  assert.ok(html.indexOf(stays) > html.indexOf(legal) && html.indexOf(stays) < firstField);
  for (const src of [html, pageJs, gfeJs]) {
    assert.doesNotMatch(src, /compliant|approved|guarantee|meets the requirements|you're covered/i);
    assert.doesNotMatch(src, /\b(he|she|his|her|hers|him)\b/i);
  }
  const pablo = [...html.matchAll(/href="([^"]*pablo[^"]*)"/gi)].map((m) => m[1]).filter((h) => !h.startsWith("mailto:"));
  assert.deepEqual(pablo, ["https://pablo.health/independence?src=panelguide-gfe", "https://pablo.health/?src=panelguide-gfe-maker"]);
  assert.match(html, /By Kurt Niemi, who builds <a href="https:\/\/pablo\.health\/independence\?src=panelguide-gfe">Pablo<\/a>\./);
  assert.doesNotMatch(pageJs, /pablo/i); // nothing about Pablo on the printout
  assert.match(pageJs, /the rule's deadline, by our count/);
  assert.match(pageJs, /nsa-gfe-decision-tree\.pdf/);
});

test("the sitemap lists the page", () => {
  const sitemap = fs.readFileSync(path.join(__dirname, "..", "sitemap.xml"), "utf8");
  assert.match(sitemap, /<loc>https:\/\/thepanelguide\.org\/good-faith-estimate\/<\/loc>/);
});

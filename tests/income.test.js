// node --test tests/  — the income calculator's arithmetic, and the privacy
// and copy rules its spec sets (THERAPY-3e2bh.57.3).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const I = require("../income-calculator/income.js");

const dir = path.join(__dirname, "..", "income-calculator");
const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const pageJs = fs.readFileSync(path.join(dir, "page.js"), "utf8");
const incomeJs = fs.readFileSync(path.join(dir, "income.js"), "utf8");

// 20 a week for 48 weeks is 80 sessions a month; with 10% unpaid, 72 are paid.
function inputs(over) {
  return {
    platformRows: [{ rate: "100", share: "" }], sessionsPerWeek: "20", weeksPerYear: "48", noShowPct: "10",
    planRows: [{ rate: "90", share: "60" }], selfPayRate: "150", selfPayShare: "40",
    billingMode: "percent", billing: "", software: "", clearinghouseMode: "claim", clearinghouse: "", other: "",
    waitMonths: "", keepPlatform: "false", ...over
  };
}

test("monthly totals on the platform and on your own", () => {
  const r = I.compute(inputs());
  assert.equal(r.platform, 720000); // 72 x $100
  assert.equal(r.own, 820800); // 72 x (60% x $90 + 40% x $150) = 72 x $114
  assert.equal(r.difference, 100800);
  // Weighted platform rows; blanks for no-shows and costs count as nothing.
  const two = I.compute(inputs({ platformRows: [{ rate: "100", share: "50" }, { rate: "120", share: "50" }], noShowPct: "" }));
  assert.equal(two.platform, 880000); // 80 x $110
  const allSelfPay = I.compute(inputs({ planRows: [{ rate: "", share: "" }], selfPayShare: "" }));
  assert.equal(allSelfPay.own, 72 * 15000); // a self-pay rate alone is the whole caseload
});

test("costs: billing as a percent or a fee, clearinghouse per claim or a month", () => {
  const base = I.compute(inputs()).own;
  const pct = I.compute(inputs({ billing: "5", software: "70", other: "30" })).own;
  assert.equal(pct, base - 41040 - 7000 - 3000); // 5% of $8,208
  assert.equal(I.compute(inputs({ billingMode: "flat", billing: "300" })).own, base - 30000);
  // One claim per paid plan session: 72 x 60% = 43.2 claims at $0.35.
  assert.equal(I.compute(inputs({ clearinghouse: "0.35" })).own, base - Math.round(43.2 * 35));
  assert.equal(I.compute(inputs({ clearinghouseMode: "month", clearinghouse: "25" })).own, base - 2500);
});

test("no-shows lower both sides alike", () => {
  const none = I.compute(inputs({ noShowPct: "0" })), half = I.compute(inputs({ noShowPct: "50" }));
  assert.equal(none.platform, 800000);
  assert.equal(half.platform, 400000);
  assert.equal(half.own, none.own / 2);
  assert.equal(I.paidSessions(20, 48, 10), 72);
});

test("the break-even month counts the wait", () => {
  // Leaving now with a 3-month wait: only self-pay is paid, 72 x 40% x $150 = $4,320 a month.
  const r = I.compute(inputs({ waitMonths: "3" }));
  assert.equal(r.wait, 432000);
  // The wait costs 3 x $2,880 = $8,640; $1,008 a month makes it back in 9 months: month 12.
  assert.equal(r.breakEven, 12);
  assert.equal(I.breakEvenMonth(720000, 432000, 820800, 3), 12);
  // Monthly costs run during the wait; per-claim fees don't, since no plan is billed yet.
  const costs = I.compute(inputs({ waitMonths: "3", billing: "5", software: "70", other: "30", clearinghouse: "0.35" }));
  assert.equal(costs.wait, 432000 - 21600 - 7000 - 3000);
  // Kept on the platform while waiting: nothing lost, so ahead in the first month after it.
  assert.equal(I.compute(inputs({ waitMonths: "3", keepPlatform: "true" })).breakEven, 4);
  assert.equal(I.compute(inputs()).breakEven, 1); // no wait
  // A gain that exactly covers the loss lands on that month, not the next.
  assert.equal(I.breakEvenMonth(1000, 0, 1500, 2), 6);
  assert.equal(I.breakEvenMonth(1000, 0, 1501, 2), 6);
  assert.equal(I.breakEvenMonth(1000, 0, 1499, 2), 7);
});

test("the switch that never breaks even says so", () => {
  const r = I.compute(inputs({ planRows: [{ rate: "60", share: "60" }], waitMonths: "4" }));
  assert.ok(r.own < r.platform);
  assert.equal(r.breakEven, null);
  assert.equal(I.breakEvenMonth(1000, 0, 1000, 2), null); // even each month, but the wait is never made back
  assert.equal(I.breakEvenMonth(1000, 1000, 1000, 2), 3); // nothing lost, nothing gained
  assert.equal(I.breakEvenMonth(1000, 1200, 900, 2), null);
});

test("missing or impossible numbers ask for them instead of guessing", () => {
  assert.ok(I.compute(inputs({ platformRows: [{ rate: "", share: "" }] })).missing.includes("what the platform pays you"));
  assert.ok(I.compute(inputs({ sessionsPerWeek: "" })).missing.includes("sessions per week"));
  assert.ok(I.compute(inputs({ weeksPerYear: "53" })).missing.includes("weeks worked a year"));
  const shares = I.compute(inputs({ selfPayShare: "30" })).missing;
  assert.deepEqual(shares, ["your contracted rates, with shares that add up to 100% (now 90%)"]);
  assert.ok(I.compute(inputs({ waitMonths: "2.5" })).missing.length);
  // A self-pay rate beside a plan whose share is blank: its share is asked for, not dropped.
  const lone = I.compute(inputs({ planRows: [{ rate: "130", share: "" }], selfPayRate: "175", selfPayShare: "" }));
  assert.deepEqual(lone.missing, ["the self-pay share"]);
  // With no self-pay rate the lone plan is still the whole caseload.
  assert.equal(I.compute(inputs({ planRows: [{ rate: "130", share: "" }], selfPayRate: "", selfPayShare: "" })).own, 936000);
  assert.equal(I.parsePercent("101"), null);
  assert.equal(I.parseNumber("-1"), null);
});

test("the assumptions are listed in words", () => {
  const a = I.compute(inputs({ billing: "6", clearinghouse: "0.35", waitMonths: "3" })).assumptions.join("\n");
  assert.match(a, /20 sessions a week, 48 weeks a year/);
  assert.match(a, /10% of sessions not paid/);
  assert.match(a, /The platform pays you \$100 a session\./);
  assert.match(a, /plans pay \$90 for 60% of sessions/);
  assert.match(a, /Billing: 6% of everything you collect/);
  assert.match(a, /Clearinghouse: \$0\.35 a claim/);
  assert.match(a, /3 months until your first contract/);
  assert.match(a, /you've left the platform/);
  assert.match(html, /<h3>The numbers this used<\/h3>\s*<ul id="assumptions">/);
});

test("no rate, share or cost is supplied by the page", () => {
  for (const m of html.matchAll(/<input\b[^>]*>/g)) assert.doesNotMatch(m[0], /\s(value|placeholder)=/, m[0]);
  assert.doesNotMatch(pageJs, /\.value\s*=\s*["'\d]/);
  assert.doesNotMatch(pageJs, /placeholder/);
  // The only numbers in income.js's values are structural, not rates.
  assert.doesNotMatch(incomeJs, /rate:\s*"\d/);
});

function fakeStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test("remembering saves only the inputs, and Forget clears them", () => {
  const s = fakeStorage();
  I.saveInputs(s, { ...inputs(), clientName: "X", note: "free text", platformRows: [{ rate: "100", share: "", name: "Headway" }] });
  assert.deepEqual([...s.m.keys()], [I.STORAGE_KEY]);
  const stored = JSON.parse(s.m.get(I.STORAGE_KEY));
  assert.deepEqual(Object.keys(stored).sort(), [...I.INPUT_KEYS, ...I.ROW_KEYS].sort());
  assert.deepEqual(stored.platformRows, [{ rate: "100", share: "" }]);
  s.setItem(I.STORAGE_KEY, JSON.stringify({ ...stored, dob: "1990-01-01" }));
  assert.equal("dob" in I.loadInputs(s), false);
  I.forgetInputs(s);
  assert.equal(s.m.size, 0);
  assert.equal(I.loadInputs(s), null);
});

test("the page's inputs are exactly the saved keys, and the remember copy is Kurt's", () => {
  const marked = [...html.matchAll(/data-input="([A-Za-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(marked, [...I.INPUT_KEYS].sort());
  assert.match(html, /<input type="checkbox" id="remember">/); // off by default
  assert.match(html, /Remember my numbers on this computer/);
  assert.match(html, /Saves only the numbers on this page: your rates, sessions, costs and transition months, in this browser on this computer\. Nothing is sent to us\./);
  assert.match(html, /Remembered on this computer: the numbers on this page\./);
  assert.match(html, /<button type="button" id="forget">Forget these<\/button>/);
});

test("page.js writes storage only through saveInputs", () => {
  assert.doesNotMatch(pageJs, /setItem|sessionStorage|indexedDB|document\.cookie|caches\./);
  assert.equal((pageJs.match(/I\.saveInputs\(/g) || []).length, 1);
  assert.match(pageJs, /I\.saveInputs\(store, values\)/);
  assert.match(pageJs, /querySelectorAll\("\[data-input\]"\)/);
});

test("nothing can be submitted, put in a URL or sent", () => {
  assert.doesNotMatch(html, /<form/i);
  assert.doesNotMatch(html, /<(input|select|textarea)[^>]*\sname=/i);
  for (const js of [pageJs, incomeJs]) {
    assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\blocation\s*[.=[]|\.hash\b|history\.|window\.open|import\(|\.src\s*=|innerHTML/);
  }
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/practice.js", "income.js", "page.js", "https://static.cloudflareinsights.com/beacon.min.js"]);
  assert.doesNotMatch(html, /<link\b(?![^>]*rel="canonical")/);
  assert.doesNotMatch(html, /@import|url\(|<img|<iframe/);
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) assert.match(m[0], /autocomplete="off"|type="checkbox"/, m[0]);
});

test("copy: no verdict, no payer claims, no Pablo link", () => {
  for (const src of [html, pageJs, incomeJs]) {
    assert.doesNotMatch(src, /you should|we recommend|worth it|national average|typical rate|pays on average/i);
    assert.doesNotMatch(src, /\b(he|she|his|her|hers|him)\b/i);
  }
  const pablo = [...html.matchAll(/href="([^"]*pablo[^"]*)"/gi)].map((m) => m[1]).filter((h) => !h.startsWith("mailto:"));
  assert.deepEqual(pablo, []);
  assert.match(html, /two to four months per plan, sometimes longer \(<a href="\/#src2">/);
});

test("the guide links to the page and the sitemap lists it", () => {
  const guide = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const section = (id) => guide.slice(guide.indexOf(`<section id="${id}">`), guide.indexOf("</section>", guide.indexOf(`<section id="${id}">`)));
  assert.match(section("decide"), /href="\/income-calculator\/"/);
  assert.match(section("timeline"), /href="\/income-calculator\/"/);
  const sitemap = fs.readFileSync(path.join(__dirname, "..", "sitemap.xml"), "utf8");
  assert.match(sitemap, /<loc>https:\/\/thepanelguide\.org\/income-calculator\/<\/loc>/);
});

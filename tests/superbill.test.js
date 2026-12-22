// node --test — the superbill page's arithmetic, and the privacy and copy
// rules its spec sets (THERAPY-3e2bh.57.5).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const S = require("../superbill/superbill.js");
const { fakeStorage, phrases } = require("./helpers.js");

const dir = path.join(__dirname, "..", "superbill");
const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const pageJs = fs.readFileSync(path.join(dir, "page.js"), "utf8");
const sbJs = fs.readFileSync(path.join(dir, "superbill.js"), "utf8");
const sharedJs = fs.readFileSync(path.join(__dirname, "..", "shared", "practice.js"), "utf8");

test("totals: charged, paid and balance, with paid left blank", () => {
  const t = S.totals([
    { fee: "150", paid: "150" },
    { fee: "$1,200.50", paid: "" },
    { fee: "150", paid: "100" }
  ]);
  assert.deepEqual(t.lines, [{ fee: 15000, paid: 15000 }, { fee: 120050, paid: null }, { fee: 15000, paid: 10000 }]);
  assert.deepEqual([t.charged, t.paid, t.balance, t.complete], [150050, 25000, 125050, true]);
});

test("totals are incomplete when a fee or a typed paid amount won't parse", () => {
  assert.equal(S.totals([{ fee: "", paid: "" }]).complete, false);
  assert.equal(S.totals([{ fee: "150,00", paid: "" }]).complete, false);
  const bad = S.totals([{ fee: "150", paid: "abc" }]);
  assert.deepEqual([bad.complete, bad.paid, bad.charged], [false, 0, 15000]);
  // Overpaid shows as a negative balance rather than being hidden.
  assert.equal(S.totals([{ fee: "100", paid: "120" }]).balance, -2000);
});

test("rows: what each still needs, and what a new one copies", () => {
  assert.deepEqual(S.rowGaps({ date: "2026-12-01", code: "90837", place: "10", fee: "150" }), []);
  assert.deepEqual(S.rowGaps({ date: "2026-02-30", code: "", place: "99", fee: "x" }), ["date", "code", "place of service", "fee"]);
  assert.deepEqual(S.nextRow(null), { date: "", code: "", place: "11", modifier: "", fee: "", paid: "" });
  assert.deepEqual(S.nextRow({ date: "2026-12-01", code: "90837", place: "10", modifier: "95", fee: "150", paid: "150" }),
    { date: "", code: "90837", place: "10", modifier: "95", fee: "150", paid: "" });
});

test("sessions print in date order, and the period spans the dated ones", () => {
  const rows = [{ date: "2026-12-08", k: 1 }, { date: "", k: 2 }, { date: "2026-11-03", k: 3 }, { date: "2026-12-08", k: 4 }];
  assert.deepEqual(S.byDate(rows).map((r) => r.k), [3, 1, 4, 2]);
  assert.deepEqual(S.period(rows), { from: "2026-11-03", to: "2026-12-08" });
  assert.equal(S.period([{ date: "" }]), null);
});

test("place of service and modifiers are the guide's billing table", () => {
  assert.deepEqual(Object.keys(S.PLACES).sort(), ["02", "10", "11"]);
  assert.deepEqual(Object.keys(S.MODIFIERS).sort(), ["", "93", "95"]);
});

test("diagnosis codes: split, uppercased, deduplicated, odd ones named", () => {
  assert.deepEqual(S.parseDiagnoses("f41.1, F32.0; F41.1"), { codes: ["F41.1", "F32.0"], odd: [] });
  assert.deepEqual(S.parseDiagnoses("F43.10 300.02"), { codes: ["F43.10", "300.02"], odd: ["300.02"] });
  assert.deepEqual(S.parseDiagnoses(""), { codes: [], odd: [] });
});

test("the required fields are the ones the plans ask for (bead comment, step one)", () => {
  const m = /function missingFields[\s\S]+?\n {2}\}/.exec(pageJs)[0];
  for (const f of ["your name and credentials", "NPI", "tax ID", "practice address", "client's name", "a diagnosis code", "date issued"]) {
    assert.ok(m.includes('"' + f + '"'), f);
  }
  assert.match(m, /S\.rowGaps\(r\)/); // each session's date, code, place of service and fee
  // Not asked for on the bill by any plan checked: never required.
  for (const id of ["c-dob", "c-address", "c-member", "c-holder", "p-license", "p-license-state", "p-phone"]) {
    assert.doesNotMatch(m, new RegExp('val\\("' + id + '"\\)'), id);
  }
  assert.match(pageJs, /writeIn\(dl, "Member ID"/);
  assert.match(pageJs, /writeIn\(dl, "Policyholder"/);
  assert.match(pageJs, /"Clinician's signature"/);
});

test("remembering saves practice fields only, and Forget clears them", () => {
  const s = fakeStorage();
  S.savePractice(s, { name: "Sam Rivera, LCSW", license: "LCSW 123", licenseState: "GA", npi: "1234567890", tin: "12-3456789",
    address: "1 Main St", phone: "555-0100", rates: { "90837": "150" },
    clientName: "Client X", dob: "1990-01-01", dx: "F41.1", member: "W123" });
  assert.deepEqual([...s.m.keys()], [S.STORAGE_KEY]);
  const stored = JSON.parse(s.m.get(S.STORAGE_KEY));
  assert.deepEqual(Object.keys(stored).sort(), ["address", "license", "licenseState", "name", "npi", "phone", "rates", "tin"]);
  s.setItem(S.STORAGE_KEY, JSON.stringify({ ...stored, dx: "F41.1" }));
  assert.equal("dx" in S.loadPractice(s), false);
  S.forgetPractice(s);
  assert.equal(s.m.size, 0);
  assert.equal(S.loadPractice(s), null);
});

// The copy names what is saved; the code saves what PRACTICE_FIELDS lists. Same list, or this fails.
test("the remember copy names exactly the fields the code saves", () => {
  const says = /Saves only (.+?), in this browser on this computer\. Nothing is sent to us\. Client details are never saved\./.exec(html);
  const banner = /Remembered on this computer: (.+?)\./.exec(html);
  assert.ok(says && banner, "both sentences are on the page as written");
  const fromCode = [...new Set(S.PRACTICE_FIELDS.map((f) => f.phrase))].sort();
  assert.deepEqual(phrases(says[1]).sort(), fromCode);
  assert.deepEqual(phrases(banner[1]).sort(), fromCode);
  assert.match(html, /<input type="checkbox" id="remember">/); // off by default
  const marked = [...html.matchAll(/data-practice="([A-Za-z]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(marked, S.PRACTICE_FIELDS.map((f) => f.key).filter((k) => k !== "rates").sort());
  assert.ok([...html.matchAll(/data-client="([a-z]+)"/g)].length >= 6);
});

test("page.js writes storage only through savePractice", () => {
  assert.doesNotMatch(pageJs, /setItem|sessionStorage|indexedDB|document\.cookie|caches\./);
  assert.equal((pageJs.match(/S\.savePractice\(/g) || []).length, 1);
  assert.match(pageJs, /S\.savePractice\(store, readPractice\(\)\)/);
  assert.match(pageJs, /querySelectorAll\("\[data-practice\]"\)/);
});

test("nothing can be submitted, put in a URL or sent", () => {
  assert.doesNotMatch(html, /<form/i);
  assert.doesNotMatch(html, /<(input|select|textarea)[^>]*\sname=/i);
  for (const js of [pageJs, sbJs, sharedJs]) {
    assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\blocation\s*[.=[]|\.hash\b|history\.|window\.open|import\(|\.src\s*=|innerHTML/);
  }
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(scripts, ["../shared/practice.js", "superbill.js", "page.js", "https://static.cloudflareinsights.com/beacon.min.js"]);
  assert.doesNotMatch(html, /<link\b(?![^>]*rel="canonical")/);
  assert.doesNotMatch(html, /@import|url\(|<img|<iframe/);
  for (const m of html.matchAll(/<(input|select|textarea)\b[^>]*>/g)) assert.match(m[0], /autocomplete="off"|type="checkbox"/, m[0]);
  assert.match(pageJs, /s\.autocomplete = "off"/); // the table's selects and inputs too
  assert.match(pageJs, /i\.autocomplete = "off"/);
});

test("copy: no forbidden words, one Pablo link, nothing about Pablo on the printout", () => {
  for (const src of [html, pageJs, sbJs]) {
    assert.doesNotMatch(src, /compliant|approved|guarantee|will be reimbursed|you're covered/i);
    assert.doesNotMatch(src, /\b(he|she|his|her|hers|him)\b/i);
  }
  const pablo = [...html.matchAll(/href="([^"]*pablo[^"]*)"/gi)].map((m) => m[1]).filter((h) => !h.startsWith("mailto:"));
  assert.deepEqual(pablo, ["https://pablo.health/independence?src=panelguide-superbill"]);
  assert.doesNotMatch(pageJs, /pablo/i);
  const firstField = html.indexOf("<fieldset>");
  assert.ok(html.indexOf("Everything you type stays in this browser tab. Nothing is sent to us.") < firstField);
  assert.ok(html.indexOf("not billing advice") < firstField);
});

test("the guide links the page, and the sitemap lists it", () => {
  const guide = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const cashpay = /<section id="cashpay">[\s\S]+?<\/section>/.exec(guide)[0];
  assert.match(cashpay, /href="\/superbill\/"/);
  const sitemap = fs.readFileSync(path.join(__dirname, "..", "sitemap.xml"), "utf8");
  assert.match(sitemap, /<loc>https:\/\/thepanelguide\.org\/superbill\/<\/loc>/);
});

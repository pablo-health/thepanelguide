// The superbill page's arithmetic and the practice fields it may save, as pure
// functions so tests/superbill.test.js can cover them. Money, dates, codes and
// the storage itself come from shared/practice.js.
(function (root) {
  "use strict";

  var P = typeof module !== "undefined" && module.exports ? require("../shared/practice.js") : root.Practice;

  // What "Remember my practice details" may save, and the words the page uses
  // for each. The page's copy must name exactly these; the test holds both to it.
  var PRACTICE_FIELDS = [
    { key: "name", phrase: "your name and credentials" },
    { key: "license", phrase: "license number and state" },
    { key: "licenseState", phrase: "license number and state" },
    { key: "npi", phrase: "NPI" },
    { key: "tin", phrase: "tax ID" },
    { key: "address", phrase: "practice address" },
    { key: "phone", phrase: "phone" },
    { key: "rates", phrase: "session rates" }
  ];
  var STORAGE_KEY = "panelguide-superbill-practice";
  var practice = P.practiceStore(STORAGE_KEY, PRACTICE_FIELDS);

  // The guide's billing table: 11 in the office; telehealth 10 at home, 02 anywhere else.
  var PLACES = {
    "11": "Office",
    "10": "Telehealth, client at home",
    "02": "Telehealth, client elsewhere"
  };
  var MODIFIERS = { "": "None", "95": "95, video", "93": "93, phone" };

  // An ICD-10-CM code: letter, digit, letter or digit, then an optional dot and up to 4 more.
  var ICD10 = /^[A-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?$/;

  // "f41.1, F32.0" -> {codes: ["F41.1", "F32.0"], odd: []}; odd holds what isn't shaped like ICD-10.
  function parseDiagnoses(text) {
    var codes = [], odd = [];
    String(text || "").split(/[,;\s]+/).forEach(function (t) {
      if (!t) return;
      var c = t.toUpperCase();
      if (codes.indexOf(c) !== -1) return;
      codes.push(c);
      if (!ICD10.test(c)) odd.push(t);
    });
    return { codes: codes, odd: odd };
  }

  // rows: [{date, code, fee, paid}] as typed. Paid may be blank (nothing paid yet);
  // a fee that won't parse, or a paid amount typed but unreadable, leaves the totals incomplete.
  function totals(rows) {
    var charged = 0, paid = 0, complete = true;
    var lines = rows.map(function (r) {
      var fee = P.parseMoney(r.fee);
      var blankPaid = String(r.paid == null ? "" : r.paid).trim() === "";
      var got = blankPaid ? null : P.parseMoney(r.paid);
      if (fee === null || (!blankPaid && got === null)) complete = false;
      if (fee !== null) charged += fee;
      if (got !== null) paid += got;
      return { fee: fee, paid: got };
    });
    return { lines: lines, charged: charged, paid: paid, balance: charged - paid, complete: complete };
  }

  // Sessions in date order for the printout; undated rows keep their place at the end.
  function byDate(rows) {
    return rows.map(function (r, i) { return { r: r, i: i }; }).sort(function (a, b) {
      var x = P.parseDate(a.r.date) ? a.r.date : "~", y = P.parseDate(b.r.date) ? b.r.date : "~";
      return x < y ? -1 : x > y ? 1 : a.i - b.i;
    }).map(function (o) { return o.r; });
  }

  // First and last dates of service, or null with none dated.
  function period(rows) {
    var dates = rows.map(function (r) { return r.date; }).filter(function (d) { return P.parseDate(d); }).sort();
    return dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null;
  }

  // A new row starts as a copy of the one before it, without its date or payment.
  function nextRow(prev) {
    if (!prev) return { date: "", code: "", place: "11", modifier: "", fee: "", paid: "" };
    return { date: "", code: prev.code, place: prev.place, modifier: prev.modifier, fee: prev.fee, paid: "" };
  }

  // What a row still needs before it can print: date, code, place of service and fee.
  function rowGaps(r) {
    var gaps = [];
    if (!P.parseDate(r.date)) gaps.push("date");
    if (!r.code) gaps.push("code");
    if (!PLACES[r.place]) gaps.push("place of service");
    if (P.parseMoney(r.fee) === null) gaps.push("fee");
    return gaps;
  }

  var api = {
    PLACES: PLACES, MODIFIERS: MODIFIERS, PRACTICE_FIELDS: PRACTICE_FIELDS, STORAGE_KEY: STORAGE_KEY,
    parseDiagnoses: parseDiagnoses, totals: totals, byDate: byDate, period: period, nextRow: nextRow, rowGaps: rowGaps,
    savePractice: practice.save, loadPractice: practice.load, forgetPractice: practice.forget
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Superbill = api;
})(this);

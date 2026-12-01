// The Good Faith Estimate page's arithmetic and the practice fields it may save,
// as pure functions so tests/gfe.test.js can cover them. Money, dates and the
// storage itself come from shared/practice.js.
(function (root) {
  "use strict";

  var P = typeof module !== "undefined" && module.exports ? require("../shared/practice.js") : root.Practice;
  var CODES = P.CODES, parseMoney = P.parseMoney, parseDate = P.parseDate, formatDate = P.formatDate;

  // What "Remember my practice details" may save, and the words the page uses
  // for each. The page's copy must name exactly these; the test holds both to it.
  var PRACTICE_FIELDS = [
    { key: "name", phrase: "your name and credentials" },
    { key: "npi", phrase: "NPI" },
    { key: "tin", phrase: "tax ID" },
    { key: "address", phrase: "practice address" },
    { key: "state", phrase: "practice address" },
    { key: "phone", phrase: "phone" },
    { key: "email", phrase: "email" },
    { key: "rates", phrase: "session rates" }
  ];
  var STORAGE_KEY = "panelguide-gfe-practice";
  var practice = P.practiceStore(STORAGE_KEY, PRACTICE_FIELDS);

  // A whole number of sessions, 1 or more; anything else -> null.
  function parseCount(text) {
    var s = String(text == null ? "" : text).trim();
    if (!/^\d+$/.test(s)) return null;
    var n = Number(s);
    return n >= 1 ? n : null;
  }

  // rows: [{quantity, rate}] as typed. A row missing either counts as unpriced.
  function lineTotals(rows) {
    var total = 0, complete = true;
    var lines = rows.map(function (r) {
      var q = parseCount(r.quantity), rate = parseMoney(r.rate);
      if (q === null || rate === null) { complete = false; return null; }
      total += q * rate;
      return q * rate;
    });
    return { lines: lines, total: total, complete: complete };
  }

  function toIso(d) { return d.toISOString().slice(0, 10); }

  function addDays(d, n) { return new Date(d.getTime() + n * 86400000); }

  // Same day of month n months on, held to the month's last day (Jan 31 -> Feb 28).
  function addMonths(d, n) {
    var y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last)));
  }

  function isBusinessDay(d) { var w = d.getUTCDay(); return w !== 0 && w !== 6; }

  // Weekdays after `from`, up to and including `to`. Holidays are not known here.
  function businessDaysBetween(fromIso, toIsoStr) {
    var a = parseDate(fromIso), b = parseDate(toIsoStr);
    if (!a || !b) return null;
    var n = 0;
    for (var d = addDays(a, 1); d <= b; d = addDays(d, 1)) if (isBusinessDay(d)) n++;
    return b < a ? -1 : n;
  }

  function addBusinessDays(fromIso, n) {
    var d = parseDate(fromIso);
    if (!d) return null;
    while (n > 0) { d = addDays(d, 1); if (isBusinessDay(d)) n--; }
    return toIso(d);
  }

  // When the estimate is due, after the CMS decision tree (45 CFR 149.610(b)(1)(vi)):
  // asked for -> 3 business days; booked 10+ business days ahead -> 3; 3 to 9 -> 1.
  // A booked request takes the scheduling deadline too ((b)(1)(ix)), so the earlier one wins.
  function deadline(opts) {
    var sched = opts.serviceDate ? scheduledDeadline(opts.bookedOn, opts.serviceDate) : { case: "unscheduled" };
    if (sched.case === "out-of-order" || !opts.requested) return sched;
    var asked = { case: "requested", within: 3, due: addBusinessDays(opts.requestedOn || opts.bookedOn, 3) };
    if (!asked.due) return { case: "invalid" };
    return sched.due && sched.due < asked.due ? Object.assign({ requested: true }, sched) : asked;
  }

  function scheduledDeadline(bookedOn, serviceDate) {
    var ahead = businessDaysBetween(bookedOn, serviceDate);
    if (ahead === null) return { case: "invalid" };
    if (ahead < 0) return { case: "out-of-order" };
    if (ahead >= 10) return { case: "ten-plus", ahead: ahead, within: 3, due: addBusinessDays(bookedOn, 3) };
    if (ahead >= 3) return { case: "three-to-nine", ahead: ahead, within: 1, due: addBusinessDays(bookedOn, 1) };
    return { case: "under-three", ahead: ahead };
  }

  var STEP = { weekly: { days: 7, before: "weekly ", after: "" }, biweekly: { days: 14, before: "", after: " every two weeks" }, monthly: { months: 1, before: "monthly ", after: "" } };

  // A recurring plan's last date and its scope in words. One estimate may cover
  // at most 12 months of recurring care (45 CFR 149.610(b)(1)(x)(B)), counted from
  // the date issued, as CMS's model notice does ("valid for 12 months from the date").
  function recurringScope(frequency, startIso, countText, issuedIso) {
    var step = STEP[frequency], start = parseDate(startIso), n = parseCount(countText), issued = parseDate(issuedIso);
    if (!step || !start || n === null || !issued) return { ok: false, reason: "incomplete" };
    if (start < issued) return { ok: false, reason: "before-issued" };
    var last = step.months ? addMonths(start, (n - 1) * step.months) : addDays(start, (n - 1) * step.days);
    var limit = addDays(addMonths(issued, 12), -1);
    var noun = n === 1 ? "session" : "sessions";
    var words = n + " " + step.before + noun + step.after + ", from " + formatDate(startIso) + " to " + formatDate(toIso(last));
    if (last > limit) {
      return { ok: false, reason: "over-12-months", last: toIso(last), limit: toIso(limit), words: words };
    }
    return { ok: true, count: n, last: toIso(last), words: words };
  }

  // The most sessions at this frequency that end inside the 12-month window, or null.
  function maxSessions(frequency, startIso, issuedIso) {
    if (!recurringScope(frequency, startIso, "1", issuedIso).ok) return null;
    var n = 1;
    while (recurringScope(frequency, startIso, String(n + 1), issuedIso).ok) n++;
    return n;
  }

  // The quick-picks beside "Number of sessions": what each one fills in. None is a default.
  function quickPick(pick, startIso, issuedIso) {
    if (pick === "intake") return { recurring: false, count: "" };
    if (pick === "twelve-weekly") return { recurring: true, frequency: "weekly", count: "12" };
    if (pick === "weekly-year") {
      var n = maxSessions("weekly", startIso, issuedIso);
      return { recurring: true, frequency: "weekly", count: n === null ? "" : String(n) };
    }
    return null;
  }

  // The rows that count toward a recurring plan: the listed therapy codes, not the
  // 90791 intake, which is its own line. With none listed, any row but the intake.
  function regularRows(rows) {
    var notIntake = rows.filter(function (r) { return r.code && r.code !== "90791"; });
    var listed = notIntake.filter(function (r) { return CODES[r.code] && r.listed !== false; });
    return listed.length ? listed : notIntake;
  }

  // Their session total, or null while any of them lacks a count.
  function regularSessions(rows) {
    var n = 0, regular = regularRows(rows);
    for (var i = 0; i < regular.length; i++) {
      var q = parseCount(regular[i].quantity);
      if (q === null) return null;
      n += q;
    }
    return n;
  }

  var api = {
    CODES: CODES, PRACTICE_FIELDS: PRACTICE_FIELDS, STORAGE_KEY: STORAGE_KEY,
    parseMoney: parseMoney, formatMoney: P.formatMoney, parseCount: parseCount, lineTotals: lineTotals,
    formatDate: formatDate, businessDaysBetween: businessDaysBetween, addBusinessDays: addBusinessDays,
    deadline: deadline, recurringScope: recurringScope, maxSessions: maxSessions, quickPick: quickPick,
    regularRows: regularRows, regularSessions: regularSessions,
    practiceSnapshot: practice.snapshot, savePractice: practice.save, loadPractice: practice.load, forgetPractice: practice.forget
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GFE = api;
})(this);

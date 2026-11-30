// The Good Faith Estimate page's arithmetic and its one storage rule, as pure
// functions so tests/gfe.test.js can cover them. Dates are "YYYY-MM-DD"
// strings handled in UTC, so the result never depends on the reader's time zone.
(function (root) {
  "use strict";

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // Plain words for each code: the row description, and the primary service (plural).
  var CODES = {
    "90791": { row: "Intake and diagnostic evaluation", primary: "An intake and diagnostic evaluation" },
    "90832": { row: "Individual therapy session, 16 to 37 minutes", primary: "Individual therapy sessions, 16 to 37 minutes" },
    "90834": { row: "Individual therapy session, 38 to 52 minutes", primary: "Individual therapy sessions, 38 to 52 minutes" },
    "90837": { row: "Individual therapy session, 53 minutes or longer", primary: "Individual therapy sessions, 53 minutes or longer" },
    "90846": { row: "Family therapy session without the client, 26 minutes or longer", primary: "Family therapy sessions without the client, 26 minutes or longer" },
    "90847": { row: "Family or couples therapy session with the client, 26 minutes or longer", primary: "Family or couples therapy sessions with the client, 26 minutes or longer" },
    "90853": { row: "Group therapy session", primary: "Group therapy sessions" }
  };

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

  // "150", "$1,200.50" -> cents; anything else (including negatives) -> null.
  // A comma must be a thousands separator, so "150,00" is refused, not read as 15000.
  function parseMoney(text) {
    var s = String(text == null ? "" : text).replace(/[$\s]/g, "");
    if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(s)) return null;
    s = s.replace(/,/g, "");
    var parts = s.split(".");
    return Number(parts[0]) * 100 + Number(((parts[1] || "") + "00").slice(0, 2));
  }

  function formatMoney(cents) {
    var dollars = Math.floor(cents / 100);
    var rest = String(cents % 100).padStart(2, "0");
    return "$" + String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + rest;
  }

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

  function parseDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return null;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 ? d : null;
  }

  function toIso(d) { return d.toISOString().slice(0, 10); }

  function formatDate(iso) {
    var d = parseDate(iso);
    return d ? MONTHS[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear() : "";
  }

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

  // The only thing that is ever written to storage: the practice fields, nothing else.
  function practiceSnapshot(values) {
    var out = {};
    PRACTICE_FIELDS.forEach(function (f) { if (values[f.key] !== undefined) out[f.key] = values[f.key]; });
    return out;
  }

  function savePractice(storage, values) { storage.setItem(STORAGE_KEY, JSON.stringify(practiceSnapshot(values))); }

  function loadPractice(storage) {
    try { var v = JSON.parse(storage.getItem(STORAGE_KEY) || "null"); return v && typeof v === "object" ? practiceSnapshot(v) : null; }
    catch (e) { return null; }
  }

  function forgetPractice(storage) { storage.removeItem(STORAGE_KEY); }

  var api = {
    CODES: CODES, PRACTICE_FIELDS: PRACTICE_FIELDS, STORAGE_KEY: STORAGE_KEY,
    parseMoney: parseMoney, formatMoney: formatMoney, parseCount: parseCount, lineTotals: lineTotals,
    formatDate: formatDate, businessDaysBetween: businessDaysBetween, addBusinessDays: addBusinessDays,
    deadline: deadline, recurringScope: recurringScope, maxSessions: maxSessions, quickPick: quickPick,
    regularRows: regularRows, regularSessions: regularSessions,
    practiceSnapshot: practiceSnapshot, savePractice: savePractice, loadPractice: loadPractice, forgetPractice: forgetPractice
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GFE = api;
})(this);

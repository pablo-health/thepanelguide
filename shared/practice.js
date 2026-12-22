// What the Panel Guide's form tools share: money and dates, the service codes,
// and "Remember my practice details". Rule for callers: a page saves only the
// fields it names in its own copy, under its own key, through practiceStore.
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
    var sign = cents < 0 ? "-" : "";
    cents = Math.abs(cents);
    var dollars = Math.floor(cents / 100);
    var rest = String(cents % 100).padStart(2, "0");
    return sign + "$" + String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",") + "." + rest;
  }

  // "YYYY-MM-DD" in UTC, so a result never depends on the reader's time zone.
  function parseDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return null;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 ? d : null;
  }

  function formatDate(iso) {
    var d = parseDate(iso);
    return d ? MONTHS[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear() : "";
  }

  // fields: [{key, phrase}], the page's own list. Nothing outside it is ever written or read back.
  function practiceStore(key, fields) {
    function snapshot(values) {
      var out = {};
      fields.forEach(function (f) { if (values[f.key] !== undefined) out[f.key] = values[f.key]; });
      return out;
    }
    return {
      snapshot: snapshot,
      save: function (storage, values) { storage.setItem(key, JSON.stringify(snapshot(values))); },
      load: function (storage) {
        try { var v = JSON.parse(storage.getItem(key) || "null"); return v && typeof v === "object" ? snapshot(v) : null; }
        catch (e) { return null; }
      },
      forget: function (storage) { storage.removeItem(key); }
    };
  }

  var api = {
    CODES: CODES, parseMoney: parseMoney, formatMoney: formatMoney,
    parseDate: parseDate, formatDate: formatDate, practiceStore: practiceStore
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Practice = api;
})(this);

// The income calculator's arithmetic and its one storage rule, as pure functions
// so tests/income.test.js can cover them. Money is in cents. Every number comes
// from the reader: nothing here supplies a rate, a share or a cost.
(function (root) {
  "use strict";
  var P = typeof module !== "undefined" && module.exports ? require("../shared/practice.js") : root.Practice;

  // What "Remember my numbers" may save: these inputs and the two rate tables, nothing else.
  var INPUT_KEYS = ["sessionsPerWeek", "weeksPerYear", "noShowPct", "selfPayRate", "selfPayShare",
    "billingMode", "billing", "software", "clearinghouseMode", "clearinghouse", "other", "waitMonths", "keepPlatform"];
  var ROW_KEYS = ["platformRows", "planRows"];
  var STORAGE_KEY = "panelguide-income";
  var MAX_ROWS = 20;

  function blank(text) { return String(text == null ? "" : text).trim() === ""; }

  // "12", "22.5" -> 22.5; blank, negative or anything else -> null.
  function parseNumber(text) {
    var s = String(text == null ? "" : text).trim().replace(/%$/, "");
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  }

  function parsePercent(text) { var n = parseNumber(text); return n != null && n <= 100 ? n : null; }

  // rows: [{rate, share}] as typed, sharing (100 - taken)% of sessions with whatever is
  // counted elsewhere. Empty rows are skipped; a lone row may leave its share blank.
  // Returns {parts, share, perSession: cents across all sessions} or {missing}.
  function mix(rows, what, taken) {
    var room = 100 - (taken || 0);
    var used = rows.filter(function (r) { return !blank(r.rate) || !blank(r.share); });
    if (!used.length) return room > 0 ? { missing: what } : { parts: [], share: 0, perSession: 0 };
    var parts = [], total = 0, perSession = 0;
    for (var i = 0; i < used.length; i++) {
      var rate = P.parseMoney(used[i].rate);
      var share = used.length === 1 && blank(used[i].share) ? room : parsePercent(used[i].share);
      if (rate == null || share == null) return { missing: what };
      parts.push({ rate: rate, share: share });
      total += share;
      perSession += rate * share / 100;
    }
    if (Math.abs(total - room) > 1e-9) {
      return { missing: what + ", with shares that add up to 100% (now " + Math.round((total + 100 - room) * 10) / 10 + "%)" };
    }
    return { parts: parts, share: total, perSession: perSession };
  }

  // Sessions paid in an average month: weekly sessions over the weeks worked, less no-shows.
  function paidSessions(perWeek, weeksPerYear, noShowPct) { return perWeek * weeksPerYear / 12 * (1 - noShowPct / 100); }

  // On your own for one month. While the contracts are not yet effective the plan
  // sessions pay nothing, but self-pay sessions and the monthly costs carry on.
  function ownMonth(v, paid, contractsActive) {
    var gross = paid * (v.selfPayShare / 100 * v.selfPayRate + (contractsActive ? v.plans.perSession : 0));
    var claims = contractsActive ? paid * v.plans.share / 100 : 0;
    var billing = v.billingMode === "percent" ? gross * v.billing / 100 : v.billing;
    var clearinghouse = v.clearinghouseMode === "claim" ? claims * v.clearinghouse : v.clearinghouse;
    return Math.round(gross - billing - v.software - clearinghouse - v.other);
  }

  // The first month (counting from now as month 1) by which the switch has made back
  // whatever the wait cost, or null if it never does at these numbers.
  function breakEvenMonth(platform, wait, own, waitMonths) {
    var cost = waitMonths * (platform - wait), gain = own - platform;
    if (gain < 0 || (gain === 0 && cost > 0)) return null;
    if (gain === 0) return waitMonths + 1;
    return waitMonths + Math.max(1, Math.ceil(cost / gain));
  }

  // "$1,200" for whole dollars, "$0.35" otherwise; the sign is left to the words around it.
  function dollars(cents) { return P.formatMoney(Math.round(Math.abs(cents))).replace(/\.00$/, ""); }
  function months(n) { return n === 1 ? "1 month" : n + " months"; }

  // values: everything as typed (INPUT_KEYS plus the two row tables). Returns
  // {missing: [what to fill in]} or the result with its assumptions in words.
  function compute(values) {
    var missing = [];
    function need(key, parse, what, orBlank) {
      if (orBlank != null && blank(values[key])) return orBlank;
      var n = parse(values[key]);
      if (n == null) missing.push(what);
      return n;
    }
    var platform = mix(values.platformRows || [], "what the platform pays you");
    if (platform.missing) missing.push(platform.missing);
    var perWeek = need("sessionsPerWeek", parseNumber, "sessions per week");
    var weeks = need("weeksPerYear", function (t) { var n = parseNumber(t); return n != null && n <= 52 ? n : null; }, "weeks worked a year");
    var noShow = need("noShowPct", parsePercent, "the no-show rate", 0);
    var planRows = values.planRows || [];
    var noPlans = !planRows.some(function (r) { return !blank(r.rate) || !blank(r.share); });
    // A self-pay rate with no plans and no share given is the whole caseload; beside plans, its share is asked for.
    var selfPayShare = need("selfPayShare", parsePercent, "the self-pay share", blank(values.selfPayRate) ? 0 : noPlans ? 100 : null);
    var selfPayRate = selfPayShare > 0 ? need("selfPayRate", P.parseMoney, "your self-pay rate") : 0;
    var plans = mix(planRows, "your contracted rates", selfPayShare || 0);
    if (plans.missing) missing.push(plans.missing);
    var money = function (key, what) { return need(key, P.parseMoney, what, 0); };
    var v = {
      selfPayRate: selfPayRate, selfPayShare: selfPayShare, plans: plans,
      billingMode: values.billingMode === "flat" ? "flat" : "percent",
      clearinghouseMode: values.clearinghouseMode === "month" ? "month" : "claim",
      software: money("software", "practice software"), clearinghouse: money("clearinghouse", "the clearinghouse"),
      other: money("other", "other monthly costs")
    };
    v.billing = v.billingMode === "percent" ? need("billing", parsePercent, "billing", 0) : money("billing", "billing");
    var waitMonths = need("waitMonths", function (t) { var n = parseNumber(t); return n != null && n % 1 === 0 ? n : null; }, "months until your first contract", 0);
    if (missing.length) return { missing: missing };

    var paid = paidSessions(perWeek, weeks, noShow);
    var onPlatform = Math.round(paid * platform.perSession);
    var own = ownMonth(v, paid, true);
    var keep = values.keepPlatform === true || values.keepPlatform === "true";
    var wait = keep ? onPlatform : ownMonth(v, paid, false);
    var result = {
      platform: onPlatform, own: own, difference: own - onPlatform, wait: wait,
      breakEven: breakEvenMonth(onPlatform, wait, own, waitMonths), assumptions: []
    };

    var a = result.assumptions;
    var rateWords = function (parts) {
      return parts.map(function (p) { return dollars(p.rate) + (parts.length > 1 || p.share < 100 ? " for " + p.share + "% of sessions" : ""); }).join(", ");
    };
    a.push(perWeek + " sessions a week, " + weeks + " weeks a year, the same on the platform and on your own.");
    a.push(noShow + "% of sessions not paid (no-shows and late cancels), on both.");
    a.push("The platform pays you " + rateWords(platform.parts) + " a session.");
    if (plans.parts.length) a.push("On your own, plans pay " + rateWords(plans.parts) + ".");
    if (selfPayShare) a.push("Self-pay clients pay " + dollars(selfPayRate) + " a session, " + selfPayShare + "% of sessions.");
    a.push("Billing: " + (v.billingMode === "percent" ? v.billing + "% of everything you collect" : dollars(v.billing) + " a month") +
      ". Practice software: " + dollars(v.software) + " a month. Clearinghouse: " +
      dollars(v.clearinghouse) + (v.clearinghouseMode === "claim" ? " a claim, one claim per plan session" : " a month") +
      ". Other costs: " + dollars(v.other) + " a month.");
    a.push("No platform costs are counted: what it pays you is what you keep.");
    a.push(waitMonths ? months(waitMonths) + " until your first contract is effective, and every plan starts then." : "Your contracts are effective from the first month.");
    if (waitMonths) {
      a.push(keep ? "While you wait, you keep seeing those clients on the platform, and your own costs start with the contracts."
        : "While you wait, you've left the platform: only self-pay sessions are paid, and your monthly costs have started.");
    }
    a.push("A month is a twelfth of a year. Taxes, insurance and time between a session and its payment are not counted.");
    return result;
  }

  // The inputs alone, as strings; the row tables as {rate, share}. Anything else is dropped.
  function inputSnapshot(values) {
    var out = {};
    INPUT_KEYS.forEach(function (k) { if (values[k] != null) out[k] = String(values[k]); });
    ROW_KEYS.forEach(function (k) {
      if (!Array.isArray(values[k])) return;
      out[k] = values[k].slice(0, MAX_ROWS).map(function (r) { return { rate: String(r && r.rate || ""), share: String(r && r.share || "") }; });
    });
    return out;
  }

  function saveInputs(storage, values) { storage.setItem(STORAGE_KEY, JSON.stringify(inputSnapshot(values))); }

  function loadInputs(storage) {
    try { var v = JSON.parse(storage.getItem(STORAGE_KEY) || "null"); return v && typeof v === "object" ? inputSnapshot(v) : null; }
    catch (e) { return null; }
  }

  function forgetInputs(storage) { storage.removeItem(STORAGE_KEY); }

  var api = {
    INPUT_KEYS: INPUT_KEYS, ROW_KEYS: ROW_KEYS, STORAGE_KEY: STORAGE_KEY,
    parseNumber: parseNumber, parsePercent: parsePercent, mix: mix, paidSessions: paidSessions,
    ownMonth: ownMonth, breakEvenMonth: breakEvenMonth, dollars: dollars, compute: compute,
    inputSnapshot: inputSnapshot, saveInputs: saveInputs, loadInputs: loadInputs, forgetInputs: forgetInputs
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Income = api;
})(this);

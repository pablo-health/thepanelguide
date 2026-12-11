// Wires the Good Faith Estimate form to gfe.js and draws the client's copy.
// Privacy rules for this file: no network calls, nothing in the URL, and the
// only storage write is GFE.savePractice (practice fields alone).
(function () {
  "use strict";
  var G = window.GFE;
  var $ = function (id) { return document.getElementById(id); };
  var store = (function () { try { return window.localStorage; } catch (e) { return null; } })();
  var remembered = {}; // code -> fee as typed, from storage or from the table
  var primaryEdited = false;
  var DECISION_TREE = "https://www.cms.gov/files/document/nsa-gfe-decision-tree.pdf";
  var DISPUTE_URL = "https://www.cms.gov/medical-bill-rights/help/dispute-a-bill";

  function pad(n) { return String(n).padStart(2, "0"); }
  function todayIso() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function val(id) { return $(id).value.trim(); }

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  // ---- the services table ----

  function addRow() {
    var tr = document.createElement("tr");
    var sel = document.createElement("select");
    sel.setAttribute("aria-label", "Service code");
    sel.appendChild(new Option("Choose", ""));
    Object.keys(G.CODES).forEach(function (c) { sel.appendChild(new Option(c, c)); });
    sel.appendChild(new Option("Other code", "other"));
    var custom = el("input"); custom.type = "text"; custom.hidden = true; custom.setAttribute("aria-label", "Other service code"); custom.style.marginTop = "6px";
    var desc = el("input"); desc.type = "text"; desc.setAttribute("aria-label", "Service, in plain words");
    var qty = el("input", null, "num"); qty.type = "text"; qty.inputMode = "numeric"; qty.setAttribute("aria-label", "Number of sessions");
    var fee = el("input", null, "fee"); fee.type = "text"; fee.inputMode = "decimal"; fee.setAttribute("aria-label", "Your fee per session");
    var charge = el("td", "—", "charge");
    var rm = el("button", "Remove", "quiet"); rm.type = "button";
    [sel, custom, desc, qty, fee].forEach(function (i) { i.autocomplete = "off"; });
    custom.placeholder = "Code"; desc.placeholder = "Service"; qty.placeholder = "Sessions"; fee.placeholder = "Your fee";

    var c1 = el("td"); c1.appendChild(sel); c1.appendChild(custom);
    var c2 = el("td", null, "desc"); c2.appendChild(desc);
    var c3 = el("td"); c3.appendChild(qty);
    var c4 = el("td"); c4.appendChild(fee);
    var c6 = el("td"); c6.appendChild(rm);
    [c1, c2, c3, c4, charge, c6].forEach(function (c) { tr.appendChild(c); });

    var autoDesc = "";
    function codeChanged() {
      custom.hidden = sel.value !== "other";
      var known = G.CODES[sel.value];
      if (!desc.value || desc.value === autoDesc) { autoDesc = known ? known.row : ""; desc.value = autoDesc; }
      var code = rowCode(tr);
      if (!fee.value && code && remembered[code]) fee.value = remembered[code];
      changed();
    }
    sel.addEventListener("change", codeChanged);
    desc.addEventListener("input", changed);
    qty.addEventListener("input", changed);
    custom.addEventListener("input", codeChanged);
    fee.addEventListener("input", function () { var code = rowCode(tr); if (code) remembered[code] = fee.value.trim(); practiceChanged(); });
    rm.addEventListener("click", function () { tr.remove(); if (!$("rows").children.length) addRow(); changed(); });
    tr._f = { sel: sel, custom: custom, desc: desc, qty: qty, fee: fee, charge: charge };
    $("rows").appendChild(tr);
    return tr;
  }

  function rowCode(tr) { var f = tr._f; return f.sel.value === "other" ? f.custom.value.trim() : f.sel.value; }

  function readRows() {
    return Array.prototype.map.call($("rows").children, function (tr) {
      var f = tr._f;
      return { tr: tr, code: rowCode(tr), listed: f.sel.value !== "other", desc: f.desc.value.trim(), quantity: f.qty.value, rate: f.fee.value };
    });
  }

  // ---- practice details: the only thing that may be remembered ----

  function readPractice() {
    var out = { rates: {} };
    document.querySelectorAll("[data-practice]").forEach(function (i) { out[i.dataset.practice] = i.value.trim(); });
    Object.keys(remembered).forEach(function (c) { if (remembered[c]) out.rates[c] = remembered[c]; });
    return out;
  }

  function practiceChanged() {
    if ($("remember").checked && store) G.savePractice(store, readPractice());
    changed();
  }

  function forget() {
    if (store) G.forgetPractice(store);
    $("remember").checked = false;
    $("remembered").hidden = true;
  }

  // ---- what the page says back ----

  function timingText() {
    var unscheduled = $("unscheduled").checked;
    var d = G.deadline({ requested: $("requested").checked, bookedOn: val("booked"), serviceDate: unscheduled ? "" : val("scheduled") });
    var due = d.due ? G.formatDate(d.due) : "";
    var days = d.within === 1 ? "1 business day" : "3 business days";
    var sooner = d.requested ? " That's sooner than the 3 business days a request allows, so the booking sets it." : "";
    switch (d.case) {
      case "requested": return "The client asked, so it's due within 3 business days: by " + due + ". That's the rule's deadline, by our count; holidays aren't counted.";
      case "ten-plus":
      case "three-to-nine": return "Booked " + d.ahead + " business days ahead, so it's due within " + days + ": by " + due + ". That's the rule's deadline, by our count; holidays aren't counted." + sooner;
      case "out-of-order": return "The first session is before the date you booked it. Check the two dates; they look out of order.";
      case "under-three": return "Booked fewer than 3 business days ahead. The rule sets no deadline for that, by our count; giving one anyway is fine.";
      case "unscheduled": return "Not yet scheduled. Once it's booked, the deadline counts from the day you book it.";
      default: return "Enter the date you booked it to see when the estimate is due.";
    }
  }

  function scope() {
    if (!$("recurring").checked) return null;
    return G.recurringScope($("freq").value, val("r-start"), val("r-count"), val("issued"));
  }

  // The recurring count against the table's regular sessions (the 90791 intake is its own line).
  function countMismatch(rows, sc) {
    if (!sc || !sc.ok) return null;
    var n = G.regularSessions(rows);
    return n === null || n === sc.count ? null : n;
  }

  // The first regular row takes the recurring count, until someone types over it.
  function prefillCount(rows) {
    if (!$("recurring").checked) return;
    var main = G.regularRows(rows)[0];
    var n = G.parseCount(val("r-count"));
    if (!main || n === null) return;
    var qty = main.tr._f.qty;
    if (!qty.value || qty.value === main.tr._autoQty) { qty.value = main.quantity = main.tr._autoQty = String(n); }
  }

  // A quick-pick fills the recurring fields; Intake only also empties the count the table took from them.
  function applyPick(pick) {
    if (pick !== "intake" && !val("r-start")) {
      var first = $("unscheduled").checked ? "" : val("scheduled");
      $("r-start").value = first && first >= val("issued") ? first : val("issued");
    }
    var p = G.quickPick(pick, val("r-start"), val("issued"));
    $("recurring").checked = p.recurring;
    if (p.frequency) $("freq").value = p.frequency;
    $("r-count").value = p.count;
    if (!p.recurring) readRows().forEach(function (r) {
      if (r.tr._autoQty && r.tr._f.qty.value === r.tr._autoQty) r.tr._f.qty.value = r.tr._autoQty = "";
    });
    changed();
  }

  function missingFields(rows, totals, sc) {
    var m = [];
    if (!val("p-name")) m.push("your name and credentials");
    if (!val("p-npi")) m.push("NPI");
    if (!val("p-tin")) m.push("tax ID");
    if (!val("p-state")) m.push("the state where you practice");
    if (!$("telehealth").checked && !val("p-address")) m.push("office address");
    if ($("telehealth").checked && !val("c-state")) m.push("the state your client will be in");
    if (!val("c-name")) m.push("client's name");
    if (!val("c-dob")) m.push("date of birth");
    if (!val("primary")) m.push("main service");
    if (!$("unscheduled").checked && !val("scheduled")) m.push("date of the first session, or tick not yet scheduled");
    if (!$("unscheduled").checked && G.businessDaysBetween(val("booked"), val("scheduled")) === -1) m.push("a first session on or after the date you booked it");
    if (rows.some(function (r) { return !r.code || !r.desc; })) m.push("a code and service for every row");
    if (!totals.complete) m.push("sessions and your fee for every row");
    if (sc && !sc.ok) m.push(sc.reason === "over-12-months" ? "recurring sessions within 12 months of the date issued"
      : sc.reason === "before-issued" ? "recurring sessions starting on or after the date issued"
      : "how often, starting date and number of recurring sessions");
    if (countMismatch(rows, sc) !== null) m.push("regular sessions in the table to match the number of recurring sessions");
    if (!val("issued")) m.push("date issued");
    return m;
  }

  function changed() {
    var rows = readRows();
    prefillCount(rows);
    var totals = G.lineTotals(rows);
    rows.forEach(function (r, i) { r.tr._f.charge.textContent = totals.lines[i] === null ? "—" : G.formatMoney(totals.lines[i]); });
    $("total").textContent = totals.complete ? G.formatMoney(totals.total) : "—";

    if (!primaryEdited) {
      var main = rows.filter(function (r) { return G.CODES[r.code] && r.code !== "90791"; })[0] || rows.filter(function (r) { return G.CODES[r.code]; })[0];
      $("primary").value = main ? G.CODES[main.code].primary : "";
    }
    $("scheduled").disabled = $("unscheduled").checked;
    $("telehealth-fields").hidden = !$("telehealth").checked;
    $("recurring-fields").hidden = !$("recurring").checked;
    $("timing").textContent = timingText() + " ";
    var a = el("a", "How CMS decides the timing"); a.href = DECISION_TREE; $("timing").appendChild(a);

    var sc = scope(), box = $("scope");
    box.textContent = "";
    if (sc && sc.ok) box.appendChild(el("p", "On the estimate: " + sc.words + ".", "helper"));
    else if (sc && sc.reason === "over-12-months") {
      box.appendChild(el("p", "That runs to " + G.formatDate(sc.last) + ", past 12 months. One estimate can cover up to 12 months from the date issued, to " + G.formatDate(sc.limit) + ". Make this one for fewer sessions, and give a new estimate for the care after that.", "refuse"));
    } else if (sc && sc.reason === "before-issued") {
      box.appendChild(el("p", "These start before the date issued. Start them on or after " + G.formatDate(val("issued")) + ", or change the date issued.", "refuse"));
    }
    var off = countMismatch(rows, sc);
    if (off !== null) {
      box.appendChild(el("p", "The table has " + off + " regular " + (off === 1 ? "session" : "sessions") + ", not " + sc.count + ". Make them match, so the total covers the sessions above. The 90791 intake doesn't count toward them.", "refuse"));
    }
    $("regular-nudge").hidden = $("recurring").checked || !rows.some(function (r) { return G.parseCount(r.quantity) > 1; });

    renderEstimate(rows, totals, sc);
    if ($("missing").textContent) $("missing").textContent = missingText(missingFields(rows, totals, sc));
  }

  function missingText(m) { return m.length ? "Still to fill in: " + m.join(", ") + "." : ""; }

  // ---- the client's copy ----

  function shown(text) { return text ? el("dd", text) : el("dd", "—", "blank"); }

  function pair(dl, label, text) { dl.appendChild(el("dt", label)); dl.appendChild(shown(text)); }

  function renderEstimate(rows, totals, sc) {
    var out = $("estimate"), who = val("p-name") || "your clinician";
    out.textContent = "";
    out.appendChild(el("h3", "Good Faith Estimate for Health Care Items and Services"));
    out.appendChild(el("p", val("p-name") || "—", "practice" + (val("p-name") ? "" : " blank")));
    out.appendChild(el("p", "Date issued: " + (G.formatDate(val("issued")) || "—"), "issued"));

    // Client and clinician side by side, so a full estimate still prints on one page.
    var both = el("div", null, "side-by-side"), block = el("div");
    both.appendChild(block); out.appendChild(both);
    // (c)(1)(i) client name and date of birth, plus CMS's optional contact lines.
    block.appendChild(el("h4", "Client"));
    var dl = el("dl");
    pair(dl, "Name", val("c-name"));
    pair(dl, "Date of birth", G.formatDate(val("c-dob")));
    if (val("c-address")) pair(dl, "Mailing address", val("c-address"));
    if (val("c-phone")) pair(dl, "Phone", val("c-phone"));
    if (val("c-email")) pair(dl, "Email", val("c-email"));
    if (val("c-contact")) pair(dl, "Contact by", val("c-contact"));
    block.appendChild(dl);

    // (c)(1)(v) each provider's name, NPI, TIN, state(s) and location(s).
    block = el("div"); both.appendChild(block);
    block.appendChild(el("h4", "Your clinician"));
    dl = el("dl");
    pair(dl, "Name", val("p-name"));
    pair(dl, "NPI", val("p-npi"));
    pair(dl, "Tax ID", val("p-tin"));
    if (val("p-phone")) pair(dl, "Phone", val("p-phone"));
    if (val("p-email")) pair(dl, "Email", val("p-email"));
    if ($("telehealth").checked) {
      var how = val("p-address") ? "Telehealth, or in person at the office below. " : "Telehealth. ";
      pair(dl, "Where", how + "Clinician in " + (val("p-state") || "—") + "; client in " + (val("c-state") || "—") + ".");
      if (val("p-address")) pair(dl, "Office", val("p-address"));
    } else {
      pair(dl, "Where", val("p-state") ? "In person, " + val("p-state") : "");
      pair(dl, "Office", val("p-address"));
    }
    block.appendChild(dl);

    // (c)(1)(ii) primary service in plain language, and its date if scheduled.
    // (c)(1)(iv) diagnosis codes, if determined.
    out.appendChild(el("h4", "Your care"));
    dl = el("dl");
    pair(dl, "Main service", val("primary"));
    pair(dl, "Scheduled for", $("unscheduled").checked ? "Not yet scheduled" : G.formatDate(val("scheduled")));
    pair(dl, "Diagnosis codes", val("dx") || "Not yet determined");
    // (b)(1)(x)(A) the expected scope of recurring care.
    if (sc && sc.ok) pair(dl, "Expected sessions", sc.words);
    out.appendChild(dl);

    // (c)(1)(iii)-(iv) itemized services grouped under the provider, with codes and expected charges.
    out.appendChild(el("h4", "Expected services and charges from " + who));
    var t = el("table"), head = el("tr");
    ["Code", "Service", "Sessions", "Fee each", "Expected charge"].forEach(function (h, i) { head.appendChild(el("th", h, i > 1 ? "r" : "")); });
    var thead = el("thead"); thead.appendChild(head); t.appendChild(thead);
    var tb = el("tbody");
    rows.forEach(function (r, i) {
      var tr = el("tr"), q = G.parseCount(r.quantity), fee = G.parseMoney(r.rate);
      tr.appendChild(el("td", !r.code ? "—" : r.listed ? "CPT " + r.code : r.code));
      tr.appendChild(el("td", r.desc || "—"));
      tr.appendChild(el("td", q === null ? "—" : String(q), "r"));
      tr.appendChild(el("td", fee === null ? "—" : G.formatMoney(fee), "r"));
      tr.appendChild(el("td", totals.lines[i] === null ? "—" : G.formatMoney(totals.lines[i]), "r"));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    var tf = el("tfoot"), ftr = el("tr"), lbl = el("td", "Total expected charges");
    lbl.colSpan = 4; ftr.appendChild(lbl);
    ftr.appendChild(el("td", totals.complete ? G.formatMoney(totals.total) : "—", "r"));
    tf.appendChild(ftr); t.appendChild(tf);
    out.appendChild(t);
    out.appendChild(el("p", "This is an estimate, not a commitment to a number of sessions. If your plan of care changes (how often you meet, how many sessions, or the fee), you'll get a new estimate before those sessions.", "after-total"));

    // (c)(1)(vi) separately scheduled services, with the required disclaimer directly above the list.
    var separate = $("separate").value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean);
    if (separate.length) {
      out.appendChild(el("h4", "Services scheduled separately"));
      out.appendChild(el("p", "The services below are booked separately, before or after the care above. You'll get a separate Good Faith Estimate for each one when it's scheduled, or sooner if you ask. That estimate will list its codes, expected charges and clinician details, so they aren't included here. To get one, ask " + who + " or whoever books it."));
      var ul = el("ul");
      separate.forEach(function (s) { ul.appendChild(el("li", s)); });
      out.appendChild(ul);
    }

    out.appendChild(el("h4", "Please read"));
    var d = el("div", null, "disclaimers");
    // (c)(1)(viii) other services may be recommended later and aren't in this estimate.
    d.appendChild(el("p", "As your care goes on, " + who + " may recommend other services. Those would be scheduled or requested separately and aren't in this estimate."));
    // (c)(1)(ix) it's only an estimate; actual services or charges may differ.
    d.appendChild(el("p", "This is only an estimate, based on the services expected on the date it was issued. The actual services or charges may be different."));
    // CMS's model notice line for recurring care; the 12 months run from the date issued.
    if (sc && sc.ok) d.appendChild(el("p", "The estimated costs are valid for 12 months from the date of this Good Faith Estimate."));
    // (c)(1)(x) the right to patient-provider dispute resolution ($400 threshold, 45 CFR 149.620), where to learn how, and no effect on care.
    d.appendChild(el("p", "If your bill is $400 or more above this estimate, you have the right to dispute it. Contact your clinician first: you can ask them to correct the bill, negotiate it, or ask about financial help."));
    var x = el("p", "You must start a dispute within 120 days of the date on the bill. To learn how, visit ");
    var xa = el("a", "cms.gov/medical-bill-rights/help/dispute-a-bill"); xa.href = DISPUTE_URL; x.appendChild(xa);
    x.appendChild(document.createTextNode(". Questions: 1-800-985-3059. Starting a dispute won't affect the quality of the care you get. Keep a copy of this estimate."));
    d.appendChild(x);
    // (c)(1)(xi) not a contract; no obligation to get services from this clinician.
    d.appendChild(el("p", "This estimate isn't a contract. It doesn't require you to get these services from " + who + "."));
    out.appendChild(d);
  }

  // ---- start ----

  $("issued").value = todayIso();
  $("booked").value = todayIso();
  var saved = store ? G.loadPractice(store) : null;
  if (saved) {
    document.querySelectorAll("[data-practice]").forEach(function (i) { if (typeof saved[i.dataset.practice] === "string") i.value = saved[i.dataset.practice]; });
    if (saved.rates && typeof saved.rates === "object") remembered = saved.rates;
    $("remember").checked = true;
    $("remembered").hidden = false;
  }
  addRow();

  document.querySelectorAll("[data-practice]").forEach(function (i) { i.addEventListener("input", practiceChanged); });
  $("remember").addEventListener("change", function () {
    if ($("remember").checked) { practiceChanged(); $("remembered").hidden = false; } else forget();
  });
  $("forget").addEventListener("click", forget);
  $("primary").addEventListener("input", function () { primaryEdited = val("primary") !== ""; });
  document.querySelectorAll("[data-pick]").forEach(function (b) { b.addEventListener("click", function () { applyPick(b.dataset.pick); }); });
  $("add-row").addEventListener("click", function () { addRow()._f.sel.focus(); });
  document.querySelectorAll("main input, main select, main textarea").forEach(function (i) {
    if (!i.dataset.practice && !i.closest("#rows")) i.addEventListener(i.tagName === "SELECT" || i.type === "checkbox" || i.type === "date" ? "change" : "input", changed);
  });
  $("print").addEventListener("click", function () {
    var rows = readRows(), m = missingFields(rows, G.lineTotals(rows), scope());
    $("missing").textContent = missingText(m);
    if (!m.length) window.print();
  });
  changed();
})();

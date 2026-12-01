// Wires the superbill form to superbill.js and draws the client's copy.
// Privacy rules for this file: no network calls, nothing in the URL, and the
// only storage write is S.savePractice (practice fields alone).
(function () {
  "use strict";
  var P = window.Practice, S = window.Superbill;
  var $ = function (id) { return document.getElementById(id); };
  var store = (function () { try { return window.localStorage; } catch (e) { return null; } })();
  var remembered = {}; // code -> fee as typed, from storage or from the table

  function pad(n) { return String(n).padStart(2, "0"); }
  function todayIso() { var d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function val(id) { return $(id).value.trim(); }

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  function input(label, cls) {
    var i = el("input", null, cls); i.type = "text"; i.autocomplete = "off"; i.setAttribute("aria-label", label);
    return i;
  }

  function select(label, options) {
    var s = el("select"); s.autocomplete = "off"; s.setAttribute("aria-label", label);
    options.forEach(function (o) { s.appendChild(new Option(o[1], o[0])); });
    return s;
  }

  // ---- the sessions table ----

  function addRow(start) {
    var tr = document.createElement("tr");
    var date = el("input"); date.type = "date"; date.autocomplete = "off"; date.setAttribute("aria-label", "Date of session");
    var codes = [["", "Choose"]].concat(Object.keys(P.CODES).map(function (c) { return [c, c]; }), [["other", "Other code"]]);
    var code = select("Service code", codes);
    var custom = input("Other service code"); custom.hidden = true; custom.placeholder = "Code"; custom.style.marginTop = "6px";
    var place = select("Place of service", Object.keys(S.PLACES).map(function (p) { return [p, p + " " + S.PLACES[p]]; }));
    var mod = select("Modifier", Object.keys(S.MODIFIERS).map(function (m) { return [m, S.MODIFIERS[m]]; }));
    var fee = input("Your fee", "money"); fee.inputMode = "decimal"; fee.placeholder = "Fee";
    var paid = input("Amount paid", "money"); paid.inputMode = "decimal"; paid.placeholder = "Paid";
    var rm = el("button", "Remove", "quiet"); rm.type = "button";

    var c2 = el("td"); c2.appendChild(code); c2.appendChild(custom);
    [date, null, place, mod, fee, paid, rm].forEach(function (f) {
      if (!f) { tr.appendChild(c2); return; }
      var td = el("td"); td.appendChild(f); tr.appendChild(td);
    });

    date.value = start.date;
    place.value = start.place;
    mod.value = start.modifier;
    fee.value = start.fee;
    if (start.code && !P.CODES[start.code]) { code.value = "other"; custom.value = start.code; custom.hidden = false; }
    else code.value = start.code;

    function codeChanged() {
      custom.hidden = code.value !== "other";
      var c = rowCode(tr);
      if (!fee.value && c && remembered[c]) fee.value = remembered[c];
      changed();
    }
    code.addEventListener("change", codeChanged);
    custom.addEventListener("input", codeChanged);
    [date, place, mod].forEach(function (f) { f.addEventListener("change", changed); });
    paid.addEventListener("input", changed);
    fee.addEventListener("input", function () { var c = rowCode(tr); if (c) remembered[c] = fee.value.trim(); practiceChanged(); });
    rm.addEventListener("click", function () { tr.remove(); if (!$("rows").children.length) addRow(S.nextRow(null)); changed(); });
    tr._f = { date: date, code: code, custom: custom, place: place, mod: mod, fee: fee, paid: paid };
    $("rows").appendChild(tr);
    return tr;
  }

  function rowCode(tr) { var f = tr._f; return f.code.value === "other" ? f.custom.value.trim() : f.code.value; }

  function readRows() {
    return Array.prototype.map.call($("rows").children, function (tr) {
      var f = tr._f;
      return { date: f.date.value, code: rowCode(tr), place: f.place.value, modifier: f.mod.value, fee: f.fee.value, paid: f.paid.value };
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
    if ($("remember").checked && store) S.savePractice(store, readPractice());
    changed();
  }

  function forget() {
    if (store) S.forgetPractice(store);
    $("remember").checked = false;
    $("remembered").hidden = true;
  }

  // ---- checks ----

  function missingFields(rows, t) {
    var m = [];
    if (!val("p-name")) m.push("your name and credentials");
    if (!val("p-npi")) m.push("NPI");
    if (!val("p-tin")) m.push("tax ID");
    if (!val("p-address")) m.push("practice address");
    if (!val("c-name")) m.push("client's name");
    if (!S.parseDiagnoses(val("dx")).codes.length) m.push("a diagnosis code");
    rows.forEach(function (r, i) {
      var gaps = S.rowGaps(r);
      if (gaps.length) m.push("session " + (i + 1) + ": " + gaps.join(", "));
    });
    if (t.lines.some(function (l, i) { return l.paid === null && rows[i].paid.trim(); })) m.push("an amount paid we can read, or leave it blank");
    if (!val("issued")) m.push("date issued");
    return m;
  }

  function missingText(m) { return m.length ? "Still to fill in: " + m.join("; ") + "." : ""; }

  function changed() {
    var rows = readRows(), t = S.totals(rows);
    $("t-charged").textContent = P.formatMoney(t.charged);
    $("t-paid").textContent = P.formatMoney(t.paid);

    var odd = S.parseDiagnoses(val("dx")).odd, box = $("dx-odd");
    box.textContent = "";
    if (odd.length) box.appendChild(el("p", odd.join(", ") + (odd.length === 1 ? " doesn't" : " don't") + " look like an ICD-10 code, which starts with a letter, for example F41.1. Check it before you print.", "refuse"));

    renderBill(rows, t);
    if ($("missing").textContent) $("missing").textContent = missingText(missingFields(rows, t));
  }

  // ---- the client's copy ----

  function pair(dl, label, text) {
    dl.appendChild(el("dt", label));
    dl.appendChild(text ? el("dd", text) : el("dd", "—", "blank"));
  }

  // A field a plan asks for that the client may know better: blank prints as a line to write on.
  function writeIn(dl, label, text) {
    dl.appendChild(el("dt", label));
    var dd = el("dd");
    dd.appendChild(text ? document.createTextNode(text) : el("span", " ", "write-in"));
    dl.appendChild(dd);
  }

  function renderBill(rows, t) {
    var out = $("bill"), span = S.period(rows);
    out.textContent = "";
    out.appendChild(el("h3", "Superbill"));
    var when = "Date issued: " + (P.formatDate(val("issued")) || "—");
    if (span) when += ". Services from " + P.formatDate(span.from) + " to " + P.formatDate(span.to) + ".";
    out.appendChild(el("p", when, "issued"));

    var both = el("div", null, "side-by-side"), block = el("div");
    both.appendChild(block); out.appendChild(both);
    block.appendChild(el("h4", "Clinician"));
    var dl = el("dl");
    pair(dl, "Name", val("p-name"));
    if (val("p-license") || val("p-license-state")) pair(dl, "License", [val("p-license"), val("p-license-state")].filter(Boolean).join(", "));
    pair(dl, "NPI", val("p-npi"));
    pair(dl, "Tax ID", val("p-tin"));
    pair(dl, "Address", val("p-address"));
    if (val("p-phone")) pair(dl, "Phone", val("p-phone"));
    block.appendChild(dl);

    block = el("div"); both.appendChild(block);
    block.appendChild(el("h4", "Client"));
    dl = el("dl");
    pair(dl, "Name", val("c-name"));
    if (val("c-dob")) pair(dl, "Date of birth", P.formatDate(val("c-dob")));
    if (val("c-address")) pair(dl, "Address", val("c-address"));
    writeIn(dl, "Member ID", val("c-member"));
    writeIn(dl, "Policyholder", val("c-holder"));
    block.appendChild(dl);

    out.appendChild(el("h4", "Diagnosis"));
    dl = el("dl");
    pair(dl, "ICD-10 codes", S.parseDiagnoses(val("dx")).codes.join(", "));
    out.appendChild(dl);

    out.appendChild(el("h4", "Services"));
    var table = el("table"), head = el("tr");
    ["Date", "CPT", "Service", "Mod.", "Place", "Units", "Fee", "Paid"].forEach(function (h, i) { head.appendChild(el("th", h, i > 4 ? "r" : "")); });
    var thead = el("thead"); thead.appendChild(head); table.appendChild(thead);
    var tb = el("tbody");
    S.byDate(rows).forEach(function (r) {
      var tr = el("tr"), fee = P.parseMoney(r.fee), paid = r.paid.trim() ? P.parseMoney(r.paid) : null, known = P.CODES[r.code];
      tr.appendChild(el("td", P.formatDate(r.date) || "—"));
      tr.appendChild(el("td", r.code || "—"));
      tr.appendChild(el("td", known ? known.row : ""));
      tr.appendChild(el("td", r.modifier));
      tr.appendChild(el("td", r.place));
      tr.appendChild(el("td", "1", "r"));
      tr.appendChild(el("td", fee === null ? "—" : P.formatMoney(fee), "r"));
      tr.appendChild(el("td", paid === null ? "" : P.formatMoney(paid), "r"));
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    var tf = el("tfoot");
    [["Total charged", t.charged], ["Total paid", t.paid], ["Balance due", t.balance]].forEach(function (x) {
      var tr = el("tr"), lbl = el("td", x[0]);
      lbl.colSpan = 7; tr.appendChild(lbl);
      tr.appendChild(el("td", t.complete ? P.formatMoney(x[1]) : "—", "r"));
      tf.appendChild(tr);
    });
    table.appendChild(tf);
    out.appendChild(table);

    var sign = el("div", null, "sign");
    sign.appendChild(el("div", "Clinician's signature"));
    sign.appendChild(el("div", "Date"));
    out.appendChild(sign);

    out.appendChild(el("p", "To claim out-of-network benefits, send this with your plan's claim form to the address on your insurance card. What your plan pays depends on your plan. Keep a copy.", "to-client"));
  }

  // ---- start ----

  $("issued").value = todayIso();
  var saved = store ? S.loadPractice(store) : null;
  if (saved) {
    document.querySelectorAll("[data-practice]").forEach(function (i) { if (typeof saved[i.dataset.practice] === "string") i.value = saved[i.dataset.practice]; });
    if (saved.rates && typeof saved.rates === "object") remembered = saved.rates;
    $("remember").checked = true;
    $("remembered").hidden = false;
  }
  addRow(S.nextRow(null));

  document.querySelectorAll("[data-practice]").forEach(function (i) { i.addEventListener("input", practiceChanged); });
  $("remember").addEventListener("change", function () {
    if ($("remember").checked) { practiceChanged(); $("remembered").hidden = false; } else forget();
  });
  $("forget").addEventListener("click", forget);
  $("add-row").addEventListener("click", function () {
    var rows = readRows();
    addRow(S.nextRow(rows[rows.length - 1]))._f.date.focus();
    changed();
  });
  document.querySelectorAll("main input, main textarea").forEach(function (i) {
    if (!i.dataset.practice && !i.closest("#rows")) i.addEventListener(i.type === "checkbox" || i.type === "date" ? "change" : "input", changed);
  });
  $("print").addEventListener("click", function () {
    var rows = readRows(), m = missingFields(rows, S.totals(rows));
    $("missing").textContent = missingText(m);
    if (!m.length) window.print();
  });
  changed();
})();

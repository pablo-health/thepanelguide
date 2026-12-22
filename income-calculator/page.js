// Wires the calculator's inputs to income.js and draws the result.
// Privacy rules for this file: no network calls, nothing in the URL, and the
// only storage write is Income.saveInputs (the page's inputs alone).
(function () {
  "use strict";
  var I = window.Income;
  var $ = function (id) { return document.getElementById(id); };
  var store = (function () { try { return window.localStorage; } catch (e) { return null; } })();

  function el(tag, text, cls) {
    var e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  // ---- the two rate tables: unnamed rows of {rate, share} ----

  function addRow(bodyId, label, rateLabel, saved) {
    var tr = document.createElement("tr");
    var rate = el("input", null, "fee"), share = el("input", null, "num");
    [rate, share].forEach(function (i) { i.type = "text"; i.inputMode = "decimal"; i.autocomplete = "off"; i.addEventListener("input", changed); });
    rate.setAttribute("aria-label", rateLabel);
    share.setAttribute("aria-label", "Share, as a percent");
    if (saved) { rate.value = saved.rate; share.value = saved.share; }
    var rm = el("button", "Remove", "quiet"); rm.type = "button";
    rm.addEventListener("click", function () { tr.remove(); renumber(bodyId, label); if (!$(bodyId).children.length) addRow(bodyId, label, rateLabel); changed(); });
    var c1 = el("td"), c2 = el("td"), c3 = el("td"), c4 = el("td");
    c2.appendChild(rate); c3.appendChild(share); c4.appendChild(rm);
    [c1, c2, c3, c4].forEach(function (c) { tr.appendChild(c); });
    tr._f = { rate: rate, share: share };
    $(bodyId).appendChild(tr);
    renumber(bodyId, label);
  }

  function renumber(bodyId, label) {
    Array.prototype.forEach.call($(bodyId).children, function (tr, i) { tr.firstChild.textContent = label + " " + (i + 1); });
  }

  function readRows(bodyId) {
    return Array.prototype.map.call($(bodyId).children, function (tr) { return { rate: tr._f.rate.value.trim(), share: tr._f.share.value.trim() }; });
  }

  function platformRow(saved) { addRow("platform-rows", "Type", "Platform pays you per session", saved); }
  function planRow(saved) { addRow("plan-rows", "Plan", "Contracted rate per session", saved); }

  // ---- reading and remembering: only the inputs marked data-input, and the tables ----

  function readInputs() {
    var out = { platformRows: readRows("platform-rows"), planRows: readRows("plan-rows") };
    Array.prototype.forEach.call(document.querySelectorAll("[data-input]"), function (i) {
      out[i.dataset.input] = i.type === "checkbox" ? String(i.checked) : i.value.trim();
    });
    return out;
  }

  function changed() {
    var values = readInputs();
    if ($("remember").checked && store) I.saveInputs(store, values);
    render(I.compute(values));
  }

  function forget() {
    if (store) I.forgetInputs(store);
    $("remember").checked = false;
    $("remembered").hidden = true;
  }

  // ---- the result ----

  function wholeDollars(cents) { return I.dollars(Math.round(cents / 100) * 100); }
  function signed(cents) { return (cents < 0 ? "−" : "") + wholeDollars(cents); }

  function render(r) {
    $("figures").hidden = !!r.missing;
    $("need").hidden = !r.missing;
    if (r.missing) { $("need").textContent = "To see the result, fill in " + r.missing.join("; ") + "."; return; }
    var top = Math.max(r.platform, r.own, 1);
    $("bar-platform").style.width = Math.max(0, r.platform) / top * 100 + "%";
    $("bar-own").style.width = Math.max(0, r.own) / top * 100 + "%";
    $("amt-platform").textContent = signed(r.platform);
    $("amt-own").textContent = signed(r.own);
    var diff = Math.round(r.difference / 100);
    $("difference").textContent = diff === 0 ? "About the same each month, once your contracts are effective."
      : "On your own: " + wholeDollars(r.difference) + (diff > 0 ? " more" : " less") + " a month than on the platform, once your contracts are effective.";
    $("break-even").textContent = r.breakEven == null ? "With these numbers, the switch doesn't break even."
      : "With these numbers, the switch breaks even by month " + r.breakEven + ", counting from now and including the wait.";
    var list = $("assumptions");
    while (list.firstChild) list.removeChild(list.firstChild);
    r.assumptions.forEach(function (a) { list.appendChild(el("li", a)); });
  }

  // ---- start ----

  var saved = store ? I.loadInputs(store) : null;
  (saved && saved.platformRows && saved.platformRows.length ? saved.platformRows : [null]).forEach(platformRow);
  (saved && saved.planRows && saved.planRows.length ? saved.planRows : [null]).forEach(planRow);
  if (saved) {
    Array.prototype.forEach.call(document.querySelectorAll("[data-input]"), function (i) {
      var v = saved[i.dataset.input];
      if (v == null) return;
      if (i.type === "checkbox") i.checked = v === "true"; else i.value = v;
    });
    $("remember").checked = true;
    $("remembered").hidden = false;
  }
  Array.prototype.forEach.call(document.querySelectorAll("[data-input]"), function (i) {
    i.addEventListener(i.tagName === "SELECT" || i.type === "checkbox" ? "change" : "input", changed);
  });
  $("add-platform").addEventListener("click", function () { platformRow(); changed(); });
  $("add-plan").addEventListener("click", function () { planRow(); changed(); });
  $("remember").addEventListener("change", function () {
    if ($("remember").checked) { changed(); $("remembered").hidden = false; } else forget();
  });
  $("forget").addEventListener("click", forget);
  changed();
})();

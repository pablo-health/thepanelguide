// Shared by the tools' tests: a stand-in for localStorage, and the copy-list reader.
"use strict";

function fakeStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// "a, b, c and d" -> items, where an item may itself hold " and " (all but the last).
function phrases(list) {
  const items = list.split(", "), last = items.pop(), cut = last.lastIndexOf(" and ");
  return [...items, last.slice(0, cut), last.slice(cut + 5)];
}

module.exports = { fakeStorage, phrases };

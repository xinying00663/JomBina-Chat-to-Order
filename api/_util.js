// Helpers for the /api/parse function.

function extractJson(text) {
  if (typeof text !== 'string') return null;
  var s = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch (e) { /* fall through */ }
  var a = s.indexOf('{');
  var b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { /* fall through */ }
  }
  return null;
}

function clean(s, n) {
  return String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').slice(0, n);
}

function buildPriceListText(list) {
  var rows = (Array.isArray(list) ? list : []).slice(0, 100).filter(function (f) { return f && f.name; });
  if (!rows.length) return '(no price list provided)';
  return rows.map(function (f) {
    var aliases = (Array.isArray(f.aliases) ? f.aliases : []).slice(0, 20).map(function (a) { return clean(a, 40); }).filter(Boolean);
    var sold = Object.keys(f.prices || {}).filter(function (u) { return Number(f.prices[u]) > 0; });
    return '- ' + clean(f.name, 60) +
      ' | aliases: ' + (aliases.join(', ') || '-') +
      ' | default unit: ' + clean(f.unit || 'kg', 12) +
      (sold.length ? ' | sold by: ' + sold.join(', ') : '') +
      (f.available === false ? ' | SOLD OUT' : '');
  }).join('\n');
}

function buildSystemPrompt(template, list) {
  return template.replace('{{PRICE_LIST}}', function () { return buildPriceListText(list); });
}

function normKey(s, n) { return clean(s, n).trim().toLowerCase().replace(/\s+/g, ' '); }

// Builds a short "customer habits" block for the AI so repeated customers get
// their usual units remembered (e.g. "Ali always means carton for apple").
// habits: { "norm customer name": { "norm fruit name": { units: {carton: n, pcs: n, ...}, last_unit: "carton" } } }
function buildHabitsText(habits, customerName, fruitNames) {
  var cust = normKey(customerName, 40);
  if (!cust) return '';
  var h = habits && habits[cust];
  if (!h) return '';
  var lines = [];
  Object.keys(h).forEach(function (fn) {
    if (fruitNames && fruitNames.indexOf(fn) < 0) return;
    var e = h[fn];
    if (!e || !e.last_unit) return;
    var counts = e.units || {};
    var parts = Object.keys(counts).filter(function (u) { return counts[u] > 0; })
      .sort(function (a, b) { return counts[b] - counts[a]; })
      .map(function (u) { return u + ' x' + counts[u]; });
    lines.push('- ' + fn + ': usually ' + e.last_unit + (parts.length ? ' (history: ' + parts.join(', ') + ')' : ''));
  });
  return lines.length ? lines.join('\n') : '';
}

// Records what unit a customer actually used for a fruit, into the habits store.
function recordHabit(habits, customerName, fruitName, unit) {
  if (!habits || typeof habits !== 'object') habits = {};
  var cust = normKey(customerName, 40);
  var fruit = normKey(fruitName, 40);
  if (!cust || !fruit || !unit || unit === 'unclear') return habits;
  if (!habits[cust]) habits[cust] = {};
  if (!habits[cust][fruit]) habits[cust][fruit] = { units: {}, last_unit: null };
  var e = habits[cust][fruit];
  e.units = e.units || {};
  e.units[unit] = (e.units[unit] || 0) + 1;
  e.last_unit = unit;
  return habits;
}

module.exports = {
  extractJson: extractJson,
  buildPriceListText: buildPriceListText,
  buildSystemPrompt: buildSystemPrompt,
  buildHabitsText: buildHabitsText,
  recordHabit: recordHabit
};

// Order-state helpers: the deterministic merge + missing-info tracker.
// This is the single source of truth: index.html inlines the same functions,
// and test/run.js requires this file, so browser and tests stay in sync.
'use strict';

function emptyOrderState(name) {
  return { customer_name: name || null, phone: null, fruits: [], delivery_locations: [],
    fulfilment: null, pickup_day: null, pickup_time: null, missing_information: [], asked: {} };
}
function normFruitKey(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' '); }

// Deterministic merge of one AI "parsed" round into the session state.
function mergeOrderState(st, parsed, priceList) {
  st.fruits = Array.isArray(st.fruits) ? st.fruits : [];
  (parsed.items || []).forEach(function (it) {
    if (!it || !it.fruit) return;
    var key = normFruitKey(it.fruit);
    var same = st.fruits.filter(function (f) { return normFruitKey(f.name) === key; });
    var prev = same.length ? same[same.length - 1] : null;
    // Variety answer: customer had generic "apple RM10" and now says "green apple".
    // If no generic item exists, try to find one this new name SPECIFIES (a generic
    // name that the new name starts with, e.g. "apple" -> "green apple") and rename it.
    if (!prev) {
      var generic = st.fruits.filter(function (f) {
        var g = normFruitKey(f.name);
        if (g.indexOf(' ') >= 0) return false; // already a variety name
        // the new name must contain the generic word as a whole word: "apple" in "green apple"
        var re = new RegExp('(^|\\s)' + g.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|\\s)');
        return re.test(key) && key !== g;
      });
      if (generic.length) { prev = generic[generic.length - 1]; prev.name = it.fruit; }
    }
    var hasInfo = it.qty != null || it.amount_rm != null || (it.unit && it.unit !== 'unclear');
    if (prev && !hasInfo) {
      // AI re-listed an existing item with no new info -> keep the stored details
      return;
    }
    if (prev) {
      // update in place: corrections overwrite, nulls keep previous values
      if (it.qty != null) prev.quantity = it.qty;
      if (it.amount_rm != null) prev.amount_rm = it.amount_rm;
      if (it.unit && it.unit !== 'unclear') prev.unit = it.unit;
      if (it.ordered_by === 'money' && it.amount_rm != null) prev.ordered_by = 'money';
    } else {
      st.fruits.push({ name: it.fruit, on_list: it.on_list !== false, ordered_by: it.ordered_by === 'money' ? 'money' : 'quantity',
        quantity: it.qty != null ? it.qty : null, unit: (it.unit && it.unit !== 'unclear') ? it.unit : null,
        amount_rm: it.amount_rm != null ? it.amount_rm : null, raw_text: it.raw_text || '' });
    }
  });
  if (parsed.customer_label) st.customer_name = parsed.customer_label;
  if (parsed.phone) st.phone = parsed.phone;
  if (parsed.delivery_address) st.delivery_locations = [parsed.delivery_address];
  if (parsed.fulfilment && parsed.fulfilment !== 'unclear') st.fulfilment = parsed.fulfilment;
  var pw = parsed.pickup_when || {};
  if (pw.type && pw.type !== 'none') st.pickup_day = { type: pw.type, value: pw.value, next_week: !!pw.next_week, time: pw.time || null, time_vague: pw.time_vague || null };
  if (pw.time) st.pickup_time = pw.time;
  return st;
}

// Missing-information tracker: what do we still genuinely need?
function missingInfo(st) {
  var miss = [];
  if (!(st.fruits || []).length) miss.push('fruits');
  (st.fruits || []).forEach(function (f) {
    if (f.ordered_by === 'money' && f.amount_rm == null) miss.push('amount for ' + f.name);
    if (f.ordered_by !== 'money' && f.quantity == null) miss.push('quantity for ' + f.name);
    if (f.ordered_by !== 'money' && (!f.unit || f.unit === 'unclear')) miss.push('unit for ' + f.name);
  });
  if (!st.fulfilment) miss.push('pickup_or_delivery');
  if (st.fulfilment === 'we_book_lalamove' && !(st.delivery_locations || []).length) miss.push('delivery_address');
  if (!st.pickup_day && !st.pickup_time) miss.push('day_time');
  return miss;
}

// Question filter: true if the question is about info that is ALREADY in the state.
// Stops the AI re-asking anything the customer already answered, even when it words
// the question differently ("What type of apples?" when red/green are already known).
function alreadyAnswered(question, st) {
  var q = String(question || '').toLowerCase();
  if (!q) return true;
  // find state fruits whose SPECIFIC variety is already set (name has 2+ words, e.g. "red apple")
  var settled = (st.fruits || []).filter(function (f) {
    var varietyKnown = normFruitKey(f.name).indexOf(' ') >= 0; // "red apple" vs generic "apple"
    var complete = f.ordered_by === 'money' ? f.amount_rm != null
      : f.quantity != null && f.unit && f.unit !== 'unclear';
    return varietyKnown && complete;
  });
  for (var i = 0; i < settled.length; i++) {
    var words = normFruitKey(settled[i].name).split(' ');
    var nameHit = words.some(function (w) { return w.length > 3 && q.indexOf(w) >= 0; });
    if (nameHit && (q.indexOf('type') >= 0 || q.indexOf('variety') >= 0 || q.indexOf('which') >= 0 ||
        q.indexOf('how many') >= 0 || q.indexOf('how much') >= 0 || q.indexOf('unit') >= 0 ||
        q.indexOf('kg') >= 0 || q.indexOf('pcs') >= 0 || q.indexOf('quantity') >= 0)) return true;
  }
  // day/time questions when we already have a day or time
  if (!missingInfo(st).some(function (m) { return m === 'day_time'; }) &&
      (q.indexOf('day') >= 0 || q.indexOf('time') >= 0 || q.indexOf('when') >= 0 ||
       q.indexOf('what day') >= 0 || q.indexOf('hari') >= 0 || q.indexOf('pukul') >= 0)) return true;
  // money orders: never ask unit/quantity — the RM amount is enough
  var moneyFruits = (st.fruits || []).filter(function (f) { return f.ordered_by === 'money' && f.amount_rm != null; });
  for (var j = 0; j < moneyFruits.length; j++) {
    var mw = normFruitKey(moneyFruits[j].name).split(' ');
    if (mw.some(function (w) { return w.length > 3 && q.indexOf(w) >= 0; }) &&
        (q.indexOf('unit') >= 0 || q.indexOf('kg') >= 0 || q.indexOf('pcs') >= 0 ||
         q.indexOf('how many') >= 0 || q.indexOf('quantity') >= 0)) return true;
  }
  return false;
}

if (typeof module === 'object' && module.exports) {
  module.exports = { emptyOrderState: emptyOrderState, mergeOrderState: mergeOrderState, missingInfo: missingInfo, normFruitKey: normFruitKey, alreadyAnswered: alreadyAnswered };
} else {
  window.OrderState = { emptyOrderState: emptyOrderState, mergeOrderState: mergeOrderState, missingInfo: missingInfo, normFruitKey: normFruitKey, alreadyAnswered: alreadyAnswered };
}

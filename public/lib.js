/* Kira Buah: logic that must NOT be left to the AI (dates, money, totals, replies).
   Works in the browser (window.KB) and in Node (module.exports) so it can be tested. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TZ = 'Asia/Kuala_Lumpur';
  var UNITS = ['kg', 'pcs', 'carton', 'small_box'];
  var FULFIL = ['self_pickup', 'we_book_lalamove', 'customer_books_lalamove', 'unclear'];
  var DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var VAGUE = {
    'pagi': '09:00', 'morning': '09:00', '早上': '09:00', '早': '09:00',
    'tengah hari': '12:00', 'noon': '12:00', '中午': '12:00',
    'petang': '16:00', 'afternoon': '16:00', '下午': '16:00',
    'malam': '19:00', 'evening': '19:00', 'night': '19:00', '晚上': '19:00'
  };

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
  function round2(n) { return Math.round(n * 100) / 100; }
  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' '); }

  /* ---------- dates (all plain YYYY-MM-DD strings, Malaysia time) ---------- */
  function todayKL(now) {
    var d = now || new Date();
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  }
  function toUTC(s) {
    var p = s.split('-');
    return Date.UTC(+p[0], +p[1] - 1, +p[2]);
  }
  function addDays(s, n) {
    var d = new Date(toUTC(s) + n * 86400000);
    return d.toISOString().slice(0, 10);
  }
  function weekdayOf(s) { return new Date(toUTC(s)).getUTCDay(); }
  function fmtDate(s) {
    if (!s) return '';
    var d = new Date(toUTC(s));
    return DOW[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MON[d.getUTCMonth()];
  }
  function cleanTime(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return (h < 10 ? '0' : '') + h + ':' + m[2];
  }

  function resolvePickup(pw, receivedOn) {
    pw = pw || {};
    var out = { date: receivedOn, time: null, timeAssumed: false, assumed: false, ambiguous: null };
    var time = cleanTime(pw.time);
    if (!time && pw.time_vague) {
      var k = norm(pw.time_vague);
      if (VAGUE[k]) { time = VAGUE[k]; out.timeAssumed = true; }
    }
    out.time = time;
    var type = pw.type;
    if (type === 'relative_day' && num(pw.value) !== null) {
      out.date = addDays(receivedOn, Math.round(num(pw.value)));
    } else if (type === 'weekday' && DAYS.indexOf(norm(pw.value)) >= 0) {
      var w = DAYS.indexOf(norm(pw.value));
      var d = weekdayOf(receivedOn);
      if (pw.next_week) {
        var monday = addDays(receivedOn, -((d + 6) % 7));
        out.date = addDays(monday, 7 + ((w + 6) % 7));
      } else {
        var delta = (w - d + 7) % 7;
        out.date = addDays(receivedOn, delta);
        if (delta === 0) out.ambiguous = [receivedOn, addDays(receivedOn, 7)];
      }
    } else {
      out.assumed = true; // no day given: assume the received day, flag it
    }
    return out;
  }

  /* ---------- price list ---------- */
  function findFruit(list, name) {
    var n = norm(name);
    if (!n) return null;
    var i, f;
    for (i = 0; i < (list || []).length; i++) { f = list[i]; if (norm(f.name) === n) return f; }
    for (i = 0; i < (list || []).length; i++) {
      f = list[i];
      if ((f.aliases || []).some(function (a) { return norm(a) === n; })) return f;
    }
    return null;
  }
  function priceFor(f, unit) {
    if (!f || !f.prices) return null;
    var p = num(f.prices[unit]);
    return p !== null && p > 0 ? p : null;
  }
  function defaultPriceList() {
    // SAMPLE prices only. The seller must update these before real use.
    return [
      { name: 'green apple', aliases: ['epal hijau', 'apple hijau', '青苹果', '青苹'], unit: 'carton', prices: { carton: 60, pcs: 1.5 }, available: true },
      { name: 'orange', aliases: ['oren', 'oren sunkist', '橙子', '橙'], unit: 'carton', prices: { carton: 70, kg: 6 }, available: true },
      { name: 'green seedless grapes', aliases: ['anggur hijau', 'anggur', '青提', '绿提子', '无籽葡萄'], unit: 'carton', prices: { carton: 90, kg: 14 }, available: true },
      { name: 'lemon', aliases: ['limau', 'limau kuning', '柠檬'], unit: 'kg', prices: { kg: 12 }, available: true },
      { name: 'blueberry', aliases: ['blueberi', '蓝莓'], unit: 'small_box', prices: { small_box: 8 }, available: true },
      { name: 'passion fruit', aliases: ['markisa', '百香果'], unit: 'kg', prices: { kg: 15 }, available: true },
      { name: 'seedless green lime', aliases: ['limau nipis tanpa biji', '绿色无籽青柠檬', '青柠檬', '青柠'], unit: 'kg', prices: { kg: 10 }, available: true }
    ];
  }

  /* ---------- items ---------- */
  function buildItem(raw) {
    raw = raw || {};
    var q = num(raw.qty), a = num(raw.amount_rm);
    return {
      fruit: String(raw.fruit == null ? '' : raw.fruit),
      ordered_by: raw.ordered_by === 'money' ? 'money' : 'quantity',
      qty: q,
      unit: UNITS.indexOf(raw.unit) >= 0 ? raw.unit : 'unclear',
      amount_rm: a,
      raw_text: raw.raw_text || '',
      bothGiven: q !== null && a !== null,
      total: null,
      matched: false,
      warnings: []
    };
  }

  function recomputeItem(it, list) {
    var f = findFruit(list, it.fruit);
    var w = [];
    it.matched = !!f;
    if (f) it.fruit = f.name;
    it.total = null;
    if (!f) w.push({ key: 'notOnList', fruit: it.fruit });
    else if (f.available === false) w.push({ key: 'soldOut', fruit: f.name });
    if (it.bothGiven) w.push({ key: 'both', fruit: it.fruit });

    if (it.ordered_by === 'money') {
      var amt = num(it.amount_rm);
      // RM order: total is the amount itself. The kg/pcs quantity is only computed for
      // display when the fruit has a default price; NEVER shown to the customer as a question.
      var p = f ? priceFor(f, f.unit) : null;
      if (amt !== null) it.total = round2(amt);
      if (f && p !== null && amt !== null) {
        it.qty = round2(amt / p);
        it.unit = f.unit;
      } else if (f && p === null) {
        w.push({ key: 'noPrice', fruit: f.name });
        it.qty = null;
      } else {
        it.qty = null;
      }
    } else {
      if (!it.unit || it.unit === 'unclear') {
        it.unit = 'unclear';
        w.push({ key: 'unitUnclear', fruit: it.fruit });
      } else if (f) {
        var pu = priceFor(f, it.unit);
        var q = num(it.qty);
        if (pu === null) w.push({ key: 'noPriceUnit', fruit: f.name, unit: it.unit });
        else if (q !== null) it.total = round2(q * pu);
      }
    }
    it.warnings = w;
    return it;
  }

  function orderTotal(items, fee) {
    var sum = 0, incomplete = false;
    (items || []).forEach(function (it) {
      if (it.total === null || it.total === undefined) incomplete = true;
      else sum += it.total;
    });
    var f = num(fee);
    if (f !== null) sum += f;
    return { total: round2(sum), incomplete: incomplete };
  }

  /* ---------- AI output -> draft ---------- */
  function normalizeParsed(p) {
    p = (p && typeof p === 'object') ? p : {};
    var pw = (p.pickup_when && typeof p.pickup_when === 'object') ? p.pickup_when : {};
    return {
      message_type: p.message_type || 'order',
      language: ['en', 'ms', 'zh', 'mixed'].indexOf(p.language) >= 0 ? p.language : 'mixed',
      customer_label: p.customer_label || null,
      phone: p.phone || null,
      items: Array.isArray(p.items) ? p.items : [],
      price_questions: Array.isArray(p.price_questions) ? p.price_questions.map(String) : [],
      fulfilment: FULFIL.indexOf(p.fulfilment) >= 0 ? p.fulfilment : 'unclear',
      pickup_when: {
        type: pw.type || 'none', value: pw.value === undefined ? null : pw.value,
        next_week: !!pw.next_week, time: pw.time || null, time_vague: pw.time_vague || null
      },
      delivery_address: p.delivery_address || null,
      needs_clarification: Array.isArray(p.needs_clarification) ? p.needs_clarification.map(String) : [],
      transcript_uncertain: !!p.transcript_uncertain
    };
  }

  function emptyParsed() { return normalizeParsed({}); }

  function buildDraft(parsed, list, receivedOn) {
    var p = normalizeParsed(parsed);
    var r = resolvePickup(p.pickup_when, receivedOn);
    return {
      customer: p.customer_label || '',
      phone: '',
      language: p.language,
      messageType: p.message_type,
      fulfilment: p.fulfilment,
      date: r.date,
      dateAssumed: r.assumed,
      ambiguousDates: r.ambiguous,
      time: r.time || '',
      timeAssumed: r.timeAssumed,
      address: p.delivery_address || '',
      fee: null,
      items: p.items.map(function (x) { return recomputeItem(buildItem(x), list); }),
      questions: p.needs_clarification,
      priceQuestions: p.price_questions,
      transcriptUncertain: p.transcript_uncertain,
      receivedOn: receivedOn,
      raw: ''
    };
  }

  /* ---------- text for copy buttons ---------- */
  function formatRM(n) {
    n = Number(n);
    return 'RM' + (Number.isInteger(n) ? String(n) : n.toFixed(2));
  }
  var UNIT_EN = { kg: 'kg', pcs: 'pcs', carton: 'carton', small_box: 'small box', unclear: '?' };

  var REPLY = {
    en: { head: 'Hi! Today\'s prices:', tail: 'Let me know how many you would like.', ask: 'let me check and get back to you',
      unit: { kg: 'kg', pcs: 'pc', carton: 'carton', small_box: 'small box' } },
    ms: { head: 'Hi! Harga hari ini:', tail: 'Beritahu saya berapa banyak yang anda nak ya.', ask: 'saya semak dulu ya',
      unit: { kg: 'kg', pcs: 'biji', carton: 'karton', small_box: 'kotak kecil' } },
    zh: { head: '你好！今天的价格：', tail: '请告诉我需要多少。', ask: '我确认一下再回复您',
      unit: { kg: '公斤', pcs: '粒', carton: '箱', small_box: '小盒' } }
  };
  function fruitLabel(f, lang) {
    if (lang === 'zh') {
      var cjk = (f.aliases || []).filter(function (a) { return /[一-鿿]/.test(a); })[0];
      if (cjk) return cjk;
    }
    return f.name;
  }
  function replyFor(names, list, lang) {
    if (!names || !names.length) return '';
    var L = REPLY[lang] || REPLY.en;
    var lines = names.map(function (n) {
      var f = findFruit(list, n);
      if (!f) return '- ' + n + ': ' + L.ask;
      var label = fruitLabel(f, lang);
      if (f.available === false) return '- ' + label + ': ' + L.ask;
      var parts = UNITS.filter(function (u) { return priceFor(f, u) !== null; })
        .map(function (u) { return formatRM(priceFor(f, u)) + ' / ' + L.unit[u]; });
      return '- ' + label + ': ' + (parts.length ? parts.join(', ') : L.ask);
    });
    return L.head + '\n' + lines.join('\n') + '\n' + L.tail;
  }

  function fmtQty(it) {
    var q = (it.qty === null || it.qty === undefined) ? '?' : it.qty;
    return q + ' ' + (UNIT_EN[it.unit] || '?');
  }
  function lalamoveText(o) {
    var lines = ['Lalamove booking'];
    lines.push('Date/time: ' + fmtDate(o.date) + (o.time ? ', ' + o.time : ''));
    if (o.customer) lines.push('Customer: ' + o.customer);
    if (o.phone) lines.push('Phone: ' + o.phone);
    if (o.address) lines.push('Address: ' + o.address);
    lines.push('Items:');
    (o.items || []).forEach(function (it) { lines.push('- ' + it.fruit + ': ' + fmtQty(it)); });
    return lines.join('\n');
  }

  function summarize(orders, date) {
    var day = (orders || []).filter(function (o) { return o.date === date && o.status !== 'cancelled'; });
    var map = {}, unresolved = 0, sales = 0, incomplete = false;
    day.forEach(function (o) {
      sales += num(o.total) || 0;
      if (o.incomplete) incomplete = true;
      (o.items || []).forEach(function (it) {
        if (it.qty === null || it.qty === undefined) { unresolved++; return; }
        var key = it.fruit + '|' + it.unit;
        if (!map[key]) map[key] = { fruit: it.fruit, unit: it.unit, qty: 0 };
        map[key].qty = round2(map[key].qty + it.qty);
      });
    });
    var lines = Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return a.fruit < b.fruit ? -1 : a.fruit > b.fruit ? 1 : 0; });
    return { orders: day.length, lines: lines, sales: round2(sales), unresolved: unresolved, incomplete: incomplete };
  }

  /* ---------- customer unit habits (learned memory) ---------- */
  function normKey(s, n) { return norm(String(s == null ? '' : s)).slice(0, n); }
  function recordHabit(habits, customerName, fruitName, unit) {
    if (!habits || typeof habits !== 'object') habits = {};
    var cust = normKey(customerName, 40), fruit = normKey(fruitName, 40);
    if (!cust || !fruit || !unit || unit === 'unclear') return habits;
    if (!habits[cust]) habits[cust] = {};
    if (!habits[cust][fruit]) habits[cust][fruit] = { units: {}, last_unit: null };
    var e = habits[cust][fruit];
    e.units = e.units || {};
    e.units[unit] = (e.units[unit] || 0) + 1;
    e.last_unit = unit;
    return habits;
  }

  return {
    TZ: TZ, UNITS: UNITS, FULFIL: FULFIL,
    todayKL: todayKL, addDays: addDays, weekdayOf: weekdayOf, fmtDate: fmtDate,
    resolvePickup: resolvePickup, findFruit: findFruit, priceFor: priceFor, defaultPriceList: defaultPriceList,
    buildItem: buildItem, recomputeItem: recomputeItem, orderTotal: orderTotal,
    normalizeParsed: normalizeParsed, emptyParsed: emptyParsed, buildDraft: buildDraft,
    formatRM: formatRM, replyFor: replyFor, lalamoveText: lalamoveText, summarize: summarize,
    recordHabit: recordHabit
  };
});

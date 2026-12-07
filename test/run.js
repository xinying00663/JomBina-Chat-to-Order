// Run with:  node test/run.js
var assert = require('assert');
var KB = require('../public/lib.js');
var util = require('../api/_util.js');

var passed = 0;
function test(name, fn) {
  try { var r = fn(); if (r && r.then) return r.then(function () { passed++; console.log('ok   ' + name); }); passed++; console.log('ok   ' + name); }
  catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}

var LIST = KB.defaultPriceList();
var WED = '2026-12-02'; // Wednesday

test('2026-12-02 is a Wednesday', function () { assert.strictEqual(KB.weekdayOf(WED), 3); });
test('todayKL uses Malaysia time (late UTC evening is already tomorrow in KL)', function () {
  assert.strictEqual(KB.todayKL(new Date('2026-12-01T17:30:00Z')), '2026-12-02');
});

test('weekday Jumaat/friday -> Fri 4 Dec', function () {
  var r = KB.resolvePickup({ type: 'weekday', value: 'friday', next_week: false, time: null, time_vague: 'petang' }, WED);
  assert.strictEqual(r.date, '2026-12-04'); assert.strictEqual(r.time, '16:00'); assert.strictEqual(r.timeAssumed, true);
});
test('esok -> Thu 3 Dec, lusa -> Fri 4 Dec', function () {
  assert.strictEqual(KB.resolvePickup({ type: 'relative_day', value: 1 }, WED).date, '2026-12-03');
  assert.strictEqual(KB.resolvePickup({ type: 'relative_day', value: 2 }, WED).date, '2026-12-04');
});
test('next week Monday -> Mon 7 Dec', function () {
  assert.strictEqual(KB.resolvePickup({ type: 'weekday', value: 'monday', next_week: true }, WED).date, '2026-12-07');
});
test('same weekday as today is flagged ambiguous', function () {
  var r = KB.resolvePickup({ type: 'weekday', value: 'wednesday', next_week: false }, WED);
  assert.deepStrictEqual(r.ambiguous, ['2026-12-02', '2026-12-09']);
});
test('no day given -> received day, flagged as assumed', function () {
  var r = KB.resolvePickup({ type: 'none', time: '14:00' }, WED);
  assert.strictEqual(r.date, WED); assert.strictEqual(r.assumed, true); assert.strictEqual(r.time, '14:00');
});
test('bad times are rejected, single digit hour is padded', function () {
  assert.strictEqual(KB.resolvePickup({ type: 'none', time: '25:00' }, WED).time, null);
  assert.strictEqual(KB.resolvePickup({ type: 'none', time: '9:30' }, WED).time, '09:30');
});
test('date maths crosses month and year', function () {
  assert.strictEqual(KB.addDays('2026-12-31', 1), '2027-01-01');
});

test('RM50 orange -> kg using the default unit price', function () {
  var list = [{ name: 'orange', aliases: ['oren'], unit: 'kg', prices: { kg: 5 }, available: true }];
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'orange', ordered_by: 'money', amount_rm: 50 }), list);
  assert.strictEqual(it.qty, 10); assert.strictEqual(it.unit, 'kg'); assert.strictEqual(it.total, 50);
});
test('RM20 at RM6/kg -> 3.33 kg (rounded)', function () {
  var list = [{ name: 'mango', aliases: [], unit: 'kg', prices: { kg: 6 }, available: true }];
  assert.strictEqual(KB.recomputeItem(KB.buildItem({ fruit: 'mango', ordered_by: 'money', amount_rm: 20 }), list).qty, 3.33);
});
test('2 carton green apple -> total from carton price', function () {
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'green apple', qty: 2, unit: 'carton' }), LIST);
  assert.strictEqual(it.total, 120); assert.strictEqual(it.warnings.length, 0);
});
test('50 pcs green apple uses the pcs price, not the carton price', function () {
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'green apple', qty: 50, unit: 'pcs' }), LIST);
  assert.strictEqual(it.total, 75);
});
test('Chinese alias maps to the canonical fruit', function () {
  var it = KB.recomputeItem(KB.buildItem({ fruit: '青苹果', qty: 1, unit: 'carton' }), LIST);
  assert.strictEqual(it.fruit, 'green apple'); assert.strictEqual(it.matched, true); assert.strictEqual(it.total, 60);
});
test('unclear unit (kotak) is flagged, no total guessed', function () {
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'green apple', qty: 2, unit: 'unclear' }), LIST);
  assert.strictEqual(it.total, null); assert.strictEqual(it.warnings[0].key, 'unitUnclear');
});
test('fruit not on the list is flagged and never priced', function () {
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'durian', qty: 2, unit: 'kg' }), LIST);
  assert.strictEqual(it.matched, false); assert.strictEqual(it.total, null); assert.strictEqual(it.warnings[0].key, 'notOnList');
});
test('unit with no price is flagged (blueberry per kg)', function () {
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'blueberry', qty: 1, unit: 'kg' }), LIST);
  assert.strictEqual(it.total, null); assert.strictEqual(it.warnings[0].key, 'noPriceUnit');
});
test('sold out fruit is flagged', function () {
  var l = KB.defaultPriceList(); l[0].available = false;
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'green apple', qty: 1, unit: 'carton' }), l);
  assert.ok(it.warnings.some(function (w) { return w.key === 'soldOut'; }));
});
test('money order for fruit with no price: amount kept, qty unknown, flagged', function () {
  var l = [{ name: 'mango', aliases: [], unit: 'kg', prices: {}, available: true }];
  var it = KB.recomputeItem(KB.buildItem({ fruit: 'mango', ordered_by: 'money', amount_rm: 20 }), l);
  assert.strictEqual(it.qty, null); assert.strictEqual(it.total, 20); assert.ok(it.warnings.some(function (w) { return w.key === 'noPrice'; }));
});
test('recompute is stable (running it twice does not change the result)', function () {
  var it = KB.buildItem({ fruit: 'orange', ordered_by: 'money', amount_rm: 50, qty: 3 });
  KB.recomputeItem(it, LIST); var a = JSON.stringify(it);
  KB.recomputeItem(it, LIST); assert.strictEqual(JSON.stringify(it), a);
});

test('order total adds delivery fee and reports missing prices', function () {
  var items = [{ total: 120 }, { total: 75 }];
  assert.deepStrictEqual(KB.orderTotal(items, 15), { total: 210, incomplete: false });
  assert.deepStrictEqual(KB.orderTotal([{ total: 10 }, { total: null }], null), { total: 10, incomplete: true });
});

test('buildDraft end to end: weekday + RM order + Lalamove', function () {
  var parsed = { message_type: 'order', language: 'ms', items: [
    { fruit: 'orange', ordered_by: 'money', amount_rm: 70 }, { fruit: 'lemon', ordered_by: 'money', amount_rm: 30 }],
    fulfilment: 'we_book_lalamove', pickup_when: { type: 'weekday', value: 'friday', time: '12:00' },
    needs_clarification: ['Address missing'] };
  var d = KB.buildDraft(parsed, LIST, WED);
  assert.strictEqual(d.date, '2026-12-04'); assert.strictEqual(d.time, '12:00');
  assert.strictEqual(d.items[0].qty, 1); assert.strictEqual(d.items[0].unit, 'carton'); // 70 / 70 per carton
  assert.strictEqual(d.items[1].qty, 2.5);
  assert.strictEqual(d.questions[0], 'Address missing');
});
test('buildDraft survives garbage from the AI', function () {
  var d = KB.buildDraft({ items: 'oops', fulfilment: 'teleport', pickup_when: 5 }, LIST, WED);
  assert.strictEqual(d.items.length, 0); assert.strictEqual(d.fulfilment, 'unclear'); assert.strictEqual(d.date, WED);
  assert.doesNotThrow(function () { KB.buildDraft(null, LIST, WED); });
});

test('price reply in 3 languages', function () {
  var ms = KB.replyFor(['green apple'], LIST, 'ms');
  assert.ok(ms.indexOf('RM60 / karton') >= 0 && ms.indexOf('RM1.50 / biji') >= 0);
  var zh = KB.replyFor(['green apple'], LIST, 'zh');
  assert.ok(zh.indexOf('青苹果') >= 0 && zh.indexOf('RM60 / 箱') >= 0);
  assert.ok(KB.replyFor(['green apple'], LIST, 'en').indexOf('RM60 / carton') >= 0);
  assert.ok(KB.replyFor(['durian'], LIST, 'en').indexOf('let me check') >= 0);
  assert.strictEqual(KB.replyFor([], LIST, 'en'), '');
});

test('lalamove text has everything dad needs to paste', function () {
  var txt = KB.lalamoveText({ date: '2026-12-04', time: '12:00', customer: 'PV hotpot', phone: '0123', address: 'Jalan 1',
    items: [{ fruit: 'green apple', qty: 2, unit: 'carton' }, { fruit: 'lemon', qty: null, unit: 'kg' }] });
  ['Fri 4 Dec, 12:00', 'PV hotpot', '0123', 'Jalan 1', 'green apple: 2 carton', 'lemon: ? kg'].forEach(function (s) { assert.ok(txt.indexOf(s) >= 0, s); });
});

test('daily summary totals per fruit and unit', function () {
  var orders = [
    { date: '2026-12-04', status: 'new', total: 100, items: [{ fruit: 'green apple', qty: 2, unit: 'carton' }, { fruit: 'lemon', qty: 2.5, unit: 'kg' }] },
    { date: '2026-12-04', status: 'done', total: 60, items: [{ fruit: 'green apple', qty: 1, unit: 'carton' }, { fruit: 'durian', qty: null, unit: 'kg' }] },
    { date: '2026-12-05', status: 'new', total: 999, items: [{ fruit: 'orange', qty: 9, unit: 'kg' }] }
  ];
  var s = KB.summarize(orders, '2026-12-04');
  assert.strictEqual(s.orders, 2); assert.strictEqual(s.sales, 160); assert.strictEqual(s.unresolved, 1);
  assert.deepStrictEqual(s.lines.map(function (l) { return l.fruit + ':' + l.qty; }), ['green apple:3', 'lemon:2.5']);
});

test('extractJson handles fences, chatter and garbage', function () {
  assert.deepStrictEqual(util.extractJson('{"a":1}'), { a: 1 });
  assert.deepStrictEqual(util.extractJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepStrictEqual(util.extractJson('Sure! Here it is: {"a":{"b":2}} hope that helps'), { a: { b: 2 } });
  assert.strictEqual(util.extractJson('no json here'), null);
  assert.strictEqual(util.extractJson(undefined), null);
});
test('system prompt gets the price list and keeps the rules', function () {
  var p = require('../api/_prompt').SYSTEM_PROMPT;
  var s = util.buildSystemPrompt(p, LIST);
  assert.ok(s.indexOf('{{PRICE_LIST}}') < 0); assert.ok(s.indexOf('- green apple | aliases: epal hijau') >= 0);
  assert.ok(s.indexOf('NEVER do arithmetic') >= 0);
  assert.ok(util.buildSystemPrompt(p, 'junk').indexOf('no price list provided') >= 0);
});

/* ---- /api/parse handler with a fake model (no network, no real key) ---- */
function fakeRes() { return { statusCode: 200, body: null, status: function (c) { this.statusCode = c; return this; }, json: function (b) { this.body = b; return this; } }; }
var realFetch = global.fetch;
function withEnv(env, fn) {
  var keys = ['ACCESS_CODE', 'AI_API_URL', 'AI_API_KEY', 'AI_MODEL', 'ANTHROPIC_API_KEY'];
  var saved = {}; keys.forEach(function (k) { saved[k] = process.env[k]; delete process.env[k]; });
  Object.keys(env).forEach(function (k) { process.env[k] = env[k]; });
  return Promise.resolve(fn()).then(function () { restore(); }, function (e) { restore(); throw e; });
  function restore() { keys.forEach(function (k) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }); global.fetch = realFetch; }
}
var handler = require('../api/parse.js');
var req = function (body, headers) { return { method: 'POST', headers: headers || {}, body: body }; };

var chain = Promise.resolve();
function later(name, fn) { chain = chain.then(function () { return test(name, fn); }); }

var dataHandler = require('../api/data.js');
var dataEnvKeys = ['ACCESS_CODE', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
function withDataEnv(env, fn) {
  var saved = {};
  dataEnvKeys.forEach(function (k) { saved[k] = process.env[k]; delete process.env[k]; });
  Object.keys(env).forEach(function (k) { process.env[k] = env[k]; });
  return Promise.resolve(fn()).then(function () { restore(); }, function (e) { restore(); throw e; });
  function restore() {
    dataEnvKeys.forEach(function (k) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    });
    global.fetch = realFetch;
  }
}
function dataReq(method, body, code) {
  return { method: method, headers: { 'x-access-code': code || '' }, body: body };
}
function fakeFetchResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: function () { return Promise.resolve(body); }
  };
}

later('data api: requires database config and valid access code', function () {
  return withDataEnv({}, function () {
    var r1 = fakeRes(), r2 = fakeRes();
    return dataHandler(dataReq('GET'), r1).then(function () {
      assert.strictEqual(r1.statusCode, 503);
      process.env.ACCESS_CODE = 'secret';
      process.env.SUPABASE_URL = 'https://db.example.test';
      process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
      return dataHandler(dataReq('GET', null, 'wrong'), r2);
    }).then(function () {
      assert.strictEqual(r2.statusCode, 401);
    });
  });
});
later('data api: reads state and keeps Supabase service key server-side', function () {
  return withDataEnv({
    ACCESS_CODE: 'secret',
    SUPABASE_URL: 'https://db.example.test/',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key'
  }, function () {
    var seen, r = fakeRes();
    global.fetch = function (url, options) {
      seen = { url: url, options: options };
      return Promise.resolve(fakeFetchResponse(200, [{ data: { orders: [] } }]));
    };
    return dataHandler(dataReq('GET', null, 'secret'), r).then(function () {
      assert.strictEqual(r.statusCode, 200);
      assert.deepStrictEqual(r.body.data, { orders: [] });
      assert.strictEqual(seen.url, 'https://db.example.test/rest/v1/kb_app_state?id=eq.main&select=data');
      assert.strictEqual(seen.options.headers.apikey, 'service-key');
      assert.strictEqual(seen.options.headers.authorization, 'Bearer service-key');
    });
  });
});
later('data api: imports only into an empty row and updates existing state', function () {
  return withDataEnv({
    ACCESS_CODE: 'secret',
    SUPABASE_URL: 'https://db.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key'
  }, function () {
    var calls = [], r = fakeRes(), imported = { orders: [{ id: 'legacy' }] };
    global.fetch = function (url, options) {
      calls.push({ url: url, options: options });
      if (calls.length === 1) return Promise.resolve(fakeFetchResponse(200, []));
      if (calls.length === 2) return Promise.resolve(fakeFetchResponse(201, null));
      return Promise.resolve(fakeFetchResponse(204, null));
    };
    return dataHandler(dataReq('POST', { data: imported }, 'secret'), r).then(function () {
      assert.strictEqual(r.statusCode, 200);
      assert.strictEqual(r.body.created, true);
      assert.deepStrictEqual(JSON.parse(calls[1].options.body), { id: 'main', data: imported });
      var update = fakeRes();
      return dataHandler(dataReq('PUT', { data: { orders: [] } }, 'secret'), update).then(function () {
        assert.strictEqual(update.statusCode, 200);
        assert.strictEqual(calls[2].options.method, 'PATCH');
        var updateBody = JSON.parse(calls[2].options.body);
        assert.deepStrictEqual(updateBody.data, { orders: [] });
        assert.ok(!isNaN(Date.parse(updateBody.updated_at)));
      });
    });
  });
});
later('data api: first-time import never overwrites an existing database row', function () {
  return withDataEnv({
    ACCESS_CODE: 'secret',
    SUPABASE_URL: 'https://db.example.test',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key'
  }, function () {
    var calls = 0, existing = { orders: [{ id: 'cloud' }] }, r = fakeRes();
    global.fetch = function () {
      calls++;
      return Promise.resolve(fakeFetchResponse(200, [{ data: existing }]));
    };
    return dataHandler(dataReq('POST', { data: { orders: [{ id: 'local' }] } }, 'secret'), r).then(function () {
      assert.strictEqual(r.statusCode, 200);
      assert.strictEqual(calls, 1);
      assert.strictEqual(r.body.created, false);
      assert.deepStrictEqual(r.body.data, existing);
    });
  });
});

later('api: 503 when no AI is configured', function () {
  return withEnv({}, function () { var r = fakeRes(); return handler(req({ message: 'hi' }), r).then(function () { assert.strictEqual(r.statusCode, 503); }); });
});
later('api: 401 on wrong access code, 405 on GET, 400 on empty message', function () {
  return withEnv({ ACCESS_CODE: 'abc', ANTHROPIC_API_KEY: 'k' }, function () {
    var r1 = fakeRes(), r2 = fakeRes(), r3 = fakeRes();
    return handler(req({ message: 'x' }, { 'x-access-code': 'nope' }), r1)
      .then(function () { return handler({ method: 'GET', headers: {} }, r2); })
      .then(function () { return handler(req({ message: '  ' }, { 'x-access-code': 'abc' }), r3); })
      .then(function () { assert.strictEqual(r1.statusCode, 401); assert.strictEqual(r2.statusCode, 405); assert.strictEqual(r3.statusCode, 400); });
  });
});
later('api: Anthropic path returns parsed JSON and sends the price list in the system prompt', function () {
  var seen;
  return withEnv({ ANTHROPIC_API_KEY: 'k' }, function () {
    global.fetch = function (url, opt) { seen = { url: url, body: JSON.parse(opt.body), headers: opt.headers };
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ content: [{ type: 'text', text: '```json\n{"message_type":"order","items":[]}\n```' }] }); } }); };
    var r = fakeRes();
    return handler(req({ message: 'green apple 30pcs', priceList: LIST }), r).then(function () {
      assert.strictEqual(r.statusCode, 200); assert.strictEqual(r.body.parsed.message_type, 'order');
      assert.ok(seen.url.indexOf('anthropic.com') >= 0); assert.strictEqual(seen.headers['x-api-key'], 'k');
      assert.ok(seen.body.system.indexOf('green seedless grapes') >= 0); assert.strictEqual(seen.body.messages[0].content, 'green apple 30pcs');
    });
  });
});
later('api: OpenAI-compatible path works', function () {
  return withEnv({ AI_API_URL: 'https://example.test/v1/chat/completions', AI_API_KEY: 'k', AI_MODEL: 'm' }, function () {
    var seen;
    global.fetch = function (url, opt) { seen = JSON.parse(opt.body);
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ choices: [{ message: { content: '{"items":[]}' } }] }); } }); };
    var r = fakeRes();
    return handler(req({ message: 'x', priceList: [] }), r).then(function () {
      assert.strictEqual(r.statusCode, 200); assert.strictEqual(seen.model, 'm'); assert.strictEqual(seen.messages[0].role, 'system');
    });
  });
});
later('api: retries once on bad JSON, then gives up with 502', function () {
  return withEnv({ ANTHROPIC_API_KEY: 'k' }, function () {
    var calls = 0;
    global.fetch = function () { calls++; return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ content: [{ type: 'text', text: 'sorry, no' }] }); } }); };
    var r = fakeRes();
    return handler(req({ message: 'x' }), r).then(function () { assert.strictEqual(calls, 2); assert.strictEqual(r.statusCode, 502); });
  });
});

/* ---- /api/transcribe handler (fake Whisper endpoint, no network) ---- */
var transcribeHandler = require('../api/transcribe.js');
var sttEnvKeys = ['ACCESS_CODE', 'WHISPER_API_URL', 'WHISPER_API_KEY', 'WHISPER_MODEL', 'AI_API_KEY'];
function withSTTEnv(env, fn) {
  var saved = {}; sttEnvKeys.forEach(function (k) { saved[k] = process.env[k]; delete process.env[k]; });
  Object.keys(env).forEach(function (k) { process.env[k] = env[k]; });
  return Promise.resolve(fn()).then(function () { restore(); }, function (e) { restore(); throw e; });
  function restore() { sttEnvKeys.forEach(function (k) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }); global.fetch = realFetch; }
}
function multipartReq(parts, headers) {
  var boundary = 'testbnd';
  var chunks = parts.map(function (p) {
    return Buffer.concat([Buffer.from('--' + boundary + '\r\n' + p.head + '\r\n\r\n'), Buffer.from(p.data), Buffer.from('\r\n')]);
  }).concat([Buffer.from('--' + boundary + '--\r\n')]);
  var body = Buffer.concat(chunks);
  return {
    method: 'POST',
    headers: Object.assign({ 'content-type': 'multipart/form-data; boundary=' + boundary }, headers || {}),
    [Symbol.asyncIterator]: function () { var i = 0; return { next: function () { return i < chunks.length ? { value: chunks[i++], done: false } : { done: true }; } }; }
  };
}

later('stt: 503 when no Whisper URL is configured', function () {
  return withSTTEnv({}, function () { var r = fakeRes(); return transcribeHandler({ method: 'POST', headers: {} }, r).then(function () { assert.strictEqual(r.statusCode, 503); }); });
});
later('stt: 401 on wrong access code, 405 on GET', function () {
  return withSTTEnv({ ACCESS_CODE: 'abc', WHISPER_API_URL: 'https://example.test/v1/audio/transcriptions' }, function () {
    var r1 = fakeRes(), r2 = fakeRes();
    return transcribeHandler({ method: 'POST', headers: {} }, r1)
      .then(function () { return transcribeHandler({ method: 'GET', headers: { 'content-type': 'multipart/form-data; boundary=x' } }, r2); })
      .then(function () { assert.strictEqual(r1.statusCode, 401); assert.strictEqual(r2.statusCode, 405); });
  });
});
later('stt: multipart audio goes to Whisper with model and language', function () {
  return withSTTEnv({ WHISPER_API_URL: 'https://example.test/v1/audio/transcriptions', WHISPER_API_KEY: 'sk' }, function () {
    var seen;
    global.fetch = function (url, opt) { seen = { url: url, headers: opt.headers, form: opt.body };
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ text: ' apple 30 pcs ' }); } }); };
    var r = fakeRes();
    return transcribeHandler(multipartReq([
      { head: 'Content-Disposition: form-data; name="audio"; filename="voice.webm"\r\nContent-Type: audio/webm', data: Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]) },
      { head: 'Content-Disposition: form-data; name="language"', data: 'en' }
    ], { 'x-access-code': '' }), r).then(function () {
      assert.strictEqual(r.statusCode, 200); assert.strictEqual(r.body.text, 'apple 30 pcs');
      assert.ok(seen.url.indexOf('/v1/audio/transcriptions') >= 0); assert.strictEqual(seen.headers.authorization, 'Bearer sk');
      assert.ok(seen.form instanceof FormData);
      assert.strictEqual(seen.form.get('model'), 'whisper-1'); assert.strictEqual(seen.form.get('language'), 'en');
    });
  });
});
later('stt: 400 on missing audio part', function () {
  return withSTTEnv({ WHISPER_API_URL: 'https://example.test/v1/audio/transcriptions' }, function () {
    var r = fakeRes();
    return transcribeHandler(multipartReq([
      { head: 'Content-Disposition: form-data; name="language"', data: 'en' }
    ]), r).then(function () { assert.strictEqual(r.statusCode, 400); });
  });
});

/* ---- customer habits (unit memory) ---- */
later('habits: recordHabit stores counts and last unit', function () {
  var h = util.recordHabit({}, 'Ali  Store ', 'green apple', 'carton');
  util.recordHabit(h, 'ali store', 'green apple', 'carton');
  util.recordHabit(h, 'ali store', 'green apple', 'pcs');
  util.recordHabit(h, 'ali store', 'banana', 'kg');
  util.recordHabit(h, '', 'banana', 'kg'); // no customer -> ignored
  util.recordHabit(h, 'ali store', 'banana', 'unclear'); // unclear -> ignored
  assert.strictEqual(h['ali store']['green apple'].units.carton, 2);
  assert.strictEqual(h['ali store']['green apple'].units.pcs, 1);
  assert.strictEqual(h['ali store']['green apple'].last_unit, 'pcs');
  assert.strictEqual(h['ali store'].banana.last_unit, 'kg');
  assert.ok(!h['']);
});
later('habits: buildHabitsText renders known fruits only', function () {
  var h = util.recordHabit({}, 'ali', 'green apple', 'carton');
  util.recordHabit(h, 'ali', 'mystery fruit', 'pcs');
  var t1 = util.buildHabitsText(h, 'Ali', ['green apple', 'banana']);
  assert.ok(t1.indexOf('green apple: usually carton') >= 0);
  assert.ok(t1.indexOf('mystery') < 0);
  assert.strictEqual(util.buildHabitsText(h, 'someone else', ['green apple']), '');
  assert.strictEqual(util.buildHabitsText(h, '', ['green apple']), '');
});
later('habits: parse request includes habits block in system prompt', function () {
  return withEnv({ ANTHROPIC_API_KEY: 'k' }, function () {
    var seen;
    global.fetch = function (url, opt) { seen = JSON.parse(opt.body);
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ content: [{ type: 'text', text: '{"items":[]}' }] }); } }); };
    var r = fakeRes();
    var habits = util.recordHabit({}, 'ali', 'green apple', 'carton');
    return handler(req({ message: '2 green apple esok', priceList: LIST, customer: 'Ali', habits: habits }), r).then(function () {
      assert.strictEqual(r.statusCode, 200);
      assert.ok(seen.system.indexOf("## This customer's past habits") >= 0);
      assert.ok(seen.system.indexOf('green apple: usually carton') >= 0);
    });
  });
});
later('habits: no habits block when customer unknown', function () {
  return withEnv({ ANTHROPIC_API_KEY: 'k' }, function () {
    var seen;
    global.fetch = function (url, opt) { seen = JSON.parse(opt.body);
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ content: [{ type: 'text', text: '{"items":[]}' }] }); } }); };
    var r = fakeRes();
    return handler(req({ message: 'x', priceList: LIST, customer: '', habits: {} }), r).then(function () {
      assert.ok(seen.system.indexOf('past habits') < 0);
    });
  });
});

later('habits: KB.recordHabit works in browser lib too', function () {
  var h = KB.recordHabit({}, 'Ali', 'green apple', 'carton');
  KB.recordHabit(h, 'ALI', 'Green Apple ', 'pcs');
  assert.strictEqual(h['ali']['green apple'].units.carton, 1);
  assert.strictEqual(h['ali']['green apple'].last_unit, 'pcs');
});
later('memory: history turns are passed to the model as user/assistant messages', function () {
  return withEnv({ ANTHROPIC_API_KEY: 'k' }, function () {
    var seen;
    global.fetch = function (url, opt) { seen = JSON.parse(opt.body);
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ content: [{ type: 'text', text: '{"items":[]}' }] }); } }); };
    var r = fakeRes();
    var history = [
      { role: 'customer', text: 'rm10 apple, rm20 oren' },
      { role: 'ai', text: 'apple: RM10, orange: RM20' },
      { role: 'ai', text: 'Which apple? (green, red, or another type)' },
      { role: 'customer', text: 'green apple' }
    ];
    return handler(req({ message: 'ringgit', priceList: LIST, customer: 'Ali', habits: {}, history: history }), r).then(function () {
      assert.strictEqual(r.statusCode, 200);
      var msgs = seen.messages;
      assert.strictEqual(msgs.length, 5); // 4 history + 1 live
      assert.strictEqual(msgs[0].role, 'user'); assert.strictEqual(msgs[0].content, 'rm10 apple, rm20 oren');
      assert.strictEqual(msgs[1].role, 'assistant');
      assert.strictEqual(msgs[3].content, 'green apple');
      assert.strictEqual(msgs[4].content, 'ringgit');
      assert.ok(seen.system.indexOf('## Conversation memory') >= 0);
    });
  });
});
later('memory: history is trimmed to the last 12 turns', function () {
  return withEnv({ ANTHROPIC_API_KEY: 'k' }, function () {
    var seen;
    global.fetch = function (url, opt) { seen = JSON.parse(opt.body);
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ content: [{ type: 'text', text: '{"items":[]}' }] }); } }); };
    var r = fakeRes();
    var history = [];
    for (var i = 0; i < 20; i++) history.push({ role: 'customer', text: 'msg ' + i });
    return handler(req({ message: 'hi', priceList: LIST, history: history }), r).then(function () {
      assert.strictEqual(seen.messages.length, 13); // 12 history + 1 live
      assert.strictEqual(seen.messages[0].content, 'msg 8');
    });
  });
});
later('memory: orderState is appended to the user message', function () {
  return withEnv({ ANTHROPIC_API_KEY: 'k' }, function () {
    var seen;
    global.fetch = function (url, opt) { seen = JSON.parse(opt.body);
      return Promise.resolve({ ok: true, json: function () { return Promise.resolve({ content: [{ type: 'text', text: '{"items":[]}' }] }); } }); };
    var r = fakeRes();
    return handler(req({ message: 'change to 3kg', priceList: LIST,
      orderState: { customer_name: 'Xin Ying', fruits: [{ name: 'red apple', quantity: 5, unit: 'kg' }] } }), r).then(function () {
      var msgs = seen.messages;
      assert.ok(msgs[msgs.length - 1].content.indexOf('CURRENT ORDER STATE') >= 0);
      assert.ok(msgs[msgs.length - 1].content.indexOf('Xin Ying') >= 0);
    });
  });
});

/* ---- missing-information tracker (deterministic, in browser lib semantics) ---- */
// These run against the same functions copied into index.html via a tiny shim:
// we re-implement the calls by loading the inline script's helpers? Not possible;
// so test the logic through the API contract instead: the AI round-trips state.
later('tracker: mergeOrderState semantics via API contract simulation', function () {
  // The merge lives in index.html (browser). Its rules are enforced by these tests
  // on an exact copy to keep lib and test in sync — see test/helpers/order-state.js.
  var os = require('./helpers/order-state.js');
  // multi-extract: one message yields several items -> all saved
  var st = os.emptyOrderState('Xin Ying');
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [
      { fruit: 'red apple', on_list: true, ordered_by: 'quantity', qty: 2, unit: 'kg', amount_rm: null, raw_text: '2kg red apples' },
      { fruit: 'green apple', on_list: true, ordered_by: 'quantity', qty: 3, unit: 'kg', amount_rm: null, raw_text: '3kg green apples' }
    ], customer_label: 'Xin Ying', delivery_address: null, fulfilment: 'unclear',
    pickup_when: { type: 'none' }, needs_clarification: []
  }));
  assert.strictEqual(st.fruits.length, 2);
  assert.strictEqual(st.customer_name, 'Xin Ying');
  // correction: "change to 3" replaces 5, no duplicate
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [{ fruit: 'red apple', on_list: true, ordered_by: 'quantity', qty: 3, unit: 'kg', amount_rm: null, raw_text: 'actually 3kg' }],
    pickup_when: { type: 'none' }, needs_clarification: []
  }));
  var reds = st.fruits.filter(function (f) { return f.name === 'red apple'; });
  assert.strictEqual(reds.length, 1);
  assert.strictEqual(reds[0].quantity, 3);
  // no reset: green apple from the first message is still there
  assert.ok(st.fruits.some(function (f) { return f.name === 'green apple' && f.quantity === 3; }));
  // missing tracker: fruits known -> asks only fulfilment + day/time
  var miss = os.missingInfo(st);
  assert.ok(miss.indexOf('pickup_or_delivery') >= 0);
  assert.ok(miss.indexOf('day_time') >= 0);
  assert.ok(miss.indexOf('quantity for red apple') < 0);
  // addition: new fruit adds an item
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [{ fruit: 'orange', on_list: true, ordered_by: 'quantity', qty: 5, unit: 'kg', amount_rm: null, raw_text: '5kg oranges' }],
    pickup_when: { type: 'none' }, needs_clarification: []
  }));
  assert.strictEqual(st.fruits.length, 3);
});
later('tracker: alreadyAnswered blocks re-asking known info', function () {
  var os = require('./helpers/order-state.js');
  var st = os.emptyOrderState('X');
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [
      { fruit: 'red apple', on_list: true, ordered_by: 'quantity', qty: 2, unit: 'kg', amount_rm: null, raw_text: '2kg red apples' },
      { fruit: 'green apple', on_list: true, ordered_by: 'quantity', qty: 3, unit: 'kg', amount_rm: null, raw_text: '3kg green apples' }
    ],
    fulfilment: 'self_pickup', pickup_when: { type: 'relative_day', value: 1, time: '14:00' }, needs_clarification: []
  }));
  // varieties fully specified -> variety/unit questions for those fruits are blocked
  assert.ok(os.alreadyAnswered('What type of apples would you like?', st));
  assert.ok(os.alreadyAnswered('How many red apples?', st));
  assert.ok(os.alreadyAnswered('What day and time for delivery?', st)); // day+time known
  // genuinely missing things still pass through
  assert.ok(!os.alreadyAnswered('What is your phone number?', st));
  assert.ok(!os.alreadyAnswered('Where should we deliver?', st));
  // a fruit that is NOT fully specified is still askable
  st.fruits.push({ name: 'orange', quantity: null, unit: null, ordered_by: 'quantity', amount_rm: null });
  assert.ok(!os.alreadyAnswered('How many oranges?', st));
});
later('tracker: money orders are complete — no unit questions, variety questions allowed', function () {
  var os = require('./helpers/order-state.js');
  var st = os.emptyOrderState('gg');
  // "apple RM10" with generic name: variety NOT known, amount known
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [{ fruit: 'apple', on_list: false, ordered_by: 'money', qty: null, unit: null, amount_rm: 10, raw_text: 'apple RM10' }],
    needs_clarification: []
  }));
  // unit/qty question for a money item is blocked (amount is enough)
  assert.ok(os.alreadyAnswered('How many kg of apple?', st));
  // variety question is NOT blocked — generic "apple" + multiple varieties in list
  assert.ok(!os.alreadyAnswered('Which apple? (green apple or red apple)', st));
  // fully-set variety + money: both blocked
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [{ fruit: 'red apple', on_list: true, ordered_by: 'money', qty: null, unit: null, amount_rm: 10, raw_text: 'red apple RM10' }],
    needs_clarification: []
  }));
  assert.ok(os.alreadyAnswered('Which apple?', st));
});
later('tracker: variety answer renames the generic item (no duplicate)', function () {
  var os = require('./helpers/order-state.js');
  var st = os.emptyOrderState('gg');
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [{ fruit: 'apple', on_list: false, ordered_by: 'money', qty: null, unit: null, amount_rm: 10, raw_text: 'apple RM10' }],
    needs_clarification: []
  }));
  // customer answers "green apple" — should RENAME "apple" to "green apple", not add a 2nd item
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [{ fruit: 'green apple', on_list: true, ordered_by: 'money', qty: null, unit: null, amount_rm: 10, raw_text: 'green apple' }],
    needs_clarification: []
  }));
  assert.strictEqual(st.fruits.length, 1);
  assert.strictEqual(st.fruits[0].name, 'green apple');
  assert.strictEqual(st.fruits[0].amount_rm, 10);
  // an unrelated new fruit still adds normally
  os.mergeOrderState(st, KB.normalizeParsed({
    items: [{ fruit: 'lemon', on_list: true, ordered_by: 'money', qty: null, unit: null, amount_rm: 50, raw_text: 'lemon RM50' }],
    needs_clarification: []
  }));
  assert.strictEqual(st.fruits.length, 2);
});

chain.then(function () { console.log('\n' + passed + ' passed' + (process.exitCode ? ', SOME FAILED' : '')); });

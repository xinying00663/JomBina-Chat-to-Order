// POST /api/parse  { message, priceList, receivedOn, customer?, habits?, history?, orderState? }  ->  { parsed }
// The AI only READS the message. Dates, ringgit-to-kg maths and totals are done in public/lib.js.
// `history` is optional: previous turns of THIS conversation (customer + AI), so the AI
// remembers what was already clarified (e.g. customer said "green" one turn ago).
//   Format: [{ role: "customer"|"ai", text: "..." }, ...]  — oldest first, max ~12 turns used.
// `orderState` is optional: the structured order collected so far (customer/items/fulfilment...).
//   The AI returns the FULL MERGED state; rules in prompt/system_prompt.txt "Order state".
//
// Environment variables (set them in Vercel > Project > Settings > Environment Variables):
//   ACCESS_CODE        optional. If set, the app must send the same code (stops strangers using your AI credit)
//   AI_API_URL         OpenAI-compatible chat completions URL (use this if ILMUcode gives you one)
//   AI_API_KEY         key for that URL
//   AI_MODEL           model name for that URL
//   ANTHROPIC_API_KEY  alternative: use an Anthropic-style API (Anthropic, or ILMU)
//   ANTHROPIC_BASE_URL optional, e.g. https://api.ilmu.ai/anthropic
//   ANTHROPIC_MODEL    optional, default claude-sonnet-5-5 (for ILMU use e.g. ilmu-glm-5.3)

var prompt = require('./_prompt');
var util = require('./_util');

var MAX_MESSAGE = 4000;

async function callModel(system, user, history) {
  var env = process.env;
  var r, j;
  var turns = Array.isArray(history) ? history.slice(-12).map(function (h) {
    return { role: h && h.role === 'ai' ? 'assistant' : 'user',
      content: String(h && h.text || '').slice(0, 600) };
  }).filter(function (h) { return h.content; }) : [];
  // The live question is always the last user message.
  var msgs = turns.concat([{ role: 'user', content: user }]);
  if (env.AI_API_URL && env.AI_API_KEY) {
    r = await fetch(env.AI_API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.AI_API_KEY },
      body: JSON.stringify({
        model: env.AI_MODEL || 'default',
        temperature: 0,
        messages: [{ role: 'system', content: system }].concat(msgs)
      })
    });
    if (!r.ok) throw new Error('model http ' + r.status);
    j = await r.json();
    return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  }
  if (env.ANTHROPIC_API_KEY) {
    // ANTHROPIC_BASE_URL lets this work with Anthropic-compatible services such as ILMU
    // (e.g. https://api.ilmu.ai/anthropic). Default is Anthropic's own address.
    var base = (env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
    r = await fetch(base + '/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        authorization: 'Bearer ' + env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
        max_tokens: 2000,
        system: system,
        messages: msgs
      })
    });
    if (!r.ok) throw new Error('model http ' + r.status);
    j = await r.json();
    return (j.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
  }
  var err = new Error('AI not configured');
  err.code = 'NO_AI';
  throw err;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  var code = process.env.ACCESS_CODE;
  if (code && req.headers['x-access-code'] !== code) return res.status(401).json({ error: 'auth' });

  var body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body || typeof body.message !== 'string' || !body.message.trim()) return res.status(400).json({ error: 'bad_request' });
  if (body.message.length > MAX_MESSAGE) return res.status(400).json({ error: 'too_long' });

  var system = util.buildSystemPrompt(prompt.SYSTEM_PROMPT, body.priceList);
  var habitsText = util.buildHabitsText(body.habits, body.customer, (body.priceList || []).map(function (f) { return f && f.name; }));
  if (habitsText) {
    system += '\n\n## This customer\'s past habits (learned from previous orders)\n' +
      'The customer usually means the unit shown below. If the message is ambiguous ' +
      '(e.g. just "2 apple" with no unit), prefer the usual unit instead of asking, but still mention it in needs_clarification.\n' + habitsText;
  }
  // The chat UI keeps a per-customer conversation. Passing it lets the AI remember
  // what was already said/clarified (e.g. "green" one turn ago must not be re-asked).
  var history = Array.isArray(body.history) ? body.history : [];
  // Structured order state collected so far — the AI merges the new message into it.
  var orderState = (body.orderState && typeof body.orderState === 'object') ? body.orderState : null;
  var userText = body.message;
  if (orderState) {
    userText += '\n\n[CURRENT ORDER STATE — merge this new message into it and output the FULL updated state]\n' +
      JSON.stringify(orderState).slice(0, 3000);
  }

  for (var attempt = 0; attempt < 2; attempt++) {
    try {
      var text = await callModel(system, userText, history);
      var parsed = util.extractJson(text);
      if (parsed && typeof parsed === 'object') return res.status(200).json({ parsed: parsed });
    } catch (e) {
      if (e.code === 'NO_AI') return res.status(503).json({ error: 'no_ai' });
      console.error('parse attempt failed:', e.message); // never log customer messages
    }
  }
  return res.status(502).json({ error: 'parse_failed' });
};
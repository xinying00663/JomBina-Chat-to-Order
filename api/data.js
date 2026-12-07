// Shared application state stored as one JSON document in Supabase.
// The service-role key stays on the server; clients must provide ACCESS_CODE.

var TABLE = 'kb_app_state';
var ROW_ID = 'main';
var MAX_DATA_BYTES = 2 * 1024 * 1024;

function config() {
  var env = process.env;
  if (!env.ACCESS_CODE || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  var base = env.SUPABASE_URL.replace(/\/+$/, '');
  return {
    url: base + '/rest/v1/' + TABLE,
    key: env.SUPABASE_SERVICE_ROLE_KEY,
    accessCode: env.ACCESS_CODE
  };
}

function headers(c, prefer) {
  var h = {
    apikey: c.key,
    authorization: 'Bearer ' + c.key,
    'content-type': 'application/json'
  };
  if (prefer) h.prefer = prefer;
  return h;
}

async function readState(c) {
  var r = await fetch(c.url + '?id=eq.' + ROW_ID + '&select=data', {
    headers: headers(c)
  });
  if (!r.ok) throw new Error('Supabase read failed: ' + r.status);
  var rows = await r.json();
  return rows.length ? rows[0].data : null;
}

function validData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  return Buffer.byteLength(JSON.stringify(data), 'utf8') <= MAX_DATA_BYTES;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'PUT') {
    return res.status(405).json({ error: 'method' });
  }

  var c = config();
  if (!c) return res.status(503).json({ error: 'storage_not_configured' });
  if (req.headers['x-access-code'] !== c.accessCode) return res.status(401).json({ error: 'auth' });

  if (req.method === 'GET') {
    try {
      return res.status(200).json({ data: await readState(c) });
    } catch (e) {
      console.error('database read failed:', e.message);
      return res.status(502).json({ error: 'database_error' });
    }
  }

  var body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = null; }
  }
  if (!body || !validData(body.data)) return res.status(400).json({ error: 'bad_request' });

  try {
    if (req.method === 'POST') {
      var existing = await readState(c);
      if (existing !== null) return res.status(200).json({ data: existing, created: false });

      var created = await fetch(c.url, {
        method: 'POST',
        headers: headers(c, 'return=minimal'),
        body: JSON.stringify({ id: ROW_ID, data: body.data })
      });
      if (created.status === 409) {
        return res.status(200).json({ data: await readState(c), created: false });
      }
      if (!created.ok) throw new Error('Supabase initialize failed: ' + created.status);
      return res.status(200).json({ data: body.data, created: true });
    }

    var updated = await fetch(c.url + '?id=eq.' + ROW_ID, {
      method: 'PATCH',
      headers: headers(c, 'return=minimal'),
      body: JSON.stringify({ data: body.data, updated_at: new Date().toISOString() })
    });
    if (!updated.ok) throw new Error('Supabase update failed: ' + updated.status);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('database write failed:', e.message);
    return res.status(502).json({ error: 'database_error' });
  }
};

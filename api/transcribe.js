// POST /api/transcribe  multipart/form-data { audio, language? }  ->  { text }
// Sends the recorded microphone audio to a Whisper-compatible speech-to-text
// endpoint, then the client feeds the returned text into /api/parse as usual.
//
// Environment variables (Vercel > Project > Settings > Environment Variables):
//   WHISPER_API_URL  full audio transcriptions URL, e.g.
//                    https://api.openai.com/v1/audio/transcriptions
//                    (or any OpenAI-compatible endpoint that serves /audio/transcriptions)
//   WHISPER_API_KEY  optional. Defaults to AI_API_KEY if not set.
//   WHISPER_MODEL    optional. Default whisper-1.

var util = require('./_util');

var MAX_AUDIO_BYTES = 20 * 1024 * 1024; // 20 MB — roughly 15+ minutes of speech

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });

  var code = process.env.ACCESS_CODE;
  if (code && req.headers['x-access-code'] !== code) return res.status(401).json({ error: 'auth' });

  var url = process.env.WHISPER_API_URL;
  if (!url) return res.status(503).json({ error: 'no_stt' });

  try {
    var incoming;
    if (typeof req.formData === 'function') {
      incoming = await req.formData();
    } else {
      // Fallback for runtimes without req.formData(): parse multipart manually
      var ct = req.headers['content-type'] || '';
      var m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct);
      if (!m) return res.status(400).json({ error: 'bad_request' });
      var boundary = m[1] || m[2];
      var chunks = [];
      for await (var part of req) chunks.push(part);
      var body = Buffer.concat(chunks);
      incoming = parseMultipart(body, boundary);
      if (!incoming) return res.status(400).json({ error: 'bad_request' });
      return await transcribe(incoming.file, incoming.language, res);
    }

    var file = incoming.get('audio');
    if (!file || typeof file.arrayBuffer !== 'function') return res.status(400).json({ error: 'bad_request' });
    if (file.size > MAX_AUDIO_BYTES) return res.status(400).json({ error: 'too_long' });
    var buf = Buffer.from(await file.arrayBuffer());
    var language = incoming.get('language') || '';
    return await transcribe(buf, language, res);
  } catch (e) {
    console.error('transcribe failed:', e.message);
    return res.status(502).json({ error: 'stt_failed' });
  }
};

async function transcribe(buf, language, res) {
  if (!buf || !buf.length) return res.status(400).json({ error: 'bad_request' });
  if (buf.length > MAX_AUDIO_BYTES) return res.status(400).json({ error: 'too_long' });

  var env = process.env;
  var key = env.WHISPER_API_KEY || env.AI_API_KEY;
  if (!key) return res.status(503).json({ error: 'no_stt' });

  var out = new FormData();
  var type = sniffType(buf);
  var ext = type === 'audio/ogg' ? 'ogg' : type === 'audio/mpeg' ? 'mp3' : type === 'audio/mp4' ? 'm4a' : type === 'audio/wav' ? 'wav' : 'webm';
  out.append('file', new Blob([buf], { type: type }), 'voice.' + ext);
  out.append('model', env.WHISPER_MODEL || 'whisper-1');
  if (language) out.append('language', String(language).slice(0, 10));
  out.append('response_format', 'json');

  var r = await fetch(url_env(), {
    method: 'POST',
    headers: { authorization: 'Bearer ' + key },
    body: out
  });
  if (!r.ok) {
    console.error('stt http ' + r.status);
    return res.status(502).json({ error: 'stt_failed' });
  }
  var j = await r.json();
  var text = (j && (j.text || j.transcript)) || '';
  if (!String(text).trim()) return res.status(502).json({ error: 'stt_failed' });
  return res.status(200).json({ text: String(text).trim().slice(0, 4000) });
}

function url_env() {
  return process.env.WHISPER_API_URL.replace(/\/+$/, '');
}

function sniffType(buf) {
  // Minimal signature sniffing; browsers mostly send webm/ogg.
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio/webm';
  if (buf.length > 4 && buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) return 'audio/ogg';
  if (buf.length > 3 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return 'audio/mpeg';
  if (buf.length > 10 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) return 'audio/mp4';
  if (buf.length > 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x41 && buf[10] === 0x56 && buf[11] === 0x45) return 'audio/wav';
  return 'audio/webm';
}

// Very small multipart parser for runtimes without req.formData(). Returns { file: Buffer, language: string }.
function parseMultipart(body, boundary) {
  var sep = Buffer.from('--' + boundary);
  var result = { file: null, language: '' };
  var start = 0;
  while (true) {
    var s = body.indexOf(sep, start);
    if (s < 0) break;
    s += sep.length;
    if (body.slice(s, s + 2).toString() === '--') break; // closing
    if (body.slice(s, s + 2).toString() === '\r\n') s += 2;
    var headEnd = body.indexOf('\r\n\r\n', s);
    if (headEnd < 0) break;
    var headers = body.slice(s, headEnd).toString();
    var next = body.indexOf(sep, headEnd + 4);
    if (next < 0) break;
    var content = body.slice(headEnd + 4, next - 2); // strip trailing \r\n
    var nameM = /name="([^"]*)"/i.exec(headers);
    var name = nameM ? nameM[1] : '';
    if (name === 'audio') result.file = content;
    else if (name === 'language') result.language = content.toString().trim();
    start = next;
  }
  return result.file ? result : null;
};

// Local test server:  node scripts/dev.js     then open http://localhost:3000
// Put your keys in a file named .env in the project folder (see README), e.g.
//   ANTHROPIC_API_KEY=sk-ant-...
//   or AI_API_URL=...  AI_API_KEY=...  AI_MODEL=...
//   WHISPER_API_URL=...  WHISPER_API_KEY=...   (for voice notes, optional)
var fs = require('fs');
var path = require('path');
var http = require('http');
var root = path.join(__dirname, '..');

try {
  fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/).forEach(function (line) {
    var m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  });
} catch (e) { /* no .env file: AI calls will say "not set up", manual mode still works */ }

var handlers = {
  '/api/data': require('../api/data.js'),
  '/api/parse': require('../api/parse.js'),
  '/api/transcribe': require('../api/transcribe.js')
};
var types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

http.createServer(function (req, res) {
  var url = req.url.split('?')[0];
  var handler = handlers[url];
  if (handler) {
    var chunks = [], i = 0;
    req.on('data', function (c) { chunks.push(c); });
    req.on('end', function () {
      res.status = function (c) { res.statusCode = c; return res; };
      res.json = function (b) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(b)); };
      var ct = req.headers['content-type'] || '';
      if (ct.indexOf('multipart/form-data') >= 0) {
        // transcribe.js reads the raw stream via async iteration
        var it = { next: function () { return i < chunks.length ? { value: chunks[i++], done: false } : { done: true }; } };
        req[Symbol.asyncIterator] = function () { return it; };
      } else {
        try { req.body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { req.body = null; }
      }
      Promise.resolve(handler(req, res)).catch(function (e) {
        console.error('handler error:', e.message || e);
        if (!res.headersSent) res.status(500).json({ error: 'crash' });
      });
    });
    return;
  }
  var file = path.join(root, 'public', path.normalize(url === '/' ? 'index.html' : url));
  if (file.indexOf(path.join(root, 'public')) !== 0) { res.statusCode = 403; return res.end(); }
  fs.readFile(file, function (err, data) {
    if (err) { res.statusCode = 404; return res.end('not found'); }
    res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  });
}).listen(3000, function () {
  console.log('Kira Buah running at http://localhost:3000');
  console.log(process.env.ANTHROPIC_API_KEY || process.env.AI_API_KEY ? 'AI key found.' : 'No AI key found: use "Fill in manually", or add a .env file.');
});
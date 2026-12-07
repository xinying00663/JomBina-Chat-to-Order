// Local dev server that mimics Vercel: /api/* handlers + public/ static files.
// Loads .env, runs `node dev-server.js`, then open http://localhost:3000
var http = require('http');
var fs = require('fs');
var path = require('path');
var url = require('url');

try {
  fs.readFileSync('.env', 'utf8').split(/\r?\n/).forEach(function (l) {
    var m = /^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/.exec(l);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  });
} catch (e) { /* no .env */ }

var routes = {
  '/api/data': require('./api/data.js'),
  '/api/parse': require('./api/parse.js'),
  '/api/transcribe': require('./api/transcribe.js')
};

var MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function serveStatic(req, res, pathname) {
  var p = pathname === '/' ? '/index.html' : pathname;
  var file = path.join(__dirname, 'public', path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
  if (file.indexOf(path.join(__dirname, 'public')) !== 0) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, function (err, data) {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

http.createServer(function (req, res) {
  res.status = function (c) { res.statusCode = c; return res; };
  res.json = function (b) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(b)); };
  var u = url.parse(req.url, true);
  var handler = routes[u.pathname];
  if (handler) {
    var chunks = [], i = 0;
    req.on('data', function (c) { chunks.push(c); });
    req.on('end', function () {
      var ct = req.headers['content-type'] || '';
      if (ct.indexOf('multipart/form-data') >= 0) {
        var it = { next: function () { return i < chunks.length ? { value: chunks[i++], done: false } : { done: true }; } };
        req[Symbol.asyncIterator] = function () { return it; };
      } else {
        var raw = Buffer.concat(chunks).toString('utf8');
        try { req.body = JSON.parse(raw); } catch (e) { req.body = raw; }
      }
      Promise.resolve(handler(req, res)).catch(function (e) {
        console.error('handler error:', e);
        if (!res.headersSent) res.status(500).json({ error: 'crash' });
      });
    });
    return;
  }
  serveStatic(req, res, u.pathname);
}).listen(process.env.PORT || 3000, function () {
  console.log('Dev server on http://localhost:' + (process.env.PORT || 3000) + '  (Ctrl+C to stop)');
});

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
// Serve only build artifacts, never repository history, SQL, tests or credentials.
const root = path.resolve('dist');
if (!fs.existsSync(path.join(root, 'index.html'))) throw Error('Run npm run build first.');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const server = http.createServer((req, res) => {
  let name;
  try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400).end(); return; }
  if (name === '/') name = '/index.html';
  const file = path.resolve(root, '.' + name);
  if (!file.startsWith(root + path.sep) || !['index.html', 'demo.html', 'app.js', 'config.js'].includes(path.basename(file))) { res.writeHead(404).end(); return; }
  fs.readFile(file, (error, body) => {
    if (error) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(body);
  });
});
server.listen(Number(process.env.PORT || 8765), '127.0.0.1', () => console.log(`University OS: http://127.0.0.1:${server.address().port} (local only)`));

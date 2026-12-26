// Tiny static server for local play. Browsers only allow the camera on
// localhost or https, so opening index.html from disk does not work.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT) || 8000;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const relative = normalize(path.endsWith('/') ? `${path}index.html` : path);
    if (relative.split(sep).some((part) => part.startsWith('.'))) throw new Error('hidden');
    const body = await readFile(join(root, relative));
    res.writeHead(200, {
      'content-type': types[extname(relative)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Palm Paint Fight is at http://localhost:${port}`);
});

// Local server for using/developing SiteHistory on this computer.
//   npm run serve        → http://localhost:8787/
// Serves the app and accepts saves into ./data. If the folder is a git repo, every save is
// committed automatically (disable with --no-commit). Listens on 127.0.0.1 only.

import http from 'node:http';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) || process.env.PORT || 8787);
const AUTO_COMMIT = !process.argv.includes('--no-commit');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.enc': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
const BLOCKED = /(^|\/)(\.env|\.git|node_modules)(\/|$)/;

const send = (res, code, body, type = 'text/plain; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
};

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

let gitQueue = Promise.resolve();
function commit(message) {
  if (!AUTO_COMMIT || !existsSync(path.join(ROOT, '.git'))) return;
  gitQueue = gitQueue.then(async () => {
    await run('git', ['add', 'data'], { cwd: ROOT });
    const { stdout } = await run('git', ['status', '--porcelain', '--', 'data'], { cwd: ROOT });
    if (stdout.trim()) await run('git', ['commit', '-q', '-m', message, '--', 'data'], { cwd: ROOT });
  }).catch((e) => console.error('git commit failed:', e.message));
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__dev/ping') return send(res, 200, '{"ok":true}', TYPES['.json']);

    if (url.pathname === '/__dev/write') {
      if (req.method !== 'PUT') return send(res, 405, 'method not allowed');
      const rel = path.posix.normalize(url.searchParams.get('path') || '');
      if (!/^data\/[\w\-./]+$/.test(rel) || rel.includes('..')) return send(res, 400, 'bad path');
      const body = await readBody(req, 80 * 1024 * 1024);
      const full = path.join(ROOT, rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(`${full}.tmp`, body);
      await fs.rename(`${full}.tmp`, full);
      let message = 'Update data';
      try { message = decodeURIComponent(req.headers['x-message'] || message); } catch { /* keep default */ }
      commit(message);
      return send(res, 200, '{"ok":true}', TYPES['.json']);
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!rel || rel.endsWith('/')) rel += 'index.html';
    rel = path.posix.normalize(rel);
    if (rel.startsWith('..') || BLOCKED.test(rel)) return send(res, 403, 'forbidden');
    const full = path.join(ROOT, rel);
    const data = await fs.readFile(full).catch(() => null);
    if (!data) return send(res, 404, 'not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (e) {
    send(res, 500, String(e.message || e));
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`SiteHistory running at http://localhost:${PORT}/  (saves go to ./data${AUTO_COMMIT ? ', auto-committed to git' : ''})`);
});

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { assertConfig, config } from './config';
import { migrate, pool } from './db';
import { AuthError, rateLimit, signToken, validateInitData, verifyToken } from './security';
import * as svc from './service';
import { startBot } from './bot';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.map': 'application/json',
  '.webp': 'image/webp', '.woff2': 'font/woff2',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  // No X-Frame-Options / frame-ancestors on purpose: Telegram embeds the app in its own webview.
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: https:; connect-src 'self'; media-src 'self' data: blob:; base-uri 'none'; object-src 'none'",
};

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers });
  res.end(payload);
}

function readJson(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on('data', (ch: Buffer) => {
      size += ch.length;
      if (size > 16 * 1024) { reject(new svc.ApiError(413, 'too_large')); req.destroy(); return; }
      chunks.push(ch);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new svc.ApiError(400, 'bad_json')); }
    });
    req.on('error', reject);
  });
}

const clientIp = (req: http.IncomingMessage) =>
  String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

function userFrom(req: http.IncomingMessage, body: any): number {
  const h = req.headers.authorization;
  const token = h?.startsWith('Bearer ') ? h.slice(7) : body?.token; // body.token: sendBeacon cannot set headers
  return verifyToken(token);
}

async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  const route = `${req.method} ${url.pathname}`;
  if (route === 'GET /api/health') {
    await pool.query('SELECT 1');
    return send(res, 200, { ok: true });
  }
  const body = req.method === 'POST' ? await readJson(req) : {};

  if (route === 'POST /api/auth') {
    if (!rateLimit('auth:' + clientIp(req), config.authRatePerSec, config.authBurst)) throw new svc.ApiError(429, 'rate_limited');
    const tgUser = validateInitData(body.initData, config.botToken, config.initDataMaxAgeSec);
    const { id, created } = await svc.upsertUser(tgUser);
    return send(res, 200, { token: signToken(id), created, profile: await svc.getProfile(id) });
  }

  if (route === 'GET /api/leaderboard') {
    let uid: number | null = null;
    try { uid = userFrom(req, body); } catch { /* leaderboard is public; "me" only for signed-in users */ }
    if (!rateLimit('lb:' + clientIp(req), 5, 20)) throw new svc.ApiError(429, 'rate_limited');
    return send(res, 200, await svc.leaderboard(uid, (url.searchParams.get('sort') || 'hits') as svc.Sort));
  }

  const uid = userFrom(req, body);
  if (!rateLimit('u:' + uid, 25, 60)) throw new svc.ApiError(429, 'rate_limited');

  switch (route) {
    case 'GET /api/me': return send(res, 200, await svc.getProfile(uid));
    case 'POST /api/shop/buy': return send(res, 200, await svc.buyCosmetic(uid, String(body.itemId || '')));
    case 'POST /api/shop/equip': return send(res, 200, await svc.equipCosmetic(uid, String(body.itemId || '')));
    case 'POST /api/round/start': return send(res, 200, await svc.startRound(uid, body.difficulty));
    case 'POST /api/round/strike': return send(res, 200, await svc.strike(uid, body));
    case 'POST /api/round/pause': return send(res, 200, await svc.setPaused(uid, body.roundId, true));
    case 'POST /api/round/resume': return send(res, 200, await svc.setPaused(uid, body.roundId, false));
    case 'POST /api/round/finish': return send(res, 200, await svc.finishRound(uid, body.roundId));
  }
  throw new svc.ApiError(404, 'not_found');
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  let rel = decodeURIComponent(url.pathname);
  if (rel.includes('\0')) { res.writeHead(400); return res.end(); }
  let file = path.join(config.publicDir, path.normalize(rel));
  if (!file.startsWith(config.publicDir)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(config.publicDir, 'index.html'); // SPA fallback
  const ext = path.extname(file);
  const immutable = /\.(js|css|woff2|png|svg|webp)$/.test(file) && /-[A-Z0-9]{8}\./.test(path.basename(file));
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...SECURITY_HEADERS,
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, url);
  } catch (e: any) {
    if (e instanceof svc.ApiError) return send(res, e.status, { error: e.code, ...e.extra });
    if (e instanceof AuthError) return send(res, 401, { error: e.message });
    console.error('[error]', req.method, url.pathname, e);
    if (!res.headersSent) send(res, 500, { error: 'internal' });
  }
});

async function main() {
  assertConfig();
  await migrate();
  server.listen(config.port, () => console.log(`Shovel Challenge listening on :${config.port}`));
  startBot();
  const timer = setInterval(() => svc.sweepStaleRounds().catch((e) => console.error('[sweep]', e)), 60_000);
  timer.unref();
  const stop = () => { server.close(); pool.end().finally(() => process.exit(0)); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
main().catch((e) => { console.error(e); process.exit(1); });

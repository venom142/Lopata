import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config';

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  language_code?: string;
}

export class AuthError extends Error {}

const safeEq = (a: string, b: string): boolean => {
  const A = Buffer.from(a), B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
};

/**
 * Verifies Telegram WebApp initData exactly as described in the official docs:
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateInitData(initData: string, botToken: string, maxAgeSec: number, now = Date.now()): TgUser {
  if (typeof initData !== 'string' || initData.length < 20 || initData.length > 8192) throw new AuthError('bad_init_data');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw new AuthError('no_hash');
  params.delete('hash');
  const dataCheckString = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  if (!safeEq(calc, hash.toLowerCase())) throw new AuthError('bad_signature');
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || now / 1000 - authDate > maxAgeSec || authDate - now / 1000 > 300) throw new AuthError('expired');
  let user: TgUser;
  try { user = JSON.parse(params.get('user') || ''); } catch { throw new AuthError('no_user'); }
  if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) throw new AuthError('no_user');
  return user;
}

/* ---- our own signed session token: base64url(payload).base64url(hmac) ---- */
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function signToken(userId: number, now = Date.now()): string {
  const payload = b64(JSON.stringify({ uid: userId, exp: Math.floor(now / 1000) + config.sessionTtlSec }));
  const sig = b64(createHmac('sha256', config.sessionSecret).update(payload).digest());
  return `${payload}.${sig}`;
}

export function verifyToken(token: string | undefined, now = Date.now()): number {
  if (!token) throw new AuthError('no_token');
  const [payload, sig] = token.split('.');
  if (!payload || !sig) throw new AuthError('bad_token');
  const expect = b64(createHmac('sha256', config.sessionSecret).update(payload).digest());
  if (!safeEq(expect, sig)) throw new AuthError('bad_token');
  let data: { uid: number; exp: number };
  try { data = JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { throw new AuthError('bad_token'); }
  if (!Number.isSafeInteger(data.uid) || data.exp * 1000 < now) throw new AuthError('expired_token');
  return data.uid;
}

/* ---- tiny in-memory token-bucket rate limiter ---- */
const buckets = new Map<string, { tokens: number; ts: number }>();
export function rateLimit(key: string, perSec: number, burst: number): boolean {
  const now = Date.now();
  const b = buckets.get(key) || { tokens: burst, ts: now };
  b.tokens = Math.min(burst, b.tokens + ((now - b.ts) / 1000) * perSec);
  b.ts = now;
  const ok = b.tokens >= 1;
  if (ok) b.tokens -= 1;
  buckets.set(key, b);
  if (buckets.size > 20000) for (const [k, v] of buckets) if (now - v.ts > 60000) buckets.delete(k);
  return ok;
}

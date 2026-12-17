import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import pg from 'pg';
import { makeInitData } from '../scripts/make-init-data';
import { TargetPath, resolveStrike, minStrikeGap, PARAMS, SHOVEL_SPEED_SERVER_MAX, type Difficulty } from '../shared/sim';

const PORT = 3100 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const BOT = '7000000000:TEST-bot-token-for-unit-tests';
const DB = process.env.DATABASE_URL || 'postgres://postgres@localhost:5433/shovel_test';
let proc: ChildProcess; let pool: pg.Pool;

async function call(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const r = await fetch(BASE + path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: 'Bearer ' + opts.token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as any };
}
async function login(id: number, name = 'Player' + id) {
  const initData = makeInitData(BOT, { id, first_name: name, username: 'u' + id, language_code: 'uk', photo_url: 'https://t.me/i/userpic/320/x.jpg' });
  const r = await call('/api/auth', { body: { initData } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json as { token: string; created: boolean; profile: any };
}
/** make the server believe the round started long ago so tests can use large game-times without sleeping */
const at = (roundId: string, t: number) =>
  pool.query(`UPDATE rounds SET started_at = now() - ($2::int * interval '1 millisecond') WHERE id = $1`, [roundId, Math.round(t) + 500]);
/** strike with the server clock pinned so that game-time t is "now" (lets tests run fast) */
const S = async (token: string, roundId: string, n: any, t: any, x: any) => {
  if (typeof t === 'number') await at(roundId, t);
  return call('/api/round/strike', { token, body: { roundId, n, t, x } });
};

/** Find a strike (t, x) that the shared sim says is a HIT (or MISS), respecting server plausibility rules. */
function plan(seed: number, d: Difficulty, lastT: number, lastX: number, wantHit: boolean) {
  const path = new TargetPath(seed, d);
  for (let t = lastT + minStrikeGap(d) + 20; t < lastT + 60000; t += 25) {
    const tx = path.stateAt(t + PARAMS[d].fallMs).x;
    const reach = (SHOVEL_SPEED_SERVER_MAX * 0.9 * (t - lastT)) / 1000 + 0.03;
    if (wantHit) {
      if (Math.abs(tx - lastX) <= reach && 0.06 <= tx && tx <= 0.94) return { t, x: tx };
    } else {
      const x = Math.min(0.94, Math.max(0.06, tx + (tx < 0.5 ? 0.3 : -0.3)));
      if (Math.abs(x - lastX) <= reach && !resolveStrike(path, d, t, x).hit) return { t, x };
    }
  }
  throw new Error('no plan');
}

before(async () => {
  const admin = new pg.Pool({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') });
  await admin.query('DROP DATABASE IF EXISTS shovel_test'); await admin.query('CREATE DATABASE shovel_test'); await admin.end();
  pool = new pg.Pool({ connectionString: DB });
  proc = spawn('node', ['dist/server.js'], {
    env: { ...process.env, PORT: String(PORT), BOT_TOKEN: BOT, SESSION_SECRET: 'x'.repeat(32), DATABASE_URL: DB, PUBLIC_DIR: 'dist/public', AUTH_BURST: '1000' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/api/health')).ok) return; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error('server did not start');
});
after(async () => { proc?.kill(); await pool?.end(); });

test('auth: rejects forged / tampered / expired / missing initData', async () => {
  const good = makeInitData(BOT, { id: 5, first_name: 'A' });
  assert.equal((await call('/api/auth', { body: { initData: good.replace('first_name%22%3A%22A', 'first_name%22%3A%22B') } })).status, 401);
  assert.equal((await call('/api/auth', { body: { initData: makeInitData('1:other-token', { id: 5, first_name: 'A' }) } })).status, 401);
  assert.equal((await call('/api/auth', { body: { initData: makeInitData(BOT, { id: 5, first_name: 'A' }, Math.floor(Date.now() / 1000) - 3 * 86400) } })).status, 401);
  assert.equal((await call('/api/auth', { body: {} })).status, 401);
  assert.equal((await call('/api/me')).status, 401);
  assert.equal((await call('/api/me', { token: 'abc.def' })).status, 401);
});

test('auth: creates profile once per Telegram ID, keeps avatar/name', async () => {
  const a = await login(42, 'Olena');
  assert.equal(a.created, true);
  assert.match(a.profile.id, /^SC-[A-Z0-9]{6}$/);
  assert.equal(a.profile.firstName, 'Olena');
  assert.equal(a.profile.photoUrl, 'https://t.me/i/userpic/320/x.jpg');
  const b = await login(42, 'Olena');
  assert.equal(b.created, false);
  assert.equal(b.profile.id, a.profile.id);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM users WHERE telegram_id = 42')).rows[0].n, 1);
});

test('strike: server verdict equals shared simulation; counters, streaks and history persist', async () => {
  const { token } = await login(100);
  const d: Difficulty = 'normal';
  const start = (await call('/api/round/start', { token, body: { difficulty: d } })).json;
  assert.ok(start.roundId && start.seed);
  let lastT = 0, lastX = 0.5, streak = 0, hits = 0, misses = 0;
  const pattern = [true, true, false, true, true, true, false, false, true];
  for (let i = 0; i < pattern.length; i++) {
    const p = plan(start.seed, d, lastT, lastX, pattern[i]);
    const r = await S(token, start.roundId, i + 1, p.t, p.x);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const expected: boolean = resolveStrike(new TargetPath(start.seed, d), d, p.t, Math.fround(p.x)).hit;
    assert.equal(r.json.hit, expected, 'server verdict must equal sim');
    assert.equal(r.json.hit, pattern[i]);
    streak = r.json.hit ? streak + 1 : 0; hits += r.json.hit ? 1 : 0; misses += r.json.hit ? 0 : 1;
    assert.equal(r.json.round.streak, streak);
    assert.equal(r.json.round.hits, hits); assert.equal(r.json.round.misses, misses);
    lastT = p.t; lastX = p.x;
  }
  const me = (await call('/api/me', { token })).json;
  assert.equal(me.stats.hits, hits); assert.equal(me.stats.misses, misses);
  assert.equal(me.stats.bestStreak, 3);
  assert.deepEqual(me.achievements.map((a: any) => a.code), ['first_hit']);
  const rows = (await pool.query('SELECT count(*)::int n FROM strikes WHERE round_id = $1', [start.roundId])).rows[0].n;
  assert.equal(rows, pattern.length);
});

test('anti-cheat: duplicates, ordering, speed, teleport, future time, bad input', async () => {
  const { token } = await login(101);
  const d: Difficulty = 'easy';
  const s = (await call('/api/round/start', { token, body: { difficulty: d } })).json;
  const strikeRaw = (n: number, t: number, x: number) => call('/api/round/strike', { token, body: { roundId: s.roundId, n, t, x } });
  const strike = (n: number, t: number, x: number) => S(token, s.roundId, n, t, x);

  // game time cannot be in the future of the real clock
  assert.equal((await strikeRaw(1, 600000, 0.5)).json.error, 'clock');
  const p = plan(s.seed, d, 0, 0.5, true);
  const ok = await strike(1, p.t, p.x); assert.equal(ok.status, 200);
  // exact retry (e.g. double tap / network retry) is idempotent and counts nothing twice
  const dup = await strike(1, p.t, p.x); assert.equal(dup.status, 200); assert.equal(dup.json.replay, true);
  assert.equal(dup.json.round.strikes, 1);
  assert.equal((await pool.query('SELECT hits FROM user_stats us JOIN users u ON u.id = us.user_id WHERE u.telegram_id = 101')).rows[0].hits, 1);
  // skipping a number
  assert.equal((await strike(5, p.t + 5000, 0.5)).json.error, 'out_of_order');
  // faster than the shovel can physically cycle
  assert.equal((await strike(2, p.t + 100, p.x)).json.error, 'too_fast');
  // out-of-range / garbage
  assert.equal((await strike(2, p.t + 3000, 1.5)).status, 400);
  assert.equal((await S(token, s.roundId, 'x', 1, 0.5)).status, 400);
  assert.equal((await call('/api/round/strike', { token, body: { roundId: '../../etc', n: 1, t: 1, x: 0.5 } })).status, 400);
  // teleporting the shovel across the field between two fast strikes (expert tempo)
  const ex = (await call('/api/round/start', { token, body: { difficulty: 'expert' } })).json;
  await pool.query('UPDATE rounds SET last_x = 0.07 WHERE id = $1', [ex.roundId]);
  assert.equal((await S(token, ex.roundId, 1, minStrikeGap('expert') + 50, 0.93)).json.error, 'shovel_teleport');
  // another user cannot use my round
  const other = await login(102);
  assert.equal((await S(other.token, s.roundId, 2, p.t + 3000, p.x)).status, 404);
  // counters are exactly one strike
  assert.equal((await pool.query('SELECT strikes FROM rounds WHERE id = $1', [s.roundId])).rows[0].strikes, 1);
});

test('first strike may happen right after the round starts', async () => {
  const { token } = await login(107);
  const s = (await call('/api/round/start', { token, body: { difficulty: 'hard' } })).json;
  await at(s.roundId, 300);
  assert.equal((await call('/api/round/strike', { token, body: { roundId: s.roundId, n: 1, t: 300, x: 0.6 } })).status, 200);
});

test('anti-cheat: parallel double-submit counts once', async () => {
  const { token } = await login(103);
  const s = (await call('/api/round/start', { token, body: { difficulty: 'easy' } })).json;
  const p = plan(s.seed, 'easy', 0, 0.5, true);
  const rs = await Promise.all(Array.from({ length: 6 }, () =>
    S(token, s.roundId, 1, p.t, p.x)));
  assert.ok(rs.every((r) => r.status === 200));
  assert.equal(rs.filter((r) => !r.json.replay).length, 1);
  assert.equal((await pool.query('SELECT strikes, hits FROM rounds WHERE id = $1', [s.roundId])).rows[0].strikes, 1);
});

test('pause / resume affects server game clock; striking while paused is refused', async () => {
  const { token } = await login(104);
  const s = (await call('/api/round/start', { token, body: { difficulty: 'easy' } })).json;
  assert.equal((await call('/api/round/pause', { token, body: { roundId: s.roundId } })).json.paused, true);
  const p = plan(s.seed, 'easy', 0, 0.5, true);
  assert.equal((await S(token, s.roundId, 1, p.t, p.x)).json.error, 'paused');
  assert.equal((await call('/api/round/resume', { token, body: { roundId: s.roundId } })).json.paused, false);
  assert.equal((await S(token, s.roundId, 1, p.t, p.x)).status, 200);
});

test('achievements, rounds_played and finish', async () => {
  const { token } = await login(105);
  const d: Difficulty = 'easy';
  const s = (await call('/api/round/start', { token, body: { difficulty: d } })).json;
  let lastT = 0, lastX = 0.5; const got = new Set<string>();
  for (let i = 1; i <= 12; i++) {
    const p = plan(s.seed, d, lastT, lastX, true);
    const r = await S(token, s.roundId, i, p.t, p.x);
    assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.hit, true);
    r.json.newAchievements.forEach((a: string) => got.add(a));
    lastT = p.t; lastX = p.x;
  }
  assert.deepEqual([...got].sort(), ['first_hit', 'hits_10', 'streak_10', 'streak_5']);
  const fin = await call('/api/round/finish', { token, body: { roundId: s.roundId } });
  assert.equal(fin.status, 200);
  const me = (await call('/api/me', { token })).json;
  assert.equal(me.stats.roundsPlayed, 1); assert.equal(me.stats.bestStreak, 12);
  // finishing twice does not count twice
  await call('/api/round/finish', { token, body: { roundId: s.roundId } });
  assert.equal((await call('/api/me', { token })).json.stats.roundsPlayed, 1);
  // strikes after finish are refused
  assert.equal((await S(token, s.roundId, 13, lastT + 5000, lastX)).json.error, 'round_finished');
  // sendBeacon-style finish with token in body
  const s2 = (await call('/api/round/start', { token, body: { difficulty: d } })).json;
  const b = await fetch(BASE + '/api/round/finish', { method: 'POST', body: JSON.stringify({ token, roundId: s2.roundId }) });
  assert.equal(b.status, 200);
});

test('starting a new round closes the previous one; short rounds do not count as played', async () => {
  const { token } = await login(106);
  const a = (await call('/api/round/start', { token, body: { difficulty: 'easy' } })).json;
  await call('/api/round/start', { token, body: { difficulty: 'hard' } });
  const row = (await pool.query('SELECT status FROM rounds WHERE id = $1', [a.roundId])).rows[0];
  assert.equal(row.status, 'finished');
  assert.equal((await call('/api/me', { token })).json.stats.roundsPlayed, 0);
  assert.equal((await call('/api/round/start', { token, body: { difficulty: 'godlike' } })).status, 400);
});

test('leaderboard: real data, sorting, tie-breaks, my position beyond top 100, accuracy threshold', async () => {
  // seed 105 players directly in the DB with deterministic stats
  await pool.query('TRUNCATE users CASCADE');
  for (let i = 1; i <= 105; i++) {
    const u = await pool.query(`INSERT INTO users (telegram_id, public_id, first_name) VALUES ($1,$2,$3) RETURNING id`, [9000 + i, 'SC-T' + String(i).padStart(5, '0'), 'P' + i]);
    // hits descending with i; streak ascending with i; accuracy varies
    await pool.query('INSERT INTO user_stats (user_id, hits, misses, best_streak) VALUES ($1,$2,$3,$4)', [u.rows[0].id, 1000 - i, i % 7 === 0 ? 5 : 200, i]);
  }
  const me = await login(777, 'Me');
  let lb = (await call('/api/leaderboard?sort=hits', { token: me.token })).json;
  assert.equal(lb.top.length, 100); assert.equal(lb.top[0].name, 'P1'); assert.equal(lb.top[0].rank, 1);
  assert.equal(lb.me, null, 'a player with zero strikes is not ranked');
  // give me stats so I end up outside top-100 on hits
  await pool.query(`UPDATE user_stats SET hits = 3, misses = 1, best_streak = 3 WHERE user_id = (SELECT id FROM users WHERE telegram_id = 777)`);
  lb = (await call('/api/leaderboard?sort=hits', { token: me.token })).json;
  assert.equal(lb.top.length, 100); assert.equal(lb.me.rank, 106); assert.equal(lb.me.isMe, true);
  lb = (await call('/api/leaderboard?sort=streak', { token: me.token })).json;
  assert.equal(lb.top[0].name, 'P105'); assert.equal(lb.top[0].bestStreak, 105);
  lb = (await call('/api/leaderboard?sort=accuracy', { token: me.token })).json;
  assert.ok(lb.top[0].accuracy >= lb.top[1].accuracy);
  assert.equal(lb.me, null, 'accuracy needs >= 20 strikes');
  assert.equal(lb.top[0].accuracy > 0.97, true);
  assert.equal((await call('/api/leaderboard?sort=evil;drop')).status, 400);
  // public (no token) works, never leaks telegram ids
  const pub = await call('/api/leaderboard?sort=hits');
  assert.equal(pub.status, 200); assert.ok(!JSON.stringify(pub.json).includes('9001'));
});

test('static files + SPA fallback + traversal protection', async () => {
  const idx = await fetch(BASE + '/'); assert.equal(idx.status, 200);
  assert.match(await idx.text(), /<div id="root">/);
  assert.equal((await fetch(BASE + '/some/route')).status, 200);
  const t = await fetch(BASE + '/..%2f..%2fetc/passwd'); assert.ok((await t.text()).includes('<div id="root">'));
});

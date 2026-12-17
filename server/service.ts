import { randomInt } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool, tx } from './db';
import { config } from './config';
import type { TgUser } from './security';
import { COSMETICS, type CosmeticCategory } from '../shared/cosmetics';
import {
  ACHIEVEMENTS, DIFFICULTIES, MIN_STRIKES_FOR_ROUND, SHOVEL_MAX, SHOVEL_MIN, SHOVEL_SPEED_SERVER_MAX, SHOVEL_START,
  TargetPath, minStrikeGap, resolveStrike, type Difficulty,
} from '../shared/sim';

export class ApiError extends Error {
  constructor(public status: number, public code: string, public extra: Record<string, unknown> = {}) { super(code); }
}

const ID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newPublicId = () => 'SC-' + Array.from({ length: 6 }, () => ID_ALPHABET[randomInt(ID_ALPHABET.length)]).join('');

/* ------------------------------------------------------------------ users */

export async function upsertUser(u: TgUser): Promise<{ id: number; created: boolean }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await pool.query(
        `INSERT INTO users (telegram_id, public_id, first_name, last_name, username, photo_url, language_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (telegram_id) DO UPDATE SET
           first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, username = EXCLUDED.username,
           photo_url = COALESCE(EXCLUDED.photo_url, users.photo_url),
           language_code = EXCLUDED.language_code, last_seen_at = now()
         RETURNING id, (xmax = 0) AS created`,
        [u.id, newPublicId(), (u.first_name || '').slice(0, 64), u.last_name?.slice(0, 64) ?? null,
         u.username?.slice(0, 64) ?? null, u.photo_url?.slice(0, 512) ?? null, u.language_code?.slice(0, 8) ?? null],
      );
      const id = Number(r.rows[0].id);
      await pool.query('INSERT INTO user_stats (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [id]);
      return { id, created: r.rows[0].created };
    } catch (e: any) {
      if (e?.code === '23505' && String(e.constraint || e.detail || '').includes('public_id')) continue; // ID collision, retry
      throw e;
    }
  }
  throw new ApiError(500, 'id_generation_failed');
}


const TITLE_DEFS = [
  { id:'tester', label:'🧪 ТЕСТЕР', test:(s:any)=>s.isTester },
  { id:'champion', label:'🏆 ЧЕМПИОН', test:(s:any)=>s.wins>=25 },
  { id:'arena', label:'⚔️ ВОИН АРЕНЫ', test:(s:any)=>s.matches>=100 },
  { id:'diamond', label:'💎 АЛМАЗ', test:(s:any)=>s.elo>=1800 },
  { id:'sniper', label:'🎯 СНАЙПЕР', test:(s:any)=>s.hits>=1000 },
  { id:'unstoppable', label:'🔥 НЕПОБЕДИМЫЙ', test:(s:any)=>s.bestWinStreak>=10 },
  { id:'legend', label:'👑 ЛЕГЕНДА', test:(s:any)=>s.achievements>=15 },
  { id:'veteran', label:'⭐ ВЕТЕРАН', test:(s:any)=>s.rounds>=100 },
];
function getUnlockedTitles(stats:any) { return TITLE_DEFS.filter(t=>t.test(stats)).map(({id,label})=>({id,label})); }
export async function equipTitle(userId:number, titleId:string) {
  const profile=await getProfile(userId);
  if(titleId!=='none' && !profile.titles.some((t:any)=>t.id===titleId)) throw new ApiError(403,'title_locked');
  await pool.query('UPDATE users SET selected_title=$2 WHERE id=$1',[userId,titleId==='none'?null:titleId]);
  return getProfile(userId);
}

export async function getProfile(userId: number) {
  const r = await pool.query(
    `SELECT u.public_id, u.referral_code, u.is_tester, u.selected_title, u.first_name, u.last_name, u.username, u.photo_url, u.language_code, u.created_at,
            s.hits, s.misses, s.best_streak, s.rounds_played, s.coins, s.play_time_ms,
            COALESCE(ps.elo,1000)::int AS pvp_elo, COALESCE(ps.peak_elo,1000)::int AS pvp_peak_elo,
            COALESCE(ps.wins,0)::int AS pvp_wins, COALESCE(ps.losses,0)::int AS pvp_losses,
            COALESCE(ps.draws,0)::int AS pvp_draws, COALESCE(ps.matches_played,0)::int AS pvp_matches,
            COALESCE(ps.win_streak,0)::int AS pvp_win_streak, COALESCE(ps.best_win_streak,0)::int AS pvp_best_win_streak
       FROM users u JOIN user_stats s ON s.user_id = u.id
       LEFT JOIN pvp_stats ps ON ps.user_id = u.id WHERE u.id = $1`, [userId]);
  if (!r.rows.length) throw new ApiError(404, 'user_not_found');
  const p = r.rows[0];
  const activeTime = await pool.query(
    `SELECT COALESCE(SUM(GREATEST(0,
       EXTRACT(EPOCH FROM (COALESCE(paused_at, last_activity_at) - started_at)) * 1000
       - paused_total_ms)), 0)::bigint AS ms
       FROM rounds WHERE user_id = $1 AND status = 'active'`, [userId]);
  const ach = await pool.query('SELECT code, unlocked_at FROM achievements WHERE user_id = $1', [userId]);
  const owned = await pool.query('SELECT item_id FROM user_cosmetics WHERE user_id = $1', [userId]);
  const equipped = await pool.query('SELECT category, item_id FROM equipped_cosmetics WHERE user_id = $1', [userId]);
  const total = p.hits + p.misses;
  return {
    id: p.public_id,
    titles: getUnlockedTitles({ isTester: p.is_tester, hits: Number(p.hits), bestStreak: Number(p.best_streak), elo: Number(p.pvp_elo), wins: Number(p.pvp_wins), matches: Number(p.pvp_matches), bestWinStreak: Number(p.pvp_best_win_streak), achievements: ach.rows.length, rounds: Number(p.rounds_played) }),
    selectedTitle: p.selected_title || (p.is_tester ? 'tester' : null),
    referralCode: p.referral_code,
    firstName: p.first_name, lastName: p.last_name, username: p.username, photoUrl: p.photo_url,
    language: p.language_code, registeredAt: p.created_at,
    stats: {
      hits: p.hits, misses: p.misses, bestStreak: p.best_streak, roundsPlayed: p.rounds_played,
      totalStrikes: total, accuracy: total ? p.hits / total : 0,
      playTimeMs: Number(p.play_time_ms) + Number(activeTime.rows[0]?.ms ?? 0),
    },
    pvp: {
      elo: p.pvp_elo, peakElo: p.pvp_peak_elo, wins: p.pvp_wins, losses: p.pvp_losses,
      draws: p.pvp_draws, matchesPlayed: p.pvp_matches, winStreak: p.pvp_win_streak,
      bestWinStreak: p.pvp_best_win_streak,
    },
    achievements: ach.rows.map((a) => ({ code: a.code, unlockedAt: a.unlocked_at })),
    coins: Number(p.coins),
    ownedCosmetics: ['shovel_basic', 'char_basic', ...owned.rows.map((x) => x.item_id)],
    equippedCosmetics: {
      shovel: equipped.rows.find((x) => x.category === 'shovel')?.item_id ?? 'shovel_basic',
      character: equipped.rows.find((x) => x.category === 'character')?.item_id ?? 'char_basic',
      background: equipped.rows.find((x) => x.category === 'background')?.item_id ?? 'bg_basic',
    },
  };
}

/* ----------------------------------------------------------- achievements */

async function cosmeticCoinMultiplier(c: PoolClient, userId: number): Promise<number> {
  const r = await c.query(
    "SELECT category, item_id FROM equipped_cosmetics WHERE user_id = $1 AND category IN ('shovel', 'background')",
    [userId],
  );
  const shovelId = r.rows.find((x) => x.category === 'shovel')?.item_id ?? 'shovel_basic';
  const backgroundId = r.rows.find((x) => x.category === 'background')?.item_id ?? 'bg_basic';
  const shovel = COSMETICS.find((x) => x.id === shovelId);
  const background = COSMETICS.find((x) => x.id === backgroundId);
  const characterId = (await c.query("SELECT item_id FROM equipped_cosmetics WHERE user_id=$1 AND category='character'", [userId])).rows[0]?.item_id ?? 'char_basic';
  const character = COSMETICS.find((x) => x.id === characterId);
  const event = await c.query("SELECT 1 FROM admin_events WHERE id=1 AND event_key='double_coins' AND ends_at>now()");
  const cosmetic = 1 + ((shovel?.bonusPercent ?? 0) + (background?.bonusPercent ?? 0) + (character?.bonusPercent ?? 0)) / 100;
  return cosmetic * (event.rowCount ? 2 : 1);
}

/** Apply the equipped shovel bonus without losing fractional coins on small rewards. */
async function awardCoinsWithShovelBonus(c: PoolClient, userId: number, baseCoins: number): Promise<number> {
  if (baseCoins <= 0) return 0;
  const [multiplier, stats] = await Promise.all([
    cosmeticCoinMultiplier(c, userId),
    c.query('SELECT coin_bonus_remainder FROM user_stats WHERE user_id = $1 FOR UPDATE', [userId]),
  ]);
  const exact = baseCoins * multiplier + Number(stats.rows[0]?.coin_bonus_remainder ?? 0);
  const whole = Math.floor(exact + 1e-9);
  const remainder = Number((exact - whole).toFixed(4));
  await c.query(
    'UPDATE user_stats SET coins = coins + $2, coin_bonus_remainder = $3, updated_at = now() WHERE user_id = $1',
    [userId, whole, remainder],
  );
  return whole;
}

async function awardAchievements(c: PoolClient, userId: number): Promise<string[]> {
  const s = (await c.query('SELECT hits, misses, best_streak, rounds_played, coins FROM user_stats WHERE user_id = $1', [userId])).rows[0];
  const eligible = ACHIEVEMENTS.filter((a) => Number(s[a.metric]) >= a.goal).map((a) => a.code);
  if (!eligible.length) return [];
  const r = await c.query(
    `INSERT INTO achievements (user_id, code) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING RETURNING code`,
    [userId, eligible]);
  // Pay every unlocked achievement once, including older achievements earned before this update.
  const rewardCodes = ACHIEVEMENTS.map((a) => a.code);
  const multiplier = await cosmeticCoinMultiplier(c, userId);
  const rewardValues = ACHIEVEMENTS.map((a) => Math.round(({ easy: 100, normal: 250, hard: 500, epic: 1000, legendary: 2000, secret: 3000 }[a.tier]) * multiplier));
  const paid = await c.query(
    `INSERT INTO achievement_rewards (user_id, code, coins_awarded)
       SELECT $1, x.code, x.coins
         FROM unnest($2::text[], $3::int[]) AS x(code, coins)
         JOIN achievements a ON a.user_id = $1 AND a.code = x.code
       ON CONFLICT (user_id, code) DO NOTHING
       RETURNING coins_awarded`,
    [userId, rewardCodes, rewardValues]);
  const rewardTotal = paid.rows.reduce((sum, row) => sum + Number(row.coins_awarded), 0);
  if (rewardTotal > 0) {
    await c.query('UPDATE user_stats SET coins = coins + $2, updated_at = now() WHERE user_id = $1', [userId, rewardTotal]);
  }
  return r.rows.map((x) => x.code);
}

/* ------------------------------------------------------------------ rounds */

async function closeRound(c: PoolClient, round: any, endedAt = new Date()): Promise<string[]> {
  if (round.status !== 'active') return [];
  const endMs = Math.max(new Date(round.started_at).getTime(), endedAt.getTime());
  const currentPauseMs = round.paused_at ? Math.max(0, endMs - new Date(round.paused_at).getTime()) : 0;
  const elapsedMs = Math.max(0, endMs - new Date(round.started_at).getTime() - Number(round.paused_total_ms) - currentPauseMs);
  await c.query(`UPDATE rounds SET status = 'finished', ended_at = $2, paused_at = NULL WHERE id = $1`, [round.id, endedAt]);
  await c.query('UPDATE user_stats SET play_time_ms = play_time_ms + $2, updated_at = now() WHERE user_id = $1', [round.user_id, Math.round(elapsedMs)]);
  if (round.strikes >= MIN_STRIKES_FOR_ROUND) {
    await c.query('UPDATE user_stats SET rounds_played = rounds_played + 1, updated_at = now() WHERE user_id = $1', [round.user_id]);
    await awardCoinsWithShovelBonus(c, Number(round.user_id), 10);
    return awardAchievements(c, Number(round.user_id));
  }
  return [];
}

export async function startRound(userId: number, difficulty: string) {
  if (!DIFFICULTIES.includes(difficulty as Difficulty)) throw new ApiError(400, 'bad_difficulty');
  return tx(async (c) => {
    const old = await c.query(`SELECT * FROM rounds WHERE user_id = $1 AND status = 'active' FOR UPDATE`, [userId]);
    let unlocked: string[] = [];
    for (const r of old.rows) unlocked = unlocked.concat(await closeRound(c, r));
    const seed = randomInt(1, 2 ** 31 - 1);
    const r = await c.query(
      `INSERT INTO rounds (user_id, difficulty, seed, last_x) VALUES ($1,$2,$3,$4) RETURNING id`,
      [userId, difficulty, seed, SHOVEL_START]);
    return { roundId: r.rows[0].id as string, seed, difficulty, newAchievements: unlocked };
  });
}

async function lockRound(c: PoolClient, roundId: string, userId: number) {
  if (typeof roundId !== 'string' || !/^[0-9a-f-]{36}$/i.test(roundId)) throw new ApiError(400, 'bad_round');
  const r = await c.query('SELECT * FROM rounds WHERE id = $1 AND user_id = $2 FOR UPDATE', [roundId, userId]);
  if (!r.rows.length) throw new ApiError(404, 'round_not_found');
  return r.rows[0];
}

/** Game time (ms) as the server sees it: wall time since start minus paused time. */
const serverGameTime = (r: any, now = Date.now()): number => {
  const started = new Date(r.started_at).getTime();
  const pausedNow = r.paused_at ? now - new Date(r.paused_at).getTime() : 0;
  return now - started - Number(r.paused_total_ms) - pausedNow;
};

export async function strike(userId: number, body: { roundId: string; n: number; t: number; x: number }) {
  const { roundId, n } = body;
  const t = Math.round(Number(body.t));
  const x = Number(body.x);
  if (!Number.isInteger(n) || n < 1 || !Number.isFinite(t) || !Number.isFinite(x)) throw new ApiError(400, 'bad_input');

  return tx(async (c) => {
    const r = await lockRound(c, roundId, userId);
    if (r.status !== 'active') throw new ApiError(409, 'round_finished');
    const d = r.difficulty as Difficulty;

    // Idempotent retry of an already-counted strike: return the stored verdict, count nothing twice.
    if (n <= r.strikes) {
      const old = await c.query('SELECT hit, impact_x FROM strikes WHERE round_id = $1 AND idx = $2', [roundId, n]);
      return summary(c, userId, r, n, old.rows[0]?.hit ?? false, old.rows[0]?.impact_x ?? 0, [], true);
    }
    if (n !== r.strikes + 1) throw new ApiError(409, 'out_of_order', { expected: r.strikes + 1 });
    if (r.paused_at) throw new ApiError(409, 'paused');
    if (r.strikes >= config.maxStrikesPerRound) throw new ApiError(409, 'round_full');

    const now = Date.now();
    const sT = serverGameTime(r, now);
    if (t < 0 || t > sT + 300 || t < sT - 4000) throw new ApiError(409, 'clock', { serverT: sT });
    if (r.strikes > 0 && t < r.last_t + minStrikeGap(d)) throw new ApiError(409, 'too_fast');
    if (x < SHOVEL_MIN - 1e-6 || x > SHOVEL_MAX + 1e-6) throw new ApiError(400, 'bad_position');
    const maxMove = (SHOVEL_SPEED_SERVER_MAX * (t - r.last_t)) / 1000 + 0.04;
    if (Math.abs(x - r.last_x) > maxMove) throw new ApiError(409, 'shovel_teleport');

    // The decisive part: the server replays the deterministic simulation itself.
    const res = resolveStrike(new TargetPath(r.seed, d), d, t, x);
    const streak = res.hit ? r.streak + 1 : 0;
    const best = Math.max(r.best_streak, streak);

    await c.query('INSERT INTO strikes (round_id, idx, t_ms, shovel_x, impact_x, hit) VALUES ($1,$2,$3,$4,$5,$6)',
      [roundId, n, t, x, res.targetX, res.hit]);
    const upd = await c.query(
      `UPDATE rounds SET strikes = strikes + 1, hits = hits + $2, misses = misses + $3, streak = $4, best_streak = $5,
              last_t = $6, last_x = $7, last_activity_at = now() WHERE id = $1 RETURNING *`,
      [roundId, res.hit ? 1 : 0, res.hit ? 0 : 1, streak, best, t, x]);
    await c.query(
      `UPDATE user_stats SET hits = hits + $2, misses = misses + $3, best_streak = GREATEST(best_streak, $4), updated_at = now()
        WHERE user_id = $1`,
      [userId, res.hit ? 1 : 0, res.hit ? 0 : 1, streak]);
    if (res.hit) await awardCoinsWithShovelBonus(c, userId, 2);
    const unlocked = await awardAchievements(c, userId);
    return summary(c, userId, upd.rows[0], n, res.hit, res.targetX, unlocked, false, sT);
  });
}

async function summary(c: PoolClient, userId: number, r: any, n: number, hit: boolean, impactX: number,
                       newAchievements: string[], replay: boolean, serverT?: number) {
  const s = (await c.query('SELECT hits, misses, best_streak, rounds_played FROM user_stats WHERE user_id = $1', [userId])).rows[0];
  return {
    n, hit, impactX, replay, serverT,
    round: { strikes: r.strikes, hits: r.hits, misses: r.misses, streak: r.streak, bestStreak: r.best_streak },
    stats: { hits: s.hits, misses: s.misses, bestStreak: s.best_streak, roundsPlayed: s.rounds_played },
    newAchievements,
  };
}

/** Keep an active session alive even while the player is not throwing the shovel. */
export async function heartbeatRound(userId: number, roundId: string) {
  return tx(async (c) => {
    const r = await lockRound(c, roundId, userId);
    if (r.status === 'active' && !r.paused_at) {
      await c.query('UPDATE rounds SET last_activity_at = now() WHERE id = $1', [roundId]);
    }
    return { ok: true };
  });
}

export async function setPaused(userId: number, roundId: string, paused: boolean) {
  return tx(async (c) => {
    const r = await lockRound(c, roundId, userId);
    if (r.status !== 'active') throw new ApiError(409, 'round_finished');
    if (paused && !r.paused_at) {
      await c.query('UPDATE rounds SET paused_at = now(), last_activity_at = now() WHERE id = $1', [roundId]);
    } else if (!paused && r.paused_at) {
      await c.query(
        `UPDATE rounds SET paused_total_ms = paused_total_ms + (extract(epoch FROM (now() - paused_at)) * 1000)::bigint,
                paused_at = NULL, last_activity_at = now() WHERE id = $1`, [roundId]);
    }
    const u = (await c.query('SELECT * FROM rounds WHERE id = $1', [roundId])).rows[0];
    return { paused: !!u.paused_at, serverT: serverGameTime(u) };
  });
}

export async function finishRound(userId: number, roundId: string) {
  return tx(async (c) => {
    const r = await lockRound(c, roundId, userId);
    const newAchievements = await closeRound(c, r);
    return { finished: true, newAchievements };
  });
}

/** Closes rounds nobody touched for a while (tab killed, phone locked, ...). */
export async function sweepStaleRounds(): Promise<number> {
  const stale = await pool.query(
    `SELECT id, user_id FROM rounds WHERE status = 'active' AND paused_at IS NULL
        AND last_activity_at < now() - ($1 || ' milliseconds')::interval LIMIT 200`, [String(config.roundIdleMs)]);
  const paused = await pool.query(
    `SELECT id, user_id FROM rounds WHERE status = 'active' AND paused_at IS NOT NULL
        AND last_activity_at < now() - interval '1 hour' LIMIT 200`);
  let n = 0;
  for (const row of [...stale.rows, ...paused.rows]) {
    await tx(async (c) => {
      const r = await c.query('SELECT * FROM rounds WHERE id = $1 FOR UPDATE', [row.id]);
      if (r.rows[0]) {
        const round = r.rows[0];
        const endAt = round.paused_at ? new Date(round.paused_at) : new Date(round.last_activity_at);
        await closeRound(c, round, endAt); n++;
      }
    });
  }
  return n;
}

/* ------------------------------------------------------------- leaderboard */

export type Sort = 'hits' | 'streak' | 'accuracy' | 'pvp';
export const MIN_STRIKES_FOR_ACCURACY = 20;

const ORDER: Record<Sort, string> = {
  hits: 'hits DESC, best_streak DESC, id ASC',
  streak: 'best_streak DESC, hits DESC, id ASC',
  accuracy: 'accuracy DESC, hits DESC, id ASC',
  pvp: 'elo DESC, wins DESC, matches_played DESC, id ASC',
};

export async function leaderboard(userId: number | null, sort: Sort) {
  if (!ORDER[sort]) throw new ApiError(400, 'bad_sort');
  const minTotal = sort === 'accuracy' ? MIN_STRIKES_FOR_ACCURACY : sort === 'pvp' ? 0 : 1;
  const r = await pool.query(
    `WITH base AS (
       SELECT u.id, u.public_id, u.first_name, u.last_name, u.username, u.photo_url, u.is_tester, u.selected_title,
              s.hits, s.misses, s.best_streak, s.play_time_ms,
              COALESCE(ps.elo,1000)::int AS elo, COALESCE(ps.wins,0)::int AS wins,
              COALESCE(ps.losses,0)::int AS losses, COALESCE(ps.draws,0)::int AS draws,
              COALESCE(ps.matches_played,0)::int AS matches_played,
              s.hits::float8 / NULLIF(s.hits + s.misses, 0) AS accuracy,
              COALESCE(active.ms, 0) AS active_play_time_ms
         FROM user_stats s JOIN users u ON u.id = s.user_id
         LEFT JOIN pvp_stats ps ON ps.user_id = u.id
         LEFT JOIN LATERAL (
           SELECT GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(rr.paused_at, rr.last_activity_at) - rr.started_at)) * 1000 - rr.paused_total_ms)::bigint AS ms
             FROM rounds rr WHERE rr.user_id = s.user_id AND rr.status = 'active'
            ORDER BY rr.started_at DESC LIMIT 1
         ) active ON TRUE
        WHERE s.hits + s.misses >= $2 AND ($3::boolean = false OR COALESCE(ps.matches_played,0) > 0)),
     ranked AS (
       SELECT base.*, ROW_NUMBER() OVER (ORDER BY ${ORDER[sort]}) AS rank FROM base)
     SELECT * FROM ranked WHERE rank <= 100 OR id = $1 ORDER BY rank`, [userId, minTotal, sort === 'pvp']);
  const map = (x: any) => ({
    rank: Number(x.rank), id: x.public_id, name: [x.first_name, x.last_name].filter(Boolean).join(' ') || x.username || 'Player',
    username: x.username, photoUrl: x.photo_url, title: x.selected_title || (x.is_tester ? 'tester' : null), hits: x.hits, misses: x.misses, bestStreak: x.best_streak,
    accuracy: x.accuracy ?? 0, playTimeMs: Number(x.play_time_ms) + Number(x.active_play_time_ms ?? 0),
    elo: Number(x.elo), wins: Number(x.wins), losses: Number(x.losses), draws: Number(x.draws), matchesPlayed: Number(x.matches_played),
    isMe: userId !== null && Number(x.id) === userId,
  });
  const rows = r.rows.map(map);
  return {
    sort, minStrikesForAccuracy: MIN_STRIKES_FOR_ACCURACY,
    top: rows.filter((x) => x.rank <= 100),
    me: rows.find((x) => x.isMe) ?? null,
  };
}

/* --------------------------------------------------------------- cosmetics */
export async function buyCosmetic(userId: number, itemId: string) {
  const item = COSMETICS.find((x) => x.id === itemId);
  if (!item) throw new ApiError(404, 'cosmetic_not_found');
  return tx(async (c) => {
    await c.query('SELECT user_id FROM user_stats WHERE user_id = $1 FOR UPDATE', [userId]);
    if (item.id.startsWith('event_')) {
      const active = await c.query("SELECT 1 FROM admin_events WHERE id=1 AND event_key='kabeljon_abuse' AND ends_at>now()");
      if (!active.rowCount) throw new ApiError(409, 'event_not_active');
    }
    const existing = await c.query('SELECT 1 FROM user_cosmetics WHERE user_id = $1 AND item_id = $2', [userId, item.id]);
    if (item.price === 0 || existing.rowCount) throw new ApiError(409, 'already_owned');
    const wallet = (await c.query('SELECT coins FROM user_stats WHERE user_id = $1', [userId])).rows[0];
    if (!wallet || Number(wallet.coins) < item.price) throw new ApiError(409, 'not_enough_coins');
    await c.query('UPDATE user_stats SET coins = coins - $2, updated_at = now() WHERE user_id = $1', [userId, item.price]);
    await c.query('INSERT INTO user_cosmetics (user_id, item_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [userId, item.id]);
    return { ok: true };
  });
}

export async function equipCosmetic(userId: number, itemId: string) {
  const item = COSMETICS.find((x) => x.id === itemId);
  if (!item) throw new ApiError(404, 'cosmetic_not_found');
  return tx(async (c) => {
    if (item.price > 0) {
      const own = await c.query('SELECT 1 FROM user_cosmetics WHERE user_id = $1 AND item_id = $2', [userId, item.id]);
      if (!own.rowCount) throw new ApiError(403, 'cosmetic_not_owned');
    }
    await c.query('INSERT INTO equipped_cosmetics (user_id, category, item_id) VALUES ($1,$2,$3) ON CONFLICT (user_id, category) DO UPDATE SET item_id = EXCLUDED.item_id, updated_at = now()', [userId, item.category as CosmeticCategory, item.id]);
    return { ok: true, profile: await getProfile(userId) };
  });
}


/* --------------------------------------------------------------- PVP Arena */
export async function pvpJoinQueue(userId: number) {
  return tx(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(7142026)');
    const active = await db.query(
      "SELECT id FROM pvp_matches WHERE status='active' AND (player1_id=$1 OR player2_id=$1) ORDER BY started_at DESC LIMIT 1",
      [userId]);
    if (active.rowCount) return { status: 'matched', matchId: active.rows[0].id };
    await db.query('INSERT INTO pvp_stats(user_id) VALUES($1) ON CONFLICT DO NOTHING', [userId]);
    const opponent = await db.query(
      "SELECT q.user_id FROM pvp_queue q JOIN pvp_stats ps ON ps.user_id=q.user_id WHERE q.user_id<>$1 AND q.joined_at>now()-interval '3 minutes' ORDER BY q.joined_at ASC LIMIT 1 FOR UPDATE OF q",
      [userId]);
    if (!opponent.rowCount) {
      await db.query('INSERT INTO pvp_queue(user_id) VALUES($1) ON CONFLICT(user_id) DO UPDATE SET joined_at=now()', [userId]);
      return { status: 'searching' };
    }
    const otherId = Number(opponent.rows[0].user_id);
    await db.query('DELETE FROM pvp_queue WHERE user_id IN ($1,$2)', [userId, otherId]);
    const match = await db.query(
      "INSERT INTO pvp_matches(player1_id,player2_id) VALUES($1,$2) RETURNING id,started_at,ends_at",
      [otherId,userId]);
    return { status: 'matched', matchId: match.rows[0].id };
  });
}

export async function pvpCancelQueue(userId: number) {
  await pool.query('DELETE FROM pvp_queue WHERE user_id=$1', [userId]);
  return { ok: true };
}

async function pvpFinishIfDue(db: PoolClient, matchId: string) {
  const row = await db.query('SELECT * FROM pvp_matches WHERE id=$1 FOR UPDATE', [matchId]);
  if (!row.rowCount) throw new ApiError(404,'pvp_match_not_found');
  const m = row.rows[0];
  if (m.status !== 'active') return m;
  if (new Date(m.ends_at).getTime() > Date.now()) return m;
  if (Number(m.hits1) === Number(m.hits2)) {
    const rounds = Number(m.overtime_rounds) + 1;
    await db.query("UPDATE pvp_matches SET overtime_rounds=$2,ends_at=now()+interval '30 seconds' WHERE id=$1", [matchId,rounds]);
    return (await db.query('SELECT * FROM pvp_matches WHERE id=$1',[matchId])).rows[0];
  }
  const p1=Number(m.player1_id), p2=Number(m.player2_id);
  const h1=Number(m.hits1), h2=Number(m.hits2);
  const winner=h1>h2?p1:p2, loser=winner===p1?p2:p1;
  const stats=await db.query('SELECT user_id,elo,matches_played FROM pvp_stats WHERE user_id=ANY($1::bigint[]) FOR UPDATE',[[p1,p2]]);
  const s1=stats.rows.find(x=>Number(x.user_id)===p1) || {elo:1000,matches_played:0};
  const s2=stats.rows.find(x=>Number(x.user_id)===p2) || {elo:1000,matches_played:0};
  const expected1=1/(1+Math.pow(10,(Number(s2.elo)-Number(s1.elo))/400));
  const expected2=1-expected1;
  const margin=Math.min(1.5,1+Math.min(0.5,Math.abs(h1-h2)/20));
  const k1=Number(s1.matches_played)<10?40:32, k2=Number(s2.matches_played)<10?40:32;
  const score1=winner===p1?1:0, score2=1-score1;
  const d1=Math.max(-60,Math.round(k1*margin*(score1-expected1)));
  const d2=Math.max(-60,Math.round(k2*margin*(score2-expected2)));
  await db.query("INSERT INTO pvp_stats(user_id) VALUES($1),($2) ON CONFLICT DO NOTHING",[p1,p2]);
  await db.query(
    `UPDATE pvp_stats SET elo=GREATEST(0,elo+$2),peak_elo=GREATEST(peak_elo,GREATEST(0,elo+$2)),
      wins=wins+$3,losses=losses+$4,draws=draws+0,matches_played=matches_played+1,
      win_streak=CASE WHEN $3=1 THEN win_streak+1 ELSE 0 END,
      best_win_streak=GREATEST(best_win_streak,CASE WHEN $3=1 THEN win_streak+1 ELSE 0 END),updated_at=now()
      WHERE user_id=$1`,
    [p1,d1,winner===p1?1:0,winner===p2?1:0]);
  await db.query(
    `UPDATE pvp_stats SET elo=GREATEST(0,elo+$2),peak_elo=GREATEST(peak_elo,GREATEST(0,elo+$2)),
      wins=wins+$3,losses=losses+$4,draws=draws+0,matches_played=matches_played+1,
      win_streak=CASE WHEN $3=1 THEN win_streak+1 ELSE 0 END,
      best_win_streak=GREATEST(best_win_streak,CASE WHEN $3=1 THEN win_streak+1 ELSE 0 END),updated_at=now()
      WHERE user_id=$1`,
    [p2,d2,winner===p2?1:0,winner===p1?1:0]);
  await db.query("UPDATE pvp_matches SET status='finished',winner_id=$2,elo_delta1=$3,elo_delta2=$4,finished_at=now() WHERE id=$1",
    [matchId,winner,d1,d2]);
  return (await db.query('SELECT * FROM pvp_matches WHERE id=$1',[matchId])).rows[0];
}

export async function pvpCreateInvite(userId:number) {
  return tx(async db=>{
    await db.query("UPDATE pvp_invites SET status='expired' WHERE status='pending' AND expires_at<=now()");
    const active=await db.query("SELECT 1 FROM pvp_matches WHERE status='active' AND (player1_id=$1 OR player2_id=$1) LIMIT 1",[userId]);
    if(active.rowCount)throw new ApiError(409,'pvp_already_in_match');
    await db.query('DELETE FROM pvp_queue WHERE user_id=$1',[userId]);
    await db.query("UPDATE pvp_invites SET status='cancelled' WHERE inviter_id=$1 AND status='pending'",[userId]);
    const code=Array.from({length:8},()=> 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');
    const r=await db.query("INSERT INTO pvp_invites(code,inviter_id) VALUES($1,$2) RETURNING code,expires_at",[code,userId]);
    return {code:r.rows[0].code,expiresAt:r.rows[0].expires_at};
  });
}

export async function pvpAcceptInvite(userId:number,code:string) {
  const normalized=String(code||'').trim().toUpperCase();
  if(!/^[A-HJ-NP-Z2-9]{8}$/.test(normalized))throw new ApiError(400,'bad_invite_code');
  return tx(async db=>{
    const r=await db.query("SELECT * FROM pvp_invites WHERE code=$1 FOR UPDATE",[normalized]);
    if(!r.rowCount)throw new ApiError(404,'pvp_invite_not_found');
    const invite=r.rows[0];
    if(Number(invite.inviter_id)===userId)throw new ApiError(400,'pvp_invite_self');
    if(invite.status!=='pending'||new Date(invite.expires_at).getTime()<=Date.now())throw new ApiError(410,'pvp_invite_expired');
    const active=await db.query("SELECT 1 FROM pvp_matches WHERE status='active' AND (player1_id=ANY($1::bigint[])) LIMIT 1",[[userId,invite.inviter_id]]);
    if(active.rowCount)throw new ApiError(409,'pvp_already_in_match');
    await db.query('DELETE FROM pvp_queue WHERE user_id=ANY($1::bigint[])',[[userId,invite.inviter_id]]);
    const match=await db.query("INSERT INTO pvp_matches(player1_id,player2_id) VALUES($1,$2) RETURNING id",[invite.inviter_id,userId]);
    await db.query("UPDATE pvp_invites SET status='accepted',invitee_id=$2,match_id=$3,accepted_at=now() WHERE id=$1",[invite.id,userId,match.rows[0].id]);
    return {status:'matched',matchId:match.rows[0].id};
  });
}

export async function pvpHistory(userId:number) {
  const r=await pool.query(
    `SELECT m.id,m.status,m.started_at,m.finished_at,m.hits1,m.hits2,m.winner_id,m.elo_delta1,m.elo_delta2,
            CASE WHEN m.player1_id=$1 THEN p2.first_name ELSE p1.first_name END AS opponent_first_name,
            CASE WHEN m.player1_id=$1 THEN p2.last_name ELSE p1.last_name END AS opponent_last_name,
            CASE WHEN m.player1_id=$1 THEN p2.username ELSE p1.username END AS opponent_username,
            CASE WHEN m.player1_id=$1 THEN m.elo_delta1 ELSE m.elo_delta2 END AS my_elo_delta,
            CASE WHEN m.player1_id=$1 THEN m.hits1 ELSE m.hits2 END AS my_hits,
            CASE WHEN m.player1_id=$1 THEN m.hits2 ELSE m.hits1 END AS opponent_hits,
            CASE WHEN m.winner_id=$1 THEN 'win' WHEN m.winner_id IS NULL THEN 'draw' ELSE 'loss' END AS result
       FROM pvp_matches m
       JOIN users p1 ON p1.id=m.player1_id JOIN users p2 ON p2.id=m.player2_id
      WHERE (m.player1_id=$1 OR m.player2_id=$1) AND m.status='finished'
      ORDER BY m.finished_at DESC NULLS LAST,m.started_at DESC LIMIT 50`,[userId]);
  return {matches:r.rows.map(x=>({
    id:x.id, opponent:[x.opponent_first_name,x.opponent_last_name].filter(Boolean).join(' ')||x.opponent_username||'Игрок',
    opponentUsername:x.opponent_username, result:x.result, myHits:Number(x.my_hits), opponentHits:Number(x.opponent_hits),
    eloDelta:Number(x.my_elo_delta||0), finishedAt:x.finished_at||x.started_at
  }))};
}

export async function pvpMatchState(userId: number, matchId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(matchId)) throw new ApiError(400,'bad_match_id');
  return tx(async db=>{
    const r=await db.query('SELECT * FROM pvp_matches WHERE id=$1 AND (player1_id=$2 OR player2_id=$2) FOR UPDATE',[matchId,userId]);
    if(!r.rowCount) throw new ApiError(404,'pvp_match_not_found');
    const m=await pvpFinishIfDue(db,matchId);
    const one=Number(m.player1_id)===userId;
    const opponentId=one?Number(m.player2_id):Number(m.player1_id);
    const opponent=(await db.query(
      `SELECT u.first_name,u.last_name,u.username,u.photo_url,COALESCE(ps.elo,1000)::int AS elo
         FROM users u LEFT JOIN pvp_stats ps ON ps.user_id=u.id WHERE u.id=$1`,[opponentId]
    )).rows[0];
    const opponentName=[opponent?.first_name,opponent?.last_name].filter(Boolean).join(' ')||opponent?.username||'Игрок';
    return {matchId:m.id,status:m.status,startedAt:m.started_at,endsAt:m.ends_at,overtimeRounds:Number(m.overtime_rounds),
      myHits:Number(one?m.hits1:m.hits2),opponentHits:Number(one?m.hits2:m.hits1),
      opponent:{name:opponentName,username:opponent?.username||null,photoUrl:opponent?.photo_url||null,elo:Number(opponent?.elo||1000)},
      myEloDelta: m.status==='finished'?Number(one?m.elo_delta1:m.elo_delta2):null,
      result:m.status==='finished'?(Number(m.winner_id)===userId?'win':'loss'):null};
  });
}

export async function pvpRegisterHit(userId:number,matchId:string) {
  if(!/^[0-9a-f-]{36}$/i.test(matchId)) throw new ApiError(400,'bad_match_id');
  return tx(async db=>{
    const r=await db.query('SELECT * FROM pvp_matches WHERE id=$1 AND (player1_id=$2 OR player2_id=$2) FOR UPDATE',[matchId,userId]);
    if(!r.rowCount) throw new ApiError(404,'pvp_match_not_found');
    const m=await pvpFinishIfDue(db,matchId);
    if(m.status!=='active') throw new ApiError(409,'pvp_finished');
    const one=Number(m.player1_id)===userId;
    const last=one?m.last_hit1_at:m.last_hit2_at;
    if(last && Date.now()-new Date(last).getTime()<350) throw new ApiError(429,'pvp_too_fast');
    const col=one?'hits1':'hits2', lastCol=one?'last_hit1_at':'last_hit2_at';
    const updated=await db.query(`UPDATE pvp_matches SET ${col}=${col}+1,${lastCol}=now() WHERE id=$1 RETURNING hits1,hits2`,[matchId]);
    return {ok:true,myHits:Number(one?updated.rows[0].hits1:updated.rows[0].hits2),
      opponentHits:Number(one?updated.rows[0].hits2:updated.rows[0].hits1)};
  });
}

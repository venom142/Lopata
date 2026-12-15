/**
 * Deterministic game simulation shared by the browser client and the server.
 *
 * The target's trajectory is a pure function of (seed, difficulty, time).
 * The client only *renders* it and sends strike inputs; the server replays the
 * same function to decide hit / miss, so a modified client cannot forge results.
 */

export type Difficulty = 'easy' | 'normal' | 'hard' | 'expert';
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard', 'expert'];

export interface DiffParams {
  /** crawling speed, field widths per second */
  crawlSpeed: number;
  /** dash ("РИВОК") speed, field widths per second */
  dashSpeed: number;
  crawlDur: [number, number];
  dashDur: [number, number];
  pauseDur: [number, number];
  /** probability that a new movement segment is a dash / a pause */
  dashChance: number;
  pauseChance: number;
  /** probability that the target reverses direction at a new segment */
  turnChance: number;
  /** half width of the hit zone, in field widths */
  hitHalfWidth: number;
  /** shovel fall duration, ms (shorter = faster game tempo) */
  fallMs: number;
  /** ms the shovel stays in the ground + returns upward before next strike is allowed */
  recoverMs: number;
}

export const PARAMS: Record<Difficulty, DiffParams> = {
  easy: {
    // Balanced easy mode: forgiving hit zone, but the target keeps moving at a noticeable pace.
    crawlSpeed: 0.08, dashSpeed: 0.32,
    crawlDur: [850, 1800], dashDur: [180, 270], pauseDur: [650, 1250],
    dashChance: 0.07, pauseChance: 0.34, turnChance: 0.17,
    hitHalfWidth: 0.10, fallMs: 580, recoverMs: 690,
  },
  normal: {
    crawlSpeed: 0.14, dashSpeed: 0.6,
    crawlDur: [600, 1400], dashDur: [200, 320], pauseDur: [400, 1000],
    dashChance: 0.17, pauseChance: 0.24, turnChance: 0.32,
    hitHalfWidth: 0.07, fallMs: 440, recoverMs: 580,
  },
  hard: {
    crawlSpeed: 0.19, dashSpeed: 0.82,
    crawlDur: [450, 1100], dashDur: [180, 300], pauseDur: [250, 700],
    dashChance: 0.24, pauseChance: 0.18, turnChance: 0.45,
    hitHalfWidth: 0.055, fallMs: 370, recoverMs: 500,
  },
  expert: {
    crawlSpeed: 0.25, dashSpeed: 1.05,
    crawlDur: [300, 800], dashDur: [160, 280], pauseDur: [150, 450],
    dashChance: 0.3, pauseChance: 0.12, turnChance: 0.6,
    hitHalfWidth: 0.042, fallMs: 300, recoverMs: 430,
  },
};

export const FIELD_MARGIN = 0.07; // target centre stays within [m, 1-m]
export const SHOVEL_MIN = 0.06;
export const SHOVEL_MAX = 0.94;
export const SHOVEL_START = 0.5;
/** Shovel speed the client uses (field widths / s). Server accepts up to MAX_SERVER. */
export const SHOVEL_SPEED = 0.75;
export const SHOVEL_SPEED_SERVER_MAX = 0.9;

export type Mode = 'crawl' | 'dash' | 'pause';

export interface TargetState {
  /** centre, 0..1 across the field */
  x: number;
  /** visible direction: -1 left, 1 right */
  dir: -1 | 1;
  mode: Mode;
  /** index of the movement segment (changes when a new one starts) */
  seg: number;
}

/** mulberry32 PRNG */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Segment { t0: number; t1: number; u0: number; v: number; mode: Mode }

export class TargetPath {
  private segs: Segment[] = [];
  private rand: () => number;
  private dirSign = 1;
  private readonly L = 1 - 2 * FIELD_MARGIN;
  private readonly p: DiffParams;

  constructor(seed: number, difficulty: Difficulty) {
    this.p = PARAMS[difficulty];
    this.rand = rng(seed);
    this.dirSign = this.rand() < 0.5 ? -1 : 1;
    const u0 = this.rand() * this.L;
    // first segment: short pause so the player sees the scene before it moves
    this.segs.push({ t0: 0, t1: 900, u0, v: 0, mode: 'pause' });
  }

  private between([a, b]: [number, number]) { return a + this.rand() * (b - a); }

  private extend(): void {
    const last = this.segs[this.segs.length - 1];
    const u0 = last.u0 + last.v * ((last.t1 - last.t0) / 1000);
    const r = this.rand();
    let mode: Mode;
    if (r < this.p.pauseChance && last.mode !== 'pause') mode = 'pause';
    else if (r < this.p.pauseChance + this.p.dashChance && last.mode !== 'dash') mode = 'dash';
    else mode = 'crawl';
    if (this.rand() < this.p.turnChance) this.dirSign = -this.dirSign;
    let dur: number, v: number;
    if (mode === 'pause') { dur = this.between(this.p.pauseDur); v = 0; }
    else if (mode === 'dash') { dur = this.between(this.p.dashDur); v = this.dirSign * this.p.dashSpeed; }
    else { dur = this.between(this.p.crawlDur); v = this.dirSign * this.p.crawlSpeed; }
    dur = Math.round(dur);
    this.segs.push({ t0: last.t1, t1: last.t1 + dur, u0, v, mode });
  }

  stateAt(tMs: number): TargetState {
    const t = Math.max(0, tMs);
    while (this.segs[this.segs.length - 1].t1 <= t) this.extend();
    // binary search
    let lo = 0, hi = this.segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.segs[mid].t0 <= t) lo = mid; else hi = mid - 1;
    }
    const s = this.segs[lo];
    const u = s.u0 + s.v * ((t - s.t0) / 1000);
    const L = this.L;
    const m = ((u % (2 * L)) + 2 * L) % (2 * L);
    const rising = m < L;
    const x = FIELD_MARGIN + (rising ? m : 2 * L - m);
    const vis = (rising ? 1 : -1) * (s.v === 0 ? this.lastDirBefore(lo) : Math.sign(s.v));
    return { x, dir: vis >= 0 ? 1 : -1, mode: s.mode, seg: lo };
  }

  /** visible direction while paused = direction of the previous moving segment */
  private lastDirBefore(i: number): number {
    for (let k = i - 1; k >= 0; k--) {
      const s = this.segs[k];
      if (s.v !== 0) {
        const t = s.t1;
        const u = s.u0 + s.v * ((t - s.t0) / 1000);
        const m = ((u % (2 * this.L)) + 2 * this.L) % (2 * this.L);
        return (m < this.L ? 1 : -1) * Math.sign(s.v);
      }
    }
    return 1;
  }
}

export interface StrikeResult {
  hit: boolean;
  impactT: number;
  targetX: number;
  distance: number;
}

/** Decide the outcome of a strike pressed at game-time `t` with the shovel at `shovelX`. */
export function resolveStrike(path: TargetPath, difficulty: Difficulty, t: number, shovelX: number): StrikeResult {
  const p = PARAMS[difficulty];
  const impactT = t + p.fallMs;
  const targetX = path.stateAt(impactT).x;
  const distance = Math.abs(targetX - shovelX);
  return { hit: distance <= p.hitHalfWidth, impactT, targetX, distance };
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Minimum game-time gap between two strikes (fall + recover). */
export const minStrikeGap = (d: Difficulty) => PARAMS[d].fallMs + PARAMS[d].recoverMs - 60;

export const ACHIEVEMENTS = [
  { code: 'first_hit', icon: '🎯', metric: 'hits', goal: 1, tier: 'easy' },
  { code: 'hits_10', icon: '🔟', metric: 'hits', goal: 10, tier: 'easy' },
  { code: 'hits_25', icon: '⭐', metric: 'hits', goal: 25, tier: 'easy' },
  { code: 'streak_3', icon: '🔥', metric: 'best_streak', goal: 3, tier: 'easy' },
  { code: 'streak_5', icon: '⚡', metric: 'best_streak', goal: 5, tier: 'easy' },
  { code: 'misses_25', icon: '🪨', metric: 'misses', goal: 25, tier: 'easy' },
  { code: 'misses_10', icon: '🪨', metric: 'misses', goal: 10, tier: 'easy' },
  { code: 'hits_50', icon: '🌟', metric: 'hits', goal: 50, tier: 'normal' },
  { code: 'hits_100', icon: '💯', metric: 'hits', goal: 100, tier: 'normal' },
  { code: 'hits_250', icon: '🥉', metric: 'hits', goal: 250, tier: 'normal' },
  { code: 'streak_10', icon: '🚀', metric: 'best_streak', goal: 10, tier: 'normal' },
  { code: 'streak_15', icon: '🎯', metric: 'best_streak', goal: 15, tier: 'normal' },
  { code: 'hits_750', icon: '🎯', metric: 'hits', goal: 750, tier: 'normal' },
  { code: 'misses_100', icon: '🧱', metric: 'misses', goal: 100, tier: 'normal' },
  { code: 'misses_50', icon: '🪨', metric: 'misses', goal: 50, tier: 'normal' },
  { code: 'hits_500', icon: '🥈', metric: 'hits', goal: 500, tier: 'hard' },
  { code: 'hits_1000', icon: '🥇', metric: 'hits', goal: 1000, tier: 'hard' },
  { code: 'hits_2500', icon: '💎', metric: 'hits', goal: 2500, tier: 'hard' },
  { code: 'streak_20', icon: '🌪️', metric: 'best_streak', goal: 20, tier: 'hard' },
  { code: 'streak_30', icon: '👑', metric: 'best_streak', goal: 30, tier: 'hard' },
  { code: 'hits_1500', icon: '🥇', metric: 'hits', goal: 1500, tier: 'hard' },
  { code: 'misses_500', icon: '🪨', metric: 'misses', goal: 500, tier: 'hard' },
  { code: 'misses_250', icon: '🧱', metric: 'misses', goal: 250, tier: 'hard' },
  { code: 'hits_5000', icon: '💠', metric: 'hits', goal: 5000, tier: 'epic' },
  { code: 'hits_10000', icon: '🔱', metric: 'hits', goal: 10000, tier: 'epic' },
  { code: 'hits_25000', icon: '🌈', metric: 'hits', goal: 25000, tier: 'epic' },
  { code: 'streak_40', icon: '⚡', metric: 'best_streak', goal: 40, tier: 'epic' },
  { code: 'streak_50', icon: '🐐', metric: 'best_streak', goal: 50, tier: 'epic' },
  { code: 'hits_7500', icon: '💠', metric: 'hits', goal: 7500, tier: 'epic' },
  { code: 'misses_2000', icon: '🧱', metric: 'misses', goal: 2000, tier: 'epic' },
  { code: 'hits_50000', icon: '👑', metric: 'hits', goal: 35000, tier: 'legendary' },
  { code: 'hits_100000', icon: '🐐', metric: 'hits', goal: 50000, tier: 'legendary' },
  { code: 'streak_75', icon: '🔥', metric: 'best_streak', goal: 75, tier: 'legendary' },
  { code: 'streak_100', icon: '💫', metric: 'best_streak', goal: 100, tier: 'legendary' },
  { code: 'hits_20000', icon: '🌟', metric: 'hits', goal: 20000, tier: 'legendary' },
  { code: 'hits_777', icon: '🎰', metric: 'hits', goal: 777, tier: 'secret' },
  { code: 'streak_13', icon: '👁️', metric: 'best_streak', goal: 13, tier: 'secret' },
  { code: 'misses_666', icon: '😈', metric: 'misses', goal: 666, tier: 'secret' },
] as const;
export type AchievementCode = (typeof ACHIEVEMENTS)[number]['code'];
/** A round counts as "played" when it contains at least this many strikes. */
export const MIN_STRIKES_FOR_ROUND = 10;


/** One-time coin rewards for each achievement tier. */
export const ACHIEVEMENT_REWARDS = { easy: 100, normal: 250, hard: 500, epic: 1000, legendary: 2000, secret: 3000 } as const;
export function achievementReward(code: string): number {
  const achievement = ACHIEVEMENTS.find((item) => item.code === code);
  return achievement ? ACHIEVEMENT_REWARDS[achievement.tier] : 0;
}

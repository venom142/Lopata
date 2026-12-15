import { api, ApiError, beaconFinish, type StrikeResp } from '../api';
import type { Difficulty } from '../../shared/sim';

/** A round either lives on the server (verified, saved) or is local-only (guest mode). */
export interface RoundBackend {
  readonly seed: number;
  readonly difficulty: Difficulty;
  readonly persistent: boolean;
  /** Resolves with the server's verdict, or null in guest mode. Rejects with ApiError on a rejected strike. */
  strike(t: number, x: number): Promise<StrikeResp | null>;
  pause(): void;
  resume(): void;
  finish(): Promise<string[]>;
  beacon(): void;
}

export interface StartResult { backend: RoundBackend; newAchievements: string[] }

export async function startRound(difficulty: Difficulty, persistent: boolean): Promise<StartResult> {
  if (!persistent) return { backend: new LocalRound(difficulty), newAchievements: [] };
  const r = await api<{ roundId: string; seed: number; newAchievements: string[] }>('/api/round/start', { difficulty });
  return { backend: new ServerRound(r.roundId, r.seed, difficulty), newAchievements: r.newAchievements };
}

class LocalRound implements RoundBackend {
  readonly seed = 1 + Math.floor(Math.random() * 2 ** 30);
  readonly persistent = false;
  constructor(readonly difficulty: Difficulty) {}
  async strike() { return null; }
  pause() {} resume() {}
  async finish() { return []; }
  beacon() {}
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class ServerRound implements RoundBackend {
  readonly persistent = true;
  private n = 0;
  private chain: Promise<unknown> = Promise.resolve();
  private done = false;
  private paused = false;
  private heartbeatTimer: ReturnType<typeof setInterval>;
  constructor(private id: string, readonly seed: number, readonly difficulty: Difficulty) {
    this.heartbeatTimer = setInterval(() => {
      if (!this.done && !this.paused) {
        void this.enqueue(() => api('/api/round/heartbeat', { roundId: this.id })).catch(() => {});
      }
    }, 15_000);
  }

  /** Requests are strictly serialised so pause → resume → strike reach the server in order. */
  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const p = this.chain.then(job, job);
    this.chain = p.catch(() => {});
    return p;
  }

  strike(t: number, x: number): Promise<StrikeResp> {
    const n = ++this.n; // numbered at press time, so a retry can never be counted twice
    return this.enqueue(async () => {
      for (let attempt = 0; ; attempt++) {
        if (this.done) throw new ApiError(0, 'aborted');
        try {
          return await api<StrikeResp>('/api/round/strike', { roundId: this.id, n, t, x });
        } catch (e) {
          const retryable = e instanceof ApiError && (e.status === 0 || e.status >= 500 || e.status === 429);
          if (!retryable || attempt >= 6) throw e;
          await sleep(400 * (attempt + 1));
        }
      }
    });
  }
  pause() { this.paused = true; void this.enqueue(() => api('/api/round/pause', { roundId: this.id })).catch(() => {}); }
  resume() { this.paused = false; void this.enqueue(() => api('/api/round/resume', { roundId: this.id })).catch(() => {}); }
  async finish() {
    if (this.done) return [];
    this.done = true;
    clearInterval(this.heartbeatTimer);
    try {
      const r = await api<{ newAchievements: string[] }>('/api/round/finish', { roundId: this.id });
      return r.newAchievements;
    } catch { return []; }
  }
  beacon() { if (!this.done) { this.done = true; clearInterval(this.heartbeatTimer); beaconFinish(this.id); } }
}

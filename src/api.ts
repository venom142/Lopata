export interface Stats { hits: number; misses: number; bestStreak: number; roundsPlayed: number; totalStrikes: number; accuracy: number; playTimeMs: number }
export interface PvpHistoryMatch { id:string; opponent:string; opponentUsername:string|null; result:'win'|'loss'|'draw'; myHits:number; opponentHits:number; eloDelta:number; finishedAt:string }\nexport interface PvpStats {
  elo: number; peakElo: number; wins: number; losses: number; draws: number; matchesPlayed: number;
  winStreak: number; bestWinStreak: number;
}
export interface Profile {
  id: string; titles: {id:string;label:string}[]; selectedTitle: string|null; referralCode?: string; firstName: string; lastName: string | null; username: string | null; photoUrl: string | null;
  language: string | null; registeredAt: string; stats: Stats; pvp: PvpStats; achievements: { code: string; unlockedAt: string }[];
  coins: number; ownedCosmetics: string[]; equippedCosmetics: { shovel: string; character: string; background: string };
}
export interface LbRow {
  rank: number; id: string; name: string; title: string|null; username: string | null; photoUrl: string | null;
  hits: number; misses: number; bestStreak: number; accuracy: number; playTimeMs: number; isMe: boolean;
  elo: number; wins: number; losses: number; draws: number; matchesPlayed: number;
}
export interface Leaderboard { sort: string; minStrikesForAccuracy: number; top: LbRow[]; me: LbRow | null }
export interface StrikeResp {
  n: number; hit: boolean; impactX: number; replay: boolean; serverT?: number;
  round: { strikes: number; hits: number; misses: number; streak: number; bestStreak: number };
  stats: { hits: number; misses: number; bestStreak: number; roundsPlayed: number };
  newAchievements: string[];
}

export class ApiError extends Error {
  constructor(public status: number, public code: string, public data: any = {}) { super(code); }
}

let token: string | null = null;
export const setToken = (t: string | null) => { token = t; };
export const getToken = () => token;

export async function api<T>(path: string, body?: unknown, method?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'error', data);
  return data as T;
}

/** Fire-and-forget finish that survives page unload. */
export function beaconFinish(roundId: string): void {
  if (!token) return;
  try {
    const blob = new Blob([JSON.stringify({ roundId, token })], { type: 'application/json' });
    if (!navigator.sendBeacon?.('/api/round/finish', blob)) {
      fetch('/api/round/finish', { method: 'POST', body: blob, keepalive: true }).catch(() => {});
    }
  } catch { /* ignore */ }
}

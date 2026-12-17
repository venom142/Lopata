import {
  PARAMS, SHOVEL_MAX, SHOVEL_MIN, SHOVEL_SPEED, SHOVEL_START, TargetPath, clamp, resolveStrike,
  type Difficulty, type Mode,
} from '../../shared/sim';
import { ApiError, type StrikeResp } from '../api';
import { sfx, playEventHit } from './audio';
import { haptic } from '../telegram';
import { startRound, type RoundBackend } from './round';
import {
  BLADE_HIT_Y, BLADE_IDLE_Y, FEET_Y, H, W, drawScene, makeBackground,
  type Decal, type FloatText, type Particle, type Scene,
} from './draw';

export type Phase = 'loading' | 'idle' | 'falling' | 'impact' | 'returning';
export interface Counters { hits: number; misses: number; streak: number }

export interface Hooks {
  translate(key: 'canvasHit' | 'canvasMiss' | 'canvasDash'): string;
  onCounters(c: Counters): void;
  onPhase(p: Phase): void;
  onPaused(paused: boolean): void;
  onAchievements(codes: string[]): void;
  /** server accepted a strike: refresh persisted stats */
  onStats(): void;
  onNotice(kind: 'offline' | 'desync'): void;
  /** Fired only when the original game engine resolves a real local collision. */
  onPvpHit?(): void;
}

interface Pending {
  n: number; t: number; hit: boolean; impactT: number; targetX: number;
  applied: boolean; resp: StrikeResp | null; settled: boolean;
}

const IMPACT_HOLD = 150; // ms the blade stays in the ground

export class GameEngine {
  private g: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private raf = 0;
  private destroyed = false;
  private dirty = true;
  private ro: ResizeObserver;

  private backend: RoundBackend | null = null;
  private path: TargetPath | null = null;
  private difficulty: Difficulty = 'hard';
  private persistent: boolean;
  private shovelSkin = 'shovel_basic';
  private characterSkin = 'char_basic';
  private backgroundSkin = 'bg_basic';
  private eventMode = false;
  private eventImage: HTMLImageElement | null = null;

  phase: Phase = 'loading';
  paused = false;
  private base = performance.now();
  private pausedAt: number | null = null;
  private lastGt = 0;
  private lastFrameAt = 0;
  private lastMode: Mode = 'pause';

  private shovelX = SHOVEL_START;
  private moveDir: -1 | 0 | 1 = 0;
  private nudgeDir: -1 | 1 = 1;
  private nudgeUntil = 0; // a tap keeps moving for a short minimum time so it is always noticeable
  private aimX: number | null = null;
  private strikeT = 0;
  private cur: Pending | null = null;
  private starting = 0; // generation counter guarding async round start

  private counters: Counters = { hits: 0, misses: 0, streak: 0 };
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private decals: Decal[] = [];
  private shake = 0;
  private flash: { color: string; until: number } | null = null;
  private stunUntil = 0;

  constructor(private canvas: HTMLCanvasElement, private hooks: Hooks, persistent: boolean) {
    this.persistent = persistent;
    this.g = canvas.getContext('2d')!;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    this.raf = requestAnimationFrame(this.frame);
  }

  setCosmetics(shovel: string, character: string, background = 'bg_basic') {
    this.shovelSkin = shovel; this.characterSkin = character;
    if (this.backgroundSkin !== background) {
      this.backgroundSkin = background;
      this.bg = makeBackground(this.canvas.width, this.canvas.height, this.backgroundSkin);
    }
    if (this.eventMode || character === 'event_character' || background === 'event_background') this.loadEventImage();
    else this.eventImage = null;
    this.dirty = true;
  }


  /* ---------------------------------------------------------------- setup */
  private resize() {
    const r = this.canvas.getBoundingClientRect();
    // Keep Android's GPU/memory load lower; iOS and desktop retain a sharper 2x canvas.
    const root = document.documentElement;
    const isAndroid = root.classList.contains('platform-android');
    // A slightly smaller backing buffer reduces fill-rate and memory pressure on Android GPUs.
    const dprLimit = isAndroid ? 1.25 : 2;
    const dpr = Math.min(window.devicePixelRatio || 1, dprLimit);
    const w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
    const changed = this.canvas.width !== w || this.canvas.height !== h;
    if (!changed && this.bg) return;
    if (changed) { this.canvas.width = w; this.canvas.height = h; }
    this.g.setTransform(w / W, 0, 0, h / H, 0, 0);
    this.bg = makeBackground(w, h, this.backgroundSkin);
    this.dirty = true;
  }

  setPersistent(p: boolean) { this.persistent = p; }

  private loadEventImage() {
    if (this.eventImage || this.loadingEventImage) return;
    const img = new Image(); this.loadingEventImage = true;
    img.onload = () => { this.loadingEventImage = false; if (this.destroyed) return; this.eventImage = img; this.dirty = true; };
    img.onerror = () => { this.loadingEventImage = false; };
    img.src = '/IMG_20261215_180642_215.jpg';
  }
  private loadingEventImage = false;

  setEventMode(active: boolean) {
    this.eventMode = active;
    if (active) this.loadEventImage();
    else if (this.shovelSkin !== 'event_knife' && this.characterSkin !== 'event_character' && this.backgroundSkin !== 'event_background') this.eventImage = null;
    this.dirty = true;
  }

  /** Finish the running round (if any) and start a fresh one — used for first start, restart and difficulty change. */
  async newRound(difficulty: Difficulty): Promise<void> {
    const gen = ++this.starting;
    const old = this.backend;
    this.backend = null; this.path = null;
    this.setPhase('loading');
    this.cur = null;
    if (old) void old.finish().then((codes) => { if (codes.length) this.hooks.onAchievements(codes); });
    this.difficulty = difficulty;
    let res;
    try {
      res = await startRound(difficulty, this.persistent);
    } catch (e) {
      if (gen !== this.starting) return;
      if (this.persistent) { this.hooks.onNotice('offline'); }
      res = await startRound(difficulty, false); // keep the game playable offline (not saved)
    }
    if (gen !== this.starting || this.destroyed) { void res.backend.finish(); return; }
    this.backend = res.backend;
    this.path = new TargetPath(res.backend.seed, difficulty);
    this.counters = { hits: 0, misses: 0, streak: 0 };
    this.particles = []; this.texts = []; this.decals = []; this.flash = null; this.stunUntil = 0;
    this.shovelX = SHOVEL_START; this.aimX = null;
    this.base = performance.now(); this.pausedAt = null; this.lastGt = 0; this.lastMode = 'pause';
    if (this.paused) { this.paused = false; this.hooks.onPaused(false); }
    this.hooks.onCounters({ ...this.counters });
    if (res.newAchievements.length) this.hooks.onAchievements(res.newAchievements);
    this.setPhase('idle');
  }

  /* ---------------------------------------------------------------- clock */
  private gt(): number { return (this.pausedAt ?? performance.now()) - this.base; }

  pause() {
    if (this.paused || this.phase === 'loading' || !this.backend) return;
    this.paused = true; this.pausedAt = performance.now(); this.aimX = null;
    this.backend.pause(); sfx.pause();
    this.hooks.onPaused(true); this.dirty = true;
  }
  resume() {
    if (!this.paused || !this.backend) return;
    this.base += performance.now() - (this.pausedAt ?? performance.now());
    this.pausedAt = null; this.paused = false;
    this.backend.resume();
    this.hooks.onPaused(false);
  }
  togglePause() { this.paused ? this.resume() : this.pause(); }

  /* ---------------------------------------------------------------- input */
  setMove(dir: -1 | 0 | 1) {
    this.moveDir = dir;
    if (dir) { this.nudgeDir = dir; this.nudgeUntil = performance.now() + 130; }
  }
  setAim(x: number | null) { this.aimX = x === null ? null : clamp(x, SHOVEL_MIN, SHOVEL_MAX); }

  /** The one and only way to start a strike. Guards make double-triggering impossible. */
  strike(): boolean {
    if (this.phase !== 'idle' || this.paused || !this.backend || !this.path) return false;
    const t = Math.round(this.gt());
    const x = this.shovelX;
    const verdict = resolveStrike(this.path, this.difficulty, t, x); // local prediction, same code as the server
    const p: Pending = { n: 0, t, hit: verdict.hit, impactT: verdict.impactT, targetX: verdict.targetX, applied: false, resp: null, settled: false };
    this.cur = p; this.strikeT = t; this.strikeX = x; this.aimX = null; // a held direction keeps working after the strike
    this.setPhase('falling');
    sfx.strike(PARAMS[this.difficulty].fallMs); haptic('strike');

    const backend = this.backend;
    backend.strike(t, x).then(
      (resp) => { p.resp = resp; this.settle(p); },
      (err) => this.onStrikeError(err, backend),
    );
    return true;
  }

  private onStrikeError(err: unknown, backend: RoundBackend) {
    if (backend !== this.backend || this.destroyed) return;
    if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429) {
      // The server refused the strike (clock drift, round closed elsewhere…): resync with a fresh round.
      this.hooks.onNotice('desync');
      void this.newRound(this.difficulty);
    } else {
      this.hooks.onNotice('offline');
    }
  }

  /* ------------------------------------------------------- result handling */
  private applyImpact(p: Pending) {
    p.applied = true;
    const c = this.counters;
    if (p.hit) { c.hits++; c.streak++; } else { c.misses++; c.streak = 0; }
    this.hooks.onCounters({ ...c });
    const gx = this.strikeX * W;
    this.shake = p.hit ? 5 : 3;
    if (p.hit) {
      this.hooks.onPvpHit?.();
      if (this.eventMode) playEventHit(); else sfx.hit(); haptic('hit');
      const skinFx:Record<string,string[]>={shovel_gold:['#fff0a3','#ffc928','#ffb52e'],shovel_neon:['#bafff5','#18d9c9','#44ffe5'],shovel_ice:['#e5f8ff','#8bd9ff','#b9e8ff'],shovel_lava:['#ffd07a','#e84a20','#ff6b35'],shovel_crystal:['#f2eaff','#a98aff','#d9c8ff'],shovel_toxic:['#e4ff9a','#85d92b','#c8ff42'],shovel_galaxy:['#e5caff','#754bd1','#c58aff'],shovel_diamond:['#ffffff','#a9f0ff','#d9ffff']};
      const fx=skinFx[this.shovelSkin]||['#ff5d73','#ffd23f','#5be37d'];
      this.flash = { color: fx[1]+'88', until: p.impactT + 320 };
      this.stunUntil = p.impactT + 600;
      this.text(gx, 120, this.hooks.translate('canvasHit'), fx[0], 21);
      const cols = fx;
      const particleCount = document.documentElement.classList.contains('platform-android') ? 16 : 26;
      for (let i = 0; i < particleCount; i++) this.spawn(gx, FEET_Y - 4, (Math.random() - 0.5) * 0.28, -0.05 - Math.random() * 0.2, cols[i % cols.length], 2 + Math.random() * 2, 600 + Math.random() * 300, 0.0006);
    } else {
      sfx.miss(); haptic('miss');
      this.flash = { color: 'rgba(120,120,120,0.35)', until: p.impactT + 260 };
      this.text(gx, 124, this.hooks.translate('canvasMiss'), '#ff6b81', 19);
      this.decals.push({ x: gx / W, age: 0, life: 3200, kind: 'hole' });
      const particleCount = document.documentElement.classList.contains('platform-android') ? 8 : 14;
      for (let i = 0; i < particleCount; i++) this.spawn(gx, FEET_Y, (Math.random() - 0.5) * 0.2, -0.04 - Math.random() * 0.14, i % 3 ? '#7a4a28' : '#a8794f', 1.6 + Math.random() * 2.2, 500 + Math.random() * 300, 0.0006);
    }
    this.settle(p);
  }

  /** Called when both the local impact and the server verdict are in. */
  private settle(p: Pending) {
    if (p.settled || !p.applied || (!p.resp && this.backend?.persistent)) return;
    p.settled = true;
    const r = p.resp;
    if (!r) return;
    if (r.hit !== p.hit) console.warn('[shovel] client/server verdict mismatch — trusting server');
    const c = this.counters;
    const last = this.cur === p; // only reconcile when no newer strike is in flight
    if (last && (c.hits !== r.round.hits || c.misses !== r.round.misses || c.streak !== r.round.streak)) {
      this.counters = { hits: r.round.hits, misses: r.round.misses, streak: r.round.streak };
      this.hooks.onCounters({ ...this.counters });
    }
    if (r.newAchievements.length) { sfx.achievement(); this.hooks.onAchievements(r.newAchievements); }
    this.hooks.onStats();
  }

  private strikeX = SHOVEL_START; // shovel position frozen at the moment of the strike

  /* -------------------------------------------------------------- effects */
  private spawn(x: number, y: number, vx: number, vy: number, color: string, size: number, life: number, g: number) {
    this.particles.push({ x, y, vx, vy, age: 0, life, color, size, g });
  }
  private text(x: number, y: number, text: string, color: string, size: number) {
    this.texts.push({ x: clamp(x, 50, W - 50), y, text, color, size, age: 0, life: 950 });
  }

  /* ----------------------------------------------------------------- loop */
  private frame = () => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (!this.backend || !this.path) { if (this.dirty || this.phase === 'loading') { this.drawLoading(); } return; }
    if (this.paused && !this.dirty) return; // frozen scene: nothing to redraw

    // User-selected render cap. 0 means follow the display/browser refresh rate.
    const selectedFps = Number(localStorage.getItem('lopata_render_fps') || 0);
    const now = performance.now();
    const frameInterval = selectedFps > 0 ? 1000 / selectedFps : 0;
    if (frameInterval && now - this.lastFrameAt < frameInterval) return;
    this.lastFrameAt = now;
    this.dirty = false;

    const gt = this.gt();
    const dt = this.paused ? 0 : clamp(gt - this.lastGt, 0, 50);
    this.lastGt = gt;
    const p = PARAMS[this.difficulty];

    // shovel horizontal movement (only between strikes)
    if (!this.paused && (this.phase === 'idle' || this.phase === 'returning')) {
      const dir = this.moveDir || (performance.now() < this.nudgeUntil ? this.nudgeDir : 0);
      if (this.aimX !== null) {
        const d = this.aimX - this.shovelX, step = (SHOVEL_SPEED * dt) / 1000;
        this.shovelX += Math.abs(d) <= step ? d : Math.sign(d) * step;
      } else if (dir) {
        this.shovelX = clamp(this.shovelX + (dir * SHOVEL_SPEED * dt) / 1000, SHOVEL_MIN, SHOVEL_MAX);
      }
    }

    // strike state machine, driven purely by game time
    const cur = this.cur;
    if (cur && !this.paused) {
      const since = gt - this.strikeT;
      if (this.phase === 'falling' && since >= p.fallMs) { this.setPhase('impact'); this.applyImpact(cur); }
      if (this.phase === 'impact' && since >= p.fallMs + IMPACT_HOLD) this.setPhase('returning');
      if (this.phase === 'returning' && since >= p.fallMs + p.recoverMs) this.setPhase('idle');
    }

    // target + "РИВОК!" cue
    const st = this.path.stateAt(gt);
    if (!this.paused && st.mode === 'dash' && this.lastMode !== 'dash') {
      this.text(st.x * W - st.dir * 10, 140, this.hooks.translate('canvasDash'), '#ffb02e', 14); sfx.dash();
    }
    this.lastMode = st.mode;

    // update effects
    for (const q of this.particles) { q.age += dt; q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; }
    this.particles = this.particles.filter((q) => q.age < q.life);
    for (const t of this.texts) t.age += dt;
    this.texts = this.texts.filter((t) => t.age < t.life);
    for (const d of this.decals) d.age += dt;
    this.decals = this.decals.filter((d) => d.age < d.life);
    this.shake = Math.max(0, this.shake - dt * 0.03);

    // shovel height
    let bladeY = BLADE_IDLE_Y;
    if (cur && this.phase !== 'idle') {
      const since = gt - this.strikeT;
      if (since < p.fallMs) { const k = since / p.fallMs; bladeY = BLADE_IDLE_Y + (BLADE_HIT_Y - BLADE_IDLE_Y) * k * k; }
      else if (since < p.fallMs + IMPACT_HOLD) bladeY = BLADE_HIT_Y;
      else { const k = Math.min(1, (since - p.fallMs - IMPACT_HOLD) / (p.recoverMs - IMPACT_HOLD)); bladeY = BLADE_HIT_Y + (BLADE_IDLE_Y - BLADE_HIT_Y) * (1 - Math.pow(1 - k, 3)); }
    }
    const free = this.phase === 'idle' || this.phase === 'returning';
    const frozenX = free ? this.shovelX : this.strikeX;
    if (this.phase === 'idle') this.strikeX = this.shovelX;

    const stun = gt < this.stunUntil ? Math.min(1, (this.stunUntil - gt) / 300) : 0;
    const scene: Scene = {
      gt, shake: this.shake, shovelX: frozenX, bladeY, aim: this.phase === 'idle' || this.phase === 'returning',
      ringHalf: p.hitHalfWidth, ringFlash: this.flash && gt < this.flash.until ? this.flash.color : null,
      target: { x: st.x, dir: st.dir, mode: st.mode, stun, gt }, shovelSkin: this.shovelSkin, characterSkin: this.characterSkin,
      particles: this.particles, texts: this.texts, decals: this.decals,
    };
    drawScene(this.g, this.bg!, scene, this.eventImage, this.eventMode, this.characterSkin === 'event_character', this.backgroundSkin === 'event_background');
  };

  private drawLoading() {
    this.dirty = false;
    if (!this.bg) return;
    this.g.clearRect(0, 0, W, H);
    this.g.drawImage(this.bg, 0, 0, W, H);
  }

  private setPhase(p: Phase) { if (this.phase !== p) { this.phase = p; this.hooks.onPhase(p); } }

  /* ------------------------------------------------------------- lifecycle */
  /** Page is going away: close the round on the server without waiting. */
  beacon() { this.backend?.beacon(); }

  destroy() {
    this.destroyed = true; this.starting++;
    cancelAnimationFrame(this.raf); this.ro.disconnect();
    const b = this.backend; this.backend = null;
    if (b) void b.finish();
  }

  /** current difficulty accessor for UI */
  get diff() { return this.difficulty; }
  /** current shovel position 0..1 (used by tests/UI) */
  get shovel() { return this.shovelX; }
  /** Test/debug hook: snapshot of state. */
  debug() { return { phase: this.phase, paused: this.paused, counters: { ...this.counters }, gt: this.gt(), shovelX: this.shovelX, difficulty: this.difficulty }; }
}

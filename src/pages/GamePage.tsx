import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine, type Counters, type Phase } from '../game/engine';
import { isSoundOn, setSound, unlockAudio } from '../game/audio';
import { DIFFICULTIES, type Difficulty } from '../../shared/sim';
import { useT, type Key } from '../i18n';
import { useSession } from '../session';
import { useToast } from '../ui/Toasts';
import { ACHIEVEMENTS, achievementReward } from '../../shared/sim';
import { Chevron, Hammer, Left, PauseIcon, PlayIcon, Restart, Right, SpeakerOff, SpeakerOn } from '../ui/Icons';
import { tg } from '../telegram';
import { api } from '../api';

const loadDiff = (): Difficulty => {
  try { const v = localStorage.getItem('sc_diff'); if (DIFFICULTIES.includes(v as Difficulty)) return v as Difficulty; } catch { /* ignore */ }
  return 'hard';
};

export function GamePage({ active, onBuyCoins }: { active: boolean; onBuyCoins: () => void }) {
  const { t } = useT();
  const { auth, refreshProfile } = useSession();
  const toast = useToast();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engine = useRef<GameEngine | null>(null);
  const [counters, setCounters] = useState<Counters>({ hits: 0, misses: 0, streak: 0 });
  const [phase, setPhase] = useState<Phase>('loading');
  const [paused, setPaused] = useState(false);
  const [diff, setDiff] = useState<Difficulty>(loadDiff);
  const [diffOpen, setDiffOpen] = useState(false);
  const [sound, setSoundState] = useState(isSoundOn());
  const [onlinePlayers, setOnlinePlayers] = useState(0);
  const persistent = auth.status === 'ok';

  // Refresh the public live-player count every second for everyone in the game tab.
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const update = () => api<{ count: number }>('/api/online')
      .then((r) => { if (alive) setOnlinePlayers(Math.max(0, Number(r.count) || 0)); })
      .catch(() => {});
    void update();
    const timer = window.setInterval(update, 1000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [active]);
  const shovelSkin = auth.status === 'ok' ? auth.profile.equippedCosmetics.shovel : 'shovel_basic';
  const characterSkin = auth.status === 'ok' ? auth.profile.equippedCosmetics.character : 'char_basic';
  const backgroundSkin = auth.status === 'ok' ? auth.profile.equippedCosmetics.background : 'bg_basic';
  const ready = auth.status !== 'loading';

  // keep latest values for engine callbacks without re-creating the engine
  const live = useRef({ t, toast, refreshProfile, diff });
  live.current = { t, toast, refreshProfile, diff };

  useEffect(() => {
    if (!ready || !canvasRef.current) return;
    const eng = new GameEngine(canvasRef.current, {
      translate: (key) => live.current.t(key),
      onCounters: setCounters,
      onPhase: setPhase,
      onPaused: setPaused,
      onAchievements: (codes) => codes.forEach((c, i) => setTimeout(() => {
        const a = ACHIEVEMENTS.find((x) => x.code === c);
        live.current.toast({ icon: a?.icon ?? '🏅', title: live.current.t('newAch'), text: live.current.t(c as Key) + ' · 🪙 +' + achievementReward(c) });
      }, 400 + i * 600)),
      onStats: () => { void live.current.refreshProfile(); },
      onNotice: (k) => live.current.toast({ icon: k === 'offline' ? '📡' : '🔄', title: live.current.t(k) }),
    }, persistent);
    engine.current = eng;
    eng.setCosmetics(shovelSkin, characterSkin, backgroundSkin);
    (canvasRef.current as any).__engine = eng; // test hook
    void eng.newRound(live.current.diff);
    const onHide = () => { if (document.hidden) eng.pause(); };
    const onLeave = () => eng.beacon();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onLeave);
    tg()?.onEvent?.('deactivated', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onLeave);
      eng.destroy(); engine.current = null;
    };
  }, [ready, persistent]);

  useEffect(() => { engine.current?.setCosmetics(shovelSkin, characterSkin, backgroundSkin); }, [shovelSkin, characterSkin, backgroundSkin]);

  useEffect(() => {
    if (!ready || !active) return;
    let alive=true;
    const check=()=>api<{active:boolean}>('/api/event').then(r=>{if(alive)engine.current?.setEventMode(r.active)}).catch(()=>{});
    void check(); const timer=window.setInterval(check,10000);
    return ()=>{alive=false;window.clearInterval(timer)};
  }, [ready, active]);

  // leaving the game tab pauses the round (the clock must not run while nobody plays)
  useEffect(() => { if (!active) engine.current?.pause(); }, [active]);

  // keyboard (desktop). Uses physical key codes, so it works on any layout (UA/RU/EN) and with Caps Lock.
  useEffect(() => {
    if (!active) return;
    const held: (-1 | 1)[] = []; // pressed directions, last pressed wins
    const apply = () => engine.current?.setMove(held.length ? held[held.length - 1] : 0);
    const dirOf = (c: string): -1 | 1 | 0 => (c === 'ArrowLeft' || c === 'KeyA' ? -1 : c === 'ArrowRight' || c === 'KeyD' ? 1 : 0);
    const down = (e: KeyboardEvent) => {
      const eng = engine.current; if (!eng || (e.target as HTMLElement)?.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
      const d = dirOf(e.code);
      if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if (!e.repeat) { unlockAudio(); eng.strike(); } }
      else if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) eng.togglePause(); }
      else if (d) { e.preventDefault(); const i = held.indexOf(d); if (i >= 0) held.splice(i, 1); held.push(d); apply(); }
    };
    const up = (e: KeyboardEvent) => { const d = dirOf(e.code); if (d) { const i = held.indexOf(d); if (i >= 0) held.splice(i, 1); apply(); } };
    const reset = () => { held.length = 0; apply(); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', reset);
      reset(); // never leave the shovel "stuck" moving
    };
  }, [active]);

  const restart = useCallback(() => { unlockAudio(); void engine.current?.newRound(live.current.diff); }, []);
  const changeDiff = (d: Difficulty) => {
    setDiff(d); live.current.diff = d;
    try { localStorage.setItem('sc_diff', d); } catch { /* ignore */ }
    void engine.current?.newRound(d);
  };
  const aim = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    engine.current?.setAim((e.clientX - r.left) / r.width);
  };
  const hold = (dir: -1 | 1) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { unlockAudio(); e.currentTarget.setPointerCapture(e.pointerId); engine.current?.setMove(dir); },
    onPointerUp: () => engine.current?.setMove(0),
    onPointerCancel: () => engine.current?.setMove(0),
    onLostPointerCapture: () => engine.current?.setMove(0),
  });
  const canStrike = phase === 'idle' && !paused;

  return (
    <section className="game">
      <div className="game-topline">
        <span className="game-brand">LOPATA <i>/</i> CHALLENGE</span>
        <div className="game-online" role="status" aria-live="polite">
          <span className="online-dot" />
          <span className="online-label">{t('onlinePlayers')}</span>
          <b>{onlinePlayers.toLocaleString()}</b>
        </div>
      </div>
      <div className="panel">
        {auth.status === "ok" && <div className="game-wallet">🪙 {auth.profile.coins.toLocaleString()} <button type="button" className="wallet-plus" aria-label="Купить монеты" title="Купить монеты" onClick={onBuyCoins}>+</button></div>}
        <div className="hud" role="status">
          <span>{t('hits')}: <b className="c-green">{counters.hits}</b></span>
          <span>{t('streak')}: <b className="c-amber">{counters.streak}</b></span>
          <span>{t('misses')}: <b className="c-red">{counters.misses}</b></span>
        </div>
        <div className="pills">
          <button className={'pill' + (sound ? ' on' : '')} aria-pressed={sound}
            onClick={() => { unlockAudio(); setSound(!sound); setSoundState(!sound); }}>
            {sound ? <SpeakerOn /> : <SpeakerOff />}<span>{t('sound')}</span>
          </button>
          <button className="pill" onClick={restart}><Restart /><span>{t('restart')}</span></button>
        </div>

        <div className="scene">
          <canvas ref={canvasRef} data-testid="scene" aria-label="game field"
            onPointerDown={(e) => { unlockAudio(); e.currentTarget.setPointerCapture(e.pointerId); aim(e); }}
            onPointerMove={(e) => { if (e.buttons || e.pointerType === 'touch') aim(e); }}
            onPointerUp={() => engine.current?.setAim(null)} onPointerCancel={() => engine.current?.setAim(null)} />
          <button className="pause-btn" aria-label={t('pause')} onClick={() => engine.current?.pause()} disabled={phase === 'loading' || paused}><PauseIcon /></button>
          {phase === 'loading' && <div className="overlay"><div className="spinner" /><span>{t('loading')}</span></div>}
          {paused && (
            <div className="overlay dim">
              <div className="paused-title">{t('paused')}</div>
              <button className="play-btn" aria-label={t('resume')} onClick={() => engine.current?.resume()}><PlayIcon /></button>
              <span>{t('resume')}</span>
            </div>
          )}
        </div>

        <div className="controls">
          <button className="round-btn" aria-label={t('left')} {...hold(-1)}><Left /></button>
          <button className="round-btn" aria-label={t('right')} {...hold(1)}><Right /></button>
          <button className="strike-btn" disabled={!canStrike} data-testid="strike"
            onPointerDown={(e) => { if (e.button === 0) { unlockAudio(); engine.current?.strike(); } }}
            onClick={(e) => { if (e.detail === 0) engine.current?.strike(); /* keyboard-initiated click */ }}>
            <Hammer /><span>{t('strike')}</span>
          </button>
        </div>

        <label className="diff">
          <span>{t('difficulty')}</span>
          <div className="difficulty-picker">
            <button type="button" className="difficulty-trigger" aria-haspopup="listbox" aria-expanded={diffOpen}
              data-testid="difficulty" onClick={() => setDiffOpen((open) => !open)}>
              <span>{t(diff)}</span><Chevron />
            </button>
            {diffOpen && <div className="difficulty-menu" role="listbox" aria-label={t('difficulty')}>
              {DIFFICULTIES.map((d) => <button type="button" role="option" aria-selected={diff === d}
                className={'difficulty-option' + (diff === d ? ' selected' : '')} key={d}
                onClick={() => { changeDiff(d); setDiffOpen(false); }}>
                <span>{t(d)}</span><span className="difficulty-check">{diff === d ? '✓' : ''}</span>
              </button>)}
            </div>}
          </div>
        </label>
      </div>
      {auth.status === 'guest' && (
        <div className="notice"><b>{t('guestTitle')}</b><span>{t('guestText')}</span></div>
      )}
    </section>
  );
}

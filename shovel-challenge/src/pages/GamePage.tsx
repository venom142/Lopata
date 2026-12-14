import { useCallback, useEffect, useRef, useState } from 'react';
import { GameEngine, type Counters, type Phase } from '../game/engine';
import { isSoundOn, setSound, unlockAudio } from '../game/audio';
import { DIFFICULTIES, type Difficulty } from '../../shared/sim';
import { useT, type Key } from '../i18n';
import { useSession } from '../session';
import { useToast } from '../ui/Toasts';
import { ACHIEVEMENTS } from '../../shared/sim';
import { Chevron, Hammer, Left, PauseIcon, PlayIcon, Restart, Right, SpeakerOff, SpeakerOn } from '../ui/Icons';
import { tg } from '../telegram';

const loadDiff = (): Difficulty => {
  try { const v = localStorage.getItem('sc_diff'); if (DIFFICULTIES.includes(v as Difficulty)) return v as Difficulty; } catch { /* ignore */ }
  return 'hard';
};

export function GamePage({ active }: { active: boolean }) {
  const { t } = useT();
  const { auth, refreshProfile } = useSession();
  const toast = useToast();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engine = useRef<GameEngine | null>(null);
  const [counters, setCounters] = useState<Counters>({ hits: 0, misses: 0, streak: 0 });
  const [phase, setPhase] = useState<Phase>('loading');
  const [paused, setPaused] = useState(false);
  const [diff, setDiff] = useState<Difficulty>(loadDiff);
  const [sound, setSoundState] = useState(isSoundOn());
  const persistent = auth.status === 'ok';
  const ready = auth.status !== 'loading';

  // keep latest values for engine callbacks without re-creating the engine
  const live = useRef({ t, toast, refreshProfile, diff });
  live.current = { t, toast, refreshProfile, diff };

  useEffect(() => {
    if (!ready || !canvasRef.current) return;
    const eng = new GameEngine(canvasRef.current, {
      onCounters: setCounters,
      onPhase: setPhase,
      onPaused: setPaused,
      onAchievements: (codes) => codes.forEach((c, i) => setTimeout(() => {
        const a = ACHIEVEMENTS.find((x) => x.code === c);
        live.current.toast({ icon: a?.icon ?? '🏅', title: live.current.t('newAch'), text: live.current.t(c as Key) });
      }, 400 + i * 600)),
      onStats: () => { void live.current.refreshProfile(); },
      onNotice: (k) => live.current.toast({ icon: k === 'offline' ? '📡' : '🔄', title: live.current.t(k) }),
    }, persistent);
    engine.current = eng;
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

  // leaving the game tab pauses the round (the clock must not run while nobody plays)
  useEffect(() => { if (!active) engine.current?.pause(); }, [active]);

  // keyboard (desktop)
  useEffect(() => {
    if (!active) return;
    const dirOf = (k: string): -1 | 1 | 0 => (k === 'ArrowLeft' || k === 'a' ? -1 : k === 'ArrowRight' || k === 'd' ? 1 : 0);
    const down = (e: KeyboardEvent) => {
      const eng = engine.current; if (!eng || (e.target as HTMLElement)?.tagName === 'SELECT') return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) { unlockAudio(); eng.strike(); } }
      else if (e.key === 'p' || e.key === 'Escape') eng.togglePause();
      else if (dirOf(e.key)) { e.preventDefault(); eng.setMove(dirOf(e.key)); }
    };
    const up = (e: KeyboardEvent) => { if (dirOf(e.key)) engine.current?.setMove(0); };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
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
      <div className="panel">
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
          <div className="select-wrap">
            <select value={diff} onChange={(e) => changeDiff(e.target.value as Difficulty)} data-testid="difficulty">
              {DIFFICULTIES.map((d) => <option key={d} value={d}>{t(d)}</option>)}
            </select>
            <Chevron />
          </div>
        </label>
      </div>
      {auth.status === 'guest' && (
        <div className="notice"><b>{t('guestTitle')}</b><span>{t('guestText')}</span></div>
      )}
    </section>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session';
import { GameEngine, type Counters, type Phase } from '../game/engine';
import { unlockAudio } from '../game/audio';
import { Hammer, Left, Right } from '../ui/Icons';

type Q={status:'idle'|'searching'|'matched';matchId?:string};
type M={matchId:string;status:'active'|'finished';endsAt:string;overtimeRounds:number;myHits:number;opponentHits:number;opponent:{name:string;username:string|null;photoUrl:string|null;elo:number};myEloDelta:number|null;result:'win'|'loss'|null};
const rank=(e:number)=>e>=1800?'👑 ЛЕГЕНДА':e>=1600?'💎 АЛМАЗ':e>=1400?'🥇 ЗОЛОТО':e>=1200?'🥈 СЕРЕБРО':e>=1000?'🥉 БРОНЗА':'🪵 НОВИЧОК';
const left=(d:string)=>Math.max(0,Math.ceil((new Date(d).getTime()-Date.now())/1000));

export function PvpArenaPage(){
 const {auth,retry}=useSession();
 const [q,setQ]=useState<Q>({status:'idle'});
 const [m,setM]=useState<M|null>(null);
 const [busy,setBusy]=useState(false);
 const [err,setErr]=useState('');
 const [remain,setRemain]=useState(90);
 const [phase,setPhase]=useState<Phase>('loading');
 const [local,setLocal]=useState<Counters>({hits:0,misses:0,streak:0});
 const canvasRef=useRef<HTMLCanvasElement>(null);
 const engine=useRef<GameEngine|null>(null);
 const p=auth.status==='ok'?auth.profile:null;
 const load=useCallback(async(id:string)=>{try{setM(await api<M>('/api/pvp/match?id='+encodeURIComponent(id)));setQ({status:'matched',matchId:id});}catch(e:any){setErr(e?.code||'Ошибка загрузки матча');}},[]);
 const poll=useCallback(async()=>{try{const v=await api<Q>('/api/pvp/queue');setQ(v);if(v.status==='matched'&&v.matchId)await load(v.matchId);}catch{}},[load]);
 useEffect(()=>{if(!p)return;void poll();const t=window.setInterval(()=>void poll(),1800);return()=>window.clearInterval(t);},[p,poll]);
 useEffect(()=>{if(!m||m.status!=='active')return;const t=window.setInterval(()=>void load(m.matchId),900);return()=>window.clearInterval(t);},[m?.matchId,m?.status,load]);
 useEffect(()=>{if(!m||m.status!=='active')return;const t=window.setInterval(()=>setRemain(left(m.endsAt)),200);return()=>window.clearInterval(t);},[m?.matchId,m?.status,m?.endsAt]);
 // The PVP field is the same Canvas GameEngine used by the normal game. Scores are
 // submitted only from its collision callback, never from pressing the shovel button.
 useEffect(()=>{
  if(!m||m.status!=='active'||!canvasRef.current||!p)return;
  const eng=new GameEngine(canvasRef.current,{
   translate:(key)=>key==='canvasHit'?'ПОПАДАНИЕ!':key==='canvasMiss'?'МИМО!':'РЫВОК!',
   onCounters:setLocal,onPhase:setPhase,onPaused:()=>{},onAchievements:()=>{},onStats:()=>{},
   onNotice:(kind)=>setErr(kind==='offline'?'Потеряно соединение':'Синхронизация игры'),
   onPvpHit:()=>{void api('/api/pvp/match/hit',{matchId:m.matchId}).then(()=>load(m.matchId)).catch((e:any)=>{if(e?.code!=='pvp_too_fast')setErr(e?.code||'Не удалось передать попадание');});}
  },false);
  engine.current=eng;
  eng.setCosmetics(p.equippedCosmetics.shovel,p.equippedCosmetics.character,p.equippedCosmetics.background);
  void eng.newRound('hard');
  return()=>{eng.destroy();if(engine.current===eng)engine.current=null;};
 },[m?.matchId,m?.status,p?.id]);
 const join=async()=>{setBusy(true);setErr('');try{const v=await api<Q>('/api/pvp/queue/join',{});setQ(v);if(v.matchId)await load(v.matchId);}catch(e:any){setErr(e?.code||'Ошибка поиска');}finally{setBusy(false);}};
 const cancel=async()=>{setBusy(true);try{await api('/api/pvp/queue/cancel',{});setQ({status:'idle'});}catch(e:any){setErr(e?.code||'Ошибка');}finally{setBusy(false);}};
 const hold=(dir:-1|1)=>({
  onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>{unlockAudio();e.currentTarget.setPointerCapture(e.pointerId);engine.current?.setMove(dir);},
  onPointerUp:()=>engine.current?.setMove(0),onPointerCancel:()=>engine.current?.setMove(0),onLostPointerCapture:()=>engine.current?.setMove(0)
 });
 const aim=(e:React.PointerEvent<HTMLCanvasElement>)=>{const r=e.currentTarget.getBoundingClientRect();engine.current?.setAim((e.clientX-r.left)/r.width);};
 if(auth.status==='loading')return <section className="page"><div className="empty"><div className="spinner"/></div></section>;
 if(!p)return <section className="page"><h1>⚔️ PVP</h1><div className="card center">Войди через Telegram, чтобы играть в PVP.<button className="btn" onClick={retry}>Повторить</button></div></section>;
 const elo=p.pvp.elo;
 const player=[p.firstName,p.lastName].filter(Boolean).join(' ')||p.username||'Игрок';
 const canStrike=phase==='idle'&&remain>0&&m?.status==='active';
 return <section className="page pvp-page">
  <div className="pvp-hero"><div className="pvp-hero-mark">⚔</div><small>LOPATA CHALLENGE <i/> COMPETITIVE</small><h1>АРЕНА PVP</h1><p>Докажи, кто точнее бросает лопату</p></div>
  <div className="pvp-self card"><div className="pvp-emblem">🪓</div><div className="pvp-self-info"><small>ТВОЙ БОЕВОЙ ПРОФИЛЬ</small><b>{player}</b><span>{rank(elo)}</span></div><div className="pvp-self-elo"><strong>{elo.toLocaleString()}</strong><small>РЕЙТИНГ ELO</small></div></div>
  {!m&&<div className="pvp-search card"><div className="pvp-orb">⚔️</div><h2>{q.status==='searching'?'ИЩЕМ СОПЕРНИКА':'ГОТОВ К ДУЭЛИ?'}</h2><p>{q.status==='searching'?'Подбираем второго игрока. Оставь экран открытым.':'Найди соперника и сыграй в оригинальную Лопату.'}</p>{q.status==='searching'?<><div className="pvp-pulse"><i/><i/><i/></div><button className="btn wide ghost" disabled={busy} onClick={cancel}>Отменить поиск</button></>:<button className="btn wide pvp-find" disabled={busy} onClick={join}>{busy?'Подключаемся…':'⚔️ НАЙТИ СОПЕРНИКА'}</button>}</div>}
  {m&&<div className="pvp-battle card">
   <div className="pvp-match-head"><span><i className="pvp-live-dot"/> {m.overtimeRounds?'ДОПОЛНИТЕЛЬНОЕ ВРЕМЯ':'ДУЭЛЬ • 1 НА 1'}</span><b>{m.status==='active'?String(Math.floor(remain/60)).padStart(2,'0')+':'+String(remain%60).padStart(2,'0'):'ФИНИШ'}</b></div>
   <div className="pvp-opponent-card">
    <div className="pvp-opponent-avatar">{m.opponent.photoUrl?<img src={m.opponent.photoUrl} alt="" referrerPolicy="no-referrer"/>:<span>👤</span>}</div>
    <div className="pvp-opponent-info"><small>ТЫ ИГРАЕШЬ ПРОТИВ</small><b>{m.opponent.name}</b><span>{m.opponent.username?'@'+m.opponent.username:'СОПЕРНИК'} · {rank(m.opponent.elo)}</span></div>
    <div className="pvp-opponent-rating"><b>{m.opponent.elo.toLocaleString()}</b><small>ELO</small></div>
   </div>
   <div className="pvp-scoreboard">
    <div className="pvp-score-side mine"><small>ТВОИ ПОПАДАНИЯ</small><b>{m.myHits}</b><span>ТЫ</span></div>
    <div className="pvp-versus">VS</div>
    <div className="pvp-score-side"><small>ПОПАДАНИЯ СОПЕРНИКА</small><b>{m.opponentHits}</b><span>СОПЕРНИК</span></div>
   </div>
   <div className="pvp-score-track"><i style={{width:(m.myHits+m.opponentHits?Math.round(m.myHits/(m.myHits+m.opponentHits)*100):50)+'%'}}/></div>
   {m.status==='active'?<>
    <div className="pvp-original-game">
     <div className="pvp-local-hud"><b>ТВОЯ АРЕНА</b><span>ПОПАДАНИЯ <strong>{local.hits}</strong></span><span>СЕРИЯ <strong>{local.streak}</strong></span></div>
     <div className="scene pvp-scene"><canvas ref={canvasRef} data-testid="pvp-scene" aria-label="PVP game field"
       onPointerDown={(e)=>{unlockAudio();e.currentTarget.setPointerCapture(e.pointerId);aim(e);}}
       onPointerMove={(e)=>{if(e.buttons||e.pointerType==='touch')aim(e);}}
       onPointerUp={()=>engine.current?.setAim(null)} onPointerCancel={()=>engine.current?.setAim(null)}/>
      {phase==='loading'&&<div className="overlay"><div className="spinner"/><span>Загрузка арены…</span></div>}
     </div>
     <div className="controls pvp-controls">
      <button className="round-btn" aria-label="Влево" {...hold(-1)}><Left/></button>
      <button className="round-btn" aria-label="Вправо" {...hold(1)}><Right/></button>
      <button className="strike-btn" disabled={!canStrike} onPointerDown={(e)=>{if(e.button===0){unlockAudio();engine.current?.strike();}}} onClick={(e)=>{if(e.detail===0)engine.current?.strike();}}><Hammer/><span>БРОСИТЬ ЛОПАТУ</span></button>
     </div>
     <p className="pvp-tip"><i/> ПОПАДАНИЕ ЗАСЧИТЫВАЕТСЯ ПРИ РЕАЛЬНОМ СТОЛКНОВЕНИИ</p>
    </div>
   </>:<div className="pvp-finish"><h2>{m.result==='win'?'🏆 ПОБЕДА!':m.result==='loss'?'⚔️ ПОРАЖЕНИЕ':'🤝 НИЧЬЯ'}</h2><b className={(m.myEloDelta||0)>=0?'positive':'negative'}>{(m.myEloDelta||0)>0?'+':''}{m.myEloDelta} ELO</b><button className="btn wide pvp-find" onClick={()=>{setM(null);setQ({status:'idle'});setErr('');}}>В МЕНЮ PVP</button></div>}
  </div>}
  {err&&<div className="card pvp-error">{err}</div>}
  <div className="pvp-rules card"><b>📜 ПРАВИЛА ДУЭЛИ</b><span>• 90 секунд основного времени.</span><span>• При ничьей добавляется 30 секунд.</span><span>• При повторной ничьей время снова продлевается.</span><span>• ELO зависит от рейтинга соперника и разницы попаданий.</span></div>
 </section>;
}

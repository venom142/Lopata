import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session';
type Q={status:'idle'|'searching'|'matched';matchId?:string};
type M={matchId:string;status:'active'|'finished';endsAt:string;overtimeRounds:number;myHits:number;opponentHits:number;myEloDelta:number|null;result:'win'|'loss'|null};
const rank=(e:number)=>e>=1800?'👑 ЛЕГЕНДА':e>=1600?'💎 АЛМАЗ':e>=1400?'🥇 ЗОЛОТО':e>=1200?'🥈 СЕРЕБРО':e>=1000?'🥉 БРОНЗА':'🪵 НОВИЧОК';
const left=(d:string)=>Math.max(0,Math.ceil((new Date(d).getTime()-Date.now())/1000));
export function PvpArenaPage(){
 const {auth,retry}=useSession(); const [q,setQ]=useState<Q>({status:'idle'}); const [m,setM]=useState<M|null>(null);
 const [busy,setBusy]=useState(false); const [err,setErr]=useState(''); const [,tick]=useState(0);
 const p=auth.status==='ok'?auth.profile:null;
 const load=useCallback(async(id:string)=>{try{setM(await api<M>('/api/pvp/match?id='+encodeURIComponent(id)));setQ({status:'matched',matchId:id});}catch(e:any){setErr(e?.code||'Ошибка загрузки матча');}},[]);
 const poll=useCallback(async()=>{try{const v=await api<Q>('/api/pvp/queue');setQ(v);if(v.status==='matched'&&v.matchId)await load(v.matchId);}catch{}},[load]);
 useEffect(()=>{if(!p)return;void poll();const t=window.setInterval(()=>void poll(),1800);return()=>window.clearInterval(t);},[p,poll]);
 useEffect(()=>{const t=window.setInterval(()=>tick(x=>x+1),250);return()=>window.clearInterval(t);},[]);
 useEffect(()=>{if(!m||m.status!=='active')return;const t=window.setInterval(()=>void load(m.matchId),900);return()=>window.clearInterval(t);},[m?.matchId,m?.status,load]);
 const join=async()=>{setBusy(true);setErr('');try{const v=await api<Q>('/api/pvp/queue/join',{});setQ(v);if(v.matchId)await load(v.matchId);}catch(e:any){setErr(e?.code||'Ошибка поиска');}finally{setBusy(false);}};
 const cancel=async()=>{setBusy(true);try{await api('/api/pvp/queue/cancel',{});setQ({status:'idle'});}catch(e:any){setErr(e?.code||'Ошибка');}finally{setBusy(false);}};
 const hit=async()=>{if(!m||busy)return;setBusy(true);try{await api('/api/pvp/match/hit',{matchId:m.matchId});await load(m.matchId);}catch(e:any){if(e?.code!=='pvp_too_fast')setErr(e?.code||'Попадание не засчитано');}finally{setBusy(false);}};
 if(auth.status==='loading')return <section className="page"><div className="empty"><div className="spinner"/></div></section>;
 if(!p)return <section className="page"><h1>⚔️ PVP ARENA</h1><div className="card center">Войди через Telegram, чтобы играть в PVP.<button className="btn" onClick={retry}>Повторить</button></div></section>;
 const elo=p.pvp.elo; const remain=m?left(m.endsAt):90; const player=[p.firstName,p.lastName].filter(Boolean).join(' ')||p.username||'Игрок';
 return <section className="page pvp-page">
  <div className="pvp-hero"><small>LOPATA CHALLENGE • COMPETITIVE</small><h1>⚔️ PVP ARENA</h1><p>Два игрока. Свои персонажи. Одна победа.</p></div>
  <div className="pvp-self card"><div className="pvp-emblem">🪓</div><div className="pvp-self-info"><b>{player}</b><span>{rank(elo)}</span></div><div className="pvp-self-elo"><strong>{elo.toLocaleString()}</strong><small>ELO</small></div></div>
  {!m&&<div className="pvp-search card"><div className="pvp-orb">⚔️</div><h2>{q.status==='searching'?'ИЩЕМ СОПЕРНИКА':'ГОТОВ К ДУЭЛИ?'}</h2><p>{q.status==='searching'?'Подбираем второго игрока. Оставь экран открытым.':'Найди соперника и докажи, кто точнее бросает лопату.'}</p>{q.status==='searching'?<><div className="pvp-pulse"><i/><i/><i/></div><button className="btn wide ghost" disabled={busy} onClick={cancel}>Отменить поиск</button></>:<button className="btn wide pvp-find" disabled={busy} onClick={join}>{busy?'Подключаемся…':'⚔️ НАЙТИ СОПЕРНИКА'}</button>}</div>}
  {m&&<div className="pvp-battle card"><div className="pvp-match-head"><span>{m.overtimeRounds?'⚡ ДОПОЛНИТЕЛЬНОЕ ВРЕМЯ':'МАТЧ 1 VS 1'}</span><b>{m.status==='active'?`${String(Math.floor(remain/60)).padStart(2,'0')}:${String(remain%60).padStart(2,'0')}`:'ФИНИШ'}</b></div><div className="pvp-fighters"><div><strong>🪓</strong><span>ТЫ</span></div><b>VS</b><div><strong>🪓</strong><span>СОПЕРНИК</span></div></div><div className="pvp-scoreboard"><div><small>ТВОИ ПОПАДАНИЯ</small><b>{m.myHits}</b></div><div><small>ПОПАДАНИЯ СОПЕРНИКА</small><b>{m.opponentHits}</b></div></div>{m.status==='active'?<><p className="pvp-tip">Твой экран, твой персонаж, твой счёт. Попадания синхронизируются с сервером.</p><button className="pvp-hit" disabled={busy||remain===0} onClick={hit}>🪓 БРОСИТЬ ЛОПАТУ</button></>:<div className="pvp-finish"><h2>{m.result==='win'?'🏆 ПОБЕДА!':'⚔️ ПОРАЖЕНИЕ'}</h2><b className={(m.myEloDelta||0)>=0?'positive':'negative'}>{(m.myEloDelta||0)>0?'+':''}{m.myEloDelta} ELO</b><button className="btn wide pvp-find" onClick={()=>{setM(null);setQ({status:'idle'});setErr('');}}>В МЕНЮ PVP</button></div>}</div>}
  {err&&<div className="card pvp-error">{err}</div>}
  <div className="pvp-rules card"><b>📜 ПРАВИЛА ДУЭЛИ</b><span>• 90 секунд основного времени.</span><span>• При ничьей добавляется 30 секунд.</span><span>• При повторной ничьей время снова продлевается.</span><span>• ELO зависит от рейтинга соперника и разницы попаданий.</span></div>
 </section>;
}

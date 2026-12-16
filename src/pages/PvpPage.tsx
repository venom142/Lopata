import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session';
import { Avatar } from '../ui/Avatar';
type QueueState = { status: 'idle'|'searching'|'matched'; matchId?: string };
type MatchState = { matchId:string; status:'active'|'finished'; startedAt:string; endsAt:string; overtimeRounds:number; myHits:number; opponentHits:number; myEloDelta:number|null; result:'win'|'loss'|null };
const secondsLeft=(iso:string)=>Math.max(0,Math.ceil((new Date(iso).getTime()-Date.now())/1000));
const rank=(elo:number)=>elo>=1800?'👑 ЛЕГЕНДА':elo>=1600?'💎 АЛМАЗ':elo>=1400?'🥇 ЗОЛОТО':elo>=1200?'🥈 СЕРЕБРО':elo>=1000?'🥉 БРОНЗА':'🪵 НОВИЧОК';
export function PvpPage(){
 const {auth,refreshProfile}=useSession();
 const [queue,setQueue]=useState<QueueState>({status:'idle'});
 const [match,setMatch]=useState<MatchState|null>(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [now,setNow]=useState(Date.now());
 const profile=auth.status==='ok'?auth.profile:null;
 const setMatchId=async(id:string)=>{try{const m=await api<MatchState>('/api/pvp/match?id='+encodeURIComponent(id));setMatch(m);setQueue({status:'matched',matchId:id});}catch(e:any){setError(e?.code||'Не удалось загрузить матч');}};
 const loadQueue=useCallback(async()=>{try{const q=await api<QueueState>('/api/pvp/queue');setQueue(q);if(q.status==='matched'&&q.matchId)void setMatchId(q.matchId);}catch{}},[]);
 useEffect(()=>{void loadQueue();const timer=window.setInterval(()=>{void loadQueue();},2000);return()=>window.clearInterval(timer);},[loadQueue]);
 useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),250);return()=>window.clearInterval(timer);},[]);
 useEffect(()=>{if(!match?.matchId||match.status!=='active')return;let alive=true;const poll=async()=>{try{const m=await api<MatchState>('/api/pvp/match?id='+encodeURIComponent(match.matchId));if(alive)setMatch(m);}catch{}};void poll();const timer=window.setInterval(poll,1000);return()=>{alive=false;window.clearInterval(timer);};},[match?.matchId,match?.status]);
 const join=async()=>{setBusy(true);setError('');try{const r=await api<QueueState>('/api/pvp/queue/join',{});setQueue(r);if(r.matchId)await setMatchId(r.matchId);}catch(e:any){setError(e?.code||'Ошибка поиска');}finally{setBusy(false);}};
 const cancel=async()=>{setBusy(true);try{await api('/api/pvp/queue/cancel',{});setQueue({status:'idle'});}catch{}finally{setBusy(false);}};
 const hit=async()=>{if(!match||busy||match.status!=='active')return;setBusy(true);try{await api('/api/pvp/match/hit',{matchId:match.matchId});const m=await api<MatchState>('/api/pvp/match?id='+encodeURIComponent(match.matchId));setMatch(m);}catch(e:any){if(e?.code!=='pvp_too_fast')setError(e?.code||'Попробуй ещё раз');}finally{setBusy(false);}};
 const reset=()=>{setMatch(null);setQueue({status:'idle'});setError('');void refreshProfile();};
 if(!profile)return <section className="page"><h1>⚔️ PVP ARENA</h1><div className="card center">Войди через Telegram, чтобы играть в PVP.</div></section>;
 const remaining=match?secondsLeft(match.endsAt):90;
 return <section className="page pvp-page">
  <div className="pvp-hero"><div className="pvp-kicker">LOPATA CHALLENGE • COMPETITIVE</div><h1>⚔️ PVP ARENA</h1><p>Один соперник. 90 секунд. Кто точнее и быстрее?</p></div>
  <div className="pvp-self card"><Avatar name={[profile.firstName,profile.lastName].filter(Boolean).join(' ')||profile.username||'Игрок'} url={profile.photoUrl} size={58}/><div className="pvp-self-info"><b>{[profile.firstName,profile.lastName].filter(Boolean).join(' ')||profile.username||'Игрок'}</b><span>{rank(profile.pvp.elo)}</span></div><div className="pvp-self-elo"><strong>{profile.pvp.elo}</strong><small>ELO</small></div></div>
  {!match&&<div className="pvp-search card"><div className="pvp-orbit">⚔️</div><h2>{queue.status==='searching'?'ИЩЕМ СОПЕРНИКА':'ГОТОВ К ДУЭЛИ?'}</h2><p>{queue.status==='searching'?'Подбираем игрока. Не закрывай игру.':'Найди игрока с близким рейтингом и проверь свои навыки.'}</p>{queue.status==='searching'?<><div className="pvp-searching"><i/><i/><i/></div><button className="btn ghost wide" disabled={busy} onClick={cancel}>Отменить поиск</button></>:<button className="btn wide pvp-find" disabled={busy} onClick={join}>{busy?'Подключаемся…':'⚔️ НАЙТИ СОПЕРНИКА'}</button>}</div>}
  {match&&<div className="pvp-match"><div className="pvp-match-top"><span>{match.overtimeRounds>0?'⚡ ДОПОЛНИТЕЛЬНОЕ ВРЕМЯ':'МАТЧ 1 VS 1'}</span><strong>{match.status==='active'?'00:'+String(remaining).padStart(2,'0'):'МАТЧ ЗАВЕРШЁН'}</strong></div><div className="pvp-scoreboard"><div className="pvp-score-side mine"><span>ТЫ</span><strong>{match.myHits}</strong><small>ПОПАДАНИЯ</small></div><div className="pvp-vs">VS</div><div className="pvp-score-side"><span>СОПЕРНИК</span><strong>{match.opponentHits}</strong><small>ПОПАДАНИЯ</small></div></div>
   {match.status==='active'?<><div className="pvp-progress"><i style={{width:Math.min(100,Math.max(0,(90-remaining)/90*100))+'%'}}/></div><p className="pvp-tip">Нажимай по кнопке, чтобы засчитывать попадания. Сервер проверяет частоту нажатий.</p><button className="pvp-hit" onClick={hit} disabled={busy}>🪓 ПОПАСТЬ!</button></>:<div className="pvp-result"><div className="pvp-result-icon">{match.result==='win'?'🏆':'⚔️'}</div><h2>{match.result==='win'?'ПОБЕДА!':'ПОРАЖЕНИЕ'}</h2><p>{match.myHits} : {match.opponentHits}</p><b className={Number(match.myEloDelta)>=0?'positive':'negative'}>{Number(match.myEloDelta)>=0?'+':''}{match.myEloDelta} ELO</b><button className="btn wide pvp-find" onClick={reset}>В МЕНЮ PVP</button></div>}</div>}
  {error&&<div className="card pvp-error">{error}</div>}
  <div className="pvp-rules card"><b>📜 Правила дуэли</b><span>• Основное время — 90 секунд.</span><span>• При равном счёте добавляется 30 секунд.</span><span>• Побеждает игрок с большим числом попаданий.</span><span>• ELO учитывает рейтинг соперника и разницу счёта.</span></div>
 </section>;
}
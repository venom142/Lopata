import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { useSession } from '../session';
import { GameEngine, type Counters, type Phase } from '../game/engine';
import { unlockAudio } from '../game/audio';
import { tg } from '../telegram';
import { Hammer, Left, Right } from '../ui/Icons';

type Q={status:'idle'|'searching'|'matched';matchId?:string};
type M={matchId:string;status:'active'|'finished';endsAt:string;overtimeRounds:number;myHits:number;opponentHits:number;opponent:{name:string;username:string|null;photoUrl:string|null;elo:number};myEloDelta:number|null;result:'win'|'loss'|null};
const rank=(e:number,t:(k:any)=>string)=>e>=1800?'👑 '+t('rankLegend'):e>=1600?'💎 '+t('rankDiamond'):e>=1400?'🥇 '+t('rankGold'):e>=1200?'🥈 '+t('rankSilver'):e>=1000?'🥉 '+t('rankBronze'):'🪵 '+t('rankRookie');
const left=(d:string)=>Math.max(0,Math.ceil((new Date(d).getTime()-Date.now())/1000));

export function PvpArenaPage(){
 const {auth,retry}=useSession();
 const {t}=useT();
 const [q,setQ]=useState<Q>({status:'idle'});
 const [m,setM]=useState<M|null>(null);
 const [busy,setBusy]=useState(false);
 const [err,setErr]=useState('');
 const [inviteCode,setInviteCode]=useState('');
 const [myInvite,setMyInvite]=useState('');
 const [inviteBusy,setInviteBusy]=useState(false);
 const [remain,setRemain]=useState(90);
 const [phase,setPhase]=useState<Phase>('loading');
 const [local,setLocal]=useState<Counters>({hits:0,misses:0,streak:0});
 const canvasRef=useRef<HTMLCanvasElement>(null);
 const engine=useRef<GameEngine|null>(null);
 const p=auth.status==='ok'?auth.profile:null;
 const load=useCallback(async(id:string)=>{try{setM(await api<M>('/api/pvp/match?id='+encodeURIComponent(id)));setQ({status:'matched',matchId:id});}catch(e:any){setErr(e?.code||t('pvpLoadError'));}},[t]);
 const poll=useCallback(async()=>{try{const v=await api<Q>('/api/pvp/queue');setQ(v);if(v.status==='matched'&&v.matchId)await load(v.matchId);}catch{}},[load]);
 useEffect(()=>{if(!p)return;void poll();const t=window.setInterval(()=>void poll(),1800);return()=>window.clearInterval(t);},[p,poll]);
 useEffect(()=>{if(!m||m.status!=='active')return;const t=window.setInterval(()=>void load(m.matchId),900);return()=>window.clearInterval(t);},[m?.matchId,m?.status,load]);
 useEffect(()=>{if(!m||m.status!=='active')return;const t=window.setInterval(()=>setRemain(left(m.endsAt)),200);return()=>window.clearInterval(t);},[m?.matchId,m?.status,m?.endsAt]);
 // The PVP field is the same Canvas GameEngine used by the normal game. Scores are
 // submitted only from its collision callback, never from pressing the shovel button.
 useEffect(()=>{
  if(!m||m.status!=='active'||!canvasRef.current||!p)return;
  const eng=new GameEngine(canvasRef.current,{
   translate:(key)=>t(key),
   onCounters:setLocal,onPhase:setPhase,onPaused:()=>{},onAchievements:()=>{},onStats:()=>{},
   onNotice:(kind)=>setErr(kind==='offline'?t('pvpConnection'):t('pvpSync')),
   onPvpHit:()=>{void api('/api/pvp/match/hit',{matchId:m.matchId}).then(()=>load(m.matchId)).catch((e:any)=>{if(e?.code!=='pvp_too_fast')setErr(e?.code||t('pvpMatchError'));});}
  },false);
  engine.current=eng;
  eng.setCosmetics(p.equippedCosmetics.shovel,p.equippedCosmetics.character,p.equippedCosmetics.background);
  void eng.newRound('normal');
  return()=>{eng.destroy();if(engine.current===eng)engine.current=null;};
 },[m?.matchId,m?.status,p?.id,t]);
 const join=async()=>{setBusy(true);setErr('');try{const v=await api<Q>('/api/pvp/queue/join',{});setQ(v);if(v.matchId)await load(v.matchId);}catch(e:any){setErr(e?.code||t('pvpSearchError'));}finally{setBusy(false);}};
 const createInvite=async()=>{if(inviteBusy)return;setInviteBusy(true);setErr('');try{const r=await api<{code:string}>('/api/pvp/invite/create',{});setMyInvite(r.code);try{await navigator.clipboard.writeText(r.code);}catch{} }catch(e:any){setErr(e?.code||t('error'));}finally{setInviteBusy(false);}};
 const shareInvite=()=>{if(!myInvite)return;const url='https://t.me/Lopata_Challenge_bot';const text='Залетай в LOPATA CHALLENGE! Сразимся в дуэли ⚔️\nКод приглашения: '+myInvite+'\nОткрой бота и введи код в разделе PVP.';const shareUrl='https://t.me/share/url?url='+encodeURIComponent(url)+'&text='+encodeURIComponent(text);const webApp=tg();if(webApp?.openTelegramLink)webApp.openTelegramLink(shareUrl);else if(navigator.share)void navigator.share({title:'Дуэль в LOPATA CHALLENGE',text,url}).catch(()=>{});else void navigator.clipboard?.writeText(text+' '+url);};
 const acceptInvite=async()=>{if(inviteBusy||!inviteCode.trim())return;setInviteBusy(true);setErr('');try{const r=await api<Q>('/api/pvp/invite/accept',{code:inviteCode.trim()});setQ(r);if(r.matchId)await load(r.matchId);}catch(e:any){setErr(e?.code==='pvp_invite_expired'?'Код приглашения истёк':e?.code==='pvp_invite_self'?'Нельзя принять собственное приглашение':e?.code==='pvp_invite_not_found'?'Приглашение не найдено':e?.code||t('error'));}finally{setInviteBusy(false);}};
 const cancel=async()=>{setBusy(true);try{await api('/api/pvp/queue/cancel',{});setQ({status:'idle'});}catch(e:any){setErr(e?.code||t('error'));}finally{setBusy(false);}};
 const hold=(dir:-1|1)=>({
  onPointerDown:(e:React.PointerEvent<HTMLButtonElement>)=>{unlockAudio();e.currentTarget.setPointerCapture(e.pointerId);engine.current?.setMove(dir);},
  onPointerUp:()=>engine.current?.setMove(0),onPointerCancel:()=>engine.current?.setMove(0),onLostPointerCapture:()=>engine.current?.setMove(0)
 });
 const aim=(e:React.PointerEvent<HTMLCanvasElement>)=>{const r=e.currentTarget.getBoundingClientRect();engine.current?.setAim((e.clientX-r.left)/r.width);};
 if(auth.status==='loading')return <section className="page"><div className="empty"><div className="spinner"/></div></section>;
 if(!p)return <section className="page"><h1>⚔️ PVP</h1><div className="card center">{t('pvpLogin')}<button className="btn" onClick={retry}>{t('retry')}</button></div></section>;
 const elo=p.pvp.elo;
 const player=[p.firstName,p.lastName].filter(Boolean).join(' ')||p.username||t('pvpPlayer');
 const canStrike=phase==='idle'&&remain>0&&m?.status==='active';
 return <section className="page pvp-page">
  <div className="pvp-hero"><div className="pvp-hero-mark">⚔</div><small>LOPATA CHALLENGE <i/> COMPETITIVE</small><h1>{t('pvpArena')}</h1><p>{t('pvpTagline')}</p></div>
  <div className="pvp-self card"><div className="pvp-emblem">🪓</div><div className="pvp-self-info"><small>{t('pvpYourProfile')}</small><b>{player}</b><span>{rank(elo,t)}</span></div><div className="pvp-self-elo"><strong>{elo.toLocaleString()}</strong><small>{t('pvpElo')}</small></div></div>
  {!m&&<div className="pvp-search card"><div className="pvp-orb">⚔️</div><h2>{q.status==='searching'?t('pvpSearching'):t('pvpReady')}</h2><p>{q.status==='searching'?t('pvpSearchingDesc'):t('pvpReadyDesc')}</p>{q.status==='searching'?<><div className="pvp-pulse"><i/><i/><i/></div><button className="btn wide ghost" disabled={busy} onClick={cancel}>{t('pvpCancel')}</button></>:<><button className="btn wide pvp-find" disabled={busy} onClick={join}>{busy?t('pvpConnecting'):'⚔️ '+t('pvpFind')}</button>
    <div className="pvp-friend-box">
     <b>👥 ДУЭЛЬ С ДРУГОМ</b>
     <button className="btn wide ghost" disabled={inviteBusy} onClick={()=>void createInvite()}>{inviteBusy?'Создаём…':'＋ Создать код приглашения'}</button>
     {myInvite&&<div className="pvp-invite-code"><span>КОД: <strong>{myInvite}</strong></span><div className="pvp-invite-actions"><button className="btn ghost" onClick={()=>{void navigator.clipboard?.writeText(myInvite)}}>Копировать код</button><button className="btn" onClick={shareInvite}>↗ Отправить другу</button></div><small>Приглашение действует 10 минут и используется один раз.</small></div>}
     <div className="pvp-accept-invite"><input value={inviteCode} onChange={e=>setInviteCode(e.target.value.toUpperCase().slice(0,8))} placeholder="ВВЕДИ КОД ДРУГА" maxLength={8}/><button className="btn" disabled={inviteBusy||inviteCode.trim().length!==8} onClick={()=>void acceptInvite()}>Принять</button></div>
    </div>
   </>}</div>}
  {m&&<div className="pvp-battle card">
   <div className="pvp-match-head"><span><i className="pvp-live-dot"/> {m.overtimeRounds?t('pvpOvertime'):t('pvpDuel')}</span><b>{m.status==='active'?String(Math.floor(remain/60)).padStart(2,'0')+':'+String(remain%60).padStart(2,'0'):t('pvpFinish')}</b></div>
   <div className="pvp-opponent-card">
    <div className="pvp-opponent-avatar">{m.opponent.photoUrl?<img src={m.opponent.photoUrl} alt="" referrerPolicy="no-referrer"/>:<span>👤</span>}</div>
    <div className="pvp-opponent-info"><small>{t('pvpAgainst')}</small><b>{m.opponent.name}</b><span>{m.opponent.username?'@'+m.opponent.username:t('pvpOpponent')} · {rank(m.opponent.elo,t)}</span></div>
    <div className="pvp-opponent-rating"><b>{m.opponent.elo.toLocaleString()}</b><small>ELO</small></div>
   </div>
   <div className="pvp-scoreboard">
    <div className="pvp-score-side mine"><small>{t('pvpMyHits')}</small><b>{m.myHits}</b><span>{t('pvpYou')}</span></div>
    <div className="pvp-versus">VS</div>
    <div className="pvp-score-side"><small>{t('pvpOpponentHits')}</small><b>{m.opponentHits}</b><span>{t('pvpOpponent')}</span></div>
   </div>
   <div className="pvp-score-track"><i style={{width:(m.myHits+m.opponentHits?Math.round(m.myHits/(m.myHits+m.opponentHits)*100):50)+'%'}}/></div>
   {m.status==='active'?<>
    <div className="pvp-original-game">
     <div className="pvp-local-hud"><b>{t('pvpYourArena')}</b><span>{t('pvpHit')} <strong>{local.hits}</strong></span><span>{t('pvpStreak')} <strong>{local.streak}</strong></span></div>
     <div className="scene pvp-scene"><canvas ref={canvasRef} data-testid="pvp-scene" aria-label="PVP game field"
       onPointerDown={(e)=>{unlockAudio();e.currentTarget.setPointerCapture(e.pointerId);aim(e);}}
       onPointerMove={(e)=>{if(e.buttons||e.pointerType==='touch')aim(e);}}
       onPointerUp={()=>engine.current?.setAim(null)} onPointerCancel={()=>engine.current?.setAim(null)}/>
      {phase==='loading'&&<div className="overlay"><div className="spinner"/><span>{t('pvpArenaLoading')}</span></div>}
     </div>
     <div className="controls pvp-controls">
      <button className="round-btn" aria-label={t("left")} {...hold(-1)}><Left/></button>
      <button className="round-btn" aria-label={t("right")} {...hold(1)}><Right/></button>
      <button className="strike-btn" disabled={!canStrike} onPointerDown={(e)=>{if(e.button===0){unlockAudio();engine.current?.strike();}}} onClick={(e)=>{if(e.detail===0)engine.current?.strike();}}><Hammer/><span>{t('pvpThrow')}</span></button>
     </div>
     <p className="pvp-tip"><i/> {t('pvpRealHit')}</p>
    </div>
   </>:<div className="pvp-finish"><h2>{m.result==='win'?t('pvpWin'):m.result==='loss'?t('pvpLoss'):t('pvpDraw')}</h2><b className={(m.myEloDelta||0)>=0?'positive':'negative'}>{(m.myEloDelta||0)>0?'+':''}{m.myEloDelta} ELO</b><button className="btn wide pvp-find" onClick={()=>{setM(null);setQ({status:'idle'});setErr('');}}>{t('pvpMenu')}</button></div>}
  </div>}
  {err&&<div className="card pvp-error">{err}</div>}
  <div className="pvp-rules card"><b>{t('pvpRules')}</b><span>{t('pvpRuleTime')}</span><span>{t('pvpRuleDraw')}</span><span>{t('pvpRuleDrawAgain')}</span><span>{t('pvpRuleElo')}</span></div>
 </section>;
}

import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { useT } from '../i18n';
import { PromoPage } from './PromoPage';
import { PromoCodeRedeem } from './PromoCodeRedeem';

type Section = 'menu' | 'ads' | 'codes' | 'daily' | 'quests' | 'referral' | 'ton';
type DailyStatus = { reward:number; canClaim:boolean; streakDays:number; nextStreak:number; nextClaimAt:string|null };
type Quest = {code:string;title:string;progress:number;goal:number;reward:number;claimed:boolean;completed:boolean};

export function BonusPage() {
  const [section,setSection]=useState<Section>('menu');
  const [daily,setDaily]=useState<DailyStatus|null>(null);
  const [quests,setQuests]=useState<Quest[]>([]);
  const [referral,setReferral]=useState<{code:string;invited:number;reward:number}|null>(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const {auth,refreshProfile}=useSession();
  const {t,lang}=useT();
  const loadDaily=async()=>{try{setDaily(await api<DailyStatus>('/api/daily-bonus'));}catch{setMessage(t('dailyClaimFailed'));}};
  const loadQuests=async()=>{try{const r=await api<{quests:Quest[]}>('/api/daily-quests');setQuests(r.quests);}catch{setMessage(t('questNeed'));}};
  const loadReferral=async()=>{try{setReferral(await api<{code:string;invited:number;reward:number}>('/api/referral'));}catch{setMessage(t('copyFailed'));}};
  useEffect(()=>{if(auth.status==='ok'){void loadDaily();void loadQuests();void loadReferral();}},[auth.status]);
  const claimDaily=async()=>{if(busy||!daily?.canClaim)return;setBusy(true);setMessage('');try{const r=await api<{reward:number;coins:number;streakDays:number}>('/api/daily-bonus/claim',{});setMessage(t('dailyClaimSuccess').replace('{reward}',r.reward.toLocaleString()).replace('{days}',String(r.streakDays)).replace('{coins}',r.coins.toLocaleString()));await refreshProfile();await loadDaily();}catch(e){setMessage(e instanceof ApiError&&e.code==='daily_bonus_cooldown'?t('dailyClaimCooldown'):t('dailyClaimFailed'));await loadDaily();}finally{setBusy(false);}};
  const claimQuest=async(code:string)=>{if(busy)return;setBusy(true);setMessage('');try{const r=await api<{reward:number;coins:number}>('/api/daily-quests/claim',{code});setMessage(t('questSuccess').replace('{reward}',String(r.reward)));await refreshProfile();await loadQuests();}catch(e){setMessage(e instanceof ApiError&&e.code==='quest_claimed'?t('questAlready'):t('questNeed'));await loadQuests();}finally{setBusy(false);}};
  const back=<button className="btn ghost" onClick={()=>setSection('menu')}>← {t('promoBack')}</button>;
  if(section==='ads')return <section className="page">{back}<PromoPage/></section>;
  if(section==='codes')return <section className="page">{back}<h1>🎟️ {t('codesTitle')}</h1><PromoCodeRedeem/></section>;
  if(section==='ton')return <section className="page">{back}<h1>💎 {t('tonTitle')}</h1><div className="card center"><div style={{fontSize:48}}>💎</div><h2>{t('tonRate')}</h2><p className="muted">{t('tonPlan')}</p><div className="notice">{t('tonDisabled')}</div><p className="muted">{t('walletSafety')}</p></div></section>;
  if(section==='daily')return <section className="page">{back}<h1>🎁 {t('dailyTitle')}</h1>{auth.status!=='ok'?<div className="notice">{t('loginNeeded')}</div>:<div className="card center"><div style={{fontSize:52}}>🎁</div><h2>{t('dayOf').replace('{day}',String(daily?.nextStreak??1))}</h2><p className="muted">{t('dailyExplain')}</p><div className="wallet-card">🪙 <b>{(daily?.reward??100).toLocaleString(lang==='uk'?'uk-UA':lang==='ru'?'ru-RU':'en-US')}</b></div><div className="daily-streak">🔥 {t('loginStreak')}: <b>{daily ? (daily.canClaim ? daily.streakDays : Math.max(1,daily.streakDays)) : 0} {lang==='en'?'days':lang==='uk'?'дн.':'дн.'}</b></div><button className="btn wide daily-claim" disabled={busy||!daily?.canClaim} onClick={()=>void claimDaily()}>{busy?t('claiming'):daily?.canClaim?t('claimReward'):t('alreadyClaimed')}</button>{daily?.nextClaimAt&&<p className="muted">{t('nextBonus')}: {new Date(daily.nextClaimAt).toLocaleString(lang==='uk'?'uk-UA':lang==='ru'?'ru-RU':'en-US')}</p>}{message&&<div className="notice">{message}</div>}</div>}</section>;
  if(section==='quests')return <section className="page">{back}<h1>📋 {t('questsTitle')}</h1><p className="muted">{t('questsRefresh')}</p>{quests.map(q=><div className="card" key={q.code}><div className="row-between"><b>{t(('quest_'+q.code) as any)}</b><b>🪙 {q.reward}</b></div><div className="quest-progress"><div style={{width:Math.min(100,q.progress/q.goal*100)+'%'}}/></div><div className="row-between muted"><span>{Math.min(q.progress,q.goal)} / {q.goal}</span><span>{q.claimed?t('questClaimed'):q.completed?t('questReady'):t('questProgress')}</span></div><button className="btn wide" disabled={busy||q.claimed||!q.completed} onClick={()=>void claimQuest(q.code)}>{q.claimed?t('questClaimed'):q.completed?t('questClaim'):t('questDo')}</button></div>)}{message&&<div className="notice">{message}</div>}</section>;
  if(section==='referral')return <section className="page">{back}<h1>👥 {t('referralHeading')}</h1><div className="card center referral-card"><div className="referral-gift">🎁</div><h2>{t('referralLinkTitle')}</h2><p className="muted referral-description">{t('referralDescription')}</p><div className="notice referral-link" style={{overflowWrap:'anywhere'}}>https://t.me/Lopata_Challenge_bot?start=ref_{referral?.code??''}</div><div className="referral-actions"><button className="btn wide" disabled={!referral?.code} onClick={()=>{if(!referral?.code)return;const link='https://t.me/Lopata_Challenge_bot?start=ref_'+referral.code;if(navigator.share){void navigator.share({title:'Lopata Challenge',text:t('referralShareText'),url:link}).catch(()=>{});}else{void navigator.clipboard?.writeText(link).then(()=>setMessage(t('referralCopied'))).catch(()=>setMessage(t('copyFailed')));}}}>🔗 {t('referralShare')}</button><button className="btn ghost wide" disabled={!referral?.code} onClick={()=>{if(referral?.code)void navigator.clipboard?.writeText('https://t.me/Lopata_Challenge_bot?start=ref_'+referral.code).then(()=>setMessage(t('linkCopied'))).catch(()=>setMessage(t('copyFailed')));}}>📋 {t('referralCopy')}</button></div><div className="stat-grid referral-stats"><div className="stat"><div className="stat-v">{referral?.invited??0}</div><div className="stat-k">{t('invited')}</div></div></div></div></section>;
  return <section className="page"><h1>🎁 {t('bonusTitle')}</h1><p className="muted">{t('bonusChoose')}</p>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>setSection('ads')}><span><b>📢 {t('adsTitle')}</b><br/><span className="muted">{t('adsDesc')}</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>setSection('codes')}><span><b>🎟️ {t('codesTitle')}</b><br/><span className="muted">{t('codesDesc')}</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>{setSection('daily');void loadDaily();}}><span><b>🎁 {t('dailyTitle')}</b><br/><span className="muted">{t('dailyDesc')}</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>{setSection('quests');void loadQuests();}}><span><b>📋 {t('questsTitle')}</b><br/><span className="muted">{t('questsDesc')}</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>{setSection('referral');void loadReferral();}}><span><b>👥 {t('referralTitle')}</b><br/><span className="muted">{t('referralDesc')}</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>setSection('ton')}><span><b>💎 {t('tonTitle')}</b><br/><span className="muted">{t('tonDesc')}</span></span><b>›</b></button>
    <a className="card row-between" href="https://t.me/Lopata_Challenge_top" target="_blank" rel="noopener noreferrer" style={{width:'100%',textAlign:'left',color:'inherit',textDecoration:'none',boxSizing:'border-box'}}><span><b>📢 {t('channelTitle')}</b><br/><span className="muted">{t('channelDesc')}</span></span><b>↗</b></a>
  </section>;
}

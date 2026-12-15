import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { useT } from '../i18n';
import { PromoCodeRedeem } from './PromoCodeRedeem';
type Submission={id:number;platform:string;url:string;claimed_views:number;verified_views:number;reward_coins:number;status:'pending'|'approved'|'rejected';created_at:string};
const platformName=(p:string)=>({tiktok:'TikTok',youtube:'YouTube',telegram:'Telegram',instagram:'Instagram',facebook:'Facebook',x:'X'}[p]||p);
export function PromoPage(){
 const {auth}=useSession();const {t}=useT();
 const [platform,setPlatform]=useState('tiktok'),[url,setUrl]=useState(''),[views,setViews]=useState('0');
 const [items,setItems]=useState<Submission[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const load=useCallback(async()=>{try{const r=await api<{submissions:Submission[]}>('/api/promo/me');setItems(r.submissions)}catch{}},[]);
 useEffect(()=>{
  if(auth.status!=='ok')return;
  void load();
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void load()},5000);
  const onFocus=()=>{if(document.visibilityState==='visible')void load()};
  document.addEventListener('visibilitychange',onFocus);
  return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',onFocus)};
 },[auth.status,load]);
 const submit=async()=>{if(busy)return;setBusy(true);setMessage('');try{await api('/api/promo/submit',{platform,url:url.trim(),claimedViews:Number(views)});setUrl('');setViews('0');setMessage(t('promoPending'));await load()}catch(e){const code=e instanceof ApiError?e.code:'';setMessage(code==='promo_duplicate'?'Эта ссылка уже отправлена.':code==='promo_pending_limit'?'У тебя уже 5 заявок на проверке.':'Проверь ссылку и количество просмотров.')}finally{setBusy(false)}};
 if(auth.status==='loading')return <section className="page"><div className="empty"><div className="spinner"/></div></section>;
 if(auth.status!=='ok')return <section className="page"><h1>📢 {t('promoTitle')}</h1><div className="notice">{t('loginNeeded')}</div></section>;
 return <section className="page"><h1>📢 {t('promoTitle')}</h1>
  <PromoCodeRedeem />
  <div className="wallet-card">🪙 <b>{t('promoRate')}</b></div>
  <div className="card"><p>{t('promoInfo')}</p><p className="muted" style={{fontSize:12}}>{t('promoRules')}</p>
   <label className="muted">{t('promoPlatform')}</label><select className="admin-search" value={platform} onChange={e=>setPlatform(e.target.value)}><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="telegram">Telegram</option><option value="instagram">Instagram</option><option value="facebook">Facebook</option><option value="x">X</option></select>
   <label className="muted">{t('promoUrl')}</label><input className="admin-search" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://..."/>
   <label className="muted">{t('promoViews')}</label><input className="admin-search" inputMode="numeric" value={views} onChange={e=>setViews(e.target.value.replace(/[^0-9]/g,''))}/>
   <button className="btn wide" disabled={busy||!url.trim()} onClick={()=>void submit()}>{busy?'…':t('promoSubmit')}</button>
   {message&&<div className="notice" style={{marginTop:10}}>{message}</div>}
  </div>
  <h2>{t('promoHistory')}</h2>{!items.length?<div className="empty">{t('promoNoSubmissions')}</div>:items.map(x=><div className="card" key={x.id}>
   <div className="row-between"><b>{platformName(x.platform)}</b><b>{x.status==='pending'?t('promoPending'):x.status==='approved'?t('promoApproved'):t('promoRejected')}</b></div>
   <a href={x.url} target="_blank" rel="noreferrer" style={{display:'block',overflowWrap:'anywhere',margin:'8px 0',color:'var(--blue)'}}>{x.url}</a>
   <div className="muted" style={{fontSize:12}}>{t('promoViews')}: {Number(x.claimed_views).toLocaleString()}</div>
   {x.status==='approved'&&<div className="muted" style={{fontSize:12}}>{t('promoVerified')}: {Number(x.verified_views).toLocaleString()} · {t('promoReward')}: <b style={{color:'var(--amber)'}}>+{Number(x.reward_coins).toLocaleString()} 🪙</b></div>}
  </div>)}</section>;
}

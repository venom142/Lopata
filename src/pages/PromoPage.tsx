import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { useT } from '../i18n';
type Submission={id:number;platform:string;url:string;claimed_views:number;verified_views:number;reward_coins:number;status:'pending'|'approved'|'rejected';created_at:string};
const platformName=(p:string)=>({tiktok:'TikTok',youtube:'YouTube',telegram:'Telegram',instagram:'Instagram',facebook:'Facebook',x:'X'}[p]||p);
export function PromoPage(){
 const {auth}=useSession();const {t}=useT();
 const [platform,setPlatform]=useState('tiktok'),[platformOpen,setPlatformOpen]=useState(false),[url,setUrl]=useState(''),[views,setViews]=useState('1000');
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
 const submit=async()=>{
  if(busy)return;
  const count=Number(views),raw=url.trim();
  if(!Number.isSafeInteger(count)||count<1000){setMessage('Минимум для заявки — 1000 просмотров.');return;}
  let parsed:URL;
  try{parsed=new URL(raw)}catch{setMessage('Вставь полную ссылку на публичную публикацию.');return;}
  const hosts:Record<string,string[]>={tiktok:['tiktok.com','vt.tiktok.com','vm.tiktok.com'],youtube:['youtube.com','youtu.be'],telegram:['t.me','telegram.me'],instagram:['instagram.com'],facebook:['facebook.com','fb.watch'],x:['x.com','twitter.com']};
  if(parsed.protocol!=='https:'||!hosts[platform]?.some(h=>parsed.hostname===h||parsed.hostname.endsWith('.'+h))){setMessage('Ссылка не соответствует выбранной платформе.');return;}
  setBusy(true);setMessage('');
  try{await api('/api/promo/submit',{platform,url:raw,claimedViews:count});setUrl('');setViews('1000');setMessage('✅ Заявка отправлена! Администратор получит сообщение в Telegram. Статус появится ниже.');await load()}
  catch(e){const code=e instanceof ApiError?e.code:'';setMessage(code==='promo_duplicate'?'Эта ссылка уже отправлена.':code==='promo_pending_limit'?'У тебя уже 5 заявок на проверке.':code==='bad_promo_submission'?'Проверь платформу, ссылку и просмотры (минимум 1000).':code==='network'?'Нет соединения. Попробуй ещё раз.':'Не удалось отправить заявку. Попробуй позже.')}
  finally{setBusy(false)}
};
 if(auth.status==='loading')return <section className="page"><div className="empty"><div className="spinner"/></div></section>;
 if(auth.status!=='ok')return <section className="page"><h1>📢 {t('promoTitle')}</h1><div className="notice">{t('loginNeeded')}</div></section>;
 return <section className="page"><h1>📢 {t('promoTitle')}</h1>
  <div className="wallet-card">🪙 <b>100 монет за каждые 1000 подтверждённых просмотров</b></div>
  <div className="card"><h2 style={{marginTop:0}}>Как получить монеты</h2><p>Опубликуй публичное видео или пост о Лопата Challenge. После ручной проверки администратор подтвердит просмотры и начислит награду.</p><p className="muted" style={{fontSize:12}}>Принимаются только реальные просмотры. Накрутка, закрытые публикации, повторные ссылки и фальшивая статистика не оплачиваются. Минимум для отправки заявки — 1000 просмотров.</p>
   <label className="muted">{t('promoPlatform')}</label>
   <div className="platform-picker">
    <button type="button" className="platform-trigger" aria-haspopup="listbox" aria-expanded={platformOpen} onClick={()=>setPlatformOpen(v=>!v)}>
     <span>{platformName(platform)}</span><span className="platform-chevron">⌄</span>
    </button>
    {platformOpen&&<div className="platform-menu" role="listbox" aria-label={t('promoPlatform')}>
     {(['tiktok','youtube','telegram','instagram','facebook','x'] as const).map(p=><button type="button" role="option" aria-selected={platform===p} className={'platform-option'+(platform===p?' selected':'')} key={p} onClick={()=>{setPlatform(p);setPlatformOpen(false);}}>
      <span>{platformName(p)}</span><span className="platform-check">{platform===p?'✓':''}</span>
     </button>)}
    </div>}
   </div>
   <label className="muted">{t('promoUrl')}</label><input className="admin-search" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://..."/>
   <label className="muted">{t('promoViews')}</label><input className="admin-search" inputMode="numeric" value={views} min="1000" type="number" inputMode="numeric" onChange={e=>setViews(e.target.value.replace(/[^0-9]/g,''))}/>
   <button className="btn wide" disabled={busy||!url.trim()||Number(views)<1000} onClick={()=>void submit()}>{busy?'Отправляем…':'Отправить на проверку'}</button>
   {message&&<div className="notice" style={{marginTop:10}}>{message}</div>}
  </div>
  <h2>{t('promoHistory')}</h2>{!items.length?<div className="empty">{t('promoNoSubmissions')}</div>:items.map(x=><div className="card" key={x.id}>
   <div className="row-between"><b>{platformName(x.platform)}</b><b>{x.status==='pending'?'⏳ На проверке':x.status==='approved'?'✅ Одобрена':'❌ Отклонена'}</b></div>
   <a href={x.url} target="_blank" rel="noreferrer" style={{display:'block',overflowWrap:'anywhere',margin:'8px 0',color:'var(--blue)'}}>{x.url}</a>
   <div className="muted" style={{fontSize:12}}>{t('promoViews')}: {Number(x.claimed_views).toLocaleString()}</div>
   {x.status==='approved'&&<div className="muted" style={{fontSize:12}}>{t('promoVerified')}: {Number(x.verified_views).toLocaleString()} · {t('promoReward')}: <b style={{color:'var(--amber)'}}>+{Number(x.reward_coins).toLocaleString()} 🪙</b></div>}
  </div>)}</section>;
}

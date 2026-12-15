import { useState } from 'react';
import { api, ApiError } from '../api';
import { useT } from '../i18n';
export function PromoCodeRedeem(){
 const {t}=useT();
 const [code,setCode]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[success,setSuccess]=useState(false);
 const redeem=async()=>{if(busy||!code.trim())return;setBusy(true);setMessage('');setSuccess(false);try{const r=await api<{reward:number;coins:number}>('/api/promo/redeem',{code:code.trim()});setSuccess(true);setMessage(t('promoCodeSuccess').replace('{reward}',r.reward.toLocaleString()).replace('{coins}',r.coins.toLocaleString()));setCode('')}catch(e){const c=e instanceof ApiError?e.code:'';setMessage(c==='promo_code_invalid'?t('promoCodeInvalid'):c==='promo_code_used'?t('promoCodeUsed'):c==='promo_code_exhausted'?t('promoCodeExhausted'):t('promoCodeFailed'))}finally{setBusy(false)}};
 return <div className="card"><h2>🎟️ {t('promoCodeActivate')}</h2><p className="muted" style={{fontSize:12}}>{t('promoCodeHint')}</p>
  <input className="admin-search" value={code} maxLength={32} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,''))} placeholder={t("promoCodePlaceholder")}/>
  <button className="btn wide" disabled={busy||!code.trim()} onClick={()=>void redeem()}>{busy?t('promoCodeChecking'):t('promoCodeButton')}</button>
  {message&&<div className="notice" style={{marginTop:10,borderColor:success?'var(--green)':'var(--line)'}}>{message}</div>}
 </div>;
}

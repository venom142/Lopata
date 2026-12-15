import { useState } from 'react';
import { api, ApiError } from '../api';
export function PromoCodeRedeem(){
 const [code,setCode]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[success,setSuccess]=useState(false);
 const redeem=async()=>{if(busy||!code.trim())return;setBusy(true);setMessage('');setSuccess(false);try{const r=await api<{reward:number;coins:number}>('/api/promo/redeem',{code:code.trim()});setSuccess(true);setMessage('Промокод активирован! +'+r.reward.toLocaleString('ru-RU')+' 🪙 · Баланс: '+r.coins.toLocaleString('ru-RU'));setCode('')}catch(e){const c=e instanceof ApiError?e.code:'';setMessage(c==='promo_code_invalid'?'Промокод не найден или уже не действует.':c==='promo_code_used'?'Ты уже активировал этот промокод.':c==='promo_code_exhausted'?'Все активации этого промокода использованы.':'Не удалось активировать код. Попробуй ещё раз.')}finally{setBusy(false)}};
 return <div className="card"><h2>🎟️ Активировать промокод</h2><p className="muted" style={{fontSize:12}}>Введи код и получи монеты на баланс.</p>
  <input className="admin-search" value={code} maxLength={32} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,''))} placeholder="Например, LOPATA500"/>
  <button className="btn wide" disabled={busy||!code.trim()} onClick={()=>void redeem()}>{busy?'Проверяем…':'Активировать'}</button>
  {message&&<div className="notice" style={{marginTop:10,borderColor:success?'var(--green)':'var(--line)'}}>{message}</div>}
 </div>;
}

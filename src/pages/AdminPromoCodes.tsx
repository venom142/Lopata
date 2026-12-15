import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

type Code={id:number;code:string;reward_coins:number;max_uses:number;used_count:number;expires_at:string|null;active:boolean;created_at:string};
export function AdminPromoCodes(){
 const [code,setCode]=useState(''),[reward,setReward]=useState('500'),[maxUses,setMaxUses]=useState('100'),[expiry,setExpiry]=useState('');
 const [items,setItems]=useState<Code[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const load=useCallback(async()=>{try{const r=await api<{codes:Code[]}>('/api/admin/promo-codes');setItems(r.codes)}catch{setMessage('Не удалось загрузить промокоды.')}},[]);
 useEffect(()=>{void load()},[load]);
 const create=async()=>{if(busy)return;setBusy(true);setMessage('');try{const r=await api<{code:Code}>('/api/admin/promo-codes',{code:code.trim(),rewardCoins:Number(reward),maxUses:Number(maxUses),expiresAt:expiry||null});setCode('');setMessage('Промокод создан: '+r.code.code);await load()}catch(e:any){setMessage(e?.code==='promo_code_exists'?'Такой промокод уже существует.':'Проверь код, награду и лимит активаций.')}finally{setBusy(false)}};
 const toggle=async(item:Code)=>{try{await api('/api/admin/promo-codes/toggle',{id:item.id,active:!item.active});await load()}catch{setMessage('Не удалось изменить статус промокода.')}};
 return <div className="card">
  <h2>🎟️ Промокоды</h2>
  <p className="muted" style={{fontSize:12}}>Создавай коды для игроков. Награда начисляется один раз на аккаунт.</p>
  <label className="muted">Название кода</label><input className="admin-search" value={code} maxLength={32} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,''))} placeholder="LOPATA500"/>
  <label className="muted">Награда в монетах</label><input className="admin-search" inputMode="numeric" value={reward} onChange={e=>setReward(e.target.value.replace(/[^0-9]/g,''))}/>
  <label className="muted">Максимум активаций</label><input className="admin-search" inputMode="numeric" value={maxUses} onChange={e=>setMaxUses(e.target.value.replace(/[^0-9]/g,''))}/>
  <label className="muted">Срок действия (необязательно)</label><input className="admin-search" type="datetime-local" value={expiry} onChange={e=>setExpiry(e.target.value)}/>
  <button className="btn wide" disabled={busy||code.length<3} onClick={()=>void create()}>{busy?'Создаю…':'＋ Создать промокод'}</button>
  {message&&<div className="notice" style={{marginTop:10}}>{message}</div>}
  <h3 style={{marginTop:16}}>Созданные коды</h3>
  {!items.length?<p className="muted">Промокодов пока нет.</p>:items.map(x=><div key={x.id} style={{padding:'10px 0',borderBottom:'1px solid var(--line)'}}>
   <div className="row-between"><b>{x.code}</b><b style={{color:'var(--amber)'}}>+{x.reward_coins} 🪙</b></div>
   <div className="muted" style={{fontSize:12}}>Активации: {x.used_count}/{x.max_uses}{x.expires_at?' · до '+new Date(x.expires_at).toLocaleString('ru-RU'):''}</div>
   <div className="row-between"><span className="muted">{x.active?'Активен':'Выключен'}</span><button className="btn ghost" onClick={()=>void toggle(x)}>{x.active?'Выключить':'Включить'}</button></div>
  </div>)}
 </div>;
}

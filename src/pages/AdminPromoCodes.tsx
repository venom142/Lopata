import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../api';

type Code={id:number;code:string;reward_coins:number;max_uses:number;used_count:number;expires_at:string|null;active:boolean;created_at:string};
const errorText=(e:unknown)=>{
 const code=e instanceof ApiError?e.code:'';
 if(code==='admin_only'||code==='admin_not_configured')return 'Нет прав администратора. Проверь ADMIN_TELEGRAM_IDS на Render.';
 if(code==='promo_code_exists')return 'Такой промокод уже существует.';
 if(code==='bad_promo_code_input')return 'Проверь код, награду, лимит и дату окончания.';
 if(code==='network')return 'Нет соединения с сервером. Проверь интернет.';
 return 'Ошибка сервера ('+(code||'неизвестно')+'). Открой журнал Render для подробностей.';
};
export function AdminPromoCodes(){
 const [code,setCode]=useState(''),[reward,setReward]=useState('500'),[maxUses,setMaxUses]=useState('100'),[expiry,setExpiry]=useState('');
 const [items,setItems]=useState<Code[]>([]),[busy,setBusy]=useState(false),[busyId,setBusyId]=useState<number|null>(null),[message,setMessage]=useState(''),[error,setError]=useState(false);
 const load=useCallback(async()=>{
  try{const r=await api<{codes:Code[]}>('/api/admin/promo-codes');setItems(r.codes||[]);return true}
  catch(e){setError(true);setMessage('Не удалось загрузить список. '+errorText(e));return false}
 },[]);
 useEffect(()=>{void load()},[load]);
 const create=async()=>{
  if(busy)return;
  const clean=code.trim().toUpperCase(),coins=Number(reward),uses=Number(maxUses);
  if(!/^[A-Z0-9_-]{3,32}$/.test(clean)||!Number.isSafeInteger(coins)||coins<1||coins>1000000||!Number.isSafeInteger(uses)||uses<1||uses>1000000){setError(true);setMessage('Код: 3–32 символа A-Z/0-9/_/-. Награда и лимит: от 1 до 1 000 000.');return}
  setBusy(true);setMessage('');setError(false);
  try{const r=await api<{code:Code}>('/api/admin/promo-codes',{code:clean,rewardCoins:coins,maxUses:uses,expiresAt:expiry?new Date(expiry).toISOString():null});setCode('');setMessage('Промокод '+r.code.code+' создан.');await load()}
  catch(e){setError(true);setMessage(errorText(e))}
  finally{setBusy(false)}
 };
 const toggle=async(item:Code)=>{
  setBusyId(item.id);setError(false);setMessage('');
  try{await api('/api/admin/promo-codes/toggle',{id:item.id,active:!item.active});setMessage(item.active?'Промокод выключен.':'Промокод включён.');await load()}
  catch(e){setError(true);setMessage('Не удалось изменить статус. '+errorText(e))}
  finally{setBusyId(null)}
 };
 const remove=async(item:Code)=>{
  if(!window.confirm('Удалить промокод '+item.code+'? Игроки больше не смогут его активировать. Уже начисленные монеты не забираются.'))return;
  setBusyId(item.id);setError(false);setMessage('');
  try{await api('/api/admin/promo-codes?id='+item.id,undefined,'DELETE');setItems(current=>current.filter(x=>x.id!==item.id));setMessage('Промокод '+item.code+' удалён.')}
  catch(e){setError(true);setMessage('Не удалось удалить промокод. '+errorText(e))}
  finally{setBusyId(null)}
 };
 return <div className="card">
  <div className="row-between"><h2>🎟️ Управление промокодами</h2><button className="btn ghost" disabled={busy||busyId!==null} onClick={()=>void load()}>↻</button></div>
  <p className="muted" style={{fontSize:12}}>Создавай коды, управляй доступностью и удаляй ненужные. Награда начисляется один раз на аккаунт.</p>
  <label className="muted">Название кода</label><input className="admin-search" value={code} maxLength={32} onChange={e=>setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,''))} placeholder="LOPATA500"/>
  <label className="muted">Награда в монетах</label><input className="admin-search" type="number" min="1" max="1000000" inputMode="numeric" value={reward} onChange={e=>setReward(e.target.value)}/>
  <label className="muted">Максимум активаций</label><input className="admin-search" type="number" min="1" max="1000000" inputMode="numeric" value={maxUses} onChange={e=>setMaxUses(e.target.value)}/>
  <label className="muted">Срок действия (необязательно)</label><input className="admin-search" type="datetime-local" value={expiry} onChange={e=>setExpiry(e.target.value)}/>
  <button className="btn wide" disabled={busy||!code.trim()} onClick={()=>void create()}>{busy?'Создаю…':'＋ Создать промокод'}</button>
  {message&&<div className="notice" role="status" style={{marginTop:10,borderColor:error?'var(--red)':'var(--green)'}}>{message}</div>}
  <h3 style={{marginTop:16}}>Созданные коды ({items.length})</h3>
  {!items.length?<p className="muted">Промокодов пока нет.</p>:items.map(x=><div key={x.id} style={{padding:'12px 0',borderBottom:'1px solid var(--line)'}}>
   <div className="row-between"><b style={{overflowWrap:'anywhere'}}>{x.code}</b><b style={{color:'var(--amber)',whiteSpace:'nowrap'}}>+{Number(x.reward_coins).toLocaleString('ru-RU')} 🪙</b></div>
   <div className="muted" style={{fontSize:12}}>Активации: {x.used_count}/{x.max_uses}{x.expires_at?' · до '+new Date(x.expires_at).toLocaleString('ru-RU'):''}</div>
   <div className="row-between" style={{gap:8,marginTop:8}}><span className="muted">{x.active?'🟢 Активен':'⚪ Выключен'}</span>
    <div className="row-between" style={{gap:6}}><button className="btn ghost" disabled={busyId!==null} onClick={()=>void toggle(x)}>{busyId===x.id?'…':x.active?'Выключить':'Включить'}</button><button className="btn ghost" disabled={busyId!==null} onClick={()=>void remove(x)}>🗑 Удалить</button></div>
   </div>
  </div>)}
 </div>;
}

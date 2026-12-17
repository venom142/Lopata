import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { AdminPromoCodes } from './AdminPromoCodes';

type Player = {
  id:number; telegram_id:string; public_id:string; is_tester:boolean; first_name:string; last_name:string|null; username:string|null;
  coins:number|string; hits:number|string; misses:number|string; best_streak:number|string; rounds_played:number|string;
  play_time_ms:number|string; achievements:number|string; created_at:string; last_seen_at:string;
};
type Action = {id:number;action:string;delta:number;balance_after:number;created_at:string;admin_name:string;target_name:string;target_username:string|null};
type Data = {
  stats:{players:number;hits:number|string;misses:number|string;coins:number|string;active_players:number;new_today:number;
    play_time_ms:number|string;active_sessions:number;achievements_unlocked:number};
  users:Player[]; actions:Action[]; promos:{id:number;platform:string;url:string;claimed_views:number;created_at:string;user_id:number;first_name:string;username:string|null;public_id:string}[];
  event:{event_key:string;starts_at:string;ends_at:string;remaining_seconds:number}|null;
};
const num=(v:number|string|undefined)=>Number(v||0);
const fmt=(v:number|string|undefined)=>num(v).toLocaleString('ru-RU');
const duration=(v:number|string|undefined)=>{const m=Math.floor(num(v)/60000);const h=Math.floor(m/60);return h? h+' ч '+(m%60)+' мин':m+' мин';};
const date=(v:string)=>v?new Date(v).toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';

function PromoReview({item,onReview}:{item:Data['promos'][number];onReview:(id:number,approve:boolean,views:number)=>void}){
 const [views,setViews]=useState(String(item.claimed_views||0));
 return <div style={{padding:'12px 0',borderBottom:'1px solid var(--line)'}}>
  <b>{item.first_name||item.username||'Игрок'} · {item.platform}</b>
  <div className="muted" style={{fontSize:12}}>Заявлено: {fmt(item.claimed_views)} просмотров</div>
  <a href={item.url} target="_blank" rel="noreferrer" style={{display:'block',overflowWrap:'anywhere',margin:'7px 0',color:'var(--blue)'}}>{item.url}</a>
  <input className="admin-search" inputMode="numeric" value={views} onChange={e=>setViews(e.target.value.replace(/[^0-9]/g,''))} placeholder="Подтверждённые просмотры"/>
  <div className="row-between" style={{gap:8}}>
   <button className="btn" onClick={()=>onReview(item.id,true,Number(views))}>✓ Подтвердить</button>
   <button className="btn ghost" onClick={()=>onReview(item.id,false,0)}>✕ Отклонить</button>
  </div>
 </div>;
}

export function AdminPage(){
 const [data,setData]=useState<Data|null>(null),[query,setQuery]=useState(''),[amount,setAmount]=useState('100');
 const [busy,setBusy]=useState<number|null>(null),[message,setMessage]=useState(''),[loading,setLoading]=useState(false),[eventMinutes,setEventMinutes]=useState('30'),[eventBusy,setEventBusy]=useState(false);
 const load=useCallback(async(q=query)=>{setLoading(true);try{const result=await api<Data>('/api/admin'+(q.trim()?'?q='+encodeURIComponent(q.trim()):''));setData(result);setMessage('')}catch{setMessage('Не удалось загрузить данные админки. Попробуй обновить.')}finally{setLoading(false)}},[query]);
 useEffect(()=>{
  void load('');
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void load()},5000);
  const onFocus=()=>{if(document.visibilityState==='visible')void load()};
  document.addEventListener('visibilitychange',onFocus);
  return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',onFocus)};
 },[load]);
 const change=async(p:Player,sign:1|-1)=>{const n=Number(amount);if(!Number.isSafeInteger(n)||n<1||n>1000000){setMessage('Введи число от 1 до 1 000 000');return}
  setBusy(p.id);setMessage('');try{await api('/api/admin/coins',{userId:p.id,delta:n*sign});setMessage((sign>0?'Начислено ':'Снято ')+fmt(n)+' монет · '+(p.first_name||'Игрок'));await load()}catch{setMessage('Операция не выполнена. Проверь баланс игрока.')}finally{setBusy(null)}};
 const startEvent=async()=>{const n=Number(eventMinutes);if(!Number.isSafeInteger(n)||n<1||n>525600){setMessage('Укажи длительность от 1 до 525600 минут.');return}setEventBusy(true);try{await api('/api/admin/event/start',{minutes:n});setMessage('КАБЕЛЬДЖОН АБЮЗ запущен.');await load()}catch{setMessage('Не удалось запустить событие.')}finally{setEventBusy(false)}};
 const endEvent=async()=>{setEventBusy(true);try{await api('/api/admin/event/end',{});setMessage('Событие завершено.');await load()}catch{setMessage('Не удалось завершить событие.')}finally{setEventBusy(false)}};
 const setTester=async(p:Player)=>{try{await api('/api/admin/title/tester',{userId:p.id,enabled:!p.is_tester});setMessage(!p.is_tester?'Титул ТЕСТЕР выдан.':'Титул ТЕСТЕР снят.');await load()}catch{setMessage('Не удалось изменить титул тестера.')}};
 const review=async(id:number,approve:boolean,views:number)=>{try{await api('/api/admin/promo/review',{submissionId:id,approve,verifiedViews:views});setMessage(approve?'Реклама подтверждена, награда начислена.':'Заявка отклонена.');await load()}catch{setMessage('Не удалось обработать заявку. Возможно, её уже проверили.')}};
 const stats=data?.stats;
 return <section className="page admin-page">
  <div className="row-between"><div><div className="muted" style={{fontSize:12,fontWeight:800,letterSpacing:1}}>LOPATA CHALLENGE · CONTROL CENTER</div><h1>🛡️ Мега-админка</h1></div><button className="btn ghost" disabled={loading} onClick={()=>void load()}>↻ Обновить</button></div>
  {message&&<div className="notice">{message}</div>}
  <div className="card"><h2>🔥 КАБЕЛЬДЖОН АБЮЗ</h2>
   {data?.event?<p className="notice">Событие активно · осталось {Math.floor(data.event.remaining_seconds/60)} мин {data.event.remaining_seconds%60} сек</p>:<p className="muted">Событие сейчас выключено.</p>}
   <label className="muted" style={{display:'block',margin:'8px 0'}}>Длительность в минутах</label>
   <input className="admin-search" inputMode="numeric" value={eventMinutes} onChange={e=>setEventMinutes(e.target.value.replace(/[^0-9]/g,''))} placeholder="Например, 30" />
   <div className="row-between" style={{gap:8}}><button className="btn" disabled={eventBusy} onClick={()=>void startEvent()}>▶ Запустить событие</button><button className="btn ghost" disabled={eventBusy||!data?.event} onClick={()=>void endEvent()}>■ Завершить</button></div>
   <p className="muted" style={{fontSize:12}}>Событие завершится автоматически по таймеру. Купленные предметы останутся у игроков навсегда.</p>
  </div>
  <AdminPromoCodes />
  <h2>📊 Общая статистика</h2>
  <div className="stat-grid">
   <div className="stat"><div className="stat-v">{fmt(stats?.players)}</div><div className="stat-k">Всего игроков</div></div>
   <div className="stat"><div className="stat-v">{fmt(stats?.active_players)}</div><div className="stat-k">Активны сейчас*</div></div>
   <div className="stat"><div className="stat-v">{fmt(stats?.new_today)}</div><div className="stat-k">Новых сегодня</div></div>
   <div className="stat"><div className="stat-v">{fmt(stats?.hits)}</div><div className="stat-k">Попаданий</div></div>
   <div className="stat"><div className="stat-v">{fmt(stats?.misses)}</div><div className="stat-k">Промахов</div></div>
   <div className="stat"><div className="stat-v">{fmt(stats?.coins)}</div><div className="stat-k">Монет у игроков</div></div>
   <div className="stat"><div className="stat-v">{fmt(stats?.active_sessions)}</div><div className="stat-k">Активных сессий</div></div>
   <div className="stat"><div className="stat-v">{duration(stats?.play_time_ms)}</div><div className="stat-k">Время в игре</div></div>
   <div className="stat"><div className="stat-v">{fmt(stats?.achievements_unlocked)}</div><div className="stat-k">Достижений открыто</div></div>
  </div>
  <p className="muted" style={{fontSize:11}}>*Активность за последние 5 минут. Время в игре — сохранённое суммарное время.</p>
  <div className="card">
   <div className="row-between"><h2>👥 Игроки</h2><span className="muted">{data?.users.length??0} найдено · максимум 100</span></div>
   <input className="admin-search" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void load(query)}} placeholder="Поиск: имя, @username, Telegram ID или SC-ID"/>
   <div className="row-between" style={{gap:8}}><button className="btn" disabled={loading} onClick={()=>void load(query)}>🔎 Найти</button><button className="btn ghost" disabled={loading||!query} onClick={()=>{setQuery('');void load('')}}>Сбросить</button></div>
   <input className="admin-search" inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Сколько монет начислить / снять"/>
   <p className="muted" style={{fontSize:12}}>Баланс можно изменить на сумму от 1 до 1 000 000 монет. Все операции записываются в журнал.</p>
  </div>
  {(data?.users||[]).map(p=><div className="card" key={p.id}>
   <div className="row-between" style={{alignItems:'flex-start',gap:8}}>
    <div style={{minWidth:0}}><b>{[p.first_name,p.last_name].filter(Boolean).join(' ')||p.username||'Игрок'}</b><div className="muted" style={{fontSize:12}}>@{p.username||'нет username'} · {p.public_id||'ID '+p.id}</div></div>
    <div style={{textAlign:'right',whiteSpace:'nowrap'}}><b style={{color:'var(--amber)'}}>🪙 {fmt(p.coins)}</b><div className="muted" style={{fontSize:11}}>баланс</div></div>
   </div>
   <div className="muted" style={{fontSize:12,marginTop:8}}>TG: {p.telegram_id} · Попадания: {fmt(p.hits)} · Промахи: {fmt(p.misses)}</div>
   <div className="muted" style={{fontSize:12}}>Серия: {fmt(p.best_streak)} · Сессии: {fmt(p.rounds_played)} · В игре: {duration(p.play_time_ms)} · 🏅 {fmt(p.achievements)}</div>
   <div className="muted" style={{fontSize:11,marginTop:5}}>Регистрация: {date(p.created_at)} · Последний вход: {date(p.last_seen_at)}</div>
   <div className="row-between" style={{marginTop:12,gap:8}}><button className="btn" disabled={busy===p.id||loading} onClick={()=>void change(p,1)}>＋ Начислить</button><button className="btn ghost" disabled={busy===p.id||loading||num(p.coins)<Number(amount)} onClick={()=>void change(p,-1)}>− Снять</button></div>
   <button className={'btn wide '+(p.is_tester?'ghost':'')} style={{marginTop:8}} disabled={loading} onClick={()=>void setTester(p)}>{p.is_tester?'🧪 Снять статус тестера':'🧪 Выдать титул ТЕСТЕР'}</button>
  </div>)}
  {data&&!data.users.length&&<div className="empty">Игроки не найдены</div>}
  <div className="card">
   <div className="row-between"><h2>📢 Реклама игроков</h2><span className="muted">{data?.promos?.length??0} на проверке</span></div>
   {!data?.promos?.length?<p className="muted">Новых рекламных заявок нет.</p>:data.promos.map(p=><PromoReview key={p.id} item={p} onReview={review}/>)}
  </div>
  <div className="card">
   <div className="row-between"><h2>🧾 Журнал действий</h2><span className="muted">Последние 20</span></div>
   {!data?.actions?.length?<p className="muted">Операций пока нет.</p>:data.actions.map(a=><div key={a.id} style={{padding:'10px 0',borderBottom:'1px solid var(--line)'}}>
    <div className="row-between"><b>{a.action==='coins_add'?'🟢 Начисление':a.action==='promo_reward'?'📢 Награда за рекламу':'🔴 Списание'}</b><b>{a.delta>0?'+':''}{fmt(a.delta)} 🪙</b></div>
    <div className="muted" style={{fontSize:12}}>Игрок: {a.target_name||a.target_username||'Игрок'} · Баланс после: {fmt(a.balance_after)}</div>
    <div className="muted" style={{fontSize:11}}>{date(a.created_at)}</div>
   </div>)}
  </div>
 </section>;
}

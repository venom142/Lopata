import { useEffect, useState } from 'react';
import { api } from '../api';
type Player={id:number;telegram_id:string;first_name:string;last_name:string|null;username:string|null;coins:number;hits:number;misses:number;best_streak:number};
type Data={stats:{players:number;hits:number;misses:number;coins:number};users:Player[]};
export function AdminPage(){
 const [data,setData]=useState<Data|null>(null),[query,setQuery]=useState(''),[amount,setAmount]=useState('100'),[busy,setBusy]=useState<number|null>(null),[message,setMessage]=useState('');
 const load=()=>api<Data>('/api/admin').then(setData).catch(()=>setMessage('Не удалось загрузить админку.'));
 useEffect(()=>{load()},[]);
 const change=async(p:Player,sign:1|-1)=>{const n=Number(amount);if(!Number.isSafeInteger(n)||n<1||n>1000000){setMessage('Введите число от 1 до 1 000 000');return}setBusy(p.id);setMessage('');try{await api('/api/admin/coins',{userId:p.id,delta:n*sign});setMessage('Баланс обновлён');await load()}catch{setMessage('Не удалось изменить баланс')}finally{setBusy(null)}};
 const list=(data?.users||[]).filter(p=>[p.first_name,p.last_name,p.username,p.telegram_id,String(p.id)].join(' ').toLowerCase().includes(query.toLowerCase()));
 return <section className="page"><div className="row-between"><h1>🛡️ Админ-панель</h1><button className="btn ghost" onClick={load}>↻</button></div>
 {message&&<div className="notice">{message}</div>}
 <div className="stat-grid"><div className="stat"><div className="stat-v">{data?.stats.players??'—'}</div><div className="stat-k">Игроков</div></div><div className="stat"><div className="stat-v">{data?.stats.hits??'—'}</div><div className="stat-k">Попаданий</div></div><div className="stat"><div className="stat-v">{data?.stats.coins??'—'}</div><div className="stat-k">Монет</div></div></div>
 <div className="card"><h2>Управление игроками</h2><input className="admin-search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Поиск: имя, username или Telegram ID"/><input className="admin-search" inputMode="numeric" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Количество монет"/><p className="muted">Последние 100 игроков. Можно начислять и снимать монеты.</p></div>
 {list.map(p=><div className="card" key={p.id}><div className="row-between"><b>{[p.first_name,p.last_name].filter(Boolean).join(' ')||p.username||'Игрок'}</b><b>🪙 {p.coins}</b></div><div className="muted">@{p.username||'нет username'} · TG: {p.telegram_id}</div><div className="muted">Попадания: {p.hits} · Промахи: {p.misses} · Серия: {p.best_streak}</div><div className="row-between" style={{marginTop:10}}><button className="btn" disabled={busy===p.id} onClick={()=>change(p,1)}>+ Начислить</button><button className="btn ghost" disabled={busy===p.id} onClick={()=>change(p,-1)}>− Снять</button></div></div>)}
 {!list.length&&<div className="empty">Игроки не найдены</div>}</section>;
}
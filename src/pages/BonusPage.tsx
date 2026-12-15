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
  const [refCode,setRefCode]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const {auth,refreshProfile}=useSession();
  const {t}=useT();
  const loadDaily=async()=>{try{setDaily(await api<DailyStatus>('/api/daily-bonus'));}catch{setMessage('Не удалось загрузить ежедневный бонус.');}};
  const loadQuests=async()=>{try{const r=await api<{quests:Quest[]}>('/api/daily-quests');setQuests(r.quests);}catch{setMessage('Не удалось загрузить задания.');}};
  const loadReferral=async()=>{try{setReferral(await api<{code:string;invited:number;reward:number}>('/api/referral'));}catch{setMessage('Не удалось загрузить приглашения.');}};
  useEffect(()=>{if(auth.status==='ok'){void loadDaily();void loadQuests();void loadReferral();}},[auth.status]);
  const claimDaily=async()=>{if(busy||!daily?.canClaim)return;setBusy(true);setMessage('');try{const r=await api<{reward:number;coins:number;streakDays:number}>('/api/daily-bonus/claim',{});setMessage('Получено +'+r.reward.toLocaleString('ru-RU')+' 🪙! Серия: '+r.streakDays+' дн. Баланс: '+r.coins.toLocaleString('ru-RU'));await refreshProfile();await loadDaily();}catch(e){setMessage(e instanceof ApiError&&e.code==='daily_bonus_cooldown'?'Бонус уже получен. Загляни позже!':'Не удалось получить бонус.');await loadDaily();}finally{setBusy(false);}};
  const claimQuest=async(code:string)=>{if(busy)return;setBusy(true);setMessage('');try{const r=await api<{reward:number;coins:number}>('/api/daily-quests/claim',{code});setMessage('Задание выполнено! +'+r.reward+' 🪙');await refreshProfile();await loadQuests();}catch(e){setMessage(e instanceof ApiError&&e.code==='quest_claimed'?'Награда уже получена.':'Сначала выполни задание.');await loadQuests();}finally{setBusy(false);}};
  const applyReferral=async()=>{if(busy)return;setBusy(true);setMessage('');try{const r=await api<{coins:number}>('/api/referral/apply',{code:refCode});setMessage('Код принят! Тебе начислено +100 🪙.');setRefCode('');await refreshProfile();await loadReferral();}catch(e){const code=e instanceof ApiError?e.code:'';setMessage(code==='referral_self'?'Нельзя использовать собственный код.':code==='referral_used'?'Ты уже использовал приглашение.':'Код не найден или введён неверно.');}finally{setBusy(false);}};
  const back=<button className="btn ghost" onClick={()=>setSection('menu')}>← Назад к бонусам</button>;
  if(section==='ads')return <section className="page">{back}<PromoPage/></section>;
  if(section==='codes')return <section className="page">{back}<h1>🎟️ Промокоды</h1><PromoCodeRedeem/></section>;
  if(section==='ton')return <section className="page">{back}<h1>💎 Награды TON</h1><div className="card center"><div style={{fontSize:48}}>💎</div><h2>0.1 TON за 100 000 🪙</h2><p className="muted">Планируемый курс обмена игровых монет на TON.</p><div className="notice">Вывод пока не запущен. Заявки и переводы не принимаются.</div><p className="muted">Не отправляй никому seed-фразу, пароль или коды от кошелька.</p></div></section>;
  if(section==='daily')return <section className="page">{back}<h1>🎁 Ежедневный бонус</h1>{auth.status!=='ok'?<div className="notice">{t('loginNeeded')}</div>:<div className="card center"><div style={{fontSize:52}}>🎁</div><h2>День {daily?.nextStreak??1} из 7</h2><p className="muted">Заходи раз в сутки. Если пропустить больше 48 часов, серия начнётся заново.</p><div className="wallet-card">🪙 <b>{(daily?.reward??100).toLocaleString('ru-RU')}</b></div><div className="muted">Текущая серия: {daily?.streakDays??0} дн.</div><button className="btn wide" disabled={busy||!daily?.canClaim} onClick={()=>void claimDaily()}>{busy?'Получаем…':daily?.canClaim?'Забрать награду':'Уже получено'}</button>{daily?.nextClaimAt&&<p className="muted">Следующий бонус: {new Date(daily.nextClaimAt).toLocaleString('ru-RU')}</p>}{message&&<div className="notice">{message}</div>}</div>}</section>;
  if(section==='quests')return <section className="page">{back}<h1>📋 Ежедневные задания</h1><p className="muted">Задания обновляются каждый день.</p>{quests.map(q=><div className="card" key={q.code}><div className="row-between"><b>{q.title}</b><b>🪙 {q.reward}</b></div><div className="quest-progress"><div style={{width:Math.min(100,q.progress/q.goal*100)+'%'}}/></div><div className="row-between muted"><span>{Math.min(q.progress,q.goal)} / {q.goal}</span><span>{q.claimed?'Получено':q.completed?'Можно забрать':'В процессе'}</span></div><button className="btn wide" disabled={busy||q.claimed||!q.completed} onClick={()=>void claimQuest(q.code)}>{q.claimed?'Награда получена':q.completed?'Забрать награду':'Выполнить задание'}</button></div>)}{message&&<div className="notice">{message}</div>}</section>;
  if(section==='referral')return <section className="page">{back}<h1>👥 Пригласи друга</h1><div className="card center"><div style={{fontSize:48}}>🎁</div><h2>Твой код: {referral?.code??'…'}</h2><p className="muted">Поделись кодом с другом. Друг получит 100 🪙, а ты — 250 🪙 после активации кода.</p><button className="btn wide" onClick={()=>{if(referral?.code)void navigator.clipboard?.writeText(referral.code).then(()=>setMessage('Код скопирован!')).catch(()=>setMessage('Не удалось скопировать код.'));}}>📋 Скопировать код</button><div className="stat-grid"><div className="stat"><div className="stat-v">{referral?.invited??0}</div><div className="stat-k">Приглашено</div></div></div></div><div className="card"><b>Есть код друга?</b><input className="field" value={refCode} onChange={e=>setRefCode(e.target.value.toUpperCase())} placeholder="Введи код приглашения" maxLength={12}/><button className="btn wide" disabled={busy||refCode.trim().length<6} onClick={()=>void applyReferral()}>Активировать код</button>{message&&<div className="notice">{message}</div>}</div></section>;
  return <section className="page"><h1>🎁 Бонусы</h1><p className="muted">Выбери, какой бонус хочешь получить.</p>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>setSection('ads')}><span><b>📢 Реклама</b><br/><span className="muted">Получай монеты за продвижение игры</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>setSection('codes')}><span><b>🎟️ Промокоды</b><br/><span className="muted">Вводи промокоды и получай монеты</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>{setSection('daily');void loadDaily();}}><span><b>🎁 Ежедневный бонус</b><br/><span className="muted">Серия входов до 7 дней</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>{setSection('quests');void loadQuests();}}><span><b>📋 Ежедневные задания</b><br/><span className="muted">Выполняй задания и забирай монеты</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>{setSection('referral');void loadReferral();}}><span><b>👥 Пригласить друга</b><br/><span className="muted">Код друга и бонусы за приглашения</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={()=>setSection('ton')}><span><b>💎 Награды TON</b><br/><span className="muted">Условия будущего обмена монет</span></span><b>›</b></button>
    <a className="card row-between" href="https://t.me/Lopata_Challenge_top" target="_blank" rel="noopener noreferrer" style={{width:'100%',textAlign:'left',color:'inherit',textDecoration:'none',boxSizing:'border-box'}}><span><b>📢 Telegram-канал</b><br/><span className="muted">Новости, обновления и события Лопата Challenge</span></span><b>↗</b></a>
  </section>;
}

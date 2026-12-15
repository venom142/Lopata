import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { useT } from '../i18n';
import { PromoPage } from './PromoPage';
import { PromoCodeRedeem } from './PromoCodeRedeem';

type Section = 'menu' | 'ads' | 'codes' | 'daily' | 'ton';
type DailyStatus = { reward: number; canClaim: boolean; nextClaimAt: string | null; lastClaimedAt: string | null };

export function BonusPage() {
  const [section, setSection] = useState<Section>('menu');
  const [daily, setDaily] = useState<DailyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const { auth, refreshProfile } = useSession();
  const { t } = useT();

  const loadDaily = async () => {
    try { setDaily(await api<DailyStatus>('/api/daily-bonus')); } catch { setMessage('Не удалось загрузить ежедневный бонус.'); }
  };
  useEffect(() => { if (auth.status === 'ok') void loadDaily(); }, [auth.status]);

  const claim = async () => {
    if (busy || !daily?.canClaim) return;
    setBusy(true); setMessage('');
    try {
      const result = await api<{ reward: number; coins: number; nextClaimAt: string }>('/api/daily-bonus/claim', {});
      setMessage('Получено +' + result.reward.toLocaleString('ru-RU') + ' 🪙! Баланс: ' + result.coins.toLocaleString('ru-RU'));
      await refreshProfile();
      await loadDaily();
    } catch (error) {
      const code = error instanceof ApiError ? error.code : '';
      setMessage(code === 'daily_bonus_cooldown' ? 'Бонус уже получен. Загляни завтра!' : 'Не удалось получить бонус. Попробуй ещё раз.');
      await loadDaily();
    } finally { setBusy(false); }
  };

  if (section === 'ads') return <section className="page"><button className="btn ghost" onClick={() => setSection('menu')}>← Назад к бонусам</button><PromoPage /></section>;
  if (section === 'codes') return <section className="page"><button className="btn ghost" onClick={() => setSection('menu')}>← Назад к бонусам</button><h1>🎟️ Промокоды</h1><PromoCodeRedeem /></section>;
  if (section === 'ton') return <section className="page">
    <button className="btn ghost" onClick={() => setSection('menu')}>← Назад к бонусам</button>
    <h1>💎 Награды TON</h1>
    <div className="card center">
      <div style={{fontSize:48}}>💎</div>
      <h2>0.1 TON за 100 000 🪙</h2>
      <p className="muted">Планируемый курс обмена игровых монет на TON.</p>
      <div className="notice">Вывод пока не запущен. Сейчас заявки и переводы не принимаются. Сначала нужно подготовить резерв выплат, правила и защиту от накрутки.</div>
      <p className="muted">Не отправляй никому seed-фразу, пароль или коды от кошелька. Для запуска выплат будут опубликованы отдельные официальные условия.</p>
    </div>
  </section>;
  if (section === 'daily') return <section className="page">
    <button className="btn ghost" onClick={() => setSection('menu')}>← Назад к бонусам</button>
    <h1>🎁 Ежедневные бонусы</h1>
    {auth.status !== 'ok' ? <div className="notice">{t('loginNeeded')}</div> : <>
      <div className="card center"><div style={{fontSize:54}}>🎁</div><h2>Ежедневная награда</h2><p className="muted">Забирай монеты раз в 24 часа.</p><div className="wallet-card">🪙 <b>{(daily?.reward ?? 100).toLocaleString('ru-RU')}</b></div>
      <button className="btn wide" disabled={busy || !daily?.canClaim} onClick={() => void claim()}>{busy ? 'Получаем…' : daily?.canClaim ? 'Забрать бонус' : 'Уже получено'}</button>
      {daily?.nextClaimAt && <p className="muted">Следующий бонус: {new Date(daily.nextClaimAt).toLocaleString('ru-RU')}</p>}
      {message && <div className="notice">{message}</div>}</div>
    </>}
  </section>;

  return <section className="page">
    <h1>🎁 Бонусы</h1>
    <p className="muted">Выбери, какой бонус хочешь получить.</p>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={() => setSection('ads')}><span><b>📢 Реклама</b><br/><span className="muted">Получай монеты за продвижение игры</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={() => setSection('codes')}><span><b>🎟️ Промокоды</b><br/><span className="muted">Вводи промокоды и получай монеты</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={() => {setSection('daily');void loadDaily();}}><span><b>🎁 Ежедневные бонусы</b><br/><span className="muted">Забирай награду раз в 24 часа</span></span><b>›</b></button>
    <button className="card row-between" style={{width:'100%',textAlign:'left',border:0,color:'inherit'}} onClick={() => setSection('ton')}><span><b>💎 Награды TON</b><br/><span className="muted">Условия будущего обмена монет</span></span><b>›</b></button>
    <a className="card row-between" href="https://t.me/Lopata_Challenge_top" target="_blank" rel="noopener noreferrer" style={{width:'100%',textAlign:'left',color:'inherit',textDecoration:'none',boxSizing:'border-box'}}>
      <span><b>📢 Telegram-канал</b><br/><span className="muted">Новости, обновления и события Лопата Challenge</span></span><b>↗</b>
    </a>
  </section>;
}

import { useEffect, useState } from 'react';
import { useT, type Lang } from '../i18n';
import { useSession } from '../session';
import { Avatar } from '../ui/Avatar';
import { closeApp, tg } from '../telegram';
import { useToast } from '../ui/Toasts';
import { api, ApiError, type PvpHistoryMatch } from '../api';

const formatPlayTime = (ms: number, t: (k: any) => string) => {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} ${t('timeHours')} ${minutes} ${t('timeMinutes')}` : `${minutes} ${t('timeMinutes')}`;
};

export function ProfilePage() {
  const { t, lang, setLang } = useT();
  const { auth, retry, refreshProfile } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);\n  const [pvpHistory,setPvpHistory]=useState<PvpHistoryMatch[]>([]);\n  const [historyLoading,setHistoryLoading]=useState(false);\n  useEffect(()=>{if(auth.status!=='ok')return;let live=true;setHistoryLoading(true);api<{matches:PvpHistoryMatch[]}>('/api/pvp/history').then(r=>{if(live)setPvpHistory(r.matches)}).catch(()=>{}).finally(()=>{if(live)setHistoryLoading(false)});return()=>{live=false}},[auth.status]);
  const [titleBusy, setTitleBusy] = useState(false);
  const [donateBusy, setDonateBusy] = useState(false);
  const [fpsMenuOpen, setFpsMenuOpen] = useState(false);
  const [renderFps, setRenderFps] = useState(() => {
    try { return localStorage.getItem('lopata_render_fps') || '0'; } catch { return '0'; }
  });
  const changeRenderFps = (value: string) => {
    setRenderFps(value);
    try { localStorage.setItem('lopata_render_fps', value); } catch { /* storage may be unavailable */ }
  };

  const langSwitch = (
    <div className="card">
      <div className="row-between"><span>{t('language')}</span>
        <div className="seg small">
          {(['uk', 'ru', 'en'] as Lang[]).map((l) => <button key={l} className={lang === l ? 'on' : ''} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}
        </div>
      </div>
    </div>
  );

  if (auth.status === 'loading') return <section className="page"><div className="empty"><div className="spinner" /></div></section>;
  if (auth.status !== 'ok') {
    return (
      <section className="page">
        <h1>👤 {t('navProfile')}</h1>
        <div className="card center">
          <p>{auth.status === 'error' ? t('authFailed') : t('guestText')}</p>
          {auth.status === 'guest' && <p className="hint">{t('loginNeeded')}</p>}
          {auth.status === 'error' && <button className="btn" disabled={busy} onClick={() => { setBusy(true); retry(); }}>{t('retry')}</button>}
        </div>
      {langSwitch}
      </section>
    );
  }
  const p = auth.profile;
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ') || p.username || t('playerFallback');
  const pvpRank = p.pvp.elo >= 1800 ? '👑 ЛЕГЕНДА' : p.pvp.elo >= 1600 ? '💎 АЛМАЗ' : p.pvp.elo >= 1400 ? '🥇 ЗОЛОТО' : p.pvp.elo >= 1200 ? '🥈 СЕРЕБРО' : p.pvp.elo >= 1000 ? '🥉 БРОНЗА' : '🪵 НОВИЧОК';
  const s = p.stats;
  const titleNames:Record<string,string>={tester:'🧪 ТЕСТЕР',champion:'🏆 ЧЕМПИОН',arena:'⚔️ ВОИН АРЕНЫ',diamond:'💎 АЛМАЗ',sniper:'🎯 СНАЙПЕР',unstoppable:'🔥 НЕПОБЕДИМЫЙ',legend:'👑 ЛЕГЕНДА',veteran:'⭐ ВЕТЕРАН'};
  const donate=async(stars:number)=>{
    const webApp=tg();
    if(donateBusy)return;
    if(!webApp?.openInvoice){toast({icon:'⚠️',title:'Открой игру через Telegram, чтобы купить монеты'});return;}
    setDonateBusy(true);
    try{
      const invoice=await api<{invoiceUrl:string;coins:number}>('/api/coins/purchase/invoice',{stars});
      webApp.openInvoice(invoice.invoiceUrl,(status:string)=>{
        if(status==='paid'){toast({icon:'🪙',title:'Покупка успешна! Монеты начисляются.'});window.setTimeout(()=>void refreshProfile(),1200);}
        else if(status==='failed')toast({icon:'⚠️',title:'Платёж не прошёл. Попробуй позже.'});
        setDonateBusy(false);
      });
    }catch(e){
      const code=e instanceof ApiError?e.code:'error';
      toast({icon:'⚠️',title:code==='payment_unavailable'?'Оплата временно недоступна':'Не удалось создать счёт на монеты'});
      setDonateBusy(false);
    }
  };
  const chooseTitle=async(id:string)=>{setTitleBusy(true);try{await api('/api/title/equip',{titleId:id});await refreshProfile();toast({icon:'🏷️',title:'Титул обновлён'});}catch{toast({icon:'⚠️',title:'Не удалось выбрать титул'});}finally{setTitleBusy(false)}};
  const copy = () => { navigator.clipboard?.writeText(p.id).then(() => toast({ icon: '📋', title: t('copied') })).catch(() => {}); };
  const items: [string, string | number][] = [
    [t('hits'), s.hits], [t('misses'), s.misses], [t('bestStreak'), s.bestStreak],
    [t('total'), s.totalStrikes], [t('accuracy'), (s.accuracy * 100).toFixed(1) + '%'], [t('rounds'), s.roundsPlayed],
    [t('playTime'), formatPlayTime(s.playTimeMs,t)],
  ];
  return (
    <section className="page">
      <div className="hero card">
        <Avatar name={name} url={p.photoUrl} size={84} />
        <h2 data-testid="profile-name">{name}</h2>
        {p.username && <div className="muted">@{p.username}</div>}
        <button className="chip" onClick={copy} title={t('copied')}>{t('playerId')}: <b data-testid="player-id">{p.id}</b></button>
      </div>
      <div className="wallet-card" style={{display:'flex',alignItems:'center',justifyContent:'center',gap:9}}>
        🪙 <b>{p.coins.toLocaleString()}</b> <span>{t('coins')}</span>
        <button type="button" aria-label="Купить монеты" title="Купить монеты" onClick={()=>document.querySelector('[data-testid="coin-shop"]')?.scrollIntoView({behavior:'smooth',block:'center'})} style={{marginLeft:4,width:30,height:30,border:0,borderRadius:10,background:'var(--accent,#c6e34b)',color:'#151515',fontSize:22,fontWeight:900,lineHeight:1,cursor:'pointer'}}>+</button>
      </div>
      <div className="card" data-testid="coin-shop" style={{border:'1px solid rgba(198,227,75,.3)',background:'linear-gradient(135deg,rgba(198,227,75,.10),rgba(255,255,255,.025))'}}>
        <div style={{fontSize:16,fontWeight:900}}>🪙 КУПИТЬ МОНЕТЫ</div>
        <p className="hint" style={{margin:'7px 0 13px'}}>Выбери набор. Монеты поступят на баланс после подтверждения платежа.</p>
        <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:8}}>
          {[{stars:15,coins:'1 500'},{stars:50,coins:'6 000'},{stars:100,coins:'15 000'}].map(pack=><button key={pack.stars} className="btn" disabled={donateBusy} onClick={()=>void donate(pack.stars)} style={{padding:'11px 4px',fontSize:12,display:'flex',flexDirection:'column',gap:4}}><b>⭐ {pack.stars}</b><span>+{pack.coins} 🪙</span></button>)}
        </div>
        <div className="hint" style={{marginTop:9,textAlign:'center'}}>Оплата через Telegram Stars. ELO и игровые результаты не меняются.</div>
      </div>
      <div className="pvp-profile-card" data-testid="pvp-profile">
        <div className="pvp-profile-top"><div><div className="pvp-eyebrow">⚔️ PVP ARENA</div><div className="pvp-rank">{pvpRank}</div></div><div className="pvp-elo"><strong>{p.pvp.elo.toLocaleString()}</strong><span>ELO</span></div></div>
        <div className="pvp-profile-grid">
          <div><b>{p.pvp.wins}</b><span>ПОБЕДЫ</span></div><div><b>{p.pvp.losses}</b><span>ПОРАЖЕНИЯ</span></div><div><b>{p.pvp.draws}</b><span>НИЧЬИ</span></div>
        </div>
        <div className="pvp-profile-bottom"><span>Матчей: <b>{p.pvp.matchesPlayed}</b></span><span>Лучший ELO: <b>{p.pvp.peakElo.toLocaleString()}</b></span><span>Серия: <b>{p.pvp.winStreak} 🔥</b></span></div>
      </div>
      <div className="card" data-testid="pvp-history">
        <div className="row-between"><b>📊 ИСТОРИЯ PVP</b><span className="muted">{pvpHistory.length} матчей</span></div>
        {historyLoading?<p className="hint">Загружаем историю…</p>:pvpHistory.length===0?<p className="hint">Здесь появятся завершённые дуэли.</p>:
          <div style={{display:'grid',gap:8,marginTop:12}}>
            {pvpHistory.map(match=><div key={match.id} style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:8,alignItems:'center',padding:'10px',borderRadius:11,background:'rgba(255,255,255,.035)',border:'1px solid var(--line)'}}>
              <div style={{minWidth:0,display:'grid',gap:3}}><b style={{overflowWrap:'anywhere'}}>{match.opponent}</b><span className="hint">{match.myHits} : {match.opponentHits} · {new Date(match.finishedAt).toLocaleDateString()}</span></div>
              <div style={{textAlign:'right',fontWeight:900,color:match.result==='win'?'#9bd66e':match.result==='loss'?'#ef8585':'var(--muted)'}}>{match.result==='win'?'ПОБЕДА':match.result==='loss'?'ПОРАЖЕНИЕ':'НИЧЬЯ'}<div style={{fontSize:12}}>{match.eloDelta>0?'+':''}{match.eloDelta} ELO</div></div>
            </div>)}
          </div>}
      </div>
      <div className="card" data-testid="player-titles">
        <div className="row-between"><b>🏷️ МОИ ТИТУЛЫ</b><span className="muted">{p.titles.length} открыто</span></div>
        {p.titles.length ? <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginTop:12}}>{p.titles.map((title:any)=><button key={title.id} type="button" disabled={titleBusy} onClick={()=>void chooseTitle(title.id)} aria-pressed={p.selectedTitle===title.id} style={{padding:'11px 8px',borderRadius:11,border:p.selectedTitle===title.id?'1px solid rgba(198,227,75,.9)':'1px solid var(--line)',background:p.selectedTitle===title.id?'rgba(198,227,75,.13)':'rgba(255,255,255,.03)',color:'var(--text)',fontWeight:800,fontSize:12}}>{title.label}{p.selectedTitle===title.id?' ✓':''}</button>)}</div> : <p className="muted">Пока нет открытых титулов. Играй и выполняй условия достижений.</p>}
        {p.selectedTitle && <button className="btn ghost wide" style={{marginTop:9}} disabled={titleBusy} onClick={()=>void chooseTitle('none')}>Снять титул</button>}
      </div>
      <div className="stat-grid" data-testid="stats">
        {items.map(([k, v]) => <div className="stat" key={k}><div className="stat-v">{v}</div><div className="stat-k">{k}</div></div>)}
      </div>
      <div className="card">
        <div className="row-between"><span>{t('registered')}</span><b>{new Date(p.registeredAt).toLocaleDateString(lang === 'uk' ? 'uk-UA' : lang === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: 'long', year: 'numeric' })}</b></div>
      </div>
      <div className="card">
        <div className="row-between">
          <div><b>🎮 {t('fpsTitle')}</b><div className="hint">{t('fpsDescription')}</div></div>
          <button
            type="button"
            aria-label={t('fpsTitle')}
            aria-expanded={fpsMenuOpen}
            onClick={() => setFpsMenuOpen((open) => !open)}
            style={{ minWidth: 116, padding: '10px 13px', borderRadius: 12, border: '1px solid rgba(190,220,75,.38)', background: 'rgba(190,220,75,.10)', color: 'var(--text, #f4f5ed)', fontWeight: 800, fontSize: 14 }}
          >
            {renderFps === '0' ? t('fpsAuto') : renderFps + ' FPS'} <span style={{ marginLeft: 5, color: 'var(--accent, #c6e34b)' }}>{fpsMenuOpen ? '▴' : '▾'}</span>
          </button>
        </div>
        {fpsMenuOpen && (
          <div role="group" aria-label={t('fpsTitle')} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 14 }}>
            {[
              { value: '0', label: t('fpsAuto'), detail: t('fpsNoLimit') },
              { value: '30', label: '30 FPS', detail: t('fpsBattery') },
              { value: '60', label: '60 FPS', detail: t('fpsSmooth') },
              { value: '90', label: '90 FPS', detail: t('fpsVerySmooth') },
              { value: '120', label: '120 FPS', detail: t('fpsMax') },
            ].map((option) => {
              const selected = renderFps === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => { changeRenderFps(option.value); setFpsMenuOpen(false); }}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4, minHeight: 58, padding: '10px 12px', borderRadius: 12, border: selected ? '1px solid rgba(198,227,75,.9)' : '1px solid rgba(255,255,255,.09)', background: selected ? 'rgba(198,227,75,.15)' : 'rgba(255,255,255,.035)', color: 'var(--text, #f4f5ed)', textAlign: 'left' }}
                >
                  <span style={{ fontWeight: 900, fontSize: 14 }}>{option.label}{selected ? '  ✓' : ''}</span>
                  <span style={{ fontSize: 11, opacity: .65 }}>{option.detail}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {langSwitch}
      {tg() && <button className="btn wide ghost" onClick={closeApp}>← {t('backToTg')}</button>}
    </section>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { api, type LbRow, type Leaderboard } from '../api';
import { useT } from '../i18n';
import { useSession } from '../session';
import { Avatar } from '../ui/Avatar';
import './LeaderboardPage.css';

type Sort = 'hits' | 'streak' | 'accuracy' | 'pvp';
const pct = (a: number) => (a * 100).toFixed(1).replace(/\.0$/, '') + '%';
const MEDAL = ['🥇', '🥈', '🥉'];
const formatPlayTime = (ms: number, t: (k: any) => string) => {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} ${t('timeHours')} ${minutes} ${t('timeMinutes')}` : `${minutes} ${t('timeMinutes')}`;
};

function metric(r: LbRow, sort: Sort) {
  return sort === 'pvp' ? r.elo.toLocaleString() : sort === 'hits' ? r.hits : sort === 'streak' ? r.bestStreak : pct(r.accuracy);
}

function Row({ r, sort }: { r: LbRow; sort: Sort }) {
  const { t } = useT();
  const podium = r.rank <= 3;
  return (
    <li className={`lb-row${podium ? ' podium p' + r.rank : ''}${r.isMe ? ' me' : ''}`} data-testid="lb-row">
      <div className="lb-rank">{podium ? <span className="medal">{MEDAL[r.rank - 1]}</span> : r.rank}</div>
      <Avatar name={r.name} url={r.photoUrl} size={podium ? 48 : 40} />
      <div className="lb-main">
        <div className="lb-name"><span className="lb-player-name">{r.name}</span>{r.title && <span className="lb-title" style={{display:'inline-block',marginLeft:6,padding:'2px 6px',borderRadius:7,fontSize:10,fontWeight:900,color:'#d9e9a0',background:'rgba(190,220,75,.13)',border:'1px solid rgba(190,220,75,.25)'}}>{({tester:'🧪 ТЕСТЕР',champion:'🏆 ЧЕМПИОН',arena:'⚔️ ВОИН АРЕНЫ',diamond:'💎 АЛМАЗ',sniper:'🎯 СНАЙПЕР',unstoppable:'🔥 НЕПОБЕДИМЫЙ',legend:'👑 ЛЕГЕНДА',veteran:'⭐ ВЕТЕРАН'} as Record<string,string>)[r.title] || r.title}</span>}</div>
        <div className="lb-sub">
          {sort === 'pvp' ? <><span>🏆 {r.wins} побед</span><span>Матчей {r.matchesPlayed}</span></> : <>{sort !== 'hits' && <span>{t('hits')} {r.hits}</span>}
          {sort !== 'streak' && <span>{t('streak')} {r.bestStreak}</span>}
          {sort !== 'pvp' && <><>{sort !== 'accuracy' && <span>{pct(r.accuracy)}</span>}</> <span>⏱ {formatPlayTime(r.playTimeMs,t)}</span></>}
          </>}
        </div>
      </div>
      <div className="lb-score">{metric(r, sort)}</div>
    </li>
  );
}

export function LeaderboardPage() {
  const { t } = useT();
  const { auth } = useSession();
  const [sort, setSort] = useState<Sort>('hits');
  const [data, setData] = useState<Leaderboard | null>(null);
  const [err, setErr] = useState(false);

  const load = useCallback(() => {
    setErr(false);
    api<Leaderboard>('/api/leaderboard?sort=' + sort).then(setData).catch(() => setErr(true));
  }, [sort]);
  useEffect(() => {
    setData(null);
    load();
    const timer = window.setInterval(load, 5000);
    const refreshOnFocus = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', refreshOnFocus);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refreshOnFocus); };
  }, [load, auth.status]);

  const tabs: [Sort, string][] = [['hits', t('sortHits')], ['streak', t('sortStreak')], ['accuracy', t('sortAccuracy')], ['pvp', '⚔️ PVP ELO']];
  const me = data?.me;
  const meInList = me && me.rank <= 100;

  return (
    <section className="page">
      <h1>🏆 {t('ratingTitle')}</h1>
      <div className="seg" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={sort === k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{label}</button>
        ))}
      </div>
      {sort === 'accuracy' && data && <p className="hint">{t('accuracyNote')}</p>}
      {sort === 'pvp' && data && <p className="hint">{t('pvpLeaderboardHint')}</p>}
      {err && <div className="empty">{t('error')} <button className="link" onClick={load}>{t('retry')}</button></div>}
      {!data && !err && <div className="empty"><div className="spinner" /></div>}
      {data && data.top.length === 0 && <div className="empty">{t('empty')}</div>}
      {data && data.top.length > 0 && <ol className="lb">{data.top.map((r) => <Row key={r.id} r={r} sort={sort} />)}</ol>}

      {data && auth.status === 'ok' && (
        <div className="me-bar" data-testid="me-bar">
          <span className="me-label">{t('yourPosition')}</span>
          {me ? (
            <>
              <b className="me-rank">#{me.rank}</b>
              <span className="me-sub">{sort === 'pvp' ? `⚔️ ${me.wins} побед · ${me.matchesPlayed} матчей` : `${t('hits')} ${me.hits} · ${t('streak')} ${me.bestStreak} · ${pct(me.accuracy)} · ⏱ ${formatPlayTime(me.playTimeMs,t)}`}</span>
              {!meInList && <b className="me-score">{metric(me, sort)}</b>}
            </>
          ) : <span className="me-sub">{t('notRanked')}</span>}
        </div>
      )}
    </section>
  );
}

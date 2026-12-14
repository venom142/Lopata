import { ACHIEVEMENTS } from '../../shared/sim';
import { useT, type Key } from '../i18n';
import { useSession } from '../session';

export function AchievementsPage() {
  const { t, lang } = useT();
  const { auth } = useSession();
  const profile = auth.status === 'ok' ? auth.profile : null;
  const unlocked = new Map((profile?.achievements ?? []).map((a) => [a.code, a.unlockedAt]));
  const val = (m: string) => (profile ? (m === 'hits' ? profile.stats.hits : m === 'best_streak' ? profile.stats.bestStreak : profile.stats.roundsPlayed) : 0);

  return (
    <section className="page">
      <h1>🏅 {t('achievementsTitle')} <small className="count">{unlocked.size}/{ACHIEVEMENTS.length}</small></h1>
      {!profile && <div className="notice"><span>{t('guestText')}</span></div>}
      <div className="ach-grid" data-testid="ach-grid">
        {ACHIEVEMENTS.map((a) => {
          const done = unlocked.has(a.code);
          const cur = Math.min(val(a.metric), a.goal);
          return (
            <div key={a.code} className={'ach' + (done ? ' done' : '')} data-testid={'ach-' + a.code} data-unlocked={done}>
              <div className="ach-icon">{a.icon}</div>
              <div className="ach-title">{t(a.code as Key)}</div>
              <div className="ach-desc">{t((a.code + '_d') as Key)}</div>
              {done
                ? <div className="ach-date">✓ {new Date(unlocked.get(a.code)!).toLocaleDateString(lang === 'uk' ? 'uk-UA' : 'ru-RU')}</div>
                : <div className="ach-prog"><div style={{ width: (cur / a.goal) * 100 + '%' }} /><span>{cur}/{a.goal}</span></div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

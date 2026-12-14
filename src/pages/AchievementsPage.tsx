import { ACHIEVEMENTS, achievementReward } from '../../shared/sim';
import { useT, type Key } from '../i18n';
import { useSession } from '../session';

const TIERS = ['easy', 'normal', 'hard', 'epic', 'legendary', 'secret'] as const;

export function AchievementsPage() {
  const { t, lang } = useT();
  const { auth } = useSession();
  const profile = auth.status === 'ok' ? auth.profile : null;
  const achievementCodes = new Set<string>(ACHIEVEMENTS.map((a) => a.code));
  const unlocked = new Map((profile?.achievements ?? []).filter((a) => achievementCodes.has(a.code)).map((a) => [a.code, a.unlockedAt]));
  const val = (m: string) => profile ? ({
    hits: profile.stats.hits,
    misses: profile.stats.misses,
    best_streak: profile.stats.bestStreak,
  }[m as 'hits' | 'misses' | 'best_streak' | 'rounds_played'] ?? 0) : 0;

  return (
    <section className="page">
      <h1>🏅 {t('achievementsTitle')} <small className="count">{unlocked.size}/{ACHIEVEMENTS.length}</small></h1>
      {!profile && <div className="notice"><span>{t('guestText')}</span></div>}
      <div className="ach-summary">{t('unlocked')}: {unlocked.size} / {ACHIEVEMENTS.length}</div>
      {TIERS.map((tier) => {
        const items = ACHIEVEMENTS.filter((a) => a.tier === tier);
        return <section className={'ach-tier ach-tier-' + tier} key={tier}>
          <h2>{t(('category_' + tier) as Key)} <small>{items.filter((a) => unlocked.has(a.code)).length}/{items.length}</small></h2>
          <div className="ach-grid" data-testid={'ach-grid-' + tier}>
            {items.map((a) => {
              const done = unlocked.has(a.code);
              const cur = Math.min(val(a.metric), a.goal);
              return <div key={a.code} className={'ach ach-' + tier + (done ? ' done' : '')}
                data-testid={'ach-' + a.code} data-unlocked={done}>
                <div className={"ach-medal ach-medal-" + tier + " ach-art"} role="img" aria-label={tier === "secret" && !done ? "Секретное достижение" : String(a.icon)}><span>{tier === "secret" && !done ? "?" : a.icon}</span><i /><b /></div>
                <div className="ach-title">{tier === 'secret' && !done ? '???' : t(a.code as Key)}</div>
                <div className="ach-desc">{tier === 'secret' && !done ? t('secret_hidden' as Key) : t((a.code + '_d') as Key)}</div>
                {done
                  ? <div className="ach-date">✓ {new Date(unlocked.get(a.code)!).toLocaleDateString(lang === 'uk' ? 'uk-UA' : 'ru-RU')}</div>
                  : <div className="ach-prog"><div style={{ width: (cur / a.goal) * 100 + '%' }} /><span>{cur.toLocaleString()}/{a.goal.toLocaleString()}</span></div>}
                <div className="ach-reward">🪙 +{achievementReward(a.code)} {t('coins' as Key)}</div>
              </div>;
            })}
          </div>
        </section>;
      })}
    </section>
  );
}

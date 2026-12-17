import { ACHIEVEMENTS, achievementReward } from '../../shared/sim';
import { useT, type Key } from '../i18n';
import { useSession } from '../session';

const TIERS = ['easy', 'normal', 'hard', 'epic', 'legendary', 'secret'] as const;

const BADGE_BY_CODE: Record<string, number> = {
  first_hit: 4, hits_10: 5, hits_25: 5, streak_3: 8, streak_5: 9, misses_25: 6, misses_10: 7,
  hits_50: 0, hits_100: 0, hits_250: 1, streak_10: 5, streak_15: 4, hits_750: 2, misses_100: 7, misses_50: 6,
  hits_500: 1, hits_1000: 2, hits_2500: 3, streak_20: 10, streak_30: 11, hits_1500: 2, misses_500: 12, misses_250: 7,
  hits_5000: 3, hits_10000: 3, hits_25000: 15, streak_40: 9, streak_50: 11, hits_7500: 2, misses_2000: 12,
  hits_50000: 10, hits_100000: 11, streak_75: 8, streak_100: 15, hits_20000: 10,
  hits_777: 14, streak_13: 14, misses_666: 14,
};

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
    rounds_played: profile.stats.roundsPlayed,
  } as Record<string, number>)[m] ?? 0 : 0;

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
                <div className={"ach-medal ach-medal-" + tier + " ach-art"} role="img" aria-label={tier === "secret" && !done ? t("secret_hidden") : String(a.icon)}><span className={"ach-badge-icon ach-badge-" + (tier === "secret" && !done ? 14 : BADGE_BY_CODE[a.code] ?? 4)} /><i /><b /></div>
                <div className="ach-title">{tier === 'secret' && !done ? '???' : t(a.code as Key)}</div>
                <div className="ach-desc">{tier === 'secret' && !done ? t('secret_hidden' as Key) : t((a.code + '_d') as Key)}</div>
                {done
                  ? <div className="ach-date">✓ {new Date(unlocked.get(a.code)!).toLocaleDateString(lang === 'uk' ? 'uk-UA' : lang === 'ru' ? 'ru-RU' : 'en-US')}</div>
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

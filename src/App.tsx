import { useEffect, useState } from 'react';
import { useT, type Key } from './i18n';
import { useSession } from './session';
import { closeApp, haptic, setBackButton } from './telegram';
import { GamePage } from './pages/GamePage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { ProfilePage } from './pages/ProfilePage';
import { AchievementsPage } from './pages/AchievementsPage';
import { ShopPage } from './pages/ShopPage';
import { BonusPage } from './pages/BonusPage';
import { PvpArenaPage } from './pages/PvpArenaPage';

type Tab = 'game' | 'pvp' | 'shop' | 'rating' | 'profile' | 'ach' | 'bonuses';
const NAV: { id: Tab; icon: string; label: Key }[] = [
  { id: 'game', icon: '🎮', label: 'navGame' },
  { id: 'pvp', icon: '⚔️', label: 'PVP' },
  { id: 'shop', icon: '🛒', label: 'navShop' },
  { id: 'rating', icon: '🏆', label: 'navRating' },
  { id: 'profile', icon: '👤', label: 'navProfile' },
  { id: 'ach', icon: '🏅', label: 'navAch' },
  { id: 'bonuses', icon: '🎁', label: 'navBonuses' },
];

export function App() {
  const { t } = useT();
  const { auth, retry } = useSession();
  const [tab, setTab] = useState<Tab>('game');

  // Telegram's native Back button: returns to the game screen, or to the chat from the game screen.
  useEffect(() => setBackButton(true, () => (tab === 'game' ? closeApp() : setTab('game'))), [tab]);

  if (auth.status === 'error' && auth.code !== 'network') {
    if (auth.code === 'maintenance') {
      return (
        <div className="maintenance-screen">
          <div className="maintenance-card">
            <div className="maintenance-mark">🛠️</div>
            <div className="maintenance-kicker">LOPATA CHALLENGE</div>
            <h1 className="maintenance-title">Технический перерыв</h1>
            <div className="maintenance-status"><span className="maintenance-dot" /> СЕРВЕРЫ НА ОБСЛУЖИВАНИИ</div>
            <div className="maintenance-divider" />
            <div className="maintenance-message">{auth.message || 'Игра временно закрыта на техническое обслуживание. Скоро вернёмся!'}</div>
            <div className="maintenance-footer">
              <span className="maintenance-footer-icon">⏳</span>
              <span>Игра автоматически откроется после завершения работ.</span>
            </div>
            <button className="btn wide maintenance-retry" onClick={retry}>Проверить снова <span aria-hidden="true">↻</span></button>
          </div>
        </div>
      );
    }
    return (
      <div className="fatal">
        <h1>⚒ Shovel Challenge</h1>
        <p>{t('authFailed')}</p>
        <button className="btn" onClick={retry}>{t('retry')}</button>
      </div>
    );
  }

  return (
    <div className="app">
      <main>
        <div className={'tab' + (tab === 'game' ? ' show' : '')}><GamePage active={tab === 'game'} onBuyCoins={() => setTab('profile')} /></div>
        {tab === 'pvp' && <PvpArenaPage />}
        {tab === 'shop' && <ShopPage onBuyCoins={() => setTab('profile')} />}
        {tab === 'rating' && <LeaderboardPage />}
        {tab === 'profile' && <ProfilePage />}
        {tab === 'ach' && <AchievementsPage />}
        {tab === 'bonuses' && <BonusPage />}
      </main>
      <nav className="nav" style={{ gridTemplateColumns: `repeat(${NAV.length}, minmax(0, 1fr))` }}>
        {NAV.map((n) => (
          <button key={n.id} className={tab === n.id ? 'on' : ''} aria-current={tab === n.id} data-testid={'nav-' + n.id}
            onClick={() => { if (tab !== n.id) { haptic('select'); setTab(n.id); } }}>
            <span className="nav-icon">{n.icon}</span><span className="nav-label">{n.id === 'pvp' ? 'PVP' : t(n.label)}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

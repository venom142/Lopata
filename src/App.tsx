import { useEffect, useState } from 'react';
import { useT, type Key } from './i18n';
import { useSession } from './session';
import { closeApp, haptic, setBackButton } from './telegram';
import { GamePage } from './pages/GamePage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { ProfilePage } from './pages/ProfilePage';
import { AchievementsPage } from './pages/AchievementsPage';
import { ShopPage } from './pages/ShopPage';
import { AdminPage } from './pages/AdminPage';
import { BonusPage } from './pages/BonusPage';
import { api } from './api';

type Tab = 'game' | 'shop' | 'rating' | 'profile' | 'ach' | 'bonuses' | 'admin';
const NAV: { id: Tab; icon: string; label: Key }[] = [
  { id: 'game', icon: '🎮', label: 'navGame' },
  { id: 'shop', icon: '🛒', label: 'navShop' },
  { id: 'rating', icon: '🏆', label: 'navRating' },
  { id: 'profile', icon: '👤', label: 'navProfile' },
  { id: 'ach', icon: '🏅', label: 'navAch' },
  { id: 'bonuses', icon: '🎁', label: 'navBonuses' },
];

export function App() {
  const { t } = useT();
  const { auth, retry } = useSession();
  const [tab, setTab] = useState<Tab>(() => new URLSearchParams(window.location.search).get('tab') === 'admin' ? 'admin' : 'game');
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => { if (auth.status === 'ok') api('/api/admin').then(() => setIsAdmin(true)).catch(() => setIsAdmin(false)); else setIsAdmin(false); }, [auth.status]);

  // Telegram's native Back button: returns to the game screen, or to the chat from the game screen.
  useEffect(() => setBackButton(true, () => (tab === 'game' ? closeApp() : setTab('game'))), [tab]);

  if (auth.status === 'error' && auth.code !== 'network') {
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
        <div className={'tab' + (tab === 'game' ? ' show' : '')}><GamePage active={tab === 'game'} /></div>
        {tab === 'shop' && <ShopPage />}
        {tab === 'rating' && <LeaderboardPage />}
        {tab === 'profile' && <ProfilePage />}
        {tab === 'ach' && <AchievementsPage />}
        {tab === 'bonuses' && <BonusPage />}
        {tab === 'admin' && isAdmin && <AdminPage />}
      </main>
      <nav className="nav" style={{ gridTemplateColumns: `repeat(${NAV.length + (isAdmin ? 1 : 0)}, minmax(0, 1fr))` }}>
        {NAV.map((n) => (
          <button key={n.id} className={tab === n.id ? 'on' : ''} aria-current={tab === n.id} data-testid={'nav-' + n.id}
            onClick={() => { if (tab !== n.id) { haptic('select'); setTab(n.id); } }}>
            <span className="nav-icon">{n.icon}</span><span className="nav-label">{t(n.label)}</span>
          </button>
        ))}
        {isAdmin && <button className={tab === 'admin' ? 'on' : ''} onClick={() => setTab('admin')}><span className="nav-icon">🛡️</span><span className="nav-label">АДМИН</span></button>}
      </nav>
    </div>
  );
}

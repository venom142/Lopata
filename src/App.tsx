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
    return (
      <div className="fatal">
        <h1>{auth.code === 'maintenance' ? '🛠️ Технический перерыв' : '⚒ Shovel Challenge'}</h1>
        <p>{auth.code === 'maintenance' ? (auth.message || 'Игра временно закрыта на техническое обслуживание. Скоро вернёмся!') : t('authFailed')}</p>
        {auth.code === 'maintenance' && <p style={{opacity:.72,fontSize:13}}>Игра автоматически откроется после завершения работ.</p>}
        <button className="btn" onClick={retry}>{auth.code === 'maintenance' ? 'Проверить снова' : t('retry')}</button>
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

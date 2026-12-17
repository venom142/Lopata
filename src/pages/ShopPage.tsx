import { useEffect, useState } from 'react';
import { COSMETICS } from '../../shared/cosmetics';
import { api, ApiError } from '../api';
import { useSession } from '../session';
import { useT, type Key } from '../i18n';
import { useToast } from '../ui/Toasts';
import { CosmeticArt } from '../ui/CosmeticArt';

export function ShopPage({ onBuyCoins }: { onBuyCoins: () => void }) {
  const { auth, refreshProfile } = useSession();
  const { t } = useT();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [eventActive, setEventActive] = useState(false);
  useEffect(() => { let live=true; const load=()=>api<{active:boolean}>('/api/event').then(r=>{if(live)setEventActive(r.active)}).catch(()=>{if(live)setEventActive(false)}); void load(); const timer=window.setInterval(load,15000); return ()=>{live=false;window.clearInterval(timer)}; }, []);
  if (auth.status === 'loading') return <section className="page"><div className="empty"><div className="spinner" /></div></section>;
  if (auth.status !== 'ok') return <section className="page"><h1>🛒 {t('navShop')}</h1><div className="notice">{t('loginNeeded')}</div></section>;
  const profile = auth.profile;
  const act = async (itemId: string, action: 'buy' | 'equip') => {
    if (busy) return;
    setBusy(itemId);
    try {
      await api('/api/shop/' + action, { itemId });
      await refreshProfile();
      toast({ icon: action === 'buy' ? '🪙' : '✨', title: action === 'buy' ? t('shopBought') : t('shopEquipped') });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'error';
      toast({ icon: '⚠️', title: code === 'not_enough_coins' ? t('notEnoughCoins') : t('error') });
    } finally { setBusy(null); }
  };
  const categories = ['shovel', 'background'] as const;
  const eventItems = COSMETICS.filter((item) => item.id.startsWith('event_'));
  return <section className="page shop-page">
    <h1>🛒 {t('shopTitle')}</h1>
    <div className="wallet-card">🪙 <b>{profile.coins.toLocaleString()}</b> <span>{t('coins')}</span><button type="button" className="wallet-plus" aria-label="Купить монеты" title="Купить монеты" onClick={onBuyCoins}>+</button></div>
    {(eventActive || eventItems.some(item=>profile.ownedCosmetics.includes(item.id))) && <section className="shop-section"><h2>🔥 {t('eventShop')} · {eventActive ? t('eventModeShop') : t('eventModeOwned')}</h2><div className="shop-grid">{eventItems.filter(item=>eventActive || profile.ownedCosmetics.includes(item.id)).map(item=>{const owned=profile.ownedCosmetics.includes(item.id);const equipped=profile.equippedCosmetics[item.category]===item.id;return <article className={'shop-item'+(equipped?' equipped':'')} key={item.id}><div className={'shop-preview '+item.id}><span className="background-icon">{item.icon}</span></div><b>{item.icon} {t(item.nameKey as Key)}</b><span className="shop-bonus">+50% {t('shopCoinBonus')}</span>{equipped?<button className="shop-action selected" disabled>{t('selected')}</button>:owned?<button className="shop-action" disabled={!!busy} onClick={()=>void act(item.id,'equip')}>{t('wear')}</button>:eventActive?<button className="shop-action" disabled={!!busy} onClick={()=>void act(item.id,'buy')}>🪙 {item.price.toLocaleString()}</button>:null}</article>})}</div></section>}
    {categories.map((category) => <section className="shop-section" key={category}>
      <h2>{category === 'shovel' ? t('shopShovels') : t('shopBackgrounds')}</h2>
      <div className="shop-grid">
        {COSMETICS.filter((item) => item.category === category && !item.id.startsWith('event_')).map((item) => {
          const owned = profile.ownedCosmetics.includes(item.id) || item.price === 0;
          const equipped = profile.equippedCosmetics[category] === item.id;
          return <article className={'shop-item' + (equipped ? ' equipped' : '')} key={item.id}>
            <div className={'shop-preview ' + item.id}>
              {category === 'shovel' ? <CosmeticArt id={item.id} /> : <span className="background-icon">{item.icon}</span>}
            </div>
            <b>{item.icon} {t(item.nameKey as Key)}</b>
            {item.rarity && <span className={'cosmetic-rarity rarity-'+item.rarity}>{({common:'ОБЫЧНАЯ',rare:'РЕДКАЯ',epic:'ЭПИЧЕСКАЯ',legendary:'ЛЕГЕНДАРНАЯ',mythic:'МИФИЧЕСКАЯ'} as Record<string,string>)[item.rarity]}</span>}
            <span className="muted">{t(item.descriptionKey as Key)}</span>
            {item.bonusPercent !== undefined && <span className="shop-bonus">+{item.bonusPercent}% {t('shopCoinBonus')}</span>}
            {equipped ? <button className="shop-action selected" disabled>{t('shopSelected')}</button>
              : owned ? <button className="shop-action" disabled={!!busy} onClick={() => void act(item.id, 'equip')}>{busy === item.id ? '…' : t('shopEquip')}</button>
              : <button className="shop-action" disabled={!!busy} onClick={() => void act(item.id, 'buy')}>{busy === item.id ? '…' : '🪙 ' + item.price.toLocaleString()}</button>}
          </article>;
        })}
      </div>
    </section>)}
    <p className="shop-footnote">{t('shopEarn')}</p>
  </section>;
}

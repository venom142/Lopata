/** Thin wrapper around the official Telegram Web Apps SDK (https://telegram.org/js/telegram-web-app.js). */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare global { interface Window { Telegram?: { WebApp?: any } } }

export const tg = (): any => window.Telegram?.WebApp;

/** Signed launch data. Verified by the server — never trusted on the client. */
export function getInitData(): string {
  const w = tg();
  if (w?.initData) return w.initData as string;
  // Same fallback the SDK uses: launch parameters in the URL hash.
  try { return new URLSearchParams(location.hash.slice(1)).get('tgWebAppData') || ''; } catch { return ''; }
}

export function initTelegram(): void {
  const w = tg();
  if (!w) return;
  try {
    w.ready();
    w.expand();
    w.setHeaderColor?.('#1c1e26');
    w.setBackgroundColor?.('#1c1e26');
    w.setBottomBarColor?.('#1c1e26');
    w.disableVerticalSwipes?.(); // avoid closing the app while dragging the shovel
  } catch { /* old client */ }
}

export const tgLanguage = (): string | undefined => tg()?.initDataUnsafe?.user?.language_code; // UI hint only

export function haptic(kind: 'strike' | 'hit' | 'miss' | 'select'): void {
  const h = tg()?.HapticFeedback;
  try {
    if (h) {
      if (kind === 'strike') h.impactOccurred('medium');
      else if (kind === 'hit') h.notificationOccurred('success');
      else if (kind === 'miss') h.notificationOccurred('error');
      else h.selectionChanged();
    } else if (navigator.vibrate) {
      navigator.vibrate(kind === 'hit' ? 25 : kind === 'miss' ? [15, 30, 15] : 8);
    }
  } catch { /* ignore */ }
}

export function setBackButton(visible: boolean, onClick: () => void): () => void {
  const b = tg()?.BackButton;
  if (!b) return () => {};
  try { visible ? b.show() : b.hide(); b.onClick(onClick); } catch { return () => {}; }
  return () => { try { b.offClick(onClick); } catch { /* ignore */ } };
}

export function closeApp(): void {
  const w = tg();
  if (w?.close) w.close(); else history.length > 1 ? history.back() : window.close();
}

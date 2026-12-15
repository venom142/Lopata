import { createRoot } from 'react-dom/client';
import './styles.css';

// Apply a stable platform class so each device family gets its own layout and rendering budget.
const ua = navigator.userAgent || '';
const platform = navigator.platform || '';
const isAndroid = /Android/i.test(ua);
const isIOS = /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && navigator.maxTouchPoints > 1);
document.documentElement.classList.add(isAndroid ? 'platform-android' : isIOS ? 'platform-ios' : 'platform-desktop');
import { SessionProvider } from './session';
import { ToastProvider } from './ui/Toasts';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <SessionProvider>
    <ToastProvider>
      <App />
    </ToastProvider>
  </SessionProvider>,
);

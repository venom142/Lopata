import { createRoot } from 'react-dom/client';
import './styles.css';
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

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

export interface ToastItem { id: number; icon?: string; title: string; text?: string }
const Ctx = createContext<(t: Omit<ToastItem, 'id'>) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const push = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = ++seq.current;
    setItems((a) => [...a.slice(-2), { ...t, id }]);
    setTimeout(() => setItems((a) => a.filter((x) => x.id !== id)), 3200);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="toast">
            {t.icon && <span className="toast-icon">{t.icon}</span>}
            <div><b>{t.title}</b>{t.text && <div className="toast-text">{t.text}</div>}</div>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

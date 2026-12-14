import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setToken, ApiError, type Profile } from './api';
import { getInitData, initTelegram, tgLanguage } from './telegram';
import { DICT, LangCtx, detectLang, type Key, type Lang } from './i18n';

export type AuthState =
  | { status: 'loading' }
  | { status: 'guest' }                       // opened outside Telegram: playable, nothing is saved
  | { status: 'error'; code: string }
  | { status: 'ok'; profile: Profile };

interface Session { auth: AuthState; refreshProfile(): Promise<void>; retry(): void }
const SessionCtx = createContext<Session>({ auth: { status: 'loading' }, refreshProfile: async () => {}, retry: () => {} });
export const useSession = () => useContext(SessionCtx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });
  const [lang, setLangState] = useState<Lang>(() => detectLang(tgLanguage()));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { initTelegram(); }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const initData = getInitData();
      if (!initData) { setAuth({ status: 'guest' }); return; }
      try {
        const r = await api<{ token: string; profile: Profile }>('/api/auth', { initData });
        if (!alive) return;
        setToken(r.token);
        setAuth({ status: 'ok', profile: r.profile });
      } catch (e) {
        if (alive) setAuth({ status: 'error', code: e instanceof ApiError ? e.code : 'error' });
      }
    })();
    return () => { alive = false; };
  }, [attempt]);

  const refreshProfile = useCallback(async () => {
    try {
      const profile = await api<Profile>('/api/me');
      setAuth((a) => (a.status === 'ok' ? { status: 'ok', profile } : a));
    } catch { /* keep the previous profile */ }
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem('sc_lang', l); } catch { /* ignore */ }
    document.documentElement.lang = l;
  }, []);
  const langValue = useMemo(() => ({ lang, setLang, t: (k: Key) => DICT[lang][k] }), [lang, setLang]);
  const value = useMemo(() => ({ auth, refreshProfile, retry: () => { setAuth({ status: 'loading' }); setAttempt((n) => n + 1); } }), [auth, refreshProfile]);

  return <LangCtx.Provider value={langValue}><SessionCtx.Provider value={value}>{children}</SessionCtx.Provider></LangCtx.Provider>;
}

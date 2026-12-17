import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setToken, ApiError, type Profile } from './api';
import { getInitData, initTelegram, tgLanguage } from './telegram';
import { DICT, LangCtx, detectLang, type Key, type Lang } from './i18n';

export type AuthState =
  | { status: 'loading' }
  | { status: 'guest' }                       // opened outside Telegram: playable, nothing is saved
  | { status: 'error'; code: string; message?: string }
  | { status: 'ok'; profile: Profile };

interface Session { auth: AuthState; refreshProfile(): Promise<void>; retry(): void }
const SessionCtx = createContext<Session>({ auth: { status: 'loading' }, refreshProfile: async () => {}, retry: () => {} });
export const useSession = () => useContext(SessionCtx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });
  const [lang, setLangState] = useState<Lang>(() => detectLang(tgLanguage()));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { initTelegram(); }, []);
  useEffect(() => { document.documentElement.lang = lang === 'uk' ? 'uk-UA' : lang === 'ru' ? 'ru-RU' : 'en'; }, [lang]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const initData = getInitData();
      try {
        const status = await api<{maintenance:boolean;message?:string}>('/api/status');
        if (status.maintenance) {
          if (alive) setAuth({status:'error',code:'maintenance',message:status.message});
          return;
        }
      } catch { /* a status-check network failure must not block login */ }
      if (!initData) { if (alive) setAuth({ status: 'guest' }); return; }
      try {
        const r = await api<{ token: string; profile: Profile }>('/api/auth', { initData });
        if (!alive) return;
        setToken(r.token);
        setAuth({ status: 'ok', profile: r.profile });
        const referralCode = new URLSearchParams(window.location.search).get('ref')?.trim().toUpperCase();
        if (referralCode && /^[A-Z0-9]{6,12}$/.test(referralCode)) {
          try {
            await api('/api/referral/apply', { code: referralCode });
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete('ref');
            window.history.replaceState({}, '', cleanUrl.toString());
          } catch (e) {
            // Invalid, self, or already-used referral links must not block game login.
            console.info('[referral] link not applied', e instanceof ApiError ? e.code : 'error');
          }
        }
      } catch (e) {
        if (alive) setAuth({ status: 'error', code: e instanceof ApiError ? e.code : 'error', message: e instanceof ApiError ? String(e.data?.message || e.data?.reason || '') : '' });
      }
    })();
    return () => { alive = false; };
  }, [attempt]);

  // Keep the whole Mini App locked during maintenance, including sessions that were already open.
  useEffect(() => {
    let alive = true;
    let checking = false;
    const check = async () => {
      if (!alive || checking) return;
      checking = true;
      try {
        const status = await api<{maintenance:boolean;message?:string}>('/api/status');
        if (!alive) return;
        if (status.maintenance) {
          setAuth((current) => current.status === 'error' && current.code === 'maintenance'
            ? current
            : {status:'error',code:'maintenance',message:status.message});
        } else {
          setAuth((current) => {
            if (current.status === 'error' && current.code === 'maintenance') {
              setAttempt((n) => n + 1);
              return {status:'loading'};
            }
            return current;
          });
        }
      } catch { /* status endpoint failures do not lock out players */ }
      finally { checking = false; }
    };
    const timer = window.setInterval(() => { void check(); }, 3000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      const profile = await api<Profile>('/api/me');
      setAuth((a) => (a.status === 'ok' ? { status: 'ok', profile } : a));
    } catch { /* keep the previous profile */ }
  }, []);



  // Global app-presence heartbeat: independent of selected tab and game pause state.
  // A hidden app stops sending presence; returning to the app refreshes it immediately.
  useEffect(() => {
    if (auth.status !== 'ok') return;
    let alive = true;
    let sending = false;
    const ping = async () => {
      if (!alive || document.visibilityState === 'hidden' || sending) return;
      sending = true;
      try { await api('/api/presence', {}); } catch { /* transient network errors expire naturally */ }
      finally { sending = false; }
    };
    void ping();
    const timer = window.setInterval(() => { void ping(); }, 5000);
    document.addEventListener('visibilitychange', ping);
    window.addEventListener('focus', ping);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
      window.removeEventListener('focus', ping);
    };
  }, [auth.status]);

  // Keep the shared player profile fresh while the Mini App stays open.
  // This updates the wallet, stats, achievements and equipped cosmetics without tab changes.
  useEffect(() => {
    if (auth.status !== 'ok') return;
    let alive = true;
    let refreshing = false;
    const refresh = async () => {
      if (!alive || document.visibilityState === 'hidden' || refreshing) return;
      refreshing = true;
      try { await refreshProfile(); } finally { refreshing = false; }
    };
    const timer = window.setInterval(() => { void refresh(); }, 3000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [auth.status, refreshProfile]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem('sc_lang', l); } catch { /* ignore */ }
    document.documentElement.lang = l === 'uk' ? 'uk-UA' : l === 'ru' ? 'ru-RU' : 'en';
  }, []);
  const langValue = useMemo(() => ({ lang, setLang, t: (k: Key) => DICT[lang][k] }), [lang, setLang]);
  const value = useMemo(() => ({ auth, refreshProfile, retry: () => { setAuth({ status: 'loading' }); setAttempt((n) => n + 1); } }), [auth, refreshProfile]);

  return <LangCtx.Provider value={langValue}><SessionCtx.Provider value={value}>{children}</SessionCtx.Provider></LangCtx.Provider>;
}

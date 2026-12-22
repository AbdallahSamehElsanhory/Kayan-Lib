'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, clearSession, getStoredUser, getToken, setSession, type AuthUser } from '@/lib/api';
import { getStoredLang, setStoredLang, translate, type Lang } from '@/lib/i18n';

interface ToastItem {
  id: string;
  message: string;
  type: 'info' | 'success' | 'error';
}

interface AppContextValue {
  lang: Lang;
  switchLang: () => void;
  t: (key: string) => string;
  user: AuthUser | null;
  booting: boolean;
  setAuth: (token: string, user: AuthUser) => void;
  logout: (silent?: boolean) => void;
  toast: (message: string, type?: 'info' | 'success' | 'error') => void;
  toasts: ToastItem[];
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('ar');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [booting, setBooting] = useState(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const initial = getStoredLang();
    setLangState(initial);
    setStoredLang(initial);

    const token = getToken();
    const cached = getStoredUser();
    if (token) {
      if (cached) setUser(cached);
      api<AuthUser>('auth/me', { lang: initial })
        .then(res => {
          setUser(res.data);
          setSession(token, res.data);
        })
        .catch(() => {
          clearSession();
          setUser(null);
        })
        .finally(() => setBooting(false));
    } else {
      setBooting(false);
    }
  }, []);

  const switchLang = useCallback(() => {
    setLangState(prev => {
      const next: Lang = prev === 'en' ? 'ar' : 'en';
      return setStoredLang(next);
    });
  }, []);

  const t = useCallback((key: string) => translate(lang, key), [lang]);

  const setAuth = useCallback((token: string, u: AuthUser) => {
    setSession(token, u);
    setUser(u);
  }, []);

  const logout = useCallback((silent = false) => {
    if (!silent && getToken()) {
      api('auth/logout', { method: 'POST' }).catch(() => {});
    }
    clearSession();
    setUser(null);
  }, []);

  const toast = useCallback((message: string, type: 'info' | 'success' | 'error' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(x => x.id !== id));
    }, 3600);
  }, []);

  return (
    <AppContext.Provider value={{ lang, switchLang, t, user, booting, setAuth, logout, toast, toasts }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { api, type AuthUser } from '@/lib/api';
import { useApp } from './AppContext';
import { btnPrimary, btnSecondary, inputCls } from './UI';

export function LoginView() {
  const { t, switchLang, setAuth } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api<{ token: string; user: AuthUser }>('auth/login', {
        body: { username, password },
      });
      setAuth(res.data.token, res.data.user);
    } catch (err: any) {
      setError(err?.message || t('err_GENERIC'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-app)]">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
        className="w-full max-w-[420px] bg-white border border-[var(--border)] rounded-[16px] p-6 sm:p-8 shadow-[var(--shadow-md)]"
      >
        <div className="flex justify-end mb-3">
          <button type="button" onClick={switchLang} className={`${btnSecondary} !py-1.5 !px-3 !text-[12.5px]`}>
            <i className="fa-solid fa-language text-[13px]" aria-hidden="true" />
            <span>{t('switchLang')}</span>
          </button>
        </div>

        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-[14px] bg-[var(--primary)] text-white flex items-center justify-center mb-3 shadow-[var(--shadow-sm)] overflow-hidden">
            <img
              src="/images/library-logo.png"
              alt={t('appName')}
              className="w-full h-full object-cover"
              onError={e => {
                e.currentTarget.style.display = 'none';
                const sib = e.currentTarget.nextElementSibling as HTMLElement | null;
                if (sib) sib.style.display = 'inline-flex';
              }}
            />
            <i className="fa-solid fa-book-open text-xl hidden" aria-hidden="true" />
          </div>
          <h1 className="text-[22px] font-bold text-[var(--text-main)] m-0">{t('appName')}</h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1 m-0">{t('appSubtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-username" className="text-[13px] font-medium text-[var(--text-main)]">
              {t('username')}
            </label>
            <input
              id="login-username"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder={t('usernamePlaceholder')}
              className={inputCls}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-password" className="text-[13px] font-medium text-[var(--text-main)]">
              {t('password')}
            </label>
            <input
              id="login-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••••"
              className={inputCls}
            />
          </div>

          {error ? (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-[8px] text-[13px] border border-[#E5BEBE] bg-[var(--status-error-bg)] text-[var(--status-error)]"
            >
              <i className="fa-solid fa-circle-exclamation me-1.5" aria-hidden="true" />
              {error}
            </div>
          ) : null}

          <button type="submit" disabled={loading} className={`${btnPrimary} w-full py-2.5`}>
            {loading ? <i className="fa-solid fa-circle-notch fa-spin" aria-hidden="true" /> : null}
            <span>{t('loginBtn')}</span>
          </button>
        </form>

        <p className="text-center text-[12px] text-[var(--text-muted)] mt-5 mb-0">{t('internalUseOnly')}</p>
      </motion.div>
    </div>
  );
}

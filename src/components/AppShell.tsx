'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { api, fmtMoney } from '@/lib/api';
import { useApp } from './AppContext';
import { Footer } from './Footer';
import { LoginView } from './LoginView';
import { LoadingState, Modal, ToastStack, btnGhost, btnPrimary, btnSecondary, inputCls } from './UI';

interface NavItem {
  href: string;
  labelKey: string;
  subKey: string;
  icon: string;
  owner?: boolean;
  hideForTeacher?: boolean;
}

export const NAV_GROUPS: { groupKey: string; items: NavItem[] }[] = [
  {
    groupKey: 'grpGeneral',
    items: [{ href: '/', labelKey: 'navDashboard', subKey: 'subDashboard', icon: 'fa-solid fa-table-cells-large' }],
  },
  {
    groupKey: 'grpBasic',
    items: [
      { href: '/teachers', labelKey: 'navTeachers', subKey: 'subTeachers', icon: 'fa-solid fa-chalkboard-user', hideForTeacher: true },
      { href: '/books', labelKey: 'navBooks', subKey: 'subBooks', icon: 'fa-solid fa-book' },
    ],
  },
  {
    groupKey: 'grpTeacherAcc',
    items: [
      { href: '/teacher-orders', labelKey: 'navTeacherOrders', subKey: 'subTeacherOrders', icon: 'fa-solid fa-boxes-stacked' },
      { href: '/teacher-payments', labelKey: 'navTeacherPayments', subKey: 'subTeacherPayments', icon: 'fa-solid fa-money-check-dollar' },
      { href: '/cash-account', labelKey: 'navCashAccount', subKey: 'subCashAccount', icon: 'fa-solid fa-wallet' },
    ],
  },
  {
    groupKey: 'grpStudents',
    items: [
      { href: '/student-orders', labelKey: 'navStudentOrders', subKey: 'subStudentOrders', icon: 'fa-solid fa-receipt', hideForTeacher: true },
      { href: '/commissions', labelKey: 'navCommissions', subKey: 'subCommissions', icon: 'fa-solid fa-percent' },
    ],
  },
  {
    groupKey: 'grpAdmin',
    items: [
      { href: '/reports', labelKey: 'navReports', subKey: 'subReports', icon: 'fa-solid fa-chart-column', hideForTeacher: true },
      { href: '/audit-logs', labelKey: 'navAuditLogs', subKey: 'subAuditLogs', icon: 'fa-solid fa-clock-rotate-left', owner: true },
      { href: '/users', labelKey: 'navUsers', subKey: 'subUsers', icon: 'fa-solid fa-users-gear', owner: true },
      { href: '/settings', labelKey: 'navSettings', subKey: 'subSettings', icon: 'fa-solid fa-gear', owner: true },
    ],
  },
];

export function AppShell({
  children,
  footerTrigger = 0,
  onRefresh,
}: {
  children: React.ReactNode;
  footerTrigger?: number;
  onRefresh?: () => void;
}) {
  const { user, booting, lang, switchLang, t, logout, toast } = useApp();
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwErr, setPwErr] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // Global search
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<any>(null);
  const [dropOpen, setDropOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setDropOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  useEffect(() => {
    const trimmed = q.trim();
    if (!trimmed || !user) {
      setHits(null);
      setDropOpen(false);
      return;
    }
    const timer = setTimeout(() => {
      api(`search?q=${encodeURIComponent(trimmed)}`)
        .then(res => {
          setHits(res.data);
          setDropOpen(true);
        })
        .catch(() => setDropOpen(false));
    }, 220);
    return () => clearTimeout(timer);
  }, [q, user]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-app)]">
        <LoadingState />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <LoginView />
        <ToastStack />
      </>
    );
  }

  const isOwner = user.role === 'OWNER';
  const isTeacher = user.role === 'TEACHER';

  let currentNav = NAV_GROUPS[0].items[0];
  for (const g of NAV_GROUPS) {
    for (const it of g.items) {
      if (it.href === pathname || (it.href !== '/' && pathname.startsWith(it.href))) {
        currentNav = it;
      }
    }
  }

  const roleLabel = isOwner ? t('roleOwner') : isTeacher ? t('roleTeacher') : t('roleStaff');

  const submitChangePw = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr('');
    setPwBusy(true);
    try {
      await api('auth/change-password', {
        body: { currentPassword: curPw, newPassword: newPw },
        key: crypto.randomUUID(),
      });
      setPwOpen(false);
      setCurPw('');
      setNewPw('');
      toast(t('passwordChanged'), 'success');
      logout(true);
    } catch (err: any) {
      setPwErr(err?.message || t('err_GENERIC'));
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-app)]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen ? (
        <div
          className="fixed inset-0 z-30 bg-[#202B28]/35 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}

      {/* Sidebar */}
      <aside
        aria-label={t('appName')}
        className={`fixed lg:sticky top-0 inset-inline-start-0 z-40 h-screen w-[256px] shrink-0 bg-white border-ie border-[var(--border)] flex flex-col transition-transform duration-200 ease-out no-print ${
          sidebarOpen
            ? 'translate-x-0'
            : lang === 'en'
            ? '-translate-x-full lg:translate-x-0'
            : 'translate-x-full lg:translate-x-0'
        }`}
        style={{ borderInlineEndWidth: '1px', borderInlineEndStyle: 'solid', borderInlineEndColor: 'var(--border)' }}
      >
        <div className="flex items-center justify-between px-4 py-4 border-b border-[var(--border)]">
          <Link href="/" className="flex items-center gap-3 no-underline">
            <div className="w-9 h-9 rounded-[10px] bg-[var(--primary)] text-white flex items-center justify-center shrink-0 overflow-hidden">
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
              <i className="fa-solid fa-book-open text-sm hidden" aria-hidden="true" />
            </div>
            <div>
              <div className="text-[14.5px] font-bold text-[var(--text-main)] leading-tight">{t('appName')}</div>
              <div className="text-[11px] text-[var(--text-muted)]">{t('internalSystem')}</div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden w-8 h-8 rounded-[8px] border border-[var(--border)] flex items-center justify-center text-[var(--text-secondary)]"
            aria-label={t('close')}
          >
            <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-1">
          {NAV_GROUPS.map(grp => {
            const visible = grp.items.filter(it => (!it.owner || isOwner) && (!it.hideForTeacher || !isTeacher));
            if (!visible.length) return null;
            return (
              <div key={grp.groupKey} className="mb-1.5">
                <div className="px-3 pt-2 pb-1 text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wide">
                  {t(grp.groupKey)}
                </div>
                {visible.map(it => {
                  const active = it.href === '/' ? pathname === '/' : pathname.startsWith(it.href);
                  return (
                    <Link
                      key={it.href}
                      href={it.href}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-[8px] text-[13.5px] transition-colors duration-150 ${
                        active
                          ? 'bg-[var(--primary-soft)] text-[var(--primary)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-section)] hover:text-[var(--text-main)] font-medium'
                      }`}
                    >
                      <i className={`${it.icon} w-4 text-center text-[13px]`} aria-hidden="true" />
                      <span>{t(it.labelKey)}</span>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-[var(--border)] bg-[var(--bg-app)]/70">
          <div className="flex items-center gap-2.5 mb-2.5">
            <div className="w-8 h-8 rounded-full bg-[var(--primary)] text-white flex items-center justify-center text-[13px] font-semibold shrink-0">
              {(user.displayName || user.username || 'K').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--text-main)] truncate">
                {user.displayName || user.username}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">{roleLabel}</div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setPwOpen(true)} className={`${btnGhost} !text-[12px] flex-1 justify-center border border-[var(--border)] bg-white`}>
              <i className="fa-solid fa-key text-[11px]" aria-hidden="true" />
              <span>{t('changePassword')}</span>
            </button>
            <button
              type="button"
              onClick={() => logout(false)}
              className={`${btnGhost} !text-[12px] !text-[var(--status-error)] border border-[var(--border)] bg-white`}
            >
              <i className="fa-solid fa-right-from-bracket text-[11px]" aria-hidden="true" />
              <span>{t('logout')}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 min-h-screen flex flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-[var(--border)] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden w-9 h-9 rounded-[8px] border border-[var(--border)] bg-white flex items-center justify-center text-[var(--text-main)]"
              aria-label="Menu"
            >
              <i className="fa-solid fa-bars text-sm" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2 className="text-[18px] sm:text-[20px] font-bold text-[var(--text-main)] m-0 leading-tight truncate">
                {t(currentNav.labelKey)}
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)] m-0 truncate">{t(currentNav.subKey)}</p>
            </div>
          </div>

          {/* Search */}
          <div ref={searchRef} className="relative flex-1 min-w-[200px] max-w-sm order-3 sm:order-2 w-full sm:w-auto">
            <div className="relative">
              <i
                className="fa-solid fa-magnifying-glass text-[12px] text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 inset-inline-start-3 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full py-1.5 ps-8 pe-3 text-[13px] bg-[var(--bg-app)] border border-[var(--border)] rounded-full text-[var(--text-main)] focus:outline-none focus:bg-white focus:border-[var(--primary-interactive)] transition-all duration-150"
              />
            </div>

            {dropOpen && hits ? (
              <div className="absolute top-full mt-1.5 inset-x-0 bg-white border border-[var(--border)] rounded-[12px] shadow-[var(--shadow-lg)] max-h-80 overflow-y-auto z-50 p-2">
                {hits.teachers?.length ? (
                  <div className="mb-1">
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-muted)]">{t('navTeachers')}</div>
                    {hits.teachers.map((tr: any) => (
                      <button
                        key={`t-${tr.id}`}
                        type="button"
                        onClick={() => {
                          setDropOpen(false);
                          router.push(`/teachers?id=${tr.id}`);
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[13px] hover:bg-[var(--primary-soft)] text-start cursor-pointer"
                      >
                        <span>{tr.name}</span>
                        <span className="text-[11px] text-[var(--text-muted)]">{t('roleTeacher')}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {hits.books?.length ? (
                  <div className="mb-1">
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-muted)]">{t('navBooks')}</div>
                    {hits.books.map((b: any) => (
                      <button
                        key={`b-${b.id}`}
                        type="button"
                        onClick={() => {
                          setDropOpen(false);
                          router.push('/books');
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[13px] hover:bg-[var(--primary-soft)] text-start cursor-pointer"
                      >
                        <span>{b.title}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {hits.teacherOrders?.length ? (
                  <div className="mb-1">
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-muted)]">{t('navTeacherOrders')}</div>
                    {hits.teacherOrders.map((o: any) => (
                      <button
                        key={`to-${o.order_id}`}
                        type="button"
                        onClick={() => {
                          setDropOpen(false);
                          router.push(`/teacher-orders?id=${o.order_id}`);
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[13px] hover:bg-[var(--primary-soft)] text-start cursor-pointer"
                      >
                        <span>{o.order_number} — {o.teacher_name}</span>
                        <span className="text-[12px] num text-[var(--status-error)]">{fmtMoney(o.outstanding, t('currency'))}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {hits.studentOrders?.length ? (
                  <div>
                    <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-muted)]">{t('navStudentOrders')}</div>
                    {hits.studentOrders.map((o: any) => (
                      <button
                        key={`so-${o.id}`}
                        type="button"
                        onClick={() => {
                          setDropOpen(false);
                          router.push(`/student-orders?id=${o.id}`);
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-[8px] text-[13px] hover:bg-[var(--primary-soft)] text-start cursor-pointer"
                      >
                        <span>{o.order_number} — {o.student_name}</span>
                        <span className="text-[12px] num text-[var(--primary-interactive)]">{fmtMoney(o.outstanding, t('currency'))}</span>
                      </button>
                    ))}
                  </div>
                ) : null}

                {!hits.teachers?.length && !hits.books?.length && !hits.teacherOrders?.length && !hits.studentOrders?.length ? (
                  <div className="py-3 text-center text-[12.5px] text-[var(--text-muted)]">{t('noData')}</div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 order-2 sm:order-3">
            <button type="button" onClick={switchLang} className={`${btnSecondary} !py-1.5 !px-3 !text-[12.5px]`}>
              <i className="fa-solid fa-language text-[13px]" aria-hidden="true" />
              <span>{t('switchLang')}</span>
            </button>
            <button
              type="button"
              onClick={() => (onRefresh ? onRefresh() : router.refresh())}
              className={`${btnSecondary} !py-1.5 !px-3 !text-[12.5px]`}
              title={t('refresh')}
            >
              <i className="fa-solid fa-rotate-right text-[12px]" aria-hidden="true" />
              <span className="hidden sm:inline">{t('refresh')}</span>
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </main>

        {/* Fixed-bottom Footer across all roles */}
        <Footer refreshTrigger={footerTrigger} />
      </div>

      {/* Change Password Modal */}
      <Modal
        open={pwOpen}
        title={t('changePassword')}
        onClose={() => setPwOpen(false)}
      >
        <form onSubmit={submitChangePw} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium text-[var(--text-main)]">{t('currentPassword')}</label>
            <input type="password" required value={curPw} onChange={e => setCurPw(e.target.value)} className={inputCls} />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium text-[var(--text-main)]">{t('newPassword')}</label>
            <input type="password" required value={newPw} onChange={e => setNewPw(e.target.value)} className={inputCls} />
          </div>
          {pwErr ? (
            <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">
              {pwErr}
            </div>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPwOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={pwBusy} className={btnPrimary}>{t('saveChanges')}</button>
          </div>
        </form>
      </Modal>

      <ToastStack />
    </div>
  );
}

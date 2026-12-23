'use client';

import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from './AppContext';

const BADGE_STYLES: Record<string, { bg: string; color: string }> = {
  PAID: { bg: '#E6F0E9', color: '#28745B' },
  DELIVERED: { bg: '#E6F0E9', color: '#28745B' },
  FULLY_ALLOCATED: { bg: '#E6F0E9', color: '#28745B' },
  CREDITED: { bg: '#E6F0E9', color: '#28745B' },
  DEPOSIT: { bg: '#E6F0E9', color: '#28745B' },
  CASH: { bg: '#E6F0E9', color: '#28745B' },
  PARTIAL: { bg: '#F6F0E2', color: '#98712D' },
  UNALLOCATED: { bg: '#F6F0E2', color: '#98712D' },
  PENDING: { bg: '#F6F0E2', color: '#98712D' },
  COMMISSION_REVERSAL: { bg: '#F6F0E2', color: '#98712D' },
  DEBT_SETTLEMENT: { bg: '#F6F0E2', color: '#98712D' },
  FAWRY: { bg: '#F6F0E2', color: '#98712D' },
  UNPAID: { bg: '#F8EBEB', color: '#B34B4B' },
  NOT_DELIVERED: { bg: '#F8EBEB', color: '#B34B4B' },
  WITHDRAWAL: { bg: '#F8EBEB', color: '#B34B4B' },
  VODAFONE_CASH: { bg: '#F8EBEB', color: '#B34B4B' },
  CONFIRMED: { bg: '#EEEAF5', color: '#76659A' },
  COMMISSION_CREDIT: { bg: '#EEEAF5', color: '#76659A' },
  RECORDED: { bg: '#EEEAF5', color: '#76659A' },
  INSTA_PAY: { bg: '#EEEAF5', color: '#76659A' },
  TEACHER_PAYMENT: { bg: '#E6F0E9', color: '#174A3A' },
  CANCELLED: { bg: '#EEF1EB', color: '#65716A' },
  REVERSED: { bg: '#EEF1EB', color: '#65716A' },
  OTHER: { bg: '#EEF1EB', color: '#65716A' },
};

export function StatusBadge({ code, label }: { code: string; label?: string }) {
  const { t } = useApp();
  const st = BADGE_STYLES[code] || { bg: '#EEF1EB', color: '#65716A' };
  const text =
    label ||
    (t(`st_${code}`) !== `st_${code}`
      ? t(`st_${code}`)
      : t(`pm_${code}`) !== `pm_${code}`
      ? t(`pm_${code}`)
      : code || '—');

  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap"
      style={{ backgroundColor: st.bg, color: st.color }}
    >
      {text}
    </span>
  );
}

export function KpiCard({
  title,
  value,
  note,
  icon,
  tone = 'primary',
}: {
  title: string;
  value: string;
  note?: React.ReactNode;
  icon?: string;
  tone?: 'primary' | 'debt' | 'cash' | 'comm' | 'warn';
}) {
  const accentMap: Record<string, string> = {
    primary: 'var(--primary)',
    debt: 'var(--status-error)',
    cash: 'var(--primary-interactive)',
    comm: 'var(--secondary)',
    warn: 'var(--status-warning)',
  };

  return (
    <div
      className="bento-tile px-4 py-3.5 flex flex-col justify-between gap-1.5 relative overflow-hidden"
      style={{ borderTopWidth: '3px', borderTopColor: accentMap[tone] || 'var(--primary)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">{title}</span>
        {icon ? (
          <span className="w-7 h-7 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)] flex items-center justify-center shrink-0">
            <i className={`${icon} text-[12px] text-[var(--primary)]`} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <div className="text-[20px] font-bold text-[var(--text-main)] num tracking-tight">{value}</div>
      {note ? <div className="text-[11.5px] text-[var(--text-muted)] leading-snug">{note}</div> : null}
    </div>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`bento-card p-5 sm:p-6 ${className}`}>
      {children}
    </div>
  );
}

export function EmptyState({ title, subtitle }: { title?: string; subtitle?: string }) {
  const { t } = useApp();
  return (
    <div className="py-10 px-4 text-center text-[var(--text-secondary)]">
      <div className="mx-auto mb-2 w-10 h-10 rounded-full bg-[var(--bg-section)] flex items-center justify-center text-[var(--text-muted)]">
        <i className="fa-regular fa-folder-open text-sm" aria-hidden="true" />
      </div>
      <div className="font-semibold text-[14px] text-[var(--text-main)]">{title || t('noData')}</div>
      {subtitle ? <div className="text-[12.5px] text-[var(--text-muted)] mt-0.5">{subtitle}</div> : null}
    </div>
  );
}

export function LoadingState({ label }: { label?: string }) {
  const { t } = useApp();
  return (
    <div className="py-10 px-4 text-center text-[var(--text-secondary)] text-[14px]">
      <i className="fa-solid fa-circle-notch fa-spin me-2 text-[var(--primary)]" aria-hidden="true" />
      {label || t('loading')}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  wide = false,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { t } = useApp();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#202B28]/40 backdrop-blur-[2px] overflow-y-auto"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={e => {
            if (e.target === e.currentTarget) onClose();
          }}
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            className={`w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} bg-white border border-[var(--border)] rounded-[16px] shadow-[var(--shadow-lg)] max-h-[calc(100vh-24px)] flex flex-col`}
            initial={{ opacity: 0, y: 10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.99 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[var(--border)]">
              <h3 className="text-[16px] font-semibold text-[var(--text-main)] m-0">{title}</h3>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-[8px] border border-[var(--border)] bg-[var(--bg-input)] hover:bg-[var(--bg-section)] text-[var(--text-secondary)] flex items-center justify-center transition-colors duration-150 cursor-pointer"
                aria-label={t('close')}
              >
                <i className="fa-solid fa-xmark text-sm" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto flex-1">{children}</div>
            {footer ? (
              <div className="px-5 py-3.5 border-t border-[var(--border)] bg-[var(--bg-app)]/60 rounded-b-[16px] flex flex-wrap items-center justify-end gap-2">
                {footer}
              </div>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function ToastStack() {
  const { toasts } = useApp();
  return (
    <div className="fixed bottom-4 inset-inline-start-4 z-[70] flex flex-col gap-2 max-w-sm no-print" aria-live="polite">
      <AnimatePresence>
        {toasts.map(item => (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.18 }}
            className="px-4 py-2.5 rounded-[10px] text-[13px] font-medium text-white shadow-[var(--shadow-lg)] flex items-center gap-2"
            style={{
              backgroundColor:
                item.type === 'success'
                  ? 'var(--primary-interactive)'
                  : item.type === 'error'
                  ? 'var(--status-error)'
                  : 'var(--text-main)',
            }}
          >
            <i
              className={`fa-solid ${
                item.type === 'success'
                  ? 'fa-circle-check'
                  : item.type === 'error'
                  ? 'fa-circle-exclamation'
                  : 'fa-circle-info'
              }`}
              aria-hidden="true"
            />
            <span>{item.message}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

export const inputCls =
  'w-full px-3.5 py-2 text-[14px] bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-[10px] text-[var(--text-main)] focus:outline-none focus:border-[var(--primary-interactive)] focus:ring-2 focus:ring-[var(--primary-soft)] transition-all duration-150';

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[10px] text-[13.5px] font-medium bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white shadow-[var(--shadow-sm)] transition-all duration-150 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed';

export const btnSecondary =
  'inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-[10px] text-[13.5px] font-medium bg-white hover:bg-[var(--bg-section)] text-[var(--text-main)] border border-[var(--border-strong)] transition-all duration-150 disabled:opacity-50 cursor-pointer';

export const btnSuccess =
  'inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-[10px] text-[13.5px] font-medium bg-[var(--primary-interactive)] hover:bg-[var(--primary-hover)] text-white shadow-[var(--shadow-sm)] transition-all duration-150 disabled:opacity-50 cursor-pointer';

export const btnDanger =
  'inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-[10px] text-[13.5px] font-medium bg-[var(--status-error)] hover:opacity-90 text-white shadow-[var(--shadow-sm)] transition-opacity duration-150 disabled:opacity-50 cursor-pointer';

export const btnGhost =
  'inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-[13px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-section)] hover:text-[var(--text-main)] transition-colors duration-150 cursor-pointer';

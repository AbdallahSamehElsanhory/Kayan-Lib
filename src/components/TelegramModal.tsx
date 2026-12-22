'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useApp } from './AppContext';
import { LoadingState, Modal, btnPrimary, btnSecondary, inputCls } from './UI';

export function TelegramPreviewModal({
  open,
  teacherId,
  teacherName,
  onClose,
}: {
  open: boolean;
  teacherId: string;
  teacherName: string;
  onClose: () => void;
}) {
  const { t, toast } = useApp();
  const [reportType, setReportType] = useState<'FINANCIAL' | 'INVENTORY'>('FINANCIAL');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open || !teacherId) return;
    setLoading(true);
    api(`telegram/preview?teacherId=${teacherId}&reportType=${reportType}`)
      .then(res => setData(res.data))
      .catch((err: any) => toast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [open, teacherId, reportType, toast]);

  const handleCopy = async () => {
    if (!data?.message) return;
    await navigator.clipboard.writeText(data.message);
    toast(t('savedOk'), 'success');
  };

  const handleSend = async () => {
    if (!data) return;
    setSending(true);
    try {
      await api('telegram/send', {
        body: { teacherId, reportType, message: data.message, at: data.at },
      });
      toast(t('savedOk'), 'success');
      onClose();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`${t('sendTelegramBtn')} — ${teacherName}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" onClick={handleCopy} disabled={!data?.message} className={btnSecondary}>
            <i className="fa-regular fa-copy" aria-hidden="true" />
            <span>{t('copyMessage')}</span>
          </button>
          {data?.chatConfigured ? (
            <button type="button" onClick={handleSend} disabled={sending || loading} className={btnPrimary}>
              <i className="fa-brands fa-telegram" aria-hidden="true" />
              <span>{t('sendTelegram')}</span>
            </button>
          ) : null}
          <button type="button" onClick={onClose} className={btnSecondary}>{t('close')}</button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1">
          <label className="text-[13px] font-medium text-[var(--text-main)]">{t('tgReportType')}</label>
          <select
            value={reportType}
            onChange={e => setReportType(e.target.value as 'FINANCIAL' | 'INVENTORY')}
            className={inputCls}
          >
            <option value="FINANCIAL">{t('tgFinancial')}</option>
            <option value="INVENTORY">{t('tgInventory')}</option>
          </select>
        </div>

        {data ? (
          <div className="px-3.5 py-2 rounded-[8px] text-[12.5px] bg-[var(--primary-soft)] text-[var(--primary)]">
            {data.chatConfigured ? `Chat ID: ${data.maskedChatId}` : t('inactive')}
          </div>
        ) : null}

        {loading ? (
          <LoadingState />
        ) : (
          <pre className="m-0 p-4 rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-app)] text-[13px] leading-7 whitespace-pre-wrap max-h-[360px] overflow-y-auto font-sans">
            {data?.message || ''}
          </pre>
        )}
      </div>
    </Modal>
  );
}

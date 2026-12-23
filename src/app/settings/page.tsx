'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { TelegramPreviewModal } from '@/components/TelegramModal';
import { Card, LoadingState, btnPrimary, btnSecondary, inputCls } from '@/components/UI';

export default function SettingsPage() {
  const { user, t, toast } = useApp();
  const [loading, setLoading] = useState(true);
  const [footerTrigger, setFooterTrigger] = useState(0);

  // General
  const [appName, setAppName] = useState('مكتبة كيان');
  const [currency, setCurrency] = useState('EGP');
  const [freePrintUnitPrice, setFreePrintUnitPrice] = useState('');

  // Contact Admin (Library Owner)
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cWa, setCWa] = useState('');
  const [cEmail, setCEmail] = useState('');

  // Telegram
  const [tgInfo, setTgInfo] = useState<any>(null);
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [teachers, setTeachers] = useState<any[]>([]);
  const [pickTeacherId, setPickTeacherId] = useState('');
  const [tgOpen, setTgOpen] = useState(false);

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    Promise.all([api('settings'), api('telegram/settings'), api<any[]>('teachers?pageSize=200')])
      .then(([sRes, tgRes, tRes]) => {
        const s = sRes.data || {};
        setAppName(s.app_name || 'مكتبة كيان');
        setCurrency(s.currency || 'EGP');
        setFreePrintUnitPrice(s.free_print_unit_price || '');
        setCName(s.owner_contact_name || '');
        setCPhone(s.owner_contact_phone || '');
        setCWa(s.owner_contact_whatsapp || '');
        setCEmail(s.owner_contact_email || '');

        setTgInfo(tgRes.data);
        setChatId(tgRes.data?.chatId || '');
        setTeachers(tRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const saveGeneral = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('settings', { method: 'PATCH', body: { app_name: appName, currency, free_print_unit_price: freePrintUnitPrice } });
      toast(t('savedOk'), 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const saveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('settings', {
        method: 'PATCH',
        body: {
          owner_contact_name: cName,
          owner_contact_phone: cPhone,
          owner_contact_whatsapp: cWa,
          owner_contact_email: cEmail,
        },
      });
      setFooterTrigger(n => n + 1);
      toast(t('savedOk'), 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const saveTelegram = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api('telegram/settings', { body: { botToken, chatId } });
      setTgInfo(res.data);
      setBotToken('');
      toast(t('savedOk'), 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const testTelegram = async () => {
    try {
      await api('telegram/test', { body: {} });
      toast(t('savedOk'), 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const pickedTeacher = teachers.find(tr => String(tr.id) === pickTeacherId);

  return (
    <AppShell footerTrigger={footerTrigger} onRefresh={load}>
      {loading ? (
        <LoadingState />
      ) : (
        <div className="flex flex-col gap-4">
          {/* General Settings */}
          <Card>
            <h3 className="text-[16px] font-semibold text-[var(--text-main)] mt-0 mb-3">{t('navSettings')}</h3>
            <form onSubmit={saveGeneral} className="flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('appName')}</label>
                  <input type="text" value={appName} onChange={e => setAppName(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('currency')}</label>
                  <input type="text" value={currency} onChange={e => setCurrency(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('freePrintPrice')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={freePrintUnitPrice}
                    onChange={e => setFreePrintUnitPrice(e.target.value)}
                    className={inputCls}
                    placeholder={t('priceNotConfigured')}
                  />
                  <span className="text-[12px] text-[var(--text-secondary)]">{t('freePrintPriceHelp')}</span>
                </div>
              </div>
              <div>
                <button type="submit" className={btnPrimary}>{t('saveChanges')}</button>
              </div>
            </form>
          </Card>

          {/* Contact Admin (Owner Contact Information) */}
          <Card>
            <h3 className="text-[16px] font-semibold text-[var(--text-main)] mt-0 mb-1">{t('contactAdmin')}</h3>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0 mb-3">{t('ownerContactSubtitle')}</p>
            <form onSubmit={saveContact} className="flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('contactName')}</label>
                  <input type="text" value={cName} onChange={e => setCName(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('contactPhone')}</label>
                  <input type="text" value={cPhone} onChange={e => setCPhone(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('contactWhatsapp')}</label>
                  <input type="text" value={cWa} onChange={e => setCWa(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('contactEmail')}</label>
                  <input type="email" value={cEmail} onChange={e => setCEmail(e.target.value)} className={inputCls} />
                </div>
              </div>
              <div>
                <button type="submit" className={btnPrimary}>{t('saveChanges')}</button>
              </div>
            </form>
          </Card>

          {/* Telegram Settings */}
          <Card>
            <h3 className="text-[16px] font-semibold text-[var(--text-main)] mt-0 mb-3">Telegram</h3>
            <div className="px-3.5 py-2 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] text-[13px] mb-3">
              {tgInfo?.tokenConfigured ? tgInfo.maskedToken : t('inactive')} | {tgInfo?.maskedChatId || '—'}
            </div>
            <form onSubmit={saveTelegram} className="flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('botTokenLabel')}</label>
                  <input type="password" value={botToken} onChange={e => setBotToken(e.target.value)} placeholder="123456:ABC..." className={inputCls} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('chatIdLabel')}</label>
                  <input type="text" required value={chatId} onChange={e => setChatId(e.target.value)} className={inputCls} />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={btnPrimary}>{t('saveChanges')}</button>
                <button type="button" onClick={testTelegram} className={btnSecondary}>{t('testConnection')}</button>
              </div>
            </form>
          </Card>

          {/* Teacher Report Preview & Send */}
          <Card>
            <h3 className="text-[16px] font-semibold text-[var(--text-main)] mt-0 mb-3">{t('sendTelegramBtn')}</h3>
            <div className="flex flex-wrap items-center gap-2.5">
              <select value={pickTeacherId} onChange={e => setPickTeacherId(e.target.value)} className={`${inputCls} !w-64`}>
                <option value="">{t('chooseTeacher')}</option>
                {teachers.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (!pickTeacherId) { toast(t('chooseTeacher'), 'error'); return; }
                  setTgOpen(true);
                }}
                className={btnPrimary}
              >
                {t('open')}
              </button>
            </div>
          </Card>

          <TelegramPreviewModal
            open={tgOpen}
            teacherId={pickTeacherId}
            teacherName={pickedTeacher?.name || ''}
            onClose={() => setTgOpen(false)}
          />
        </div>
      )}
    </AppShell>
  );
}

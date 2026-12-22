'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { PAYMENT_METHOD_CODES, api, fmtDate, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

export default function CashAccountPage() {
  const { user, lang, t, toast } = useApp();
  const [txs, setTxs] = useState<any[]>([]);
  const [recoveries, setRecoveries] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Deposit / Withdrawal Modal
  const [txType, setTxType] = useState<'DEPOSIT' | 'WITHDRAWAL' | null>(null);
  const [teacherId, setTeacherId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [date, setDate] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState('');

  // Reverse Modal
  const [revTx, setRevTx] = useState<any>(null);
  const [revReason, setRevReason] = useState('');

  // Recovery Settlement Modal
  const [recTarget, setRecTarget] = useState<{ r: any; source: 'CASH' | 'ACCOUNT' } | null>(null);
  const [recAmt, setRecAmt] = useState('');

  const isOwner = user?.role === 'OWNER';
  const isTeacher = user?.role === 'TEACHER';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    Promise.all([api<any[]>('account-transactions'), api<any[]>('recoveries'), api<any[]>('teachers?pageSize=200')])
      .then(([xRes, rRes, tRes]) => {
        setTxs(xRes.data || []);
        setRecoveries(rRes.data || []);
        setTeachers(tRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openTx = (type: 'DEPOSIT' | 'WITHDRAWAL') => {
    setTxType(type);
    setTeacherId('');
    setAmount('');
    setMethod('CASH');
    setDate('');
    setReference('');
    setNotes('');
    setErr('');
    setKey(crypto.randomUUID());
  };

  const submitTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txType) return;
    setErr('');
    setBusy(true);
    try {
      await api(txType === 'DEPOSIT' ? 'deposits' : 'withdrawals', {
        body: { teacherId, amount, method, date: date || undefined, reference: reference || undefined, notes: notes || undefined },
        key,
      });
      setTxType(null);
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const submitReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revTx) return;
    try {
      await api(`account-transactions/${revTx.id}/reverse`, { body: { reason: revReason }, key: crypto.randomUUID() });
      setRevTx(null);
      setRevReason('');
      toast(t('updatedOk'), 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const submitRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recTarget) return;
    try {
      await api('recovery-settlements', {
        body: { recoveryId: recTarget.r.id, amount: recAmt, source: recTarget.source },
        key: crypto.randomUUID(),
      });
      setRecTarget(null);
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  return (
    <AppShell onRefresh={load}>
      <div className="flex flex-col gap-4">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <p className="text-[13px] text-[var(--text-secondary)] m-0">{t('subCashAccount')}</p>
            {!isTeacher ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => openTx('DEPOSIT')} className={btnSuccess}>
                  <i className="fa-solid fa-plus" aria-hidden="true" />
                  <span>{t('btnDeposit')}</span>
                </button>
                <button type="button" onClick={() => openTx('WITHDRAWAL')} className={btnDanger}>
                  <i className="fa-solid fa-minus" aria-hidden="true" />
                  <span>{t('btnWithdraw')}</span>
                </button>
              </div>
            ) : null}
          </div>

          {loading ? (
            <LoadingState />
          ) : (
            <DataTable
              columns={['#', t('navTeachers'), t('status'), t('method'), { label: t('amount'), num: true }, { label: t('total'), num: true }, t('date'), t('notes'), '']}
              rows={txs.map(x => [
                x.id,
                x.teacher,
                <StatusBadge key={`t-${x.id}`} code={x.transaction_type} />,
                x.payment_method ? <StatusBadge key={`pm-${x.id}`} code={x.payment_method} /> : '—',
                fmtMoney(x.amount, t('currency')),
                fmtMoney(x.balance_effect, t('currency')),
                fmtDate(x.occurred_at, lang),
                x.notes || '—',
                isOwner && ['DEPOSIT', 'WITHDRAWAL'].includes(x.transaction_type) && !x.is_reversed && !x.reverses_transaction_id ? (
                  <button
                    key={`rv-${x.id}`}
                    type="button"
                    onClick={() => { setRevTx(x); setRevReason(''); }}
                    className={`${btnGhost} !text-[var(--status-error)] !text-[12px]`}
                  >
                    {t('reverse')}
                  </button>
                ) : x.is_reversed ? (
                  <StatusBadge key={`rs-${x.id}`} code="REVERSED" />
                ) : '',
              ])}
            />
          )}
        </Card>

        {recoveries.length ? (
          <Card>
            <DataTable
              columns={['#', t('navTeachers'), { label: t('total'), num: true }, { label: t('remaining'), num: true }, '']}
              rows={recoveries.map(r => [
                r.id,
                r.teacher,
                fmtMoney(r.amount, t('currency')),
                fmtMoney(r.due, t('currency')),
                isOwner ? (
                  <div key={`rc-${r.id}`} className="flex gap-1.5">
                    <button type="button" onClick={() => { setRecTarget({ r, source: 'CASH' }); setRecAmt(r.due); }} className={`${btnSuccess} !py-1 !px-2.5 !text-[12px]`}>
                      {t('pm_CASH')}
                    </button>
                    <button type="button" onClick={() => { setRecTarget({ r, source: 'ACCOUNT' }); setRecAmt(r.due); }} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                      {t('availableBalance')}
                    </button>
                  </div>
                ) : '',
              ])}
            />
          </Card>
        ) : null}
      </div>

      {/* Deposit / Withdraw Modal */}
      <Modal open={Boolean(txType)} title={txType === 'DEPOSIT' ? t('btnDeposit') : t('btnWithdraw')} onClose={() => setTxType(null)}>
        <form onSubmit={submitTx} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('navTeachers')}</label>
              <select required value={teacherId} onChange={e => { setTeacherId(e.target.value); setKey(crypto.randomUUID()); }} className={inputCls}>
                <option value="">{t('chooseTeacher')}</option>
                {teachers.filter(tr => tr.is_active).map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('amount')}</label>
              <input type="text" required value={amount} onChange={e => { setAmount(e.target.value); setKey(crypto.randomUUID()); }} placeholder="200.00" className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('method')}</label>
              <select value={method} onChange={e => { setMethod(e.target.value); setKey(crypto.randomUUID()); }} className={inputCls}>
                {PAYMENT_METHOD_CODES.map(c => <option key={c} value={c}>{t(`pm_${c}`)}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('reference')}</label>
              <input type="text" value={reference} onChange={e => setReference(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('notes')}</label>
              <input type="text" value={notes} onChange={e => setNotes(e.target.value)} className={inputCls} />
            </div>
          </div>
          {err ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{err}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setTxType(null)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={busy} className={btnPrimary}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>

      {/* Reverse Modal */}
      <Modal open={Boolean(revTx)} title={revTx ? `${t('reverse')} #${revTx.id}` : ''} onClose={() => setRevTx(null)}>
        <form onSubmit={submitReverse} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('reasonPrompt')}</label>
            <textarea required rows={2} value={revReason} onChange={e => setRevReason(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRevTx(null)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnDanger}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>

      {/* Recovery Settlement Modal */}
      <Modal open={Boolean(recTarget)} title={recTarget ? recTarget.r.teacher : ''} onClose={() => setRecTarget(null)}>
        <form onSubmit={submitRecovery} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('amount')}</label>
            <input type="text" required value={recAmt} onChange={e => setRecAmt(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRecTarget(null)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnSuccess}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, fmtDate, fmtDateTime, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { TelegramPreviewModal } from '@/components/TelegramModal';
import { Card, KpiCard, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

function TeachersContent() {
  const { user, lang, t, toast } = useApp();
  const params = useSearchParams();
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(params.get('id'));
  const [detail, setDetail] = useState<any>(null);
  const [tab, setTab] = useState<'overview' | 'orders' | 'payments' | 'account' | 'commissions' | 'books'>('overview');

  // Teacher Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [fName, setFName] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fWa, setFWa] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [formErr, setFormErr] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  const [idemKey, setIdemKey] = useState('');

  // Settle Debt Modal
  const [settleOpen, setSettleOpen] = useState(false);
  const [openOrders, setOpenOrders] = useState<any[]>([]);
  const [settleAmt, setSettleAmt] = useState('');
  const [settleAllocs, setSettleAllocs] = useState<Record<string, string>>({});
  const [settleNotes, setSettleNotes] = useState('');
  const [settleErr, setSettleErr] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);
  const [settleKey, setSettleKey] = useState('');

  // Telegram Modal
  const [tgOpen, setTgOpen] = useState(false);

  const isOwner = user?.role === 'OWNER';

  const loadList = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '200' });
    if (search.trim()) qs.set('search', search.trim());
    if (statusFilter) qs.set('status', statusFilter);
    api<any[]>(`teachers?${qs}`)
      .then(res => setTeachers(res.data || []))
      .catch((err: any) => toast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, search, statusFilter, toast]);

  const loadDetail = useCallback((tid: string) => {
    setLoading(true);
    api(`teachers/${tid}`)
      .then(res => setDetail(res.data))
      .catch((err: any) => toast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    if (!user) return;
    if (selectedId) loadDetail(selectedId);
    else loadList();
  }, [user, selectedId, loadDetail, loadList]);

  const openTeacherForm = (tr: any = null) => {
    setEditing(tr);
    setFName(tr?.name || '');
    setFPhone(tr?.phone_number || '');
    setFWa(tr?.whatsapp_number || '');
    setFEmail(tr?.email || '');
    setFNotes(tr?.notes || '');
    setFormErr('');
    setIdemKey(crypto.randomUUID());
    setFormOpen(true);
  };

  const submitTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    setFormBusy(true);
    try {
      const body = { name: fName, phone: fPhone, whatsapp: fWa, email: fEmail, notes: fNotes };
      if (editing) {
        await api(`teachers/${editing.id}`, { method: 'PATCH', body });
      } else {
        await api('teachers', { body, key: idemKey });
      }
      setFormOpen(false);
      toast(t('savedOk'), 'success');
      if (selectedId) loadDetail(selectedId);
      else loadList();
    } catch (err: any) {
      setFormErr(err.message);
    } finally {
      setFormBusy(false);
    }
  };

  const openSettleDebt = async () => {
    if (!detail) return;
    try {
      const res = await api<any[]>(`teacher-orders?teacherId=${detail.id}&pageSize=200`);
      const opens = (res.data || []).filter(o => o.status !== 'CANCELLED' && Number(o.outstanding) > 0);
      if (!opens.length || Number(detail.cash_balance) <= 0) {
        toast(t('noDebtOrBalance'), 'info');
        return;
      }
      setOpenOrders(opens);
      setSettleAmt(Math.min(Number(detail.order_debt), Number(detail.cash_balance)).toFixed(2));
      setSettleAllocs({});
      setSettleNotes('');
      setSettleErr('');
      setSettleKey(crypto.randomUUID());
      setSettleOpen(true);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const updateAlloc = (orderId: string, val: string) => {
    const next = { ...settleAllocs, [orderId]: val };
    setSettleAllocs(next);
    setSettleKey(crypto.randomUUID());
    const sum = Object.values(next).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0);
    if (sum > 0) setSettleAmt(sum.toFixed(2));
  };

  const submitSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSettleErr('');
    setSettleBusy(true);
    try {
      const allocations = Object.entries(settleAllocs)
        .filter(([, v]) => v.trim() && Number(v) > 0)
        .map(([teacherOrderId, amount]) => ({ teacherOrderId, amount: amount.trim() }));
      const body = allocations.length
        ? { allocations, notes: settleNotes }
        : { amount: settleAmt.trim(), notes: settleNotes };
      await api(`teachers/${detail.id}/settle-debt`, { body, key: settleKey });
      setSettleOpen(false);
      toast(t('settledOk'), 'success');
      loadDetail(detail.id);
    } catch (err: any) {
      setSettleErr(err.message);
    } finally {
      setSettleBusy(false);
    }
  };

  const toggleActive = async () => {
    if (!detail) return;
    const act = detail.is_active ? 'deactivate' : 'reactivate';
    try {
      await api(`teachers/${detail.id}/${act}`, { method: 'POST' });
      toast(t('updatedOk'), 'success');
      loadDetail(detail.id);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <AppShell onRefresh={() => (selectedId ? loadDetail(selectedId) : loadList())}>
      {loading && !detail && !teachers.length ? (
        <LoadingState />
      ) : selectedId && detail ? (
        <div className="flex flex-col gap-4">
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setDetail(null);
                  }}
                  className={btnGhost}
                >
                  <i className={`fa-solid ${lang === 'en' ? 'fa-arrow-left' : 'fa-arrow-right'}`} aria-hidden="true" />
                  <span>{t('backToList')}</span>
                </button>
                <div className="flex items-center gap-2.5 mt-2">
                  <h2 className="text-[20px] font-bold text-[var(--text-main)] m-0">{detail.name}</h2>
                  <StatusBadge code={detail.is_active ? 'PAID' : 'CANCELLED'} label={detail.is_active ? t('active') : t('inactive')} />
                </div>
                <p className="text-[13px] text-[var(--text-secondary)] mt-1 m-0">
                  {t('phone')}: {detail.phone_number || '—'} | {t('whatsapp')}: {detail.whatsapp_number || '—'}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => openTeacherForm(detail)} className={btnSecondary}>
                  <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
                  <span>{t('edit')}</span>
                </button>
                {isOwner && Number(detail.order_debt) > 0 && Number(detail.cash_balance) > 0 ? (
                  <button type="button" onClick={openSettleDebt} className={btnSuccess}>
                    <i className="fa-solid fa-money-bill-transfer" aria-hidden="true" />
                    <span>{t('settleDebtBtn')}</span>
                  </button>
                ) : null}
                {isOwner ? (
                  <button type="button" onClick={() => setTgOpen(true)} className={btnPrimary}>
                    <i className="fa-brands fa-telegram" aria-hidden="true" />
                    <span>{t('sendTelegramBtn')}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={toggleActive}
                  className={detail.is_active ? btnDanger : btnSuccess}
                >
                  {detail.is_active ? t('deactivate') : t('activate')}
                </button>
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <KpiCard title={t('outstandingDebt')} value={fmtMoney(detail.order_debt, t('currency'))} note={t('kpiTeacherDebtNote')} tone="debt" />
            <KpiCard title={t('unallocated')} value={fmtMoney(detail.unallocated_payments, t('currency'))} note={t('kpiUnallocatedNote')} tone="warn" />
            <KpiCard title={t('availableBalance')} value={fmtMoney(detail.cash_balance, t('currency'))} note={t('kpiCashBalanceNote')} tone="cash" />
            <KpiCard title={t('kpiConfirmedComm')} value={fmtMoney(detail.confirmed_commission, t('currency'))} note={t('kpiConfirmedCommNote')} tone="comm" />
            <KpiCard title={t('kpiPendingComm')} value={fmtMoney(detail.pending_commission, t('currency'))} note={t('kpiPendingCommNote')} tone="warn" />
            <KpiCard title={t('myCreditedComm')} value={fmtMoney(detail.credited_commission, t('currency'))} tone="cash" />
          </div>

          <Card>
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)] pb-3 mb-4">
              {(
                [
                  ['overview', t('tabOverview')],
                  ['orders', `${t('tabOrders')} (${detail.orders?.length || 0})`],
                  ['payments', `${t('tabPayments')} (${detail.payments?.length || 0})`],
                  ['account', `${t('tabAccount')} (${detail.transactions?.length || 0})`],
                  ['commissions', `${t('tabCommissions')} (${detail.commissions?.length || 0})`],
                  ['books', `${t('tabBooks')} (${detail.books?.length || 0})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
                    tab === k
                      ? 'bg-[var(--primary)] text-white'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-section)]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {tab === 'overview' ? (
              <div className="flex flex-col gap-3">
                {detail.notes ? (
                  <div className="px-3.5 py-2.5 rounded-[8px] bg-[var(--bg-app)] border border-[var(--border)] text-[13px]">
                    {t('notes')}: {detail.notes}
                  </div>
                ) : null}
                <DataTable
                  columns={[t('status'), t('username'), t('date')]}
                  rows={(detail.logs || []).slice(0, 15).map((l: any) => [
                    l.title || l.event_type,
                    l.created_by || '—',
                    fmtDateTime(l.created_at, lang),
                  ])}
                />
              </div>
            ) : null}

            {tab === 'orders' ? (
              <DataTable
                columns={[t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('paid'), num: true }, { label: t('remaining'), num: true }, t('status')]}
                rows={(detail.orders || []).map((o: any) => [
                  o.order_number,
                  fmtDate(o.created_at, lang),
                  fmtMoney(o.total, t('currency')),
                  fmtMoney(o.paid, t('currency')),
                  fmtMoney(o.outstanding, t('currency')),
                  <StatusBadge key={o.order_id} code={o.payment_status} />,
                ])}
              />
            ) : null}

            {tab === 'payments' ? (
              <DataTable
                columns={['#', t('date'), { label: t('amount'), num: true }, { label: t('allocated'), num: true }, { label: t('unallocated'), num: true }, t('status')]}
                rows={(detail.payments || []).map((p: any) => [
                  p.id,
                  fmtDate(p.occurred_at, lang),
                  fmtMoney(p.amount, t('currency')),
                  fmtMoney(p.allocated, t('currency')),
                  fmtMoney(p.unallocated, t('currency')),
                  <StatusBadge key={p.id} code={p.allocation_status} />,
                ])}
              />
            ) : null}

            {tab === 'account' ? (
              <DataTable
                columns={['#', t('status'), t('date'), { label: t('amount'), num: true }, t('notes')]}
                rows={(detail.transactions || []).map((x: any) => [
                  x.id,
                  <StatusBadge key={x.id} code={x.transaction_type} />,
                  fmtDate(x.occurred_at, lang),
                  fmtMoney(x.amount, t('currency')),
                  x.notes || '—',
                ])}
              />
            ) : null}

            {tab === 'commissions' ? (
              <DataTable
                columns={['#', t('navBooks'), t('studentName'), { label: t('quantity'), num: true }, { label: t('total'), num: true }, t('status')]}
                rows={(detail.commissions || []).map((c: any) => [
                  c.id,
                  c.book_title,
                  c.student_name,
                  c.quantity,
                  fmtMoney(c.net, t('currency')),
                  <StatusBadge key={c.id} code={c.status} />,
                ])}
              />
            ) : null}

            {tab === 'books' ? (
              <DataTable
                columns={[t('bookTitle'), { label: t('libraryPrice'), num: true }, { label: t('sellingPrice'), num: true }, t('status')]}
                rows={(detail.books || []).map((b: any) => [
                  b.title,
                  fmtMoney(b.library_price, t('currency')),
                  fmtMoney(b.selling_price, t('currency')),
                  <StatusBadge key={b.id} code={b.is_active ? 'PAID' : 'CANCELLED'} label={b.is_active ? t('active') : t('inactive')} />,
                ])}
              />
            ) : null}
          </Card>

          <TelegramPreviewModal open={tgOpen} teacherId={detail.id} teacherName={detail.name} onClose={() => setTgOpen(false)} />
        </div>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={t('searchTeacherPh')}
                className={`${inputCls} !w-56`}
              />
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className={`${inputCls} !w-36`}>
                <option value="">{t('all')}</option>
                <option value="active">{t('activeOnly')}</option>
                <option value="inactive">{t('inactiveOnly')}</option>
              </select>
            </div>
            <button type="button" onClick={() => openTeacherForm()} className={btnPrimary}>
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{t('btnAddTeacher')}</span>
            </button>
          </div>

          <DataTable
            columns={[
              t('navTeachers'),
              t('phone'),
              { label: t('kpiTeacherDebt'), num: true },
              { label: t('unallocated'), num: true },
              { label: t('availableBalance'), num: true },
              { label: t('kpiConfirmedComm'), num: true },
              t('status'),
              '',
            ]}
            rows={teachers.map(tr => [
              <button
                key={`n-${tr.id}`}
                type="button"
                onClick={() => {
                  setSelectedId(String(tr.id));
                  setTab('overview');
                }}
                className="font-semibold text-[var(--primary)] hover:underline text-start cursor-pointer"
              >
                {tr.name}
              </button>,
              tr.phone_number || '—',
              fmtMoney(tr.order_debt, t('currency')),
              fmtMoney(tr.unallocated_payments, t('currency')),
              fmtMoney(tr.cash_balance, t('currency')),
              fmtMoney(tr.confirmed_commission, t('currency')),
              <StatusBadge key={`s-${tr.id}`} code={tr.is_active ? 'PAID' : 'CANCELLED'} label={tr.is_active ? t('active') : t('inactive')} />,
              <div key={`a-${tr.id}`} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(String(tr.id));
                    setTab('overview');
                  }}
                  className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}
                >
                  {t('details')}
                </button>
                <button type="button" onClick={() => openTeacherForm(tr)} className={`${btnGhost} !py-1 !px-2.5 !text-[12px]`}>
                  {t('edit')}
                </button>
              </div>,
            ])}
          />
        </Card>
      )}

      {/* Add / Edit Teacher Modal */}
      <Modal open={formOpen} title={editing ? `${t('editTeacher')}: ${editing.name}` : t('addTeacher')} onClose={() => setFormOpen(false)}>
        <form onSubmit={submitTeacher} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('teacherName')}</label>
              <input type="text" required value={fName} onChange={e => { setFName(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('phone')}</label>
              <input type="text" value={fPhone} onChange={e => { setFPhone(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('whatsapp')}</label>
              <input type="text" value={fWa} onChange={e => { setFWa(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('email')}</label>
              <input type="email" value={fEmail} onChange={e => { setFEmail(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <textarea rows={2} value={fNotes} onChange={e => { setFNotes(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
          </div>
          {formErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{formErr}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={formBusy} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Settle Teacher Debt Modal */}
      <Modal open={settleOpen} title={`${t('settleDebtTitle')} — ${detail?.name || ''}`} onClose={() => setSettleOpen(false)} wide>
        <form onSubmit={submitSettle} className="flex flex-col gap-4">
          <div className="px-3.5 py-2.5 rounded-[8px] bg-[var(--status-warning-bg)] text-[var(--status-warning)] text-[13px]">
            {t('settleNotice')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <KpiCard title={t('outstandingDebt')} value={fmtMoney(detail?.order_debt, t('currency'))} tone="debt" />
            <KpiCard title={t('availableBalance')} value={fmtMoney(detail?.cash_balance, t('currency'))} tone="cash" />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('amountToSettle')}</label>
            <input type="text" required value={settleAmt} onChange={e => { setSettleAmt(e.target.value); setSettleKey(crypto.randomUUID()); }} className={inputCls} />
            <span className="text-[12px] text-[var(--text-muted)]">{t('autoAllocateHint')}</span>
          </div>
          <DataTable
            columns={[t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('remaining'), num: true }, t('allocate')]}
            rows={openOrders.map(o => [
              o.order_number,
              fmtDate(o.created_at, lang),
              fmtMoney(o.total, t('currency')),
              fmtMoney(o.outstanding, t('currency')),
              <input
                key={o.order_id}
                type="text"
                placeholder="0.00"
                value={settleAllocs[o.order_id] || ''}
                onChange={e => updateAlloc(String(o.order_id), e.target.value)}
                className={`${inputCls} !w-28`}
              />,
            ])}
          />
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <input type="text" value={settleNotes} onChange={e => { setSettleNotes(e.target.value); setSettleKey(crypto.randomUUID()); }} className={inputCls} />
          </div>
          {settleErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{settleErr}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSettleOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={settleBusy} className={btnSuccess}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export default function TeachersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <TeachersContent />
    </Suspense>
  );
}

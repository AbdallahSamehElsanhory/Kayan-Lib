'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, KpiCard, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, inputCls } from '@/components/UI';

function TeacherOrdersContent() {
  const { user, lang, t, toast } = useApp();
  const params = useSearchParams();
  const [orders, setOrders] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [books, setBooks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fTeacher, setFTeacher] = useState('');
  const [fStatus, setFStatus] = useState('');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(params.get('new') === '1');
  const [cTeacherId, setCTeacherId] = useState('');
  const [cDate, setCDate] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cRows, setCRows] = useState<{ bookId: string; quantity: number }[]>([{ bookId: '', quantity: 1 }]);
  const [cErr, setCErr] = useState('');
  const [cBusy, setCBusy] = useState(false);
  const [cKey, setCKey] = useState(() => (typeof crypto !== 'undefined' ? crypto.randomUUID() : ''));

  // Detail Modal
  const [detail, setDetail] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [revTarget, setRevTarget] = useState<{ paymentId: string; allocId: string; amount: string } | null>(null);
  const [revReason, setRevReason] = useState('');

  const isOwner = user?.role === 'OWNER';
  const isTeacher = user?.role === 'TEACHER';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fTeacher) qs.set('teacherId', fTeacher);
    if (fStatus) qs.set('paymentStatus', fStatus);
    Promise.all([
      api<any[]>(`teacher-orders?${qs}`),
      api<any[]>('teachers?pageSize=200'),
      api<any[]>('books?pageSize=200'),
    ])
      .then(([oRes, tRes, bRes]) => {
        setOrders(oRes.data || []);
        setTeachers(tRes.data || []);
        setBooks(bRes.data || []);
        if (isTeacher && user.teacherId) setCTeacherId(String(user.teacherId));
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, fTeacher, fStatus, isTeacher, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = async (id: string) => {
    try {
      const res = await api(`teacher-orders/${id}`);
      setDetail(res.data);
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  useEffect(() => {
    const qId = params.get('id');
    if (qId && user) openDetail(qId);
  }, [params, user]);

  const effTeacher = isTeacher ? String(user?.teacherId || '') : cTeacherId;
  const ownedBooks = books.filter(b => b.is_active && effTeacher && String(b.owner_teacher_id) === effTeacher);

  const calcTotal = cRows.reduce((sum, r) => {
    const b = books.find(x => String(x.id) === r.bookId);
    return sum + (r.quantity > 0 && b ? r.quantity * Number(b.library_price || 0) : 0);
  }, 0);

  const submitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCErr('');
    setCBusy(true);
    try {
      await api('teacher-orders', {
        body: { teacherId: effTeacher, orderDate: cDate || undefined, notes: cNotes || undefined, items: cRows },
        key: cKey || crypto.randomUUID(),
      });
      setCreateOpen(false);
      setCRows([{ bookId: '', quantity: 1 }]);
      setCNotes('');
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setCErr(e.message);
    } finally {
      setCBusy(false);
    }
  };

  const submitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api('teacher-order-cancellations', { body: { orderId: detail.order_id, reason: cancelReason }, key: crypto.randomUUID() });
      setCancelOpen(false);
      setDetail(null);
      setCancelReason('');
      toast(t('updatedOk'), 'success');
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const submitRevAlloc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revTarget || !detail) return;
    try {
      await api(`teacher-payments/${revTarget.paymentId}/allocations/${revTarget.allocId}/reverse`, {
        body: { reason: revReason },
        key: crypto.randomUUID(),
      });
      setRevTarget(null);
      setRevReason('');
      toast(t('updatedOk'), 'success');
      openDetail(detail.order_id);
      load();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  return (
    <AppShell onRefresh={load}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            {!isTeacher ? (
              <select value={fTeacher} onChange={e => setFTeacher(e.target.value)} className={`${inputCls} !w-48`}>
                <option value="">{t('allTeachers')}</option>
                {teachers.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </select>
            ) : null}
            <select value={fStatus} onChange={e => setFStatus(e.target.value)} className={`${inputCls} !w-40`}>
              <option value="">{t('allStatuses')}</option>
              <option value="UNPAID">{t('st_UNPAID')}</option>
              <option value="PARTIAL">{t('st_PARTIAL')}</option>
              <option value="PAID">{t('st_PAID')}</option>
              <option value="CANCELLED">{t('st_CANCELLED')}</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              setCErr('');
              setCKey(crypto.randomUUID());
              setCreateOpen(true);
            }}
            className={btnPrimary}
          >
            <i className="fa-solid fa-plus" aria-hidden="true" />
            <span>{t('btnNewTeacherOrder')}</span>
          </button>
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[
              t('orderNumber'),
              t('navTeachers'),
              t('date'),
              { label: t('total'), num: true },
              { label: t('paid'), num: true },
              { label: t('remaining'), num: true },
              t('status'),
              '',
            ]}
            rows={orders.map(o => [
              <strong key={`n-${o.order_id}`}>{o.order_number || `TO-${o.order_id}`}</strong>,
              o.teacher_name,
              fmtDate(o.created_at, lang),
              fmtMoney(o.total, t('currency')),
              fmtMoney(o.paid, t('currency')),
              fmtMoney(o.outstanding, t('currency')),
              <StatusBadge key={`s-${o.order_id}`} code={o.payment_status} />,
              <button key={`d-${o.order_id}`} type="button" onClick={() => openDetail(o.order_id)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                {t('details')}
              </button>,
            ])}
          />
        )}
      </Card>

      {/* Create Teacher Order */}
      <Modal open={createOpen} title={t('btnNewTeacherOrder')} onClose={() => setCreateOpen(false)} wide>
        <form onSubmit={submitOrder} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('navTeachers')}</label>
              {isTeacher ? (
                <input type="text" readOnly value={teachers.find(tr => String(tr.id) === effTeacher)?.name || ''} className={inputCls} />
              ) : (
                <select
                  required
                  value={cTeacherId}
                  onChange={e => {
                    setCTeacherId(e.target.value);
                    setCRows([{ bookId: '', quantity: 1 }]);
                    setCKey(crypto.randomUUID());
                  }}
                  className={inputCls}
                >
                  <option value="">{t('chooseTeacher')}</option>
                  {teachers.filter(tr => tr.is_active).map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
                </select>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={cDate} onChange={e => { setCDate(e.target.value); setCKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {cRows.map((row, idx) => {
              const bk = books.find(b => String(b.id) === row.bookId);
              return (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)]">
                  <div className="sm:col-span-6 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('navBooks')}</label>
                    <select
                      required
                      value={row.bookId}
                      onChange={e => {
                        const next = [...cRows];
                        next[idx].bookId = e.target.value;
                        setCRows(next);
                        setCKey(crypto.randomUUID());
                      }}
                      className={inputCls}
                    >
                      <option value="">{t('chooseBook')}</option>
                      {ownedBooks.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                    </select>
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('quantity')}</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={row.quantity}
                      onChange={e => {
                        const next = [...cRows];
                        next[idx].quantity = Number(e.target.value || 1);
                        setCRows(next);
                        setCKey(crypto.randomUUID());
                      }}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('fixedLibPrice')}</label>
                    <input type="text" readOnly value={bk ? fmtMoney(bk.library_price, t('currency')) : '—'} className={`${inputCls} !bg-[var(--bg-section)]`} />
                  </div>
                  <div className="sm:col-span-1">
                    <button
                      type="button"
                      onClick={() => cRows.length > 1 && setCRows(cRows.filter((_, i) => i !== idx))}
                      className={`${btnGhost} !text-[var(--status-error)]`}
                      aria-label={t('delete')}
                    >
                      <i className="fa-regular fa-trash-can" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setCRows([...cRows, { bookId: '', quantity: 1 }])}
              className={`${btnSecondary} !py-1.5 !text-[12.5px]`}
            >
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{t('btnAddBook')}</span>
            </button>
            <div className="text-[14px] font-semibold text-[var(--status-error)] num">
              {t('total')}: {fmtMoney(calcTotal, t('currency'))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <textarea rows={2} value={cNotes} onChange={e => setCNotes(e.target.value)} className={inputCls} />
          </div>

          {cErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{cErr}</div> : null}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={cBusy} className={btnPrimary}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(detail)}
        title={detail ? `${t('orderNumber')}: ${detail.order_number || `TO-${detail.order_id}`}` : ''}
        onClose={() => setDetail(null)}
        wide
        footer={
          <>
            {isOwner && detail && detail.status !== 'CANCELLED' ? (
              <button type="button" onClick={() => setCancelOpen(true)} className={btnDanger}>{t('cancelOrder')}</button>
            ) : null}
            <button type="button" onClick={() => setDetail(null)} className={btnSecondary}>{t('close')}</button>
          </>
        }
      >
        {detail ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <KpiCard title={t('total')} value={fmtMoney(detail.total, t('currency'))} tone="comm" />
              <KpiCard title={t('paid')} value={fmtMoney(detail.paid, t('currency'))} tone="cash" />
              <KpiCard title={t('remaining')} value={fmtMoney(detail.outstanding, t('currency'))} tone="debt" />
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] m-0">
              {detail.teacher_name} | {fmtDate(detail.created_at, lang)} | {detail.notes || '—'}
            </p>
            <DataTable
              columns={[t('navBooks'), { label: t('quantity'), num: true }, { label: t('fixedLibPrice'), num: true }, { label: t('total'), num: true }]}
              rows={(detail.items || []).map((i: any) => [
                i.book_title,
                i.quantity,
                fmtMoney(i.unit_price, t('currency')),
                fmtMoney(i.line_total, t('currency')),
              ])}
            />
            <DataTable
              columns={['#', t('date'), { label: t('amount'), num: true }, t('status'), '']}
              rows={(detail.allocations || []).map((a: any) => [
                a.account_transaction_id,
                fmtDate(a.allocated_at, lang),
                fmtMoney(a.amount, t('currency')),
                <StatusBadge key={a.id} code={a.reversal_id ? 'REVERSED' : 'PAID'} label={a.reversal_id ? `${t('st_REVERSED')} (${a.reversal_reason})` : t('active')} />,
                isOwner && !a.reversal_id ? (
                  <button
                    key={`rv-${a.id}`}
                    type="button"
                    onClick={() => setRevTarget({ paymentId: a.account_transaction_id, allocId: a.id, amount: a.amount })}
                    className={`${btnGhost} !text-[var(--status-error)] !text-[12px]`}
                  >
                    {t('reverse')}
                  </button>
                ) : '',
              ])}
            />
          </div>
        ) : null}
      </Modal>

      {/* Cancel Order Modal */}
      <Modal open={cancelOpen} title={t('cancelOrder')} onClose={() => setCancelOpen(false)}>
        <form onSubmit={submitCancel} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('reasonPrompt')}</label>
            <textarea required rows={2} value={cancelReason} onChange={e => setCancelReason(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCancelOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnDanger}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>

      {/* Reverse Allocation Modal */}
      <Modal open={Boolean(revTarget)} title={`${t('reverse')} (${fmtMoney(revTarget?.amount, t('currency'))})`} onClose={() => setRevTarget(null)}>
        <form onSubmit={submitRevAlloc} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('reasonPrompt')}</label>
            <textarea required rows={2} value={revReason} onChange={e => setRevReason(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRevTarget(null)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnDanger}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export default function TeacherOrdersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <TeacherOrdersContent />
    </Suspense>
  );
}

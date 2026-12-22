'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PAYMENT_METHOD_CODES, api, fmtDate, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, KpiCard, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

function StudentOrdersContent() {
  const { user, lang, t, toast } = useApp();
  const params = useSearchParams();
  const [orders, setOrders] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [books, setBooks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fSearch, setFSearch] = useState('');
  const [fPay, setFPay] = useState('');
  const [fDel, setFDel] = useState('');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(params.get('new') === '1');
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sTeacherId, setSTeacherId] = useState('');
  const [sDate, setSDate] = useState('');
  const [sNotes, setSNotes] = useState('');
  const [sRows, setSRows] = useState<{ bookId: string; quantity: number }[]>([{ bookId: '', quantity: 1 }]);
  const [sErr, setSErr] = useState('');
  const [sBusy, setSBusy] = useState(false);
  const [sKey, setSKey] = useState(() => (typeof crypto !== 'undefined' ? crypto.randomUUID() : ''));

  // Detail & Receive & Cancel & Refund
  const [detail, setDetail] = useState<any>(null);
  const [recvOpen, setRecvOpen] = useState(false);
  const [recvMethod, setRecvMethod] = useState('CASH');
  const [recvDate, setRecvDate] = useState('');
  const [recvRef, setRecvRef] = useState('');
  const [recvNotes, setRecvNotes] = useState('');
  const [recvBusy, setRecvBusy] = useState(false);
  const [recvKey, setRecvKey] = useState('');

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [refOpen, setRefOpen] = useState(false);
  const [refAmt, setRefAmt] = useState('');
  const [refMethod, setRefMethod] = useState('CASH');
  const [refNotes, setRefNotes] = useState('');

  const isOwner = user?.role === 'OWNER';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fSearch.trim()) qs.set('search', fSearch.trim());
    if (fPay) qs.set('paymentStatus', fPay);
    if (fDel) qs.set('deliveryStatus', fDel);
    Promise.all([
      api<any[]>(`student-orders?${qs}`),
      api<any[]>('teachers?pageSize=200'),
      api<any[]>('books?pageSize=200'),
    ])
      .then(([oRes, tRes, bRes]) => {
        setOrders(oRes.data || []);
        setTeachers(tRes.data || []);
        setBooks(bRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, fSearch, fPay, fDel, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = async (id: string) => {
    try {
      const res = await api(`student-orders/${id}`);
      setDetail(res.data);
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  useEffect(() => {
    const qId = params.get('id');
    if (qId && user) openDetail(qId);
  }, [params, user]);

  const ownedBooks = books.filter(b => b.is_active && sTeacherId && String(b.owner_teacher_id) === sTeacherId);

  const calcTotal = sRows.reduce((sum, r) => {
    const b = books.find(x => String(x.id) === r.bookId);
    return sum + (r.quantity > 0 && b ? r.quantity * Number(b.selling_price || 0) : 0);
  }, 0);

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSErr('');
    setSBusy(true);
    try {
      await api('student-orders', {
        body: {
          studentName: sName,
          studentPhone: sPhone || undefined,
          teacherId: sTeacherId,
          orderDate: sDate || undefined,
          notes: sNotes || undefined,
          items: sRows,
        },
        key: sKey || crypto.randomUUID(),
      });
      setCreateOpen(false);
      setSName('');
      setSPhone('');
      setSNotes('');
      setSRows([{ bookId: '', quantity: 1 }]);
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setSErr(e.message);
    } finally {
      setSBusy(false);
    }
  };

  const submitReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setRecvBusy(true);
    try {
      await api(`student-orders/${detail.id}/receive`, {
        body: { paymentMethod: recvMethod, date: recvDate || undefined, reference: recvRef || undefined, notes: recvNotes || undefined },
        key: recvKey,
      });
      setRecvOpen(false);
      toast(t('receivedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setRecvBusy(false);
    }
  };

  const submitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api('student-cancellations', { body: { orderId: detail.id, reason: cancelReason }, key: crypto.randomUUID() });
      setCancelOpen(false);
      setCancelReason('');
      toast(t('updatedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const submitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api('student-refunds', {
        body: { orderId: detail.id, amount: refAmt, paymentMethod: refMethod, notes: refNotes || undefined },
        key: crypto.randomUUID(),
      });
      setRefOpen(false);
      toast(t('savedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const canReceive = detail ? Number(detail.outstanding) > 0 || (detail.ordered - detail.cancelled - detail.delivered) > 0 : false;

  return (
    <AppShell onRefresh={load}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={fSearch}
              onChange={e => setFSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className={`${inputCls} !w-52`}
            />
            <select value={fPay} onChange={e => setFPay(e.target.value)} className={`${inputCls} !w-36`}>
              <option value="">{t('allStatuses')}</option>
              <option value="UNPAID">{t('st_UNPAID')}</option>
              <option value="PARTIAL">{t('st_PARTIAL')}</option>
              <option value="PAID">{t('st_PAID')}</option>
            </select>
            <select value={fDel} onChange={e => setFDel(e.target.value)} className={`${inputCls} !w-36`}>
              <option value="">{t('allStatuses')}</option>
              <option value="NOT_DELIVERED">{t('st_NOT_DELIVERED')}</option>
              <option value="PARTIAL">{t('st_PARTIAL')}</option>
              <option value="DELIVERED">{t('st_DELIVERED')}</option>
            </select>
          </div>
          <button type="button" onClick={() => { setSErr(''); setSKey(crypto.randomUUID()); setCreateOpen(true); }} className={btnPrimary}>
            <i className="fa-solid fa-plus" aria-hidden="true" />
            <span>{t('btnNewStudentOrder')}</span>
          </button>
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[
              t('orderNumber'),
              t('studentName'),
              t('navTeachers'),
              { label: t('total'), num: true },
              { label: t('paid'), num: true },
              { label: t('remaining'), num: true },
              t('paymentStatus'),
              t('deliveryStatus'),
              '',
            ]}
            rows={orders.map(o => [
              <strong key={`n-${o.id}`}>{o.order_number || `SO-${o.id}`}</strong>,
              o.student_name,
              o.teacher,
              fmtMoney(o.total, t('currency')),
              fmtMoney(o.paid, t('currency')),
              fmtMoney(o.outstanding, t('currency')),
              <StatusBadge key={`p-${o.id}`} code={o.payment_status} />,
              <StatusBadge key={`d-${o.id}`} code={o.delivery_status} label={`${o.delivered}/${o.ordered - o.cancelled}`} />,
              <button key={`btn-${o.id}`} type="button" onClick={() => openDetail(o.id)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                {t('details')}
              </button>,
            ])}
          />
        )}
      </Card>

      {/* Create Student Order */}
      <Modal open={createOpen} title={t('btnNewStudentOrder')} onClose={() => setCreateOpen(false)} wide>
        <form onSubmit={submitCreate} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('studentName')}</label>
              <input type="text" required value={sName} onChange={e => { setSName(e.target.value); setSKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('studentPhone')}</label>
              <input type="text" value={sPhone} onChange={e => setSPhone(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('navTeachers')}</label>
              <select
                required
                value={sTeacherId}
                onChange={e => {
                  setSTeacherId(e.target.value);
                  setSRows([{ bookId: '', quantity: 1 }]);
                  setSKey(crypto.randomUUID());
                }}
                className={inputCls}
              >
                <option value="">{t('chooseTeacher')}</option>
                {teachers.filter(tr => tr.is_active).map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={sDate} onChange={e => setSDate(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {sRows.map((row, idx) => {
              const bk = books.find(b => String(b.id) === row.bookId);
              return (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)]">
                  <div className="sm:col-span-6 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('navBooks')}</label>
                    <select
                      required
                      value={row.bookId}
                      onChange={e => {
                        const next = [...sRows];
                        next[idx].bookId = e.target.value;
                        setSRows(next);
                        setSKey(crypto.randomUUID());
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
                        const next = [...sRows];
                        next[idx].quantity = Number(e.target.value || 1);
                        setSRows(next);
                        setSKey(crypto.randomUUID());
                      }}
                      className={inputCls}
                    />
                  </div>
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('fixedSellPrice')}</label>
                    <input type="text" readOnly value={bk ? fmtMoney(bk.selling_price, t('currency')) : '—'} className={`${inputCls} !bg-[var(--bg-section)]`} />
                  </div>
                  <div className="sm:col-span-1">
                    <button
                      type="button"
                      onClick={() => sRows.length > 1 && setSRows(sRows.filter((_, i) => i !== idx))}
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
            <button type="button" onClick={() => setSRows([...sRows, { bookId: '', quantity: 1 }])} className={`${btnSecondary} !py-1.5 !text-[12.5px]`}>
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{t('btnAddBook')}</span>
            </button>
            <div className="text-[14px] font-semibold text-[var(--primary)] num">
              {t('total')}: {fmtMoney(calcTotal, t('currency'))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <textarea rows={2} value={sNotes} onChange={e => setSNotes(e.target.value)} className={inputCls} />
          </div>

          {sErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{sErr}</div> : null}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={sBusy} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(detail)}
        title={detail ? `${detail.order_number || `SO-${detail.id}`} — ${detail.student_name}` : ''}
        onClose={() => setDetail(null)}
        wide
        footer={
          <>
            {canReceive ? (
              <button
                type="button"
                onClick={() => {
                  setRecvMethod('CASH');
                  setRecvDate('');
                  setRecvRef('');
                  setRecvNotes('');
                  setRecvKey(crypto.randomUUID());
                  setRecvOpen(true);
                }}
                className={btnSuccess}
              >
                <i className="fa-solid fa-check" aria-hidden="true" />
                <span>{t('receiveBtn')}</span>
              </button>
            ) : null}
            {isOwner && detail && (detail.ordered - detail.cancelled - detail.delivered) > 0 ? (
              <button type="button" onClick={() => setCancelOpen(true)} className={btnDanger}>{t('cancelUndeliveredBtn')}</button>
            ) : null}
            {isOwner && detail && Number(detail.refund_due) > 0 ? (
              <button type="button" onClick={() => { setRefAmt(detail.refund_due); setRefMethod('CASH'); setRefNotes(''); setRefOpen(true); }} className={btnSecondary}>
                {t('refundStudentBtn')}
              </button>
            ) : null}
            <button type="button" onClick={() => setDetail(null)} className={btnSecondary}>{t('close')}</button>
          </>
        }
      >
        {detail ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <KpiCard title={t('total')} value={fmtMoney(detail.total, t('currency'))} tone="primary" />
              <KpiCard title={t('paid')} value={fmtMoney(detail.paid, t('currency'))} tone="cash" />
              <KpiCard title={t('remaining')} value={fmtMoney(detail.outstanding, t('currency'))} tone="debt" />
              <KpiCard title={t('refundDue')} value={fmtMoney(detail.refund_due, t('currency'))} note={`${t('refunded')}: ${fmtMoney(detail.refunded, t('currency'))}`} tone="warn" />
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] m-0">
              {detail.teacher} | {detail.student_phone || '—'} | {detail.delivered}/{detail.ordered - detail.cancelled}
            </p>
            <DataTable
              columns={[t('navBooks'), { label: t('quantity'), num: true }, { label: t('st_DELIVERED'), num: true }, { label: t('st_CANCELLED'), num: true }, { label: t('remaining'), num: true }, { label: t('fixedSellPrice'), num: true }]}
              rows={(detail.items || []).map((i: any) => [
                i.book_title,
                i.quantity,
                i.delivered,
                i.cancelled,
                i.remaining,
                fmtMoney(i.unit_sell_price, t('currency')),
              ])}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <DataTable
                columns={[t('date'), { label: t('amount'), num: true }, t('method')]}
                rows={(detail.payments || []).map((p: any) => [
                  fmtDate(p.paid_at, lang),
                  fmtMoney(p.amount, t('currency')),
                  p.payment_method ? <StatusBadge key={p.id} code={p.payment_method} /> : '—',
                ])}
              />
              <DataTable
                columns={[t('navBooks'), { label: t('quantity'), num: true }, t('date')]}
                rows={(detail.deliveries || []).map((d: any) => [
                  d.book_title,
                  d.quantity,
                  fmtDate(d.delivered_at, lang),
                ])}
              />
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Unified Receive Modal */}
      <Modal open={recvOpen} title={detail ? `${t('receiveTitle')}: ${detail.order_number || `SO-${detail.id}`}` : ''} onClose={() => setRecvOpen(false)}>
        <form onSubmit={submitReceive} className="flex flex-col gap-3.5">
          <div className="px-3.5 py-2.5 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] text-[13px]">
            {t('receiveNotice')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('method')}</label>
              <select value={recvMethod} onChange={e => setRecvMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHOD_CODES.map(c => <option key={c} value={c}>{t(`pm_${c}`)}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={recvDate} onChange={e => setRecvDate(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('reference')}</label>
              <input type="text" value={recvRef} onChange={e => setRecvRef(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('notes')}</label>
              <input type="text" value={recvNotes} onChange={e => setRecvNotes(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRecvOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={recvBusy} className={btnSuccess}>{t('receiveBtn')}</button>
          </div>
        </form>
      </Modal>

      {/* Cancel Undelivered Modal */}
      <Modal open={cancelOpen} title={t('cancelUndeliveredBtn')} onClose={() => setCancelOpen(false)}>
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

      {/* Refund Modal */}
      <Modal open={refOpen} title={t('refundStudentBtn')} onClose={() => setRefOpen(false)}>
        <form onSubmit={submitRefund} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('amount')}</label>
              <input type="text" required value={refAmt} onChange={e => setRefAmt(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('method')}</label>
              <select value={refMethod} onChange={e => setRefMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHOD_CODES.map(c => <option key={c} value={c}>{t(`pm_${c}`)}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <input type="text" value={refNotes} onChange={e => setRefNotes(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRefOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnPrimary}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export default function StudentOrdersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <StudentOrdersContent />
    </Suspense>
  );
}

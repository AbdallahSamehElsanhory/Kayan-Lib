'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, downloadCsv, downloadPdf, fmtDate, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, KpiCard, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

function TeacherOrdersContent() {
  const { user, lang, t, toast } = useApp();
  const params = useSearchParams();
  const [orders, setOrders] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [books, setBooks] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fTeacher, setFTeacher] = useState(params.get('teacherId') || '');
  const [fStatus, setFStatus] = useState('');
  const [fFromDate, setFFromDate] = useState('');
  const [fToDate, setFToDate] = useState('');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(params.get('new') === '1');
  const [cTeacherId, setCTeacherId] = useState(params.get('teacherId') || '');
  const [cDate, setCDate] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cRows, setCRows] = useState<{ bookId: string; quantity: number; educationalStage: string; gradeYear: string; deliveredQuantity: number }[]>([{ bookId: '', quantity: 1, educationalStage: '', gradeYear: '', deliveredQuantity: 0 }]);
  const [cDueDate, setCDueDate] = useState('');
  const [cPaidAmount, setCPaidAmount] = useState('0');
  const [cErr, setCErr] = useState('');
  const [cBusy, setCBusy] = useState(false);
  const [cKey, setCKey] = useState(() => (typeof crypto !== 'undefined' ? crypto.randomUUID() : ''));

  // Detail Modal
  const [detail, setDetail] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelOpen, setCancelOpen] = useState(false);
  const [revTarget, setRevTarget] = useState<{ paymentId: string; allocId: string; amount: string } | null>(null);
  const [revReason, setRevReason] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [deliveryQuantities, setDeliveryQuantities] = useState<Record<string, string>>({});

  const isOwner = user?.role === 'OWNER';
  const isTeacher = user?.role === 'TEACHER';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fTeacher) qs.set('teacherId', fTeacher);
    if (fStatus) qs.set('paymentStatus', fStatus);
    if (fFromDate) qs.set('fromDate', fFromDate);
    if (fToDate) qs.set('toDate', fToDate);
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
  }, [user, fTeacher, fStatus, fFromDate, fToDate, isTeacher, toast]);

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
  const ownedBooklets = books.filter(b => b.is_active && b.booklet_kind === 'TEACHER_BOOKLET' && effTeacher && String(b.owner_teacher_id) === effTeacher);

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
        body: {
          teacherId: effTeacher,
          orderDate: cDate || undefined,
          dueDate: cDueDate || undefined,
          paidAmount: cPaidAmount || '0',
          notes: cNotes || undefined,
          items: cRows.map(row => ({ ...row, bookletName: books.find(b => String(b.id) === row.bookId)?.title || undefined })),
        },
        key: cKey || crypto.randomUUID(),
      });
      setCreateOpen(false);
      setCRows([{ bookId: '', quantity: 1, educationalStage: '', gradeYear: '', deliveredQuantity: 0 }]);
      setCNotes('');
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setCErr(e.message);
    } finally {
      setCBusy(false);
    }
  };

  const submitOrderPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api(`teacher-orders/${detail.order_id}/pay`, { body: { amount: paymentAmount }, key: crypto.randomUUID() });
      setPaymentAmount('');
      toast(t('savedOk'), 'success');
      await openDetail(String(detail.order_id));
      load();
    } catch (err: any) { toast(err.message, 'error'); }
  };

  const recordDetailPayment = async () => {
    if (!detail || !paymentAmount) return;
    try {
      await api(`teacher-orders/${detail.order_id}/pay`, { body: { amount: paymentAmount }, key: crypto.randomUUID() });
      setPaymentAmount('');
      toast(t('savedOk'), 'success');
      await openDetail(String(detail.order_id));
      load();
    } catch (err: any) { toast(err.message, 'error'); }
  };

  const submitDelivery = async () => {
    if (!detail) return;
    const items = (detail.items || [])
      .map((item: any) => ({ itemId: item.id, quantity: Number(deliveryQuantities[item.id] || 0) }))
      .filter((item: any) => item.quantity > 0);
    if (!items.length) {
      toast(lang === 'ar' ? 'أدخل كمية استلام واحدة على الأقل' : 'Enter at least one delivery quantity', 'info');
      return;
    }
    try {
      await api(`teacher-orders/${detail.order_id}/deliver`, { body: { items }, key: crypto.randomUUID() });
      setDeliveryQuantities({});
      toast(t('updatedOk'), 'success');
      await openDetail(String(detail.order_id));
      load();
    } catch (err: any) { toast(err.message, 'error'); }
  };

  const reportPath = (kind: 'all' | 'unpaid', format: 'pdf' | 'export') => {
    const qs = new URLSearchParams();
    if (fTeacher) qs.set('teacherId', fTeacher);
    if (fFromDate) qs.set('fromDate', fFromDate);
    if (fToDate) qs.set('toDate', fToDate);
    return `teacher-orders/report/${kind}/${format}?${qs}`;
  };

  const sendUnpaidReport = async () => {
    const qs = new URLSearchParams();
    if (fTeacher) qs.set('teacherId', fTeacher);
    if (fFromDate) qs.set('fromDate', fFromDate);
    if (fToDate) qs.set('toDate', fToDate);
    try {
      await api(`teacher-orders/report/unpaid/telegram?${qs}`, { method: 'POST', body: {}, key: crypto.randomUUID() });
      toast(lang === 'ar' ? 'تم إرسال تقرير غير المسدد إلى تيليجرام' : 'Unpaid report sent to Telegram', 'success');
    } catch (err: any) { toast(err.message, 'error'); }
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
            <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">{lang === 'ar' ? 'من' : 'From'}<input type="date" value={fFromDate} onChange={e => setFFromDate(e.target.value)} className={`${inputCls} !w-auto`} /></label>
            <label className="flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">{lang === 'ar' ? 'إلى' : 'To'}<input type="date" value={fToDate} onChange={e => setFToDate(e.target.value)} className={`${inputCls} !w-auto`} /></label>
          </div>
          <div className="flex flex-wrap gap-2">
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
          <button type="button" onClick={() => downloadCsv(reportPath('all', 'export'), 'teacher-orders.csv').catch((err: any) => toast(err.message, 'error'))} className={btnSecondary}>CSV</button>
          <button type="button" onClick={() => downloadPdf(reportPath('all', 'pdf'), 'teacher-orders.pdf').catch((err: any) => toast(err.message, 'error'))} className={btnSecondary}>{lang === 'ar' ? 'تقرير PDF' : 'PDF report'}</button>
          <button type="button" onClick={() => downloadPdf(reportPath('unpaid', 'pdf'), 'teacher-orders-unpaid.pdf').catch((err: any) => toast(err.message, 'error'))} className={btnSecondary}>{lang === 'ar' ? 'غير المسدد PDF' : 'Unpaid PDF'}</button>
          {isOwner ? <button type="button" onClick={sendUnpaidReport} className={btnPrimary}><i className="fa-brands fa-telegram" aria-hidden="true" />{lang === 'ar' ? 'إرسال غير المسدد' : 'Send unpaid'}</button> : null}
          </div>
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
              lang === 'ar' ? 'حالة الاستلام' : 'Delivery',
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
              <StatusBadge key={`ds-${o.order_id}`} code={o.delivery_status || 'REGISTERED'} />,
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
                    setCRows([{ bookId: '', quantity: 1, educationalStage: '', gradeYear: '', deliveredQuantity: 0 }]);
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
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{lang === 'ar' ? 'موعد الاستحقاق' : 'Due date'}</label>
              <input type="date" value={cDueDate} onChange={e => { setCDueDate(e.target.value); setCKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {cRows.map((row, idx) => {
              const bk = books.find(b => String(b.id) === row.bookId);
              return (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)]">
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{lang === 'ar' ? 'المرحلة' : 'Stage'}</label>
                    <select required value={row.educationalStage} onChange={e => {
                      const next = [...cRows];
                      next[idx] = { ...next[idx], educationalStage: e.target.value, gradeYear: '', bookId: '' };
                      setCRows(next); setCKey(crypto.randomUUID());
                    }} className={inputCls}>
                      <option value="">{lang === 'ar' ? 'اختر المرحلة' : 'Choose stage'}</option>
                      <option value="PRIMARY">{lang === 'ar' ? 'ابتدائي' : 'Primary'}</option>
                      <option value="PREPARATORY">{lang === 'ar' ? 'إعدادي' : 'Preparatory'}</option>
                      <option value="SECONDARY">{lang === 'ar' ? 'ثانوي' : 'Secondary'}</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{lang === 'ar' ? 'الصف' : 'Grade'}</label>
                    <select required disabled={!row.educationalStage} value={row.gradeYear} onChange={e => {
                      const next = [...cRows];
                      next[idx] = { ...next[idx], gradeYear: e.target.value, bookId: '' };
                      setCRows(next); setCKey(crypto.randomUUID());
                    }} className={inputCls}>
                      <option value="">{lang === 'ar' ? 'اختر الصف' : 'Choose grade'}</option>
                      {(row.educationalStage === 'PRIMARY' ? ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH'] : ['FIRST', 'SECOND', 'THIRD']).map((grade, index) => (
                        <option key={grade} value={grade}>{lang === 'ar' ? ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس'][index] : ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][index]}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-6 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('teacherBookletLabel')}</label>
                    <select
                      required
                      disabled={!row.educationalStage || !row.gradeYear}
                      value={row.bookId}
                      onChange={e => {
                        const next = [...cRows];
                        next[idx].bookId = e.target.value;
                        setCRows(next);
                        setCKey(crypto.randomUUID());
                      }}
                      className={inputCls}
                    >
                      <option value="">{t('chooseTeacherBooklet')}</option>
                      {ownedBooklets.filter(b => b.educational_stage === row.educationalStage && b.grade_year === row.gradeYear).map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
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
                  <div className="sm:col-span-2 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('fixedLibPrice')}</label>
                    <input type="text" readOnly value={bk ? fmtMoney(bk.library_price, t('currency')) : '—'} className={`${inputCls} !bg-[var(--bg-section)]`} />
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{lang === 'ar' ? 'المسلّم الآن' : 'Delivered now'}</label>
                    <input type="number" min="0" max={row.quantity} value={row.deliveredQuantity} onChange={e => {
                      const next = [...cRows];
                      next[idx] = { ...next[idx], deliveredQuantity: Math.min(next[idx].quantity, Math.max(0, Number(e.target.value || 0))) };
                      setCRows(next); setCKey(crypto.randomUUID());
                    }} className={inputCls} />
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
              onClick={() => setCRows([...cRows, { bookId: '', quantity: 1, educationalStage: '', gradeYear: '', deliveredQuantity: 0 }])}
              className={`${btnSecondary} !py-1.5 !text-[12.5px]`}
            >
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{t('btnAddTeacherOrderBooklet')}</span>
            </button>
            <div className="text-[14px] font-semibold text-[var(--status-error)] num">
              {t('total')}: {fmtMoney(calcTotal, t('currency'))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-[13px] font-medium">{lang === 'ar' ? 'المبلغ المدفوع' : 'Paid amount'}<input type="number" min="0" step="0.01" value={cPaidAmount} onChange={e => setCPaidAmount(e.target.value)} className={inputCls} /></label>
            <div className="text-[12px] text-[var(--text-muted)] self-center">{lang === 'ar' ? 'حالة التسليم تُحدّد تلقائياً من الكميات المسلّمة لكل مذكرة.' : 'Delivery status is computed from each booklet’s delivered quantity.'}</div>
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
            {detail ? <button type="button" onClick={() => downloadPdf(`teacher-orders/${detail.order_id}/pdf`, `${detail.invoice_number || `TO-${detail.order_id}`}.pdf`).catch((err: any) => toast(err.message, 'error'))} className={btnSecondary}>{lang === 'ar' ? 'تحميل الفاتورة' : 'Download invoice'}</button> : null}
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
              {detail.teacher_name} | {fmtDate(detail.created_at, lang)} | {detail.notes || '—'} | {lang === 'ar' ? 'الاستحقاق' : 'Due'}: {fmtDate(detail.due_date, lang)}
            </p>
            <DataTable
              columns={[lang === 'ar' ? 'المرحلة/الصف' : 'Stage / grade', t('teacherBookletLabel'), { label: t('quantity'), num: true }, lang === 'ar' ? 'المسلّم' : 'Delivered', { label: t('fixedLibPrice'), num: true }, { label: t('total'), num: true }, lang === 'ar' ? 'كمية التسليم الآن' : 'Deliver now']}
              rows={(detail.items || []).map((i: any) => [
                `${i.educational_stage || '—'} / ${i.grade_year || '—'}`,
                i.book_title,
                i.quantity,
                i.delivered_quantity || 0,
                fmtMoney(i.unit_price, t('currency')),
                fmtMoney(i.line_total, t('currency')),
                <input key={`deliver-${i.id}`} type="number" min="0" max={Number(i.quantity) - Number(i.delivered_quantity || 0)} value={deliveryQuantities[i.id] || ''} onChange={e => setDeliveryQuantities({ ...deliveryQuantities, [i.id]: e.target.value })} className={`${inputCls} !w-24`} />,
              ])}
            />
            {detail.status !== 'CANCELLED' ? <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">{lang === 'ar' ? 'دفعة جديدة' : 'New payment'}<input type="number" min="0.01" max={detail.outstanding} step="0.01" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} className={`${inputCls} !w-40`} /></label>
              <button type="button" onClick={recordDetailPayment} disabled={!paymentAmount} className={btnSuccess}>
                {lang === 'ar' ? 'تسجيل دفعة' : 'Record payment'}
              </button>
              <button type="button" onClick={submitDelivery} className={btnPrimary}>{lang === 'ar' ? 'تسجيل الاستلام المحدد' : 'Record selected delivery'}</button>
            </div> : null}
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

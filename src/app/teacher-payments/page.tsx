'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PAYMENT_METHOD_CODES, api, fmtDate, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, KpiCard, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, inputCls } from '@/components/UI';

function TeacherPaymentsContent() {
  const { user, lang, t, toast } = useApp();
  const params = useSearchParams();
  const [payments, setPayments] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [fTeacher, setFTeacher] = useState('');
  const [fStatus, setFStatus] = useState('');

  // Record Payment Modal
  const [recOpen, setRecOpen] = useState(params.get('new') === '1');
  const [rTeacherId, setRTeacherId] = useState('');
  const [rAmount, setRAmount] = useState('');
  const [rDate, setRDate] = useState('');
  const [rMethod, setRMethod] = useState<string>('CASH');
  const [rRef, setRRef] = useState('');
  const [rNotes, setRNotes] = useState('');
  const [rErr, setRErr] = useState('');
  const [rBusy, setRBusy] = useState(false);
  const [rKey, setRKey] = useState(() => (typeof crypto !== 'undefined' ? crypto.randomUUID() : ''));

  // Allocate Modal
  const [allocPay, setAllocPay] = useState<any>(null);
  const [openOrders, setOpenOrders] = useState<any[]>([]);
  const [allocMap, setAllocMap] = useState<Record<string, string>>({});
  const [allocNotes, setAllocNotes] = useState('');
  const [allocErr, setAllocErr] = useState('');
  const [allocBusy, setAllocBusy] = useState(false);

  // Detail Modal
  const [detail, setDetail] = useState<any>(null);

  const isOwner = user?.role === 'OWNER';
  const isTeacher = user?.role === 'TEACHER';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fTeacher) qs.set('teacherId', fTeacher);
    if (fStatus) qs.set('allocationStatus', fStatus);
    Promise.all([api<any[]>(`teacher-payments?${qs}`), api<any[]>('teachers?pageSize=200')])
      .then(([pRes, tRes]) => {
        setPayments(pRes.data || []);
        setTeachers(tRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, fTeacher, fStatus, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openAllocate = async (paymentId: string) => {
    try {
      const pRes = await api(`teacher-payments/${paymentId}`);
      const oRes = await api<any[]>(`teacher-orders?teacherId=${pRes.data.teacher_id}&pageSize=200`);
      const opens = (oRes.data || []).filter(o => o.status !== 'CANCELLED' && Number(o.outstanding) > 0);
      if (!opens.length) {
        toast(t('noData'), 'info');
        return;
      }
      setAllocPay(pRes.data);
      setOpenOrders(opens);
      setAllocMap({});
      setAllocNotes('');
      setAllocErr('');
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const openDetail = async (paymentId: string) => {
    try {
      const res = await api(`teacher-payments/${paymentId}`);
      setDetail(res.data);
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setRErr('');
    setRBusy(true);
    try {
      const res = await api('teacher-payments', {
        body: { teacherId: rTeacherId, amount: rAmount, paymentDate: rDate || undefined, method: rMethod, reference: rRef || undefined, notes: rNotes || undefined },
        key: rKey || crypto.randomUUID(),
      });
      setRecOpen(false);
      setRAmount('');
      setRRef('');
      setRNotes('');
      toast(t('savedOk'), 'success');
      load();
      if (res.data?.id) openAllocate(res.data.id);
    } catch (e: any) {
      setRErr(e.message);
    } finally {
      setRBusy(false);
    }
  };

  const submitAlloc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocPay) return;
    setAllocErr('');
    setAllocBusy(true);
    try {
      const allocations = Object.entries(allocMap)
        .filter(([, v]) => v.trim() && Number(v) > 0)
        .map(([teacherOrderId, amount]) => ({ teacherOrderId, amount: amount.trim() }));
      if (!allocations.length) throw new Error(t('err_AMOUNT_MUST_BE_POSITIVE'));
      await api(`teacher-payments/${allocPay.id}/allocations`, {
        body: { allocations, notes: allocNotes || undefined },
        key: crypto.randomUUID(),
      });
      setAllocPay(null);
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setAllocErr(e.message);
    } finally {
      setAllocBusy(false);
    }
  };

  const usedAlloc = Object.values(allocMap).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0);
  const remAlloc = allocPay ? Math.max(0, Number(allocPay.unallocated) - usedAlloc) : 0;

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
            <select value={fStatus} onChange={e => setFStatus(e.target.value)} className={`${inputCls} !w-44`}>
              <option value="">{t('allStatuses')}</option>
              <option value="UNALLOCATED">{t('st_UNALLOCATED')}</option>
              <option value="PARTIAL">{t('st_PARTIAL')}</option>
              <option value="FULLY_ALLOCATED">{t('st_FULLY_ALLOCATED')}</option>
            </select>
          </div>
          {!isTeacher ? (
            <button type="button" onClick={() => { setRErr(''); setRKey(crypto.randomUUID()); setRecOpen(true); }} className={btnPrimary}>
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{t('btnRecordPayment')}</span>
            </button>
          ) : null}
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[
              '#',
              t('navTeachers'),
              t('date'),
              t('method'),
              { label: t('amount'), num: true },
              { label: t('allocated'), num: true },
              { label: t('unallocated'), num: true },
              t('status'),
              '',
            ]}
            rows={payments.map(p => [
              p.id,
              p.teacher_name,
              fmtDate(p.occurred_at, lang),
              p.payment_method ? <StatusBadge key={`pm-${p.id}`} code={p.payment_method} /> : '—',
              fmtMoney(p.amount, t('currency')),
              fmtMoney(p.allocated, t('currency')),
              fmtMoney(p.unallocated, t('currency')),
              <StatusBadge key={`s-${p.id}`} code={p.allocation_status} />,
              <div key={`a-${p.id}`} className="flex items-center gap-1.5">
                {!isTeacher && Number(p.unallocated) > 0 ? (
                  <button type="button" onClick={() => openAllocate(p.id)} className={`${btnPrimary} !py-1 !px-2.5 !text-[12px]`}>
                    {t('allocate')}
                  </button>
                ) : null}
                <button type="button" onClick={() => openDetail(p.id)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                  {t('details')}
                </button>
              </div>,
            ])}
          />
        )}
      </Card>

      {/* Record Payment Modal */}
      <Modal open={recOpen} title={t('btnRecordPayment')} onClose={() => setRecOpen(false)}>
        <form onSubmit={submitPayment} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('navTeachers')}</label>
              <select required value={rTeacherId} onChange={e => { setRTeacherId(e.target.value); setRKey(crypto.randomUUID()); }} className={inputCls}>
                <option value="">{t('chooseTeacher')}</option>
                {teachers.filter(tr => tr.is_active).map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('amount')}</label>
              <input type="text" required value={rAmount} onChange={e => { setRAmount(e.target.value); setRKey(crypto.randomUUID()); }} placeholder="1500.00" className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('method')}</label>
              <select value={rMethod} onChange={e => { setRMethod(e.target.value); setRKey(crypto.randomUUID()); }} className={inputCls}>
                {PAYMENT_METHOD_CODES.map(c => <option key={c} value={c}>{t(`pm_${c}`)}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={rDate} onChange={e => { setRDate(e.target.value); setRKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('reference')}</label>
              <input type="text" value={rRef} onChange={e => setRRef(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('notes')}</label>
              <input type="text" value={rNotes} onChange={e => setRNotes(e.target.value)} className={inputCls} />
            </div>
          </div>
          {rErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{rErr}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRecOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={rBusy} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Allocate Modal */}
      <Modal open={Boolean(allocPay)} title={allocPay ? `${t('allocate')} #${allocPay.id} — ${allocPay.teacher_name}` : ''} onClose={() => setAllocPay(null)} wide>
        {allocPay ? (
          <form onSubmit={submitAlloc} className="flex flex-col gap-3.5">
            <div className="px-3.5 py-2.5 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] text-[13px] flex flex-wrap gap-4">
              <span>{t('unallocated')}: <strong className="num">{fmtMoney(allocPay.unallocated, t('currency'))}</strong></span>
              <span>{t('remaining')}: <strong className="num">{fmtMoney(remAlloc, t('currency'))}</strong></span>
            </div>

            <DataTable
              columns={[t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('remaining'), num: true }, t('amount'), '']}
              rows={openOrders.map(o => [
                o.order_number,
                fmtDate(o.created_at, lang),
                fmtMoney(o.total, t('currency')),
                fmtMoney(o.outstanding, t('currency')),
                <input
                  key={`in-${o.order_id}`}
                  type="text"
                  placeholder="0.00"
                  value={allocMap[o.order_id] || ''}
                  onChange={e => setAllocMap({ ...allocMap, [o.order_id]: e.target.value })}
                  className={`${inputCls} !w-28`}
                />,
                <button
                  key={`fl-${o.order_id}`}
                  type="button"
                  onClick={() => {
                    const other = Object.entries(allocMap)
                      .filter(([k]) => k !== String(o.order_id))
                      .reduce((s, [, v]) => s + (Number(v) > 0 ? Number(v) : 0), 0);
                    const avail = Math.max(0, Number(allocPay.unallocated) - other);
                    const fill = Math.min(avail, Number(o.outstanding)).toFixed(2);
                    setAllocMap({ ...allocMap, [o.order_id]: fill });
                  }}
                  className={`${btnGhost} !text-[12px]`}
                >
                  {t('allocate')}
                </button>,
              ])}
            />

            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('notes')}</label>
              <input type="text" value={allocNotes} onChange={e => setAllocNotes(e.target.value)} className={inputCls} />
            </div>

            {allocErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{allocErr}</div> : null}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAllocPay(null)} className={btnSecondary}>{t('cancelAction')}</button>
              <button type="submit" disabled={allocBusy} className={btnPrimary}>{t('confirmAction')}</button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Payment Detail Modal */}
      <Modal
        open={Boolean(detail)}
        title={detail ? `#${detail.id} — ${detail.teacher_name}` : ''}
        onClose={() => setDetail(null)}
        wide
        footer={<button type="button" onClick={() => setDetail(null)} className={btnSecondary}>{t('close')}</button>}
      >
        {detail ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <KpiCard title={t('total')} value={fmtMoney(detail.amount, t('currency'))} tone="comm" />
              <KpiCard title={t('allocated')} value={fmtMoney(detail.allocated, t('currency'))} tone="cash" />
              <KpiCard title={t('unallocated')} value={fmtMoney(detail.unallocated, t('currency'))} tone="warn" />
            </div>
            <DataTable
              columns={[t('orderNumber'), t('date'), { label: t('amount'), num: true }, t('status')]}
              rows={(detail.allocations || []).map((a: any) => [
                a.order_number,
                fmtDate(a.allocated_at, lang),
                fmtMoney(a.amount, t('currency')),
                <StatusBadge key={a.id} code={a.reversal_id ? 'REVERSED' : 'PAID'} label={a.reversal_id ? `${t('st_REVERSED')}: ${a.reversal_reason}` : t('active')} />,
              ])}
            />
          </div>
        ) : null}
      </Modal>
    </AppShell>
  );
}

export default function TeacherPaymentsPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <TeacherPaymentsContent />
    </Suspense>
  );
}

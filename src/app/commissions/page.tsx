'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, KpiCard, LoadingState, Modal, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

export default function CommissionsPage() {
  const { user, lang, t, toast } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [fTeacher, setFTeacher] = useState('');
  const [loading, setLoading] = useState(true);

  // Details Modal
  const [det, setDet] = useState<any>(null);

  // Confirmation Dialog state
  const [confirmTarget, setConfirmTarget] = useState<{
    teacherId: string;
    bookId: string;
    teacherName: string;
    bookTitle: string;
    totalEligible: string;
    ordersCount: number;
  } | null>(null);
  const [distBusy, setDistBusy] = useState(false);

  const isOwner = user?.role === 'OWNER';
  const isTeacher = user?.role === 'TEACHER';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams();
    if (fTeacher) qs.set('teacherId', fTeacher);
    Promise.all([
      api<any[]>(`teacher-commissions/aggregated${qs.toString() ? `?${qs}` : ''}`),
      api<any[]>('teachers?pageSize=200'),
    ])
      .then(([cRes, tRes]) => {
        setRows(cRes.data || []);
        setTeachers(tRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, fTeacher, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetails = async (teacherId: string, bookId: string) => {
    try {
      const res = await api(`teacher-commissions/book-details?teacherId=${teacherId}&bookId=${bookId}`);
      setDet(res.data);
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const executeDistribute = async () => {
    if (!confirmTarget) return;
    setDistBusy(true);
    try {
      await api('teacher-commissions/distribute-book', {
        body: { teacherId: confirmTarget.teacherId, bookId: confirmTarget.bookId },
        key: crypto.randomUUID(),
      });
      setConfirmTarget(null);
      setDet(null);
      toast(t('distributedOk'), 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setDistBusy(false);
    }
  };

  const hideTeacherCol = isTeacher || Boolean(fTeacher);

  return (
    <AppShell onRefresh={load}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-3">
            {!isTeacher ? (
              <select value={fTeacher} onChange={e => setFTeacher(e.target.value)} className={`${inputCls} !w-52`}>
                <option value="">{t('allTeachers')}</option>
                {teachers.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
              </select>
            ) : null}
            <span className="text-[13px] text-[var(--text-secondary)]">{t('commAggSubtitle')}</span>
          </div>
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[
              ...(hideTeacherCol ? [] : [t('navTeachers')]),
              t('teacherBookletLabel'),
              { label: t('totalOutstandingComm'), num: true },
              '',
            ]}
            rows={rows.map(row => [
              ...(hideTeacherCol ? [] : [row.teacher_name]),
              <strong key={`b-${row.teacher_id}-${row.book_id}`}>{row.book_title}</strong>,
              fmtMoney(row.total_outstanding, t('currency')),
              <div key={`a-${row.teacher_id}-${row.book_id}`} className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openDetails(row.teacher_id, row.book_id)}
                  className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}
                >
                  {t('details')}
                </button>
                {isOwner && Number(row.total_outstanding) > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmTarget({
                        teacherId: row.teacher_id,
                        bookId: row.book_id,
                        teacherName: row.teacher_name,
                        bookTitle: row.book_title,
                        totalEligible: row.total_outstanding,
                        ordersCount: row.orders_count,
                      })
                    }
                    className={`${btnSuccess} !py-1 !px-2.5 !text-[12px]`}
                  >
                    <i className="fa-solid fa-check-double" aria-hidden="true" />
                    <span>{t('distributeFullBtn')}</span>
                  </button>
                ) : null}
              </div>,
            ])}
            emptySubtitle={t('commAggSubtitle')}
          />
        )}
      </Card>

      {/* Book Commission Details Modal */}
      <Modal
        open={Boolean(det)}
        title={det ? `${det.bookTitle} — ${det.teacherName}` : ''}
        onClose={() => setDet(null)}
        wide
        footer={
          <>
            {isOwner && det && Number(det.totalEligible) > 0 ? (
              <button
                type="button"
                onClick={() =>
                  setConfirmTarget({
                    teacherId: det.teacherId,
                    bookId: det.bookId,
                    teacherName: det.teacherName,
                    bookTitle: det.bookTitle,
                    totalEligible: det.totalEligible,
                    ordersCount: det.ordersCount,
                  })
                }
                className={btnSuccess}
              >
                <i className="fa-solid fa-check-double" aria-hidden="true" />
                <span>{t('distributeFullBtn')}</span>
              </button>
            ) : null}
            <button type="button" onClick={() => setDet(null)} className={btnSecondary}>{t('close')}</button>
          </>
        }
      >
        {det ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <KpiCard title={t('navTeachers')} value={det.teacherName} tone="comm" />
              <KpiCard title={t('teacherBookletLabel')} value={det.bookTitle} tone="primary" />
              <KpiCard title={t('totalOutstandingComm')} value={fmtMoney(det.totalEligible, t('currency'))} note={`${t('ordersCount')}: ${det.ordersCount}`} tone="cash" />
            </div>
            <DataTable
              columns={[
                t('orderNumber'),
                t('studentName'),
                t('date'),
                { label: t('quantity'), num: true },
                { label: t('commPerCopy'), num: true },
                { label: t('orderTotalComm'), num: true },
                { label: t('alreadyDistributed'), num: true },
                { label: t('remainingEligible'), num: true },
              ]}
              rows={(det.orders || []).map((o: any) => [
                <strong key={`r-${o.commission_id}`}>{o.order_reference}</strong>,
                o.student_name || '—',
                fmtDate(o.order_date, lang),
                o.quantity,
                fmtMoney(o.commission_per_copy, t('currency')),
                fmtMoney(o.total_commission, t('currency')),
                fmtMoney(o.amount_distributed, t('currency')),
                <strong key={`e-${o.commission_id}`} className="text-[var(--primary-interactive)]">
                  {fmtMoney(o.remaining_eligible, t('currency'))}
                </strong>,
              ])}
            />
          </div>
        ) : null}
      </Modal>

      {/* Full Distribution Confirmation Dialog */}
      <Modal
        open={Boolean(confirmTarget)}
        title={t('distributeFullBtn')}
        onClose={() => !distBusy && setConfirmTarget(null)}
        footer={
          <>
            <button type="button" disabled={distBusy} onClick={() => setConfirmTarget(null)} className={btnSecondary}>
              {t('cancelAction')}
            </button>
            <button type="button" disabled={distBusy} onClick={executeDistribute} className={btnSuccess}>
              {distBusy ? <i className="fa-solid fa-circle-notch fa-spin" aria-hidden="true" /> : null}
              <span>{t('confirmAction')}</span>
            </button>
          </>
        }
      >
        {confirmTarget ? (
          <div className="flex flex-col gap-3.5">
            <div className="px-3.5 py-2.5 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] text-[13px]">
              {t('distributeConfirmMsg')}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <KpiCard title={t('navTeachers')} value={confirmTarget.teacherName} tone="comm" />
              <KpiCard title={t('teacherBookletLabel')} value={confirmTarget.bookTitle} tone="primary" />
              <KpiCard title={t('totalOutstandingComm')} value={fmtMoney(confirmTarget.totalEligible, t('currency'))} tone="cash" />
              <KpiCard title={t('ordersCount')} value={String(confirmTarget.ordersCount)} tone="warn" />
            </div>
          </div>
        ) : null}
      </Modal>
    </AppShell>
  );
}

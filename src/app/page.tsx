'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api, fmtDateTime, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, KpiCard, LoadingState, btnPrimary, btnSecondary } from '@/components/UI';

export default function DashboardPage() {
  const { user, lang, t, toast } = useApp();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    api('dashboard/summary')
      .then(res => setData(res.data))
      .catch((err: any) => toast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const isTeacher = user?.role === 'TEACHER';

  return (
    <AppShell onRefresh={load}>
      {loading || !data ? (
        <LoadingState />
      ) : isTeacher ? (
        <div className="flex flex-col gap-4">
          <div className="px-4 py-2.5 rounded-[10px] border border-[var(--border)] bg-[var(--primary-soft)] text-[var(--primary)] text-[13px]">
            <i className="fa-solid fa-circle-info me-2" aria-hidden="true" />
            {t('teacherDashNotice')}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <KpiCard title={t('myDebt')} value={fmtMoney(data.teacher_order_debt_total, t('currency'))} note={t('kpiTeacherDebtNote')} icon="fa-solid fa-file-invoice-dollar" tone="debt" />
            <KpiCard title={t('myUnallocated')} value={fmtMoney(data.teacher_unallocated_payments_total, t('currency'))} note={t('kpiUnallocatedNote')} icon="fa-solid fa-hourglass-half" tone="warn" />
            <KpiCard title={t('myCashBalance')} value={fmtMoney(data.teacher_cash_account_balance_total, t('currency'))} note={t('kpiCashBalanceNote')} icon="fa-solid fa-wallet" tone="cash" />
            <KpiCard title={t('myConfirmedComm')} value={fmtMoney(data.confirmed_teacher_commissions_total, t('currency'))} note={t('kpiConfirmedCommNote')} icon="fa-solid fa-percent" tone="comm" />
            <KpiCard title={t('myPendingComm')} value={fmtMoney(data.pending_teacher_commissions_total, t('currency'))} note={t('kpiPendingCommNote')} icon="fa-regular fa-clock" tone="warn" />
            <KpiCard title={t('myCreditedComm')} value={fmtMoney(data.credited_teacher_commissions_total, t('currency'))} icon="fa-solid fa-circle-check" tone="cash" />
          </div>

          <Card>
            <div className="flex flex-wrap gap-2.5">
              <Link href="/teacher-orders" className={btnPrimary}>
                <i className="fa-solid fa-plus" aria-hidden="true" />
                <span>{t('btnNewTeacherOrder')}</span>
              </Link>
              <Link href="/books" className={btnSecondary}>{t('navBooks')}</Link>
              <Link href="/commissions" className={btnSecondary}>{t('navCommissions')}</Link>
            </div>
          </Card>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="px-4 py-2.5 rounded-[10px] border border-[var(--border)] bg-[var(--primary-soft)] text-[var(--primary)] text-[13px]">
            <i className="fa-solid fa-circle-info me-2" aria-hidden="true" />
            {t('dashNotice')}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <KpiCard title={t('kpiTeacherDebt')} value={fmtMoney(data.teacher_order_debt_total, t('currency'))} note={t('kpiTeacherDebtNote')} icon="fa-solid fa-file-invoice-dollar" tone="debt" />
            <KpiCard title={t('kpiUnallocated')} value={fmtMoney(data.teacher_unallocated_payments_total, t('currency'))} note={t('kpiUnallocatedNote')} icon="fa-solid fa-hourglass-half" tone="warn" />
            <KpiCard title={t('kpiCashBalance')} value={fmtMoney(data.teacher_cash_account_balance_total, t('currency'))} note={t('kpiCashBalanceNote')} icon="fa-solid fa-wallet" tone="cash" />
            <KpiCard title={t('kpiConfirmedComm')} value={fmtMoney(data.confirmed_teacher_commissions_total, t('currency'))} note={t('kpiConfirmedCommNote')} icon="fa-solid fa-percent" tone="comm" />
            <KpiCard title={t('kpiPendingComm')} value={fmtMoney(data.pending_teacher_commissions_total, t('currency'))} note={t('kpiPendingCommNote')} icon="fa-regular fa-clock" tone="warn" />
            <KpiCard title={t('kpiStudentOut')} value={fmtMoney(data.student_orders_outstanding_total, t('currency'))} note={`${t('kpiStudentSalesPrefix')}: ${fmtMoney(data.student_orders_sales_total, t('currency'))}`} icon="fa-solid fa-receipt" tone="primary" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="lg:col-span-2">
              <div className="mb-3">
                <h3 className="text-[16px] font-semibold text-[var(--text-main)] m-0">{t('kpiRecentOps')}</h3>
                <p className="text-[12.5px] text-[var(--text-secondary)] m-0">{t('kpiRecentOpsSub')}</p>
              </div>
              <DataTable
                columns={[t('status'), t('navTeachers'), t('username'), t('date')]}
                rows={(data.recentActivity || []).map((l: any) => [
                  l.title || l.event_type,
                  l.teacher_name || '—',
                  l.created_by || '—',
                  fmtDateTime(l.created_at, lang),
                ])}
              />
            </Card>

            <Card>
              <div className="mb-3">
                <h3 className="text-[16px] font-semibold text-[var(--text-main)] m-0">{t('kpiQuickActions')}</h3>
                <p className="text-[12.5px] text-[var(--text-secondary)] m-0">{t('kpiQuickActionsSub')}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                <Link href="/teacher-orders?new=1" className={btnPrimary}>
                  <i className="fa-solid fa-plus" aria-hidden="true" />
                  <span>{t('btnNewTeacherOrder')}</span>
                </Link>
                <Link href="/student-orders?new=1" className={btnSecondary}>
                  <i className="fa-solid fa-receipt" aria-hidden="true" />
                  <span>{t('btnNewStudentOrder')}</span>
                </Link>
                <Link href="/teacher-payments?new=1" className={btnSecondary}>
                  <i className="fa-solid fa-money-check-dollar" aria-hidden="true" />
                  <span>{t('btnRecordPayment')}</span>
                </Link>
                <Link href="/commissions" className={btnSecondary}>
                  <i className="fa-solid fa-percent" aria-hidden="true" />
                  <span>{t('btnReviewCommissions')}</span>
                </Link>
              </div>

              <div className="grid grid-cols-2 gap-2.5 mt-4">
                <div className="p-3 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)]">
                  <div className="text-[11.5px] text-[var(--text-secondary)]">{t('activeTeachers')}</div>
                  <div className="text-[18px] font-semibold text-[var(--text-main)] num mt-0.5">{data.active_teachers_count}</div>
                </div>
                <div className="p-3 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)]">
                  <div className="text-[11.5px] text-[var(--text-secondary)]">{t('activeBooks')}</div>
                  <div className="text-[18px] font-semibold text-[var(--text-main)] num mt-0.5">{data.active_books_count}</div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}
    </AppShell>
  );
}

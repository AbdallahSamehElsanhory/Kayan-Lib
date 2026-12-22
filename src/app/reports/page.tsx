'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api, downloadCsv } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, LoadingState, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

const REPORT_DEFS = [
  ['teachers-financial-summary', 'rep_teachers_summary'],
  ['teacher-order-debt', 'rep_teacher_debt'],
  ['student-sales', 'rep_student_sales'],
  ['student-collections', 'rep_student_collections'],
  ['teacher-account-ledger', 'rep_cash_ledger'],
  ['teacher-commissions', 'rep_commissions'],
] as const;

export default function ReportsPage() {
  const { user, lang, t, toast } = useApp();
  const [reportName, setReportName] = useState<string>('teachers-financial-summary');
  const [teacherId, setTeacherId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [teachers, setTeachers] = useState<any[]>([]);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const buildQs = useCallback(() => {
    const qs = new URLSearchParams();
    if (teacherId) qs.set('teacherId', teacherId);
    if (fromDate) qs.set('fromDate', fromDate);
    if (toDate) qs.set('toDate', toDate);
    return qs.toString();
  }, [teacherId, fromDate, toDate]);

  const run = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = buildQs();
    Promise.all([
      api(`reports/${reportName}${qs ? `?${qs}` : ''}`),
      api<any[]>('teachers?pageSize=200'),
    ])
      .then(([rRes, tRes]) => {
        setReport(rRes.data);
        setTeachers(tRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, reportName, buildQs, toast]);

  useEffect(() => {
    run();
  }, [run]);

  return (
    <AppShell onRefresh={run}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4 no-print">
          <div className="flex flex-wrap items-center gap-2">
            <select value={reportName} onChange={e => setReportName(e.target.value)} className={`${inputCls} !w-56`}>
              {REPORT_DEFS.map(([k, lblKey]) => (
                <option key={k} value={k}>{t(lblKey)}</option>
              ))}
            </select>
            <select value={teacherId} onChange={e => setTeacherId(e.target.value)} className={`${inputCls} !w-44`}>
              <option value="">{t('allTeachers')}</option>
              {teachers.map(tr => <option key={tr.id} value={tr.id}>{tr.name}</option>)}
            </select>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className={`${inputCls} !w-36`} />
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className={`${inputCls} !w-36`} />
            <button type="button" onClick={run} className={btnPrimary}>{t('runReport')}</button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => window.print()} className={btnSecondary}>
              <i className="fa-solid fa-print" aria-hidden="true" />
              <span>{t('print')}</span>
            </button>
            <button
              type="button"
              onClick={() => downloadCsv(`reports/${reportName}/export?${buildQs()}`, `${reportName}.csv`).catch(e => toast(e.message, 'error'))}
              className={btnSuccess}
            >
              <i className="fa-solid fa-file-csv" aria-hidden="true" />
              <span>{t('exportCsv')}</span>
            </button>
          </div>
        </div>

        {loading || !report ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={(report.columns || []).map(([k, arLabel]: [string, string]) => (lang === 'en' ? k : arLabel))}
            rows={(report.rows || []).map((r: any) =>
              (report.columns || []).map(([k]: [string]) => (r[k] === null || r[k] === undefined || r[k] === '' ? '—' : String(r[k])))
            )}
          />
        )}
      </Card>
    </AppShell>
  );
}

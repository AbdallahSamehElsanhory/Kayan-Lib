'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, LoadingState } from '@/components/UI';

export default function AuditLogsPage() {
  const { user, lang, t, toast } = useApp();
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    api<any[]>('audit-logs?pageSize=100')
      .then(res => setLogs(res.data || []))
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, toast]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <AppShell onRefresh={load}>
      <Card>
        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[t('date'), t('status'), t('navTeachers'), t('username'), 'Entity', t('notes')]}
            rows={logs.map(l => [
              fmtDateTime(l.created_at, lang),
              l.title || l.event_type,
              l.teacher_name || '—',
              l.created_by || '—',
              l.entity_type,
              <span key={l.id} className="ltr text-[11.5px] text-[var(--text-secondary)]">
                {JSON.stringify(l.details || {})}
              </span>,
            ])}
          />
        )}
      </Card>
    </AppShell>
  );
}

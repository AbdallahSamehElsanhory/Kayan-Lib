'use client';

import React from 'react';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { Card } from '@/components/UI';

export default function FreePrintingPage() {
  const { t } = useApp();
  return (
    <AppShell>
      <Card>
        <div className="min-h-[420px] flex flex-col items-center justify-center text-center px-6">
          <div className="w-16 h-16 rounded-[16px] bg-[var(--primary-soft)] text-[var(--primary)] flex items-center justify-center mb-4">
            <i className="fa-solid fa-print text-2xl" aria-hidden="true" />
          </div>
          <h1 className="text-[22px] font-bold text-[var(--text-main)] m-0">{t('navFreePrinting')}</h1>
          <p className="text-[14px] text-[var(--text-secondary)] mt-2 mb-0">{t('underDevelopment')}</p>
        </div>
      </Card>
    </AppShell>
  );
}

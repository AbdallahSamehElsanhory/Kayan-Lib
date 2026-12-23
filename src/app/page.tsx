'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { btnPrimary, btnSecondary, inputCls } from '@/components/UI';

export default function HomePage() {
  const { t, toast } = useApp();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<any>(null);
  const [open, setOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    const value = query.trim();
    if (!value) {
      setHits(null);
      setOpen(false);
      return;
    }
    const timer = setTimeout(() => {
      api(`search?q=${encodeURIComponent(value)}`)
        .then(res => {
          setHits(res.data);
          setOpen(true);
        })
        .catch((err: any) => toast(err.message, 'error'));
    }, 220);
    return () => clearTimeout(timer);
  }, [query, toast]);

  return (
    <AppShell>
      <div className="min-h-[calc(100vh-112px)] flex flex-col items-center gap-6 py-4">
        <div ref={searchRef} className="relative w-full max-w-3xl">
          <div className="relative">
            <i className="fa-solid fa-magnifying-glass absolute inset-inline-start-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t('globalSearchPlaceholder') || 'ابحث عن طلب أو كتاب خارجي أو مذكرة أو مدرس'}
              className={`${inputCls} !h-12 !ps-11 !text-[15px]`}
              aria-label={t('globalSearchPlaceholder') || 'بحث عام'}
            />
          </div>
          {open && hits ? (
            <div className="absolute z-20 inset-x-0 mt-2 rounded-[12px] border border-[var(--border)] bg-white shadow-[var(--shadow-md)] p-2 max-h-[360px] overflow-y-auto">
              {hits.teachers?.length ? <SearchGroup title={t('navTeachers')} items={hits.teachers.map((v: any) => ({ label: v.name, href: `/teachers?id=${v.id}`, meta: v.phone_number || '' }))} /> : null}
              {hits.books?.length ? <SearchGroup title={t('navExternalBooks')} items={hits.books.map((v: any) => ({ label: v.title, href: `/books`, meta: v.owner_teacher_name || '' }))} /> : null}
              {hits.teacherOrders?.length ? <SearchGroup title={t('navTeacherOrders')} items={hits.teacherOrders.map((v: any) => ({ label: v.order_number, href: `/teacher-orders?id=${v.order_id}`, meta: v.outstanding ? `${v.outstanding} ${t('currency')}` : '' }))} /> : null}
              {hits.studentOrders?.length ? <SearchGroup title={t('navStudentOrders')} items={hits.studentOrders.map((v: any) => ({ label: v.order_number || v.student_name, href: `/student-orders?id=${v.id}`, meta: v.student_name || '' }))} /> : null}
              {!hits.teachers?.length && !hits.books?.length && !hits.teacherOrders?.length && !hits.studentOrders?.length ? (
                <div className="p-4 text-[13px] text-[var(--text-muted)] text-center">{t('noData')}</div>
              ) : null}
            </div>
          ) : null}
        </div>

        <section className="home-hero w-full flex-1 min-h-[360px] sm:min-h-[420px] flex items-center justify-center" aria-label={t('appName')}>
          <div className="home-hero__logo relative z-10 w-64 h-64 sm:w-80 sm:h-80 lg:w-[360px] lg:h-[360px]">
            <picture>
              <source srcSet="/assets/brand/kayan-logo-nobg.svg" type="image/svg+xml" />
              <img
                src="/assets/brand/kayan-logo-nobg.png"
                alt={t('appName')}
                className="w-full h-full object-contain"
                onError={e => { e.currentTarget.style.display = 'none'; }}
              />
            </picture>
          </div>
        </section>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-5xl">
          <Link href="/student-orders?new=1" className={`${btnPrimary} !h-14 !justify-center !text-[15px]`}>
            <i className="fa-solid fa-receipt" aria-hidden="true" />
            <span>{t('studentOrderAction') || 'طلب الطالب'}</span>
          </Link>
          <Link href="/teacher-orders?new=1" className={`${btnPrimary} !h-14 !justify-center !text-[15px]`}>
            <i className="fa-solid fa-chalkboard-user" aria-hidden="true" />
            <span>{t('teacherOrderAction') || 'طلب المدرس'}</span>
          </Link>
          <Link href="/free-printing" className={`${btnSecondary} !h-14 !justify-center !text-[15px]`}>
            <i className="fa-solid fa-print" aria-hidden="true" />
            <span>{t('freePrintingAction') || 'طباعة حرة'}</span>
          </Link>
        </div>
      </div>
    </AppShell>
  );
}

function SearchGroup({ title, items }: { title: string; items: Array<{ label: string; href: string; meta?: string }> }) {
  return (
    <div className="mb-1">
      <div className="px-3 py-1.5 text-[11.5px] font-semibold text-[var(--text-muted)]">{title}</div>
      {items.slice(0, 6).map((item, index) => (
        <Link
          key={`${item.href}-${index}`}
          href={item.href}
          className="flex items-center justify-between gap-3 px-3 py-2 rounded-[8px] text-[13px] text-[var(--text-main)] hover:bg-[var(--bg-section)] no-underline"
        >
          <span className="font-medium truncate">{item.label}</span>
          {item.meta ? <span className="text-[11.5px] text-[var(--text-muted)] shrink-0">{item.meta}</span> : null}
        </Link>
      ))}
    </div>
  );
}

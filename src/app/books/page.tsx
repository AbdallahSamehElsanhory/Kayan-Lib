'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { api, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, LoadingState, Modal, StatusBadge, btnDanger, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

export default function BooksPage() {
  const { user, t, toast } = useApp();
  const [books, setBooks] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Modal
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [title, setTitle] = useState('');
  const [ownerTeacherId, setOwnerTeacherId] = useState('');
  const [libraryPrice, setLibraryPrice] = useState('0.00');
  const [sellingPrice, setSellingPrice] = useState('0.00');
  const [commission, setCommission] = useState('0.00');
  const [description, setDescription] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [idemKey, setIdemKey] = useState('');

  const isOwner = user?.role === 'OWNER';
  const isTeacher = user?.role === 'TEACHER';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '200' });
    if (search.trim()) qs.set('search', search.trim());
    Promise.all([api<any[]>(`books?${qs}`), api<any[]>('teachers?pageSize=200')])
      .then(([bRes, tRes]) => {
        setBooks(bRes.data || []);
        setTeachers(tRes.data || []);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, search, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const activeTeachers = teachers.filter(tr => tr.is_active);

  const openModal = (b: any = null) => {
    if (!b && !activeTeachers.length) {
      toast(t('needTeacherFirst'), 'error');
      return;
    }
    setEditing(b);
    setTitle(b?.title || '');
    setOwnerTeacherId(b?.owner_teacher_id ? String(b.owner_teacher_id) : '');
    const lib = b?.library_price ?? '0.00';
    const sell = b?.selling_price ?? '0.00';
    const comm = b?.teacher_commission ?? Math.max(0, Number(sell) - Number(lib)).toFixed(2);
    setLibraryPrice(String(lib));
    setSellingPrice(String(sell));
    setCommission(String(comm));
    setDescription(b?.description || '');
    setErr('');
    setIdemKey(crypto.randomUUID());
    setOpen(true);
  };

  const onLibChange = (v: string) => {
    setLibraryPrice(v);
    setIdemKey(crypto.randomUUID());
    const lib = Number(v);
    const sell = Number(sellingPrice);
    if (Number.isFinite(lib) && Number.isFinite(sell)) {
      setCommission(Math.max(0, sell - lib).toFixed(2));
    }
  };

  const onSellChange = (v: string) => {
    setSellingPrice(v);
    setIdemKey(crypto.randomUUID());
    const lib = Number(libraryPrice);
    const sell = Number(v);
    if (Number.isFinite(lib) && Number.isFinite(sell)) {
      setCommission(Math.max(0, sell - lib).toFixed(2));
    }
  };

  const onCommChange = (v: string) => {
    setCommission(v);
    setIdemKey(crypto.randomUUID());
    const lib = Number(libraryPrice);
    const c = Number(v);
    if (Number.isFinite(lib) && Number.isFinite(c) && c >= 0) {
      setSellingPrice((lib + c).toFixed(2));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const showPricing = !editing || isOwner;
      const body: Record<string, any> = { title, description };
      if (!editing) body.ownerTeacherId = ownerTeacherId;
      if (showPricing) {
        body.libraryPrice = libraryPrice;
        body.sellingPrice = sellingPrice;
        body.teacherCommission = commission;
      }
      if (editing) await api(`books/${editing.id}`, { method: 'PATCH', body });
      else await api('books', { body, key: idemKey });
      setOpen(false);
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (b: any) => {
    try {
      await api(`books/${b.id}/${b.is_active ? 'deactivate' : 'reactivate'}`, { method: 'POST' });
      toast(t('updatedOk'), 'success');
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const showPricing = !editing || isOwner;

  return (
    <AppShell onRefresh={load}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t('searchBookPh')}
            className={`${inputCls} !w-64`}
          />
          {!isTeacher ? (
            <button type="button" onClick={() => openModal()} className={btnPrimary}>
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{t('btnAddBook')}</span>
            </button>
          ) : null}
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[
              t('bookTitle'),
              t('ownerTeacher'),
              { label: t('libraryPrice'), num: true },
              { label: t('sellingPrice'), num: true },
              ...(isOwner ? [{ label: t('teacherCommission'), num: true }] : []),
              t('status'),
              '',
            ]}
            rows={books.map(b => [
              <strong key={`t-${b.id}`}>{b.title}</strong>,
              b.owner_teacher_name || '—',
              b.library_price !== null ? fmtMoney(b.library_price, t('currency')) : '—',
              b.selling_price !== null ? fmtMoney(b.selling_price, t('currency')) : '—',
              ...(isOwner ? [b.teacher_commission != null ? fmtMoney(b.teacher_commission, t('currency')) : '—'] : []),
              <StatusBadge key={`s-${b.id}`} code={b.is_active ? 'PAID' : 'CANCELLED'} label={b.is_active ? t('active') : t('inactive')} />,
              isTeacher ? '' : (
                <div key={`a-${b.id}`} className="flex items-center gap-1.5">
                  <button type="button" onClick={() => openModal(b)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                    {t('edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleActive(b)}
                    className={`${b.is_active ? btnDanger : btnSuccess} !py-1 !px-2.5 !text-[12px]`}
                  >
                    {b.is_active ? t('deactivate') : t('activate')}
                  </button>
                </div>
              ),
            ])}
          />
        )}
      </Card>

      <Modal open={open} title={editing ? `${t('editBook')}: ${editing.title}` : t('addBook')} onClose={() => setOpen(false)} wide>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          {showPricing ? (
            <div className="px-3.5 py-2 rounded-[8px] bg-[var(--status-warning-bg)] text-[var(--status-warning)] text-[12.5px]">
              {t('pricingNotice')}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('bookTitle')}</label>
              <input type="text" required value={title} onChange={e => { setTitle(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>

            {!editing ? (
              <div className="flex flex-col gap-1">
                <label className="text-[13px] font-medium">{t('ownerTeacher')}</label>
                <select required value={ownerTeacherId} onChange={e => { setOwnerTeacherId(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls}>
                  <option value="">{t('chooseTeacher')}</option>
                  {activeTeachers.map(tr => (
                    <option key={tr.id} value={tr.id}>{tr.name}</option>
                  ))}
                </select>
              </div>
            ) : null}

            {showPricing ? (
              <>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('libraryPrice')}</label>
                  <input type="text" required value={libraryPrice} onChange={e => onLibChange(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-medium">{t('sellingPrice')}</label>
                  <input type="text" required value={sellingPrice} onChange={e => onSellChange(e.target.value)} className={inputCls} />
                </div>
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <label className="text-[13px] font-medium">{t('teacherCommission')}</label>
                  <input type="text" required value={commission} onChange={e => onCommChange(e.target.value)} className={inputCls} />
                  <span className="text-[12px] text-[var(--text-muted)]">{t('commissionHint')}</span>
                </div>
              </>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <textarea rows={2} value={description} onChange={e => { setDescription(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
          </div>

          {err ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{err}</div> : null}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={busy} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

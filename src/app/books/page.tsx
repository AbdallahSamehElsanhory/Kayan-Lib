'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, LoadingState, Modal, btnPrimary, btnSecondary, inputCls } from '@/components/UI';

type ExternalBook = {
  id: string | number;
  title: string;
  description?: string | null;
  educational_stage?: string | null;
  grade_year?: string | null;
  subject_name?: string | null;
  booklet_kind: string;
  external_portrait_price?: string | number | null;
  external_landscape_price?: string | number | null;
  is_active: boolean;
};

const stages = ['PRIMARY', 'PREPARATORY', 'SECONDARY'];
const grades = ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH'];
const emptyForm = {
  title: '', description: '', educationalStage: '', gradeYear: '', subjectName: '',
  portraitPrice: '', landscapePrice: '',
};

export default function BooksPage() {
  const { user, t, toast } = useApp();
  const [books, setBooks] = useState<ExternalBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ExternalBook | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [search, setSearch] = useState('');
  const createRequestRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const result = await api<ExternalBook[]>('books?pageSize=200');
      setBooks((result.data || []).filter(book => book.booklet_kind === 'EXTERNAL'));
    } catch (error: any) {
      toast(error.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => { load(); }, [load]);

  const startCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm });
    setOpen(true);
  };

  const startEdit = (book: ExternalBook) => {
    setEditing(book);
    setForm({
      title: book.title || '',
      description: book.description || '',
      educationalStage: book.educational_stage || '',
      gradeYear: book.grade_year || '',
      subjectName: book.subject_name || '',
      portraitPrice: book.external_portrait_price == null ? '' : String(book.external_portrait_price),
      landscapePrice: book.external_landscape_price == null ? '' : String(book.external_landscape_price),
    });
    setOpen(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const body = {
        ...form,
        educationalStage: form.educationalStage || null,
        gradeYear: form.gradeYear || null,
        subjectName: form.subjectName || null,
        portraitPrice: form.portraitPrice || null,
        landscapePrice: form.landscapePrice || null,
        bookletKind: 'EXTERNAL',
      };
      let key: string | undefined;
      if (!editing) {
        const fingerprint = JSON.stringify(body);
        if (createRequestRef.current?.fingerprint !== fingerprint) {
          createRequestRef.current = { fingerprint, key: crypto.randomUUID() };
        }
        key = createRequestRef.current.key;
      }
      await api(editing ? `books/${editing.id}` : 'books', {
        method: editing ? 'PATCH' : 'POST',
        body,
        ...(key ? { key } : {}),
      });
      if (!editing) createRequestRef.current = null;
      setOpen(false);
      toast(t('savedOk'), 'success');
      await load();
    } catch (error: any) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (book: ExternalBook) => {
    try {
      await api(`books/${book.id}/${book.is_active ? 'deactivate' : 'reactivate'}`, { body: {} });
      toast(t('updatedOk'), 'success');
      await load();
    } catch (error: any) {
      toast(error.message, 'error');
    }
  };

  const visibleBooks = books.filter(book => `${book.title} ${book.subject_name || ''}`.toLowerCase().includes(search.trim().toLowerCase()));
  const stageGradeLabel = (book: ExternalBook) => [book.educational_stage && t(`stage_${book.educational_stage}`), book.grade_year && t(`grade_${book.grade_year}`)].filter(Boolean).join(' / ') || '—';

  return (
    <AppShell onRefresh={load}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-[20px] font-bold text-[var(--text-main)] m-0">{t('navExternalBooks') || 'الكتب الخارجية'}</h1>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1 mb-0">{t('externalPriceHelp')}</p>
          </div>
          <button type="button" onClick={startCreate} className={btnPrimary}>
            <i className="fa-solid fa-plus" aria-hidden="true" />
            <span>{t('addExternalBook')}</span>
          </button>
        </div>
        <div className="mb-4">
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('searchPlaceholder')} className={`${inputCls} !max-w-sm`} />
        </div>
        {loading ? <LoadingState /> : (
          <DataTable
            columns={[
              t('bookTitle'), t('educationStage'), t('subjectName'),
              { label: t('externalPortraitPrice'), num: true },
              { label: t('externalLandscapePrice'), num: true },
              t('status'), '',
            ]}
            rows={visibleBooks.map(book => [
              <div key={`title-${book.id}`}>
                <strong>{book.title}</strong>
                <div className="text-[12px] text-[var(--text-secondary)]">{stageGradeLabel(book)}</div>
              </div>,
              stageGradeLabel(book),
              book.subject_name || '—',
              book.external_portrait_price == null ? t('priceNotConfigured') : fmtMoney(book.external_portrait_price, t('currency')),
              book.external_landscape_price == null ? t('priceNotConfigured') : fmtMoney(book.external_landscape_price, t('currency')),
              book.is_active ? t('active') : t('inactive'),
              <div key={`actions-${book.id}`} className="flex gap-2">
                <button type="button" onClick={() => startEdit(book)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>{t('edit')}</button>
                <button type="button" onClick={() => toggleActive(book)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                  {book.is_active ? t('deactivate') : t('reactivate')}
                </button>
              </div>,
            ])}
          />
        )}
      </Card>

      <Modal open={open} title={editing ? t('editExternalBook') : t('addExternalBook')} onClose={() => setOpen(false)} wide>
        <form onSubmit={save} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('bookTitle')} *</label>
              <input required value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('subjectName')}</label>
              <input value={form.subjectName} onChange={event => setForm({ ...form, subjectName: event.target.value })} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('educationStage')}</label>
              <select value={form.educationalStage} onChange={event => setForm({ ...form, educationalStage: event.target.value })} className={inputCls}>
                <option value="">—</option>
                {stages.map(stage => <option key={stage} value={stage}>{t(`stage_${stage}`)}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('gradeYear')}</label>
              <select value={form.gradeYear} onChange={event => setForm({ ...form, gradeYear: event.target.value })} className={inputCls}>
                <option value="">—</option>
                {grades.filter(grade => form.educationalStage === 'PRIMARY' || !['FOURTH','FIFTH','SIXTH'].includes(grade)).map(grade => <option key={grade} value={grade}>{t(`grade_${grade}`)}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('externalPortraitPrice')}</label>
              <input type="number" min="0" step="0.01" value={form.portraitPrice} onChange={event => setForm({ ...form, portraitPrice: event.target.value })} className={inputCls} placeholder={t('priceNotConfigured')} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('externalLandscapePrice')}</label>
              <input type="number" min="0" step="0.01" value={form.landscapePrice} onChange={event => setForm({ ...form, landscapePrice: event.target.value })} className={inputCls} placeholder={t('priceNotConfigured')} />
            </div>
            <div className="md:col-span-2 flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('notes')}</label>
              <textarea rows={2} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} className={inputCls} />
            </div>
          </div>
          <p className="text-[12px] text-[var(--text-secondary)] m-0">{t('externalPriceHelp')}</p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={busy} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

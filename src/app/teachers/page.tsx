'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, downloadCsv, downloadPdf, fmtDate, fmtDateTime, fmtMoney } from '@/lib/api';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { TelegramPreviewModal } from '@/components/TelegramModal';
import { Card, KpiCard, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

function TeachersContent() {
  const { user, lang, t, toast } = useApp();
  const params = useSearchParams();
  const [teachers, setTeachers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(params.get('id'));
  const [detail, setDetail] = useState<any>(null);
  const [tab, setTab] = useState<'books' | 'account' | 'orders' | 'commissions' | 'reports'>('books');
  const [selectedOrder, setSelectedOrder] = useState<any>(null);
  const [orderDetailsOpen, setOrderDetailsOpen] = useState(false);
  const [orderDetailsLoading, setOrderDetailsLoading] = useState(false);
  const [commissionSummary, setCommissionSummary] = useState<any[]>([]);
  const [commissionDetails, setCommissionDetails] = useState<any[]>([]);
  const [bookFormOpen, setBookFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<any>(null);
  const [bookForm, setBookForm] = useState({ title: '', educationalStage: 'PRIMARY', gradeYear: 'FIRST', libraryPrice: '', sellingPrice: '', notes: '' });
  const [bookFormError, setBookFormError] = useState('');
  const [bookFormBusy, setBookFormBusy] = useState(false);
  const [accountRows, setAccountRows] = useState<any[]>([]);
  const [accountFrom, setAccountFrom] = useState('');
  const [accountTo, setAccountTo] = useState('');
  const [cashEntryOpen, setCashEntryOpen] = useState(false);
  const [cashEntryType, setCashEntryType] = useState<'deposits' | 'withdrawals'>('deposits');
  const [cashEntryAmount, setCashEntryAmount] = useState('');
  const [cashEntryNotes, setCashEntryNotes] = useState('');
  const [cashEntryBusy, setCashEntryBusy] = useState(false);
  const [cashEntryError, setCashEntryError] = useState('');

  // Teacher Form Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [fName, setFName] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fWa, setFWa] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [formErr, setFormErr] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  const [idemKey, setIdemKey] = useState('');

  // Settle Debt Modal
  const [settleOpen, setSettleOpen] = useState(false);
  const [openOrders, setOpenOrders] = useState<any[]>([]);
  const [settleAmt, setSettleAmt] = useState('');
  const [settleAllocs, setSettleAllocs] = useState<Record<string, string>>({});
  const [settleNotes, setSettleNotes] = useState('');
  const [settleErr, setSettleErr] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);
  const [settleKey, setSettleKey] = useState('');

  // Telegram Modal
  const [tgOpen, setTgOpen] = useState(false);

  const isOwner = user?.role === 'OWNER';
  const transactionLabel = (eventType: string) => {
    const labels: Record<string, { ar: string; en: string }> = {
      TEACHER_ORDER: { ar: 'طلب مدرس', en: 'Teacher order' },
      TEACHER_ORDER_CANCELLED: { ar: 'إلغاء مديونية طلب', en: 'Order debt cancelled' },
      TEACHER_PAYMENT: { ar: 'سداد طلب مدرس', en: 'Teacher order payment' },
      TEACHER_PAYMENT_ALLOCATION: { ar: 'تخصيص دفعة لطلب', en: 'Payment allocated to order' },
      TEACHER_PAYMENT_REVERSAL: { ar: 'عكس تخصيص سداد', en: 'Payment allocation reversal' },
      DEBT_SETTLEMENT: { ar: 'تسوية مديونية', en: 'Debt settlement' },
      DEPOSIT: { ar: 'إيداع', en: 'Deposit' },
      WITHDRAWAL: { ar: 'سحب', en: 'Withdrawal' },
      COMMISSION_CREDIT: { ar: 'إضافة عمولة', en: 'Commission credit' },
      COMMISSION_REVERSAL: { ar: 'عكس عمولة', en: 'Commission reversal' },
    };
    return labels[eventType]?.[lang] || eventType;
  };

  const loadList = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '200' });
    if (search.trim()) qs.set('search', search.trim());
    if (statusFilter) qs.set('status', statusFilter);
    api<any[]>(`teachers?${qs}`)
      .then(res => setTeachers(res.data || []))
      .catch((err: any) => toast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, search, statusFilter, toast]);

  const loadDetail = useCallback((tid: string) => {
    setLoading(true);
    api(`teachers/${tid}`)
      .then(res => setDetail(res.data))
      .catch((err: any) => toast(err.message, 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  const openTeacherOrderDetails = async (orderId: string | number) => {
    setSelectedOrder(null);
    setOrderDetailsOpen(true);
    setOrderDetailsLoading(true);
    try {
      const result = await api<any>(`teacher-orders/${orderId}`);
      setSelectedOrder(result.data);
    } catch (err: any) {
      setOrderDetailsOpen(false);
      toast(err.message, 'error');
    } finally {
      setOrderDetailsLoading(false);
    }
  };

  const loadAccountTransactions = useCallback(async () => {
    if (!detail?.id) return;
    const qs = new URLSearchParams();
    if (accountFrom) qs.set('fromDate', accountFrom);
    if (accountTo) qs.set('toDate', accountTo);
    try {
      const res = await api<any[]>(`teachers/${detail.id}/account/transactions?${qs}`);
      setAccountRows(res.data || []);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }, [detail?.id, accountFrom, accountTo, toast]);

  useEffect(() => {
    if (tab === 'account' && detail?.id) loadAccountTransactions();
  }, [tab, detail?.id, loadAccountTransactions]);

  useEffect(() => {
    if (tab !== 'commissions' || !detail?.id) return;
    api<any>(`teachers/${detail.id}/commission-summary`)
      .then(result => {
        setCommissionSummary(result.data?.summary || []);
        setCommissionDetails(result.data?.commissions || []);
      })
      .catch((err: any) => toast(err.message, 'error'));
  }, [tab, detail?.id, toast]);

  useEffect(() => {
    if (!user) return;
    if (selectedId) loadDetail(selectedId);
    else loadList();
  }, [user, selectedId, loadDetail, loadList]);

  const openTeacherForm = (tr: any = null) => {
    setEditing(tr);
    setFName(tr?.name || '');
    setFPhone(tr?.phone_number || '');
    setFWa(tr?.whatsapp_number || '');
    setFEmail(tr?.email || '');
    setFNotes(tr?.notes || '');
    setFormErr('');
    setIdemKey(crypto.randomUUID());
    setFormOpen(true);
  };

  const submitTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    setFormBusy(true);
    try {
      const body = { name: fName, phone: fPhone, whatsapp: fWa, email: fEmail, notes: fNotes };
      if (editing) {
        await api(`teachers/${editing.id}`, { method: 'PATCH', body });
      } else {
        await api('teachers', { body, key: idemKey });
      }
      setFormOpen(false);
      toast(t('savedOk'), 'success');
      if (selectedId) loadDetail(selectedId);
      else loadList();
    } catch (err: any) {
      setFormErr(err.message);
    } finally {
      setFormBusy(false);
    }
  };

  const openSettleDebt = async () => {
    if (!detail) return;
    try {
      const res = await api<any[]>(`teacher-orders?teacherId=${detail.id}&pageSize=200`);
      const opens = (res.data || []).filter(o => o.status !== 'CANCELLED' && Number(o.outstanding) > 0);
      if (!opens.length || Number(detail.cash_balance) <= 0) {
        toast(t('noDebtOrBalance'), 'info');
        return;
      }
      setOpenOrders(opens);
      setSettleAmt(Math.min(Number(detail.order_debt), Number(detail.cash_balance)).toFixed(2));
      setSettleAllocs({});
      setSettleNotes('');
      setSettleErr('');
      setSettleKey(crypto.randomUUID());
      setSettleOpen(true);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const updateAlloc = (orderId: string, val: string) => {
    const next = { ...settleAllocs, [orderId]: val };
    setSettleAllocs(next);
    setSettleKey(crypto.randomUUID());
    const sum = Object.values(next).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0);
    if (sum > 0) setSettleAmt(sum.toFixed(2));
  };

  const submitSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSettleErr('');
    setSettleBusy(true);
    try {
      const allocations = Object.entries(settleAllocs)
        .filter(([, v]) => v.trim() && Number(v) > 0)
        .map(([teacherOrderId, amount]) => ({ teacherOrderId, amount: amount.trim() }));
      const body = allocations.length
        ? { allocations, notes: settleNotes }
        : { amount: settleAmt.trim(), notes: settleNotes };
      await api(`teachers/${detail.id}/settle-debt`, { body, key: settleKey });
      setSettleOpen(false);
      toast(t('settledOk'), 'success');
      loadDetail(detail.id);
    } catch (err: any) {
      setSettleErr(err.message);
    } finally {
      setSettleBusy(false);
    }
  };

  const toggleActive = async () => {
    if (!detail) return;
    const act = detail.is_active ? 'deactivate' : 'reactivate';
    try {
      await api(`teachers/${detail.id}/${act}`, { method: 'POST' });
      toast(t('updatedOk'), 'success');
      loadDetail(detail.id);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const deleteTeacher = async () => {
    if (!detail?.can_delete || !window.confirm(t('confirmDeleteTeacher'))) return;
    try {
      await api(`teachers/${detail.id}`, { method: 'DELETE' });
      toast(t('deletedOk'), 'success');
      setSelectedId(null);
      setDetail(null);
      loadList();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const deleteBooklet = async (book: any) => {
    if (!book.can_delete || !window.confirm(t('confirmDeleteBooklet'))) return;
    try {
      await api(`teachers/${detail.id}/books/${book.id}/delete`, { method: 'DELETE' });
      toast(t('deletedOk'), 'success');
      loadDetail(detail.id);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const openBookForm = (book: any = null) => {
    setEditingBook(book);
    setBookForm({
      title: book?.title || '',
      educationalStage: book?.educational_stage || 'PRIMARY',
      gradeYear: book?.grade_year || 'FIRST',
      libraryPrice: book ? String(book.library_price) : '',
      sellingPrice: book ? String(book.selling_price) : '',
      notes: book?.description || book?.agreement_notes || '',
    });
    setBookFormError('');
    setBookFormOpen(true);
  };

  const submitBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBookFormError('');
    setBookFormBusy(true);
    try {
      await api(`teachers/${detail.id}/books`, {
        method: 'POST',
        body: {
          ...(editingBook ? { bookId: editingBook.id } : {}),
          ...bookForm,
          bookletKind: 'TEACHER_BOOKLET',
        },
      });
      setBookFormOpen(false);
      toast(t('savedOk'), 'success');
      loadDetail(detail.id);
    } catch (err: any) {
      setBookFormError(err.message);
    } finally {
      setBookFormBusy(false);
    }
  };

  const toggleBookActive = async (book: any) => {
    if (!detail) return;
    const active = book.is_active && book.teacher_book_active !== false;
    try {
      if (active) await api(`teachers/${detail.id}/books/${book.id}`, { method: 'DELETE' });
      else await api(`teachers/${detail.id}/books`, {
        method: 'POST',
        body: {
          bookId: book.id,
          title: book.title,
          educationalStage: book.educational_stage,
          gradeYear: book.grade_year,
          libraryPrice: book.library_price,
          sellingPrice: book.selling_price,
          notes: book.description || book.agreement_notes || '',
        },
      });
      toast(t('updatedOk'), 'success');
      loadDetail(detail.id);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const openCashEntry = (type: 'deposits' | 'withdrawals') => {
    setCashEntryType(type);
    setCashEntryAmount('');
    setCashEntryNotes('');
    setCashEntryError('');
    setCashEntryOpen(true);
  };

  const submitCashEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setCashEntryError('');
    setCashEntryBusy(true);
    try {
      await api(cashEntryType, {
        body: { teacherId: detail.id, amount: cashEntryAmount, notes: cashEntryNotes },
        key: crypto.randomUUID(),
      });
      setCashEntryOpen(false);
      toast(t('savedOk'), 'success');
      loadDetail(detail.id);
      loadAccountTransactions();
    } catch (err: any) {
      setCashEntryError(err.message);
    } finally {
      setCashEntryBusy(false);
    }
  };

  const creditPendingCommissions = async () => {
    if (!detail) return;
    try {
      const result = await api<any>('teacher-commissions/bulk-credit', { body: { teacherId: detail.id }, key: crypto.randomUUID() });
      if (!result.data?.creditedCount) {
        toast(lang === 'ar' ? 'لا توجد عمولات معلقة قابلة للترحيل' : 'No pending commissions to credit', 'info');
        return;
      }
      toast(t('updatedOk'), 'success');
      loadDetail(detail.id);
      const summary = await api<any>(`teachers/${detail.id}/commission-summary`);
      setCommissionSummary(summary.data?.summary || []);
      setCommissionDetails(summary.data?.commissions || []);
    } catch (err: any) {
      toast(err.message, 'error');
    }
  };

  const accountExportPath = (format: 'export' | 'pdf') => {
    const qs = new URLSearchParams();
    if (accountFrom) qs.set('fromDate', accountFrom);
    if (accountTo) qs.set('toDate', accountTo);
    return `teachers/${detail.id}/account/transactions/${format}?${qs}`;
  };

  const reportPath = (type: string, format: 'pdf' | 'export') => {
    const qs = new URLSearchParams();
    if (accountFrom) qs.set('fromDate', accountFrom);
    if (accountTo) qs.set('toDate', accountTo);
    return `teachers/${detail.id}/reports/${type}/${format}?${qs}`;
  };

  const sendTeacherReport = async (type: string) => {
    const qs = new URLSearchParams();
    if (accountFrom) qs.set('fromDate', accountFrom);
    if (accountTo) qs.set('toDate', accountTo);
    try {
      await api(`teachers/${detail.id}/reports/${type}/telegram?${qs}`, { method: 'POST', body: {}, key: crypto.randomUUID() });
      toast(lang === 'ar' ? 'تم إرسال التقرير على تيليجرام' : 'Report sent to Telegram', 'success');
    } catch (err: any) { toast(err.message, 'error'); }
  };

  return (
    <AppShell onRefresh={() => (selectedId ? loadDetail(selectedId) : loadList())}>
      {loading && !detail && !teachers.length ? (
        <LoadingState />
      ) : selectedId && detail ? (
        <div className="flex flex-col gap-4">
          <Card className="!p-3 sm:!p-3.5">
            <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    setDetail(null);
                  }}
                  className={`${btnGhost} !px-2.5 !py-1.5 !text-[12px]`}
                >
                  <i className={`fa-solid ${lang === 'en' ? 'fa-arrow-left' : 'fa-arrow-right'}`} aria-hidden="true" />
                  <span>{t('backToList')}</span>
                </button>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 className="m-0 text-[18px] font-bold leading-tight text-[var(--text-main)]">{detail.name}</h2>
                  <StatusBadge code={detail.is_active ? 'PAID' : 'CANCELLED'} label={detail.is_active ? t('active') : t('inactive')} />
                </div>
                <p className="m-0 text-[12px] leading-snug text-[var(--text-secondary)]">
                  {t('phone')}: {detail.phone_number || '—'} <span aria-hidden="true">|</span> {t('whatsapp')}: {detail.whatsapp_number || '—'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 xl:justify-end">
                <button type="button" onClick={() => openTeacherForm(detail)} className={`${btnSecondary} !px-3 !py-1.5 !text-[12px]`}>
                  <i className="fa-regular fa-pen-to-square" aria-hidden="true" />
                  <span>{t('edit')}</span>
                </button>
                {isOwner && Number(detail.order_debt) > 0 && Number(detail.cash_balance) > 0 ? (
                  <button type="button" onClick={openSettleDebt} className={`${btnSuccess} !px-3 !py-1.5 !text-[12px]`}>
                    <i className="fa-solid fa-money-bill-transfer" aria-hidden="true" />
                    <span>{t('settleDebtBtn')}</span>
                  </button>
                ) : null}
                {isOwner ? (
                  <button type="button" onClick={() => setTgOpen(true)} className={`${btnPrimary} !px-3 !py-1.5 !text-[12px]`}>
                    <i className="fa-brands fa-telegram" aria-hidden="true" />
                    <span>{t('sendTelegramBtn')}</span>
                  </button>
                ) : null}
                {isOwner && detail.can_delete ? (
                  <button type="button" onClick={deleteTeacher} className={`${btnDanger} !px-3 !py-1.5 !text-[12px]`}>
                    <i className="fa-regular fa-trash-can" aria-hidden="true" />
                    <span>{t('delete')}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={toggleActive}
                  className={`${detail.is_active ? btnDanger : btnSuccess} !px-3 !py-1.5 !text-[12px]`}
                >
                  {detail.is_active ? t('deactivate') : t('activate')}
                </button>
              </div>
            </div>
          </Card>

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[132px_minmax(0,1fr)]">
            <nav aria-label={t('teacherDetailNavigation')} className="flex lg:flex-col gap-2 overflow-x-auto">
              {([
                ['books', 'tabBooks', 'fa-book-open'], ['account', 'tabAccount', 'fa-wallet'], ['orders', 'tabOrders', 'fa-box'],
                ['commissions', 'tabCommissions', 'fa-coins'], ['reports', 'teacherReports', 'fa-chart-column'],
              ] as const).map(([key, label, icon]) => (
                <button key={key} type="button" onClick={() => setTab(key)}
                  aria-current={tab === key ? 'page' : undefined}
                  className={`flex shrink-0 items-center gap-2 rounded-[10px] px-3 py-2.5 text-start text-[12px] font-medium leading-snug transition-colors lg:w-full ${tab === key ? 'bg-[var(--primary)] text-white' : 'bg-[var(--bg-section)] text-[var(--text-secondary)] hover:text-[var(--text-main)]'}`}>
                  <i className={`fa-solid ${icon} shrink-0`} aria-hidden="true" />
                  <span className="min-w-0">{t(label)}</span>
                </button>
              ))}
            </nav>

            <Card>
            {tab === 'orders' ? (
              <div className="flex flex-col gap-3">
                <div className="flex justify-end">
                  <button type="button" onClick={() => window.location.assign(`/teacher-orders?teacherId=${encodeURIComponent(detail.id)}&new=1`)} className={btnPrimary}>
                    <i className="fa-solid fa-plus" aria-hidden="true" />
                    <span>{t('btnNewTeacherOrder')}</span>
                  </button>
                </div>
                <DataTable
                  columns={[t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('paid'), num: true }, { label: t('remaining'), num: true }, t('paymentStatus'), t('deliveryStatus'), '']}
                  rows={(detail.orders || []).map((o: any) => [
                    o.order_number,
                    fmtDate(o.created_at, lang),
                    fmtMoney(o.total, t('currency')),
                    fmtMoney(o.paid, t('currency')),
                    fmtMoney(o.outstanding, t('currency')),
                    <StatusBadge key={`p-${o.order_id}`} code={o.payment_status} />,
                    <StatusBadge key={`d-${o.order_id}`} code={o.delivery_status} />,
                    <button key={`details-${o.order_id}`} type="button" onClick={() => openTeacherOrderDetails(o.order_id)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                      {t('details')}
                    </button>,
                  ])}
                />
              </div>
            ) : null}

            {tab === 'account' ? (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <KpiCard title={lang === 'ar' ? 'الرصيد النقدي الحالي' : 'Current cash balance'} value={fmtMoney(detail.cash_balance, t('currency'))} note={<div className="flex gap-2 mt-2"><button type="button" onClick={() => openCashEntry('deposits')} className={`${btnSuccess} !py-1 !px-2.5 !text-[12px]`}>{lang === 'ar' ? 'إيداع' : 'Deposit'}</button><button type="button" onClick={() => openCashEntry('withdrawals')} className={`${btnDanger} !py-1 !px-2.5 !text-[12px]`}>{lang === 'ar' ? 'سحب' : 'Withdraw'}</button></div>} tone="cash" />
                  <KpiCard title={t('outstandingDebt')} value={fmtMoney(detail.order_debt, t('currency'))} note={<button type="button" onClick={openSettleDebt} className={`${btnSecondary} !mt-2 !py-1 !px-2.5 !text-[12px]`}>{t('settleDebtBtn')}</button>} tone="debt" />
                  <KpiCard title={t('kpiPendingComm')} value={fmtMoney(detail.pending_commission, t('currency'))} note={isOwner ? <button type="button" onClick={creditPendingCommissions} className={`${btnPrimary} !mt-2 !py-1 !px-2.5 !text-[12px]`}>{lang === 'ar' ? 'إضافة العمولات المؤكدة للحساب' : 'Credit confirmed commissions'}</button> : null} tone="warn" />
                </div>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    <label className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">{lang === 'ar' ? 'من تاريخ' : 'From'}<input type="date" value={accountFrom} onChange={e => setAccountFrom(e.target.value)} className={`${inputCls} !w-auto`} /></label>
                    <label className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">{lang === 'ar' ? 'إلى تاريخ' : 'To'}<input type="date" value={accountTo} onChange={e => setAccountTo(e.target.value)} className={`${inputCls} !w-auto`} /></label>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => downloadCsv(accountExportPath('export'), `teacher-${detail.id}-account.csv`).catch((err: any) => toast(err.message, 'error'))} className={btnSecondary}>CSV</button>
                    <button type="button" onClick={() => downloadPdf(accountExportPath('pdf'), `teacher-${detail.id}-account.pdf`).catch((err: any) => toast(err.message, 'error'))} className={btnSecondary}>PDF</button>
                  </div>
                </div>
                <DataTable
                  columns={[
                    '#', lang === 'ar' ? 'اليوم' : 'Day', t('date'), lang === 'ar' ? 'العملية' : 'Transaction',
                    { label: t('amount'), num: true },
                    { label: lang === 'ar' ? 'أثر الرصيد النقدي' : 'Cash impact', num: true },
                    { label: lang === 'ar' ? 'أثر المديونية' : 'Debt impact', num: true },
                    t('notes'),
                  ]}
                  rows={[...accountRows].reverse().map((x: any, index) => [
                    index + 1,
                    fmtDate(x.occurredAt, lang),
                    fmtDateTime(x.occurredAt, lang),
                    <StatusBadge key={x.eventId} code={x.eventType} label={transactionLabel(x.eventType)} />,
                    fmtMoney(x.amount, t('currency')),
                    fmtMoney(x.cashEffect, t('currency')),
                    fmtMoney(x.debtEffect, t('currency')),
                    x.notes || '—',
                  ])}
                />
              </div>
            ) : null}

            {tab === 'commissions' ? (
              <div className="flex flex-col gap-4">
                {isOwner ? <div className="flex justify-end"><button type="button" onClick={creditPendingCommissions} className={btnPrimary}>{t('creditAllPendingCommissions')}</button></div> : null}
                <DataTable
                  columns={[t('tabBooks'), { label: t('quantity'), num: true }, { label: t('earnedCommission'), num: true }, { label: t('transferredCommission'), num: true }, { label: t('pendingCommissionTotal'), num: true }]}
                  rows={commissionSummary.map((commission: any) => [commission.bookTitle, commission.quantity,
                    fmtMoney(commission.earned, t('currency')), fmtMoney(commission.transferred, t('currency')),
                    fmtMoney(commission.pending, t('currency'))])}
                />
                <h3 className="text-[14px] font-semibold m-0">{t('commissionSalesDetails')}</h3>
                <DataTable
                  columns={[t('orderNumber'), t('teacherBookletLabel'), t('studentName'), { label: t('quantity'), num: true }, { label: t('total'), num: true }, t('status')]}
                  rows={commissionDetails.map((commission: any) => [commission.student_order_number, commission.book_title,
                    commission.student_name, commission.quantity, fmtMoney(commission.net, t('currency')),
                    <StatusBadge key={commission.id} code={commission.status} />])}
                />
              </div>
            ) : null}

            {tab === 'books' ? (
              <div className="flex flex-col gap-3">
                <div className="flex justify-end">
                  <button type="button" onClick={() => openBookForm()} className={btnPrimary}>
                    <i className="fa-solid fa-plus" aria-hidden="true" />
                    <span>{t('addTeacherBooklet')}</span>
                  </button>
                </div>
                <DataTable
                  columns={[
                    t('teacherBookletLabel'),
                    lang === 'ar' ? 'المرحلة' : 'Stage',
                    lang === 'ar' ? 'الصف' : 'Grade',
                    { label: t('libraryPrice'), num: true },
                    { label: t('sellingPrice'), num: true },
                    lang === 'ar' ? 'عمولة المدرس' : 'Teacher commission',
                    t('notes'),
                    t('status'),
                    '',
                  ]}
                  rows={(detail.books || []).map((b: any) => {
                    const active = b.is_active && b.teacher_book_active !== false;
                    const stageLabel = b.educational_stage === 'PRIMARY' ? (lang === 'ar' ? 'ابتدائي' : 'Primary') : b.educational_stage === 'PREPARATORY' ? (lang === 'ar' ? 'إعدادي' : 'Preparatory') : (lang === 'ar' ? 'ثانوي' : 'Secondary');
                    const gradeLabel = ({ FIRST: lang === 'ar' ? 'الأول' : 'First', SECOND: lang === 'ar' ? 'الثاني' : 'Second', THIRD: lang === 'ar' ? 'الثالث' : 'Third', FOURTH: lang === 'ar' ? 'الرابع' : 'Fourth', FIFTH: lang === 'ar' ? 'الخامس' : 'Fifth', SIXTH: lang === 'ar' ? 'السادس' : 'Sixth' } as Record<string, string>)[b.grade_year] || '—';
                    return [
                      b.title,
                      stageLabel,
                      gradeLabel,
                      fmtMoney(b.library_price, t('currency')),
                      fmtMoney(b.selling_price, t('currency')),
                      fmtMoney(Number(b.selling_price) - Number(b.library_price), t('currency')),
                      b.description || b.agreement_notes || '—',
                      <StatusBadge key={`status-${b.id}`} code={active ? 'PAID' : 'CANCELLED'} label={active ? t('active') : t('inactive')} />,
                      <div key={`actions-${b.id}`} className="flex items-center gap-1.5">
                        <button type="button" onClick={() => openBookForm(b)} className={`${btnGhost} !py-1 !px-2.5 !text-[12px]`}>{t('edit')}</button>
                        <button type="button" onClick={() => toggleBookActive(b)} className={`${active ? btnDanger : btnSuccess} !py-1 !px-2.5 !text-[12px]`}>
                          {active ? (lang === 'ar' ? 'أرشفة' : 'Archive') : (lang === 'ar' ? 'إعادة تفعيل' : 'Reactivate')}
                        </button>
                        {isOwner && b.can_delete ? <button type="button" onClick={() => deleteBooklet(b)} className={`${btnDanger} !py-1 !px-2.5 !text-[12px]`}>{t('delete')}</button> : null}
                      </div>,
                    ];
                  })}
                />
              </div>
            ) : null}

            {tab === 'reports' ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    <label className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">{lang === 'ar' ? 'من تاريخ' : 'From'}<input type="date" value={accountFrom} onChange={e => setAccountFrom(e.target.value)} className={`${inputCls} !w-auto`} /></label>
                    <label className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">{lang === 'ar' ? 'إلى تاريخ' : 'To'}<input type="date" value={accountTo} onChange={e => setAccountTo(e.target.value)} className={`${inputCls} !w-auto`} /></label>
                  </div>
                </div>
                <DataTable
                  columns={[lang === 'ar' ? 'التقرير' : 'Report', lang === 'ar' ? 'التصدير' : 'Export']}
                  rows={[
                    ['financial', lang === 'ar' ? 'التقرير المالي' : 'Financial report'],
                    ['inventory', lang === 'ar' ? 'تقرير الجرد' : 'Inventory report'],
                    ['orders', lang === 'ar' ? 'تقرير الطلبات' : 'Orders report'],
                    ['commissions', lang === 'ar' ? 'تقرير العمولات' : 'Commissions report'],
                    ['account', lang === 'ar' ? 'كشف الحساب' : 'Account statement'],
                  ].map(([type, title]) => [
                    title,
                    <div key={type} className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => downloadPdf(reportPath(type, 'pdf'), `teacher-${detail.id}-${type}.pdf`).catch((err: any) => toast(err.message, 'error'))} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>PDF</button>
                      <button type="button" onClick={() => downloadCsv(reportPath(type, 'export'), `teacher-${detail.id}-${type}.csv`).catch((err: any) => toast(err.message, 'error'))} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>CSV</button>
                      {isOwner ? <button type="button" onClick={() => sendTeacherReport(type)} className={`${btnPrimary} !py-1 !px-2.5 !text-[12px]`}><i className="fa-brands fa-telegram" aria-hidden="true" />{lang === 'ar' ? 'إرسال' : 'Send'}</button> : null}
                    </div>,
                  ])}
                />
              </div>
            ) : null}
            </Card>
          </div>

          <Modal
            open={orderDetailsOpen}
            title={selectedOrder ? `${lang === 'ar' ? 'تفاصيل الطلب' : 'Order details'}: ${selectedOrder.order_number || `TO-${selectedOrder.order_id}`}` : (lang === 'ar' ? 'تفاصيل الطلب' : 'Order details')}
            onClose={() => { setOrderDetailsOpen(false); setSelectedOrder(null); }}
            wide
            footer={<button type="button" onClick={() => { setOrderDetailsOpen(false); setSelectedOrder(null); }} className={btnSecondary}>{t('close')}</button>}
          >
            {orderDetailsLoading ? <LoadingState /> : selectedOrder ? (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <KpiCard title={t('total')} value={fmtMoney(selectedOrder.total, t('currency'))} tone="comm" />
                  <KpiCard title={t('paid')} value={fmtMoney(selectedOrder.paid, t('currency'))} tone="cash" />
                  <KpiCard title={t('remaining')} value={fmtMoney(selectedOrder.outstanding, t('currency'))} tone="debt" />
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-[var(--text-secondary)]">
                  <span>{t('navTeachers')}: {selectedOrder.teacher_name || detail.name}</span>
                  <span>{t('date')}: {fmtDate(selectedOrder.created_at, lang)}</span>
                  <span>{t('paymentStatus')}: <StatusBadge code={selectedOrder.payment_status} /></span>
                  <span>{t('deliveryStatus')}: <StatusBadge code={selectedOrder.delivery_status || 'REGISTERED'} /></span>
                  {selectedOrder.due_date ? <span>{lang === 'ar' ? 'موعد الاستحقاق' : 'Due date'}: {fmtDate(selectedOrder.due_date, lang)}</span> : null}
                </div>
                {selectedOrder.notes ? <p className="m-0 text-[13px] text-[var(--text-secondary)]">{t('notes')}: {selectedOrder.notes}</p> : null}
                <DataTable
                  columns={[t('teacherBookletLabel'), lang === 'ar' ? 'المرحلة/الصف' : 'Stage / grade', { label: t('quantity'), num: true }, { label: lang === 'ar' ? 'المسلّم' : 'Delivered', num: true }, { label: t('fixedLibPrice'), num: true }, { label: t('total'), num: true }]}
                  rows={(selectedOrder.items || []).map((item: any) => [
                    item.book_title || item.booklet_name || '—',
                    `${item.educational_stage || '—'} / ${item.grade_year || '—'}`,
                    item.quantity,
                    item.delivered_quantity || 0,
                    fmtMoney(item.unit_price, t('currency')),
                    fmtMoney(item.line_total, t('currency')),
                  ])}
                />
                {(selectedOrder.allocations || []).length ? (
                  <DataTable
                    columns={[lang === 'ar' ? 'الدفعات المخصصة' : 'Payment allocations', t('date'), { label: t('amount'), num: true }, t('status'), t('notes')]}
                    rows={selectedOrder.allocations.map((allocation: any) => [
                      allocation.account_transaction_id,
                      fmtDate(allocation.allocated_at, lang),
                      fmtMoney(allocation.amount, t('currency')),
                      <StatusBadge key={allocation.id} code={allocation.reversal_id ? 'REVERSED' : 'PAID'} label={allocation.reversal_id ? `${t('st_REVERSED')} (${allocation.reversal_reason || ''})` : t('active')} />,
                      allocation.notes || '—',
                    ])}
                  />
                ) : null}
              </div>
            ) : null}
          </Modal>

          <TelegramPreviewModal open={tgOpen} teacherId={detail.id} teacherName={detail.name} onClose={() => setTgOpen(false)} />
        </div>
      ) : (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder={t('searchTeacherPh')}
                className={`${inputCls} !w-56`}
              />
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className={`${inputCls} !w-36`}>
                <option value="">{t('all')}</option>
                <option value="active">{t('activeOnly')}</option>
                <option value="inactive">{t('inactiveOnly')}</option>
              </select>
            </div>
            <button type="button" onClick={() => openTeacherForm()} className={btnPrimary}>
              <i className="fa-solid fa-plus" aria-hidden="true" />
              <span>{t('btnAddTeacher')}</span>
            </button>
          </div>

          <DataTable
            columns={[
              t('navTeachers'),
              t('phone'),
              { label: t('kpiTeacherDebt'), num: true },
              { label: t('unallocated'), num: true },
              { label: t('availableBalance'), num: true },
              { label: t('kpiConfirmedComm'), num: true },
              t('status'),
              '',
            ]}
            rows={teachers.map(tr => [
              <button
                key={`n-${tr.id}`}
                type="button"
                onClick={() => {
                  setSelectedId(String(tr.id));
                  setTab('books');
                }}
                className="font-semibold text-[var(--primary)] hover:underline text-start cursor-pointer"
              >
                {tr.name}
              </button>,
              tr.phone_number || '—',
              fmtMoney(tr.order_debt, t('currency')),
              fmtMoney(tr.unallocated_payments, t('currency')),
              fmtMoney(tr.cash_balance, t('currency')),
              fmtMoney(tr.confirmed_commission, t('currency')),
              <StatusBadge key={`s-${tr.id}`} code={tr.is_active ? 'PAID' : 'CANCELLED'} label={tr.is_active ? t('active') : t('inactive')} />,
              <div key={`a-${tr.id}`} className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(String(tr.id));
                    setTab('books');
                  }}
                  className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}
                >
                  {t('details')}
                </button>
                <button type="button" onClick={() => openTeacherForm(tr)} className={`${btnGhost} !py-1 !px-2.5 !text-[12px]`}>
                  {t('edit')}
                </button>
              </div>,
            ])}
          />
        </Card>
      )}

      {/* Add / Edit Teacher Modal */}
      <Modal open={formOpen} title={editing ? `${t('editTeacher')}: ${editing.name}` : t('addTeacher')} onClose={() => setFormOpen(false)}>
        <form onSubmit={submitTeacher} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('teacherName')}</label>
              <input type="text" required value={fName} onChange={e => { setFName(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('phone')}</label>
              <input type="text" value={fPhone} onChange={e => { setFPhone(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('whatsapp')}</label>
              <input type="text" value={fWa} onChange={e => { setFWa(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('email')}</label>
              <input type="email" value={fEmail} onChange={e => { setFEmail(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <textarea rows={2} value={fNotes} onChange={e => { setFNotes(e.target.value); setIdemKey(crypto.randomUUID()); }} className={inputCls} />
          </div>
          {formErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{formErr}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setFormOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={formBusy} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>

      <Modal open={bookFormOpen} title={editingBook ? (lang === 'ar' ? 'تعديل المذكرة' : 'Edit booklet') : (lang === 'ar' ? 'إضافة مذكرة مدرس' : 'Add teacher booklet')} onClose={() => setBookFormOpen(false)} wide>
        <form onSubmit={submitBook} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className="text-[13px] font-medium">{lang === 'ar' ? 'اسم المذكرة' : 'Booklet title'}</label>
              <input required maxLength={200} value={bookForm.title} onChange={e => setBookForm({ ...bookForm, title: e.target.value })} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{lang === 'ar' ? 'المرحلة التعليمية' : 'Educational stage'}</label>
              <select value={bookForm.educationalStage} onChange={e => setBookForm({ ...bookForm, educationalStage: e.target.value, gradeYear: 'FIRST' })} className={inputCls}>
                <option value="PRIMARY">{lang === 'ar' ? 'ابتدائي' : 'Primary'}</option>
                <option value="PREPARATORY">{lang === 'ar' ? 'إعدادي' : 'Preparatory'}</option>
                <option value="SECONDARY">{lang === 'ar' ? 'ثانوي' : 'Secondary'}</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{lang === 'ar' ? 'الصف الدراسي' : 'Grade'}</label>
              <select value={bookForm.gradeYear} onChange={e => setBookForm({ ...bookForm, gradeYear: e.target.value })} className={inputCls}>
                {(bookForm.educationalStage === 'PRIMARY' ? ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH'] : ['FIRST', 'SECOND', 'THIRD']).map((grade, index) => (
                  <option key={grade} value={grade}>{lang === 'ar' ? ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس'][index] : ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][index]}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('libraryPrice')}</label>
              <input required type="number" min="0" step="0.01" value={bookForm.libraryPrice} onChange={e => setBookForm({ ...bookForm, libraryPrice: e.target.value })} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('sellingPrice')}</label>
              <input required type="number" min={bookForm.libraryPrice || 0} step="0.01" value={bookForm.sellingPrice} onChange={e => setBookForm({ ...bookForm, sellingPrice: e.target.value })} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{lang === 'ar' ? 'عمولة المدرس (تلقائية)' : 'Teacher commission (calculated)'}</label>
              <input readOnly value={bookForm.libraryPrice && bookForm.sellingPrice ? Math.max(0, Number(bookForm.sellingPrice) - Number(bookForm.libraryPrice)).toFixed(2) : '0.00'} className={`${inputCls} opacity-75`} />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label className="text-[13px] font-medium">{t('notes')}</label>
              <textarea rows={2} maxLength={1000} value={bookForm.notes} onChange={e => setBookForm({ ...bookForm, notes: e.target.value })} className={inputCls} />
            </div>
          </div>
          {bookFormError ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{bookFormError}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBookFormOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={bookFormBusy || Number(bookForm.sellingPrice) < Number(bookForm.libraryPrice)} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>

      <Modal open={cashEntryOpen} title={`${cashEntryType === 'deposits' ? (lang === 'ar' ? 'إيداع للحساب' : 'Deposit to account') : (lang === 'ar' ? 'سحب من الحساب' : 'Withdraw from account')} — ${detail?.name || ''}`} onClose={() => setCashEntryOpen(false)}>
        <form onSubmit={submitCashEntry} className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1 text-[13px] font-medium">{t('amount')}<input required type="number" min="0.01" step="0.01" value={cashEntryAmount} onChange={e => setCashEntryAmount(e.target.value)} className={inputCls} /></label>
          <label className="flex flex-col gap-1 text-[13px] font-medium">{t('notes')}<textarea rows={2} maxLength={1000} value={cashEntryNotes} onChange={e => setCashEntryNotes(e.target.value)} className={inputCls} /></label>
          {cashEntryError ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{cashEntryError}</div> : null}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setCashEntryOpen(false)} className={btnSecondary}>{t('cancelAction')}</button><button type="submit" disabled={cashEntryBusy} className={btnPrimary}>{t('confirmAction')}</button></div>
        </form>
      </Modal>

      {/* Settle Teacher Debt Modal */}
      <Modal open={settleOpen} title={`${t('settleDebtTitle')} — ${detail?.name || ''}`} onClose={() => setSettleOpen(false)} wide>
        <form onSubmit={submitSettle} className="flex flex-col gap-4">
          <div className="px-3.5 py-2.5 rounded-[8px] bg-[var(--status-warning-bg)] text-[var(--status-warning)] text-[13px]">
            {t('settleNotice')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <KpiCard title={t('outstandingDebt')} value={fmtMoney(detail?.order_debt, t('currency'))} tone="debt" />
            <KpiCard title={t('availableBalance')} value={fmtMoney(detail?.cash_balance, t('currency'))} tone="cash" />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('amountToSettle')}</label>
            <input type="text" required value={settleAmt} onChange={e => { setSettleAmt(e.target.value); setSettleKey(crypto.randomUUID()); }} className={inputCls} />
            <span className="text-[12px] text-[var(--text-muted)]">{t('autoAllocateHint')}</span>
          </div>
          <DataTable
            columns={[t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('remaining'), num: true }, t('allocate')]}
            rows={openOrders.map(o => [
              o.order_number,
              fmtDate(o.created_at, lang),
              fmtMoney(o.total, t('currency')),
              fmtMoney(o.outstanding, t('currency')),
              <input
                key={o.order_id}
                type="text"
                placeholder="0.00"
                value={settleAllocs[o.order_id] || ''}
                onChange={e => updateAlloc(String(o.order_id), e.target.value)}
                className={`${inputCls} !w-28`}
              />,
            ])}
          />
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <input type="text" value={settleNotes} onChange={e => { setSettleNotes(e.target.value); setSettleKey(crypto.randomUUID()); }} className={inputCls} />
          </div>
          {settleErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{settleErr}</div> : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setSettleOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={settleBusy} className={btnSuccess}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export default function TeachersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <TeachersContent />
    </Suspense>
  );
}

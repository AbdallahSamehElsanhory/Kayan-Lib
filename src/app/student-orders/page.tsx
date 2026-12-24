'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PAYMENT_METHOD_CODES, api, downloadPdf, fmtDate, fmtMoney } from '@/lib/api';
import { filterExternalBooks, resetBookletForGrade, resetBookletForTeacher, studentOrderItemPayload } from '@/lib/student-order-catalog.js';
import { useApp } from '@/components/AppContext';
import { AppShell } from '@/components/AppShell';
import { DataTable } from '@/components/Table';
import { Card, KpiCard, LoadingState, Modal, StatusBadge, btnDanger, btnGhost, btnPrimary, btnSecondary, btnSuccess, inputCls } from '@/components/UI';

type OrderBookRow = {
  category: 'EXTERNAL' | 'TEACHER_BOOKLET';
  bookId: string;
  orientation: string;
  quantity: number;
  educationalStage: string;
  gradeYear: string;
  subjectName: string;
  teacherId: string;
};

type StudentCatalogBook = {
  id: string | number;
  title: string;
  booklet_kind?: string | null;
  owner_teacher_id?: string | number | null;
  educational_stage?: string | null;
  grade_year?: string | null;
  subject_name?: string | null;
  external_portrait_price?: string | number | null;
  external_landscape_price?: string | number | null;
  selling_price?: string | number | null;
};

function StudentOrdersContent() {
  const { user, lang, t, toast } = useApp();
  const params = useSearchParams();
  const [orders, setOrders] = useState<any[]>([]);
  const [teachers, setTeachers] = useState<any[]>([]);
  const [externalBooks, setExternalBooks] = useState<any[]>([]);
  const [bookletGrades, setBookletGrades] = useState<Record<string, any[]>>({});
  const [bookletCatalog, setBookletCatalog] = useState<Record<string, any[]>>({});
  const [freePrintUnitPrice, setFreePrintUnitPrice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [fSearch, setFSearch] = useState('');
  const [fPay, setFPay] = useState('');
  const [fDel, setFDel] = useState('');

  // Create Modal
  const [createOpen, setCreateOpen] = useState(params.get('new') === '1');
  const [sName, setSName] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sDate, setSDate] = useState('');
  const [sDeliveryDate, setSDeliveryDate] = useState('');
  const [sPaidAmount, setSPaidAmount] = useState('0');
  const [sNotes, setSNotes] = useState('');
  const [sRows, setSRows] = useState<OrderBookRow[]>([]);
  const [sFreeRows, setSFreeRows] = useState<{ description: string; quantity: number }[]>([]);
  const [sErr, setSErr] = useState('');
  const [sBusy, setSBusy] = useState(false);
  const [sKey, setSKey] = useState(() => (typeof crypto !== 'undefined' ? crypto.randomUUID() : ''));

  // Detail & Receive & Cancel & Refund
  const [detail, setDetail] = useState<any>(null);
  const [recvOpen, setRecvOpen] = useState(false);
  const [recvMethod, setRecvMethod] = useState('CASH');
  const [recvDate, setRecvDate] = useState('');
  const [recvRef, setRecvRef] = useState('');
  const [recvNotes, setRecvNotes] = useState('');
  const [recvBusy, setRecvBusy] = useState(false);
  const [recvKey, setRecvKey] = useState('');

  // Separate partial payment and delivery workflows
  const [payOpen, setPayOpen] = useState(false);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('CASH');
  const [payDate, setPayDate] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  const [delOpen, setDelOpen] = useState(false);
  const [delItemId, setDelItemId] = useState('');
  const [delQty, setDelQty] = useState('1');
  const [delDate, setDelDate] = useState('');
  const [delNotes, setDelNotes] = useState('');
  const [delBusy, setDelBusy] = useState(false);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [refOpen, setRefOpen] = useState(false);
  const [refAmt, setRefAmt] = useState('');
  const [refMethod, setRefMethod] = useState('CASH');
  const [refNotes, setRefNotes] = useState('');

  const isOwner = user?.role === 'OWNER';
  const isStaffOrOwner = isOwner || user?.role === 'STAFF';

  const load = useCallback(() => {
    if (!user) return;
    setLoading(true);
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fSearch.trim()) qs.set('search', fSearch.trim());
    if (fPay) qs.set('paymentStatus', fPay);
    if (fDel) qs.set('deliveryStatus', fDel);
    Promise.all([
      api<any[]>(`student-orders?${qs}`),
      api<any[]>('teachers?pageSize=200&status=active'),
      api<any[]>('student-order-catalog/external'),
      api<{ freePrintUnitPrice: string | null }>('student-order-pricing'),
    ])
      .then(([oRes, tRes, bRes, pRes]) => {
        setOrders(oRes.data || []);
        setTeachers(tRes.data || []);
        setExternalBooks(bRes.data || []);
        setFreePrintUnitPrice(pRes.data?.freePrintUnitPrice || null);
      })
      .catch((e: any) => toast(e.message, 'error'))
      .finally(() => setLoading(false));
  }, [user, fSearch, fPay, fDel, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = async (id: string) => {
    try {
      const res = await api(`student-orders/${id}`);
      setDetail(res.data);
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  useEffect(() => {
    const qId = params.get('id');
    if (qId && user) openDetail(qId);
  }, [params, user]);

  const priceForRow = (row: OrderBookRow) => {
    const catalog = row.category === 'EXTERNAL'
      ? externalBooks
      : bookletCatalog[`${row.teacherId}:${row.educationalStage}:${row.gradeYear}`] || [];
    const b = catalog.find(x => String(x.id) === row.bookId);
    if (!b) return null;
    if (row.category === 'EXTERNAL') {
      if (row.orientation === 'PORTRAIT') return b.external_portrait_price;
      if (row.orientation === 'LANDSCAPE') return b.external_landscape_price;
      return null;
    }
    return b.selling_price;
  };

  const setBookletTeacher = (rowIndex: number, teacherId: string) => {
    const next = [...sRows];
    const oldTeacherId = next[rowIndex].teacherId;
    next[rowIndex] = resetBookletForTeacher(next[rowIndex], teacherId);
    setSRows(next);
    if (oldTeacherId && oldTeacherId !== teacherId) {
      setBookletGrades(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== oldTeacherId)));
      setBookletCatalog(current => Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${oldTeacherId}:`))));
    }
    setSKey(crypto.randomUUID());
    if (!teacherId) return;
    api<any[]>(`student-order-catalog/teacher-booklet-grades?teacherId=${encodeURIComponent(teacherId)}`)
      .then(result => setBookletGrades(current => ({ ...current, [teacherId]: result.data || [] })))
      .catch((err: any) => toast(err.message, 'error'));
  };

  const setBookletGrade = (rowIndex: number, value: string) => {
    const next = [...sRows];
    const row = next[rowIndex];
    next[rowIndex] = resetBookletForGrade(row, value);
    setSRows(next);
    setSKey(crypto.randomUUID());
    const { educationalStage, gradeYear } = next[rowIndex];
    if (!row.teacherId || !educationalStage || !gradeYear) return;
    const key = `${row.teacherId}:${educationalStage}:${gradeYear}`;
    api<any[]>(`student-order-catalog/teacher-booklets?teacherId=${encodeURIComponent(row.teacherId)}&stage=${encodeURIComponent(educationalStage)}&grade=${encodeURIComponent(gradeYear)}`)
      .then(result => setBookletCatalog(current => ({ ...current, [key]: result.data || [] })))
      .catch((err: any) => toast(err.message, 'error'));
  };

  const calcTotal = sRows.reduce((sum, row) => {
    const price = priceForRow(row);
    return sum + (row.quantity > 0 && price !== null && price !== undefined ? row.quantity * Number(price) : 0);
  }, 0) + sFreeRows.reduce((sum, row) => sum + Math.max(0, row.quantity) * Number(freePrintUnitPrice || 0), 0);
  const hasMissingPrice = sRows.some(row => row.bookId && (priceForRow(row) === null || priceForRow(row) === undefined))
    || sRows.some(row => row.category === 'EXTERNAL'
      ? !row.educationalStage || !row.gradeYear || !row.subjectName || !row.orientation
      : !row.teacherId || !row.educationalStage || !row.gradeYear)
    || (sFreeRows.length > 0 && (freePrintUnitPrice === null || freePrintUnitPrice === ''));

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSErr('');
    setSBusy(true);
    try {
      const res = await api('student-orders', {
        body: {
          studentName: sName,
          studentPhone: sPhone,
          paidAmount: sPaidAmount || '0',
          paidPaymentMethod: 'CASH',
          orderDate: sDate || undefined,
          deliveryDate: sDeliveryDate || undefined,
          notes: sNotes || undefined,
          items: sRows.map(studentOrderItemPayload),
          freePrinting: sFreeRows.map(row => ({
            description: row.description.trim() || undefined, quantity: row.quantity,
          })),
        },
        key: sKey || crypto.randomUUID(),
      });
      setCreateOpen(false);
      setSName('');
      setSPhone('');
      setSDate('');
      setSDeliveryDate('');
      setSPaidAmount('0');
      setSNotes('');
      setSRows([]);
      setSFreeRows([]);
      if (res?.data?.id) setDetail(res.data);
      toast(t('savedOk'), 'success');
      load();
    } catch (e: any) {
      setSErr(e.message);
    } finally {
      setSBusy(false);
    }
  };

  const submitReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setRecvBusy(true);
    try {
      await api(`student-orders/${detail.id}/receive`, {
        body: { paymentMethod: recvMethod, date: recvDate || undefined, reference: recvRef || undefined, notes: recvNotes || undefined },
        key: recvKey,
      });
      setRecvOpen(false);
      toast(t('receivedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setRecvBusy(false);
    }
  };

  const submitPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setPayBusy(true);
    try {
      await api('student-payments', {
        body: { orderId: detail.id, amount: payAmt, paymentMethod: payMethod, date: payDate || undefined, reference: payRef || undefined, notes: payNotes || undefined },
        key: crypto.randomUUID(),
      });
      setPayOpen(false);
      toast(t('savedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setPayBusy(false);
    }
  };

  const submitPartialPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setPayBusy(true);
    try {
      await api('student-payments', {
        body: {
          orderId: detail.id,
          amount: payAmt,
          paymentMethod: payMethod,
          date: payDate || undefined,
          reference: payRef || undefined,
          notes: payNotes || undefined,
        },
        key: crypto.randomUUID(),
      });
      setPayOpen(false);
      toast(t('savedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setPayBusy(false);
    }
  };

  const submitDeliver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setDelBusy(true);
    try {
      const deliveryBody = delItemId.startsWith('fp:')
        ? { orderId: detail.id, freePrintItemId: delItemId.slice(3), quantity: Number(delQty), date: delDate || undefined, notes: delNotes || undefined }
        : { orderId: detail.id, itemId: delItemId, quantity: Number(delQty), date: delDate || undefined, notes: delNotes || undefined };
      await api('student-deliveries', {
        body: deliveryBody,
        key: crypto.randomUUID(),
      });
      setDelOpen(false);
      toast(t('savedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setDelBusy(false);
    }
  };

  const submitPartialDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setDelBusy(true);
    try {
      await api('student-deliveries', {
        body: {
          orderId: detail.id,
          itemId: delItemId,
          quantity: delQty,
          date: delDate || undefined,
          notes: delNotes || undefined,
        },
        key: crypto.randomUUID(),
      });
      setDelOpen(false);
      toast(t('updatedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setDelBusy(false);
    }
  };

  const submitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api('student-cancellations', { body: { orderId: detail.id, reason: cancelReason }, key: crypto.randomUUID() });
      setCancelOpen(false);
      setCancelReason('');
      toast(t('updatedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const submitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      await api('student-refunds', {
        body: { orderId: detail.id, amount: refAmt, paymentMethod: refMethod, notes: refNotes || undefined },
        key: crypto.randomUUID(),
      });
      setRefOpen(false);
      toast(t('savedOk'), 'success');
      await openDetail(detail.id);
      load();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  };

  const canReceive = detail ? Number(detail.outstanding) > 0 || (detail.ordered - detail.cancelled - detail.delivered) > 0 : false;

  return (
    <AppShell onRefresh={load}>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={fSearch}
              onChange={e => setFSearch(e.target.value)}
              placeholder={t('searchPlaceholder')}
              className={`${inputCls} !w-52`}
            />
            <select value={fPay} onChange={e => setFPay(e.target.value)} className={`${inputCls} !w-36`}>
              <option value="">{t('allStatuses')}</option>
              <option value="UNPAID">{t('st_UNPAID')}</option>
              <option value="PARTIAL">{t('st_PARTIAL')}</option>
              <option value="PAID">{t('st_PAID')}</option>
            </select>
            <select value={fDel} onChange={e => setFDel(e.target.value)} className={`${inputCls} !w-36`}>
              <option value="">{t('allStatuses')}</option>
              <option value="NOT_DELIVERED">{t('st_NOT_DELIVERED')}</option>
              <option value="PARTIAL">{t('st_PARTIAL')}</option>
              <option value="DELIVERED">{t('st_DELIVERED')}</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              const localDate = (value: Date) => {
                const year = value.getFullYear();
                const month = String(value.getMonth() + 1).padStart(2, '0');
                const day = String(value.getDate()).padStart(2, '0');
                return `${year}-${month}-${day}`;
              };
              const delivery = new Date(now);
              delivery.setDate(delivery.getDate() + 2);
              setSDate(localDate(now));
              setSDeliveryDate(localDate(delivery));
              setSPaidAmount('0');
              setSErr('');
              setSKey(crypto.randomUUID());
              setCreateOpen(true);
            }}
            className={btnPrimary}
          >
            <i className="fa-solid fa-plus" aria-hidden="true" />
            <span>{t('btnNewStudentOrder')}</span>
          </button>
        </div>

        {loading ? (
          <LoadingState />
        ) : (
          <DataTable
            columns={[
              t('orderNumber'),
              t('studentName'),
              t('navTeachers'),
              { label: t('total'), num: true },
              { label: t('paid'), num: true },
              { label: t('remaining'), num: true },
              t('paymentStatus'),
              t('deliveryStatus'),
              '',
            ]}
            rows={orders.map(o => [
              <strong key={`n-${o.id}`}>{o.order_number || `SO-${o.id}`}</strong>,
              o.student_name,
              o.teacher,
              fmtMoney(o.total, t('currency')),
              fmtMoney(o.paid, t('currency')),
              fmtMoney(o.outstanding, t('currency')),
              <StatusBadge key={`p-${o.id}`} code={o.payment_status} />,
              <StatusBadge key={`d-${o.id}`} code={o.delivery_status} label={`${o.delivered}/${o.ordered - o.cancelled}`} />,
              <button key={`btn-${o.id}`} type="button" onClick={() => openDetail(o.id)} className={`${btnSecondary} !py-1 !px-2.5 !text-[12px]`}>
                {t('details')}
              </button>,
            ])}
          />
        )}
      </Card>

      {/* Create Student Order */}
      <Modal open={createOpen} title={t('btnNewStudentOrder')} onClose={() => setCreateOpen(false)} wide>
        <form onSubmit={submitCreate} className="flex flex-col gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('studentName')}</label>
              <input type="text" required value={sName} onChange={e => { setSName(e.target.value); setSKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('studentPhoneRequired')}</label>
              <input type="tel" required pattern="[0-9+\\-\\s()]{5,40}" value={sPhone} onChange={e => { setSPhone(e.target.value); setSKey(crypto.randomUUID()); }} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={sDate} onChange={e => setSDate(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{lang === 'ar' ? 'تاريخ التسليم' : 'Delivery date'}</label>
              <input type="date" value={sDeliveryDate} onChange={e => setSDeliveryDate(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{lang === 'ar' ? 'المدفوع عند التسجيل' : 'Paid at registration'}</label>
              <input type="number" min="0" step="0.01" value={sPaidAmount} onChange={e => setSPaidAmount(e.target.value)} className={inputCls} />
            </div>
          </div>

          {(['EXTERNAL', 'TEACHER_BOOKLET'] as const).map(category => {
            const rows = sRows.map((row, index) => ({ row, index })).filter(entry => entry.row.category === category);
            return (
              <section key={category} className="flex flex-col gap-2">
                <h3 className="text-[14px] font-semibold m-0">{t(category === 'EXTERNAL' ? 'externalBooksSection' : 'teacherBookletsSection')}</h3>
                {rows.map(({ row, index }) => {
                  const catalog: StudentCatalogBook[] = category === 'EXTERNAL'
                    ? filterExternalBooks(externalBooks, row)
                    : bookletCatalog[`${row.teacherId}:${row.educationalStage}:${row.gradeYear}`] || [];
                  const book = catalog.find(item => String(item.id) === row.bookId);
                  const price = priceForRow(row);
                  return (
                    <div key={`${category}-${index}`} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)]">
                      {category === 'TEACHER_BOOKLET' ? (
                        <div className="sm:col-span-3 flex flex-col gap-1">
                          <label className="text-[12px] font-medium">{t('teacherName')}</label>
                          <select value={row.teacherId} onChange={event => setBookletTeacher(index, event.target.value)} className={inputCls}>
                            <option value="">{t('chooseTeacher')}</option>
                            {teachers.filter(teacher => teacher.is_active).map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
                          </select>
                        </div>
                      ) : (
                        <>
                          <div className="sm:col-span-2 flex flex-col gap-1">
                            <label className="text-[12px] font-medium">{t('educationalStage')}</label>
                            <select value={row.educationalStage} onChange={event => {
                              const next = [...sRows];
                              next[index] = { ...row, educationalStage: event.target.value, gradeYear: '', subjectName: '', bookId: '', orientation: '' };
                              setSRows(next); setSKey(crypto.randomUUID());
                            }} className={inputCls}>
                              <option value="">{t('chooseStage')}</option>
                              {[...new Set(externalBooks.map(item => item.educational_stage).filter(Boolean))].map(stage => <option key={stage} value={stage}>{t(`stage_${stage}`)}</option>)}
                            </select>
                          </div>
                        </>
                      )}
                      <div className="sm:col-span-2 flex flex-col gap-1">
                        <label className="text-[12px] font-medium">{t('grade')}</label>
                        <select
                          value={category === 'TEACHER_BOOKLET' ? (row.educationalStage && row.gradeYear ? `${row.educationalStage}|${row.gradeYear}` : '') : row.gradeYear}
                          disabled={category === 'TEACHER_BOOKLET' ? !row.teacherId : !row.educationalStage}
                          onChange={event => {
                            if (category === 'TEACHER_BOOKLET') {
                              setBookletGrade(index, event.target.value);
                              return;
                            }
                            const next = [...sRows];
                            next[index] = { ...row, gradeYear: event.target.value, subjectName: '', bookId: '', orientation: '' };
                            setSRows(next); setSKey(crypto.randomUUID());
                          }}
                          className={inputCls}
                        >
                          <option value="">{t('chooseGrade')}</option>
                          {(category === 'TEACHER_BOOKLET'
                            ? bookletGrades[row.teacherId] || []
                            : [...new Set(externalBooks.filter(item => item.educational_stage === row.educationalStage).map(item => item.grade_year).filter(Boolean))]
                              .map(gradeYear => ({ educational_stage: row.educationalStage, grade_year: gradeYear })))
                            .map(option => {
                              const value = category === 'TEACHER_BOOKLET' ? `${option.educational_stage}|${option.grade_year}` : option.grade_year;
                              return <option key={value} value={value}>{category === 'TEACHER_BOOKLET' ? `${t(`stage_${option.educational_stage}`)} · ` : ''}{t(`grade_${option.grade_year}`)}</option>;
                            })}
                        </select>
                      </div>
                      {category === 'EXTERNAL' ? (
                        <div className="sm:col-span-2 flex flex-col gap-1">
                          <label className="text-[12px] font-medium">{t('subject')}</label>
                          <select value={row.subjectName} disabled={!row.educationalStage || !row.gradeYear} onChange={event => {
                            const next = [...sRows];
                            next[index] = { ...row, subjectName: event.target.value, bookId: '', orientation: '' };
                            setSRows(next); setSKey(crypto.randomUUID());
                          }} className={inputCls}>
                            <option value="">{t('chooseSubject')}</option>
                            {[...new Set(externalBooks.filter(item => item.educational_stage === row.educationalStage && item.grade_year === row.gradeYear).map(item => item.subject_name).filter(Boolean))].map(subject => <option key={subject} value={subject}>{subject}</option>)}
                          </select>
                        </div>
                      ) : null}
                      <div className={`flex flex-col gap-1 ${category === 'EXTERNAL' ? 'sm:col-span-3' : 'sm:col-span-4'}`}>
                        <label className="text-[12px] font-medium">{t(category === 'EXTERNAL' ? 'externalBookLabel' : 'teacherBookletLabel')}</label>
                        <select
                          value={row.bookId}
                          disabled={category === 'TEACHER_BOOKLET' ? !row.teacherId || !row.educationalStage || !row.gradeYear : !row.educationalStage || !row.gradeYear || !row.subjectName}
                          onChange={event => {
                            const next = [...sRows];
                            next[index] = { ...row, bookId: event.target.value, orientation: '' };
                            setSRows(next); setSKey(crypto.randomUUID());
                          }}
                          className={inputCls}
                        >
                          <option value="">{t(category === 'EXTERNAL' ? 'chooseExternalBook' : 'chooseTeacherBooklet')}</option>
                          {catalog.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                        </select>
                      </div>
                      {category === 'EXTERNAL' ? (
                        <div className="sm:col-span-2 flex flex-col gap-1">
                          <label className="text-[12px] font-medium">{t('orientation')}</label>
                          <select value={row.orientation} disabled={!row.bookId} onChange={event => {
                            const next = [...sRows];
                            next[index] = { ...row, orientation: event.target.value };
                            setSRows(next); setSKey(crypto.randomUUID());
                          }} className={inputCls}>
                            <option value="">{t('selectOrientation')}</option>
                            <option value="PORTRAIT">{t('portrait')}</option>
                            <option value="LANDSCAPE">{t('landscape')}</option>
                          </select>
                        </div>
                      ) : null}
                      <div className="sm:col-span-2 flex flex-col gap-1">
                        <label className="text-[12px] font-medium">{t('quantity')}</label>
                        <input type="number" min={1} required value={row.quantity} onChange={event => {
                          const next = [...sRows];
                          next[index] = { ...row, quantity: Number(event.target.value || 1) };
                          setSRows(next);
                          setSKey(crypto.randomUUID());
                        }} className={inputCls} />
                      </div>
                      <div className="sm:col-span-2 flex flex-col gap-1">
                        <label className="text-[12px] font-medium">{t('unitPrice')}</label>
                        <input readOnly value={price == null ? t('priceNotConfigured') : fmtMoney(price, t('currency'))} className={`${inputCls} !bg-[var(--bg-section)]`} />
                        {book && price == null ? <span className="text-[11px] text-[var(--status-error)]">{category === 'EXTERNAL' && row.orientation ? t('bookPriceUnavailable') : ''}</span> : null}
                      </div>
                      <div className="sm:col-span-1">
                        <button type="button" onClick={() => { setSRows(sRows.filter((_, rowIndex) => rowIndex !== index)); setSKey(crypto.randomUUID()); }} className={`${btnGhost} !text-[var(--status-error)]`} aria-label={t('delete')}>
                          <i className="fa-regular fa-trash-can" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
                <div>
                  <button type="button" onClick={() => { setSRows([...sRows, { category, bookId: '', orientation: '', quantity: 1, educationalStage: '', gradeYear: '', subjectName: '', teacherId: '' }]); setSKey(crypto.randomUUID()); }} className={`${btnSecondary} !py-1.5 !text-[12.5px]`}>
                    <i className="fa-solid fa-plus" aria-hidden="true" />
                    <span>{t(category === 'EXTERNAL' ? 'addExternalBook' : 'addTeacherBooklet')}</span>
                  </button>
                </div>
              </section>
            );
          })}

          {sFreeRows.length ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-[14px] font-semibold m-0">{t('freePrintingItems')}</h3>
              {sFreeRows.map((row, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end p-2.5 rounded-[10px] bg-[var(--bg-app)] border border-[var(--border)]">
                  <div className="sm:col-span-6 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('description')}</label>
                    <input type="text" value={row.description} onChange={e => {
                      const next = [...sFreeRows]; next[idx] = { ...row, description: e.target.value }; setSFreeRows(next); setSKey(crypto.randomUUID());
                    }} className={inputCls} placeholder={t('freePrintDescriptionPlaceholder')} />
                  </div>
                  <div className="sm:col-span-2 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('quantity')}</label>
                    <input type="number" min={1} required value={row.quantity} onChange={e => {
                      const next = [...sFreeRows]; next[idx] = { ...row, quantity: Number(e.target.value || 1) }; setSFreeRows(next); setSKey(crypto.randomUUID());
                    }} className={inputCls} />
                  </div>
                  <div className="sm:col-span-3 flex flex-col gap-1">
                    <label className="text-[12px] font-medium">{t('freePrintPrice')}</label>
                    <input readOnly value={freePrintUnitPrice ? fmtMoney(freePrintUnitPrice, t('currency')) : t('priceNotConfigured')} className={`${inputCls} !bg-[var(--bg-section)]`} />
                    {!freePrintUnitPrice ? <span className="text-[11px] text-[var(--status-error)]">{t('freePrintPricingUnavailable')}</span> : null}
                  </div>
                  <button type="button" onClick={() => setSFreeRows(sFreeRows.filter((_, i) => i !== idx))} className={`${btnGhost} !text-[var(--status-error)]`} aria-label={t('delete')}>
                    <i className="fa-regular fa-trash-can" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <textarea rows={2} value={sNotes} onChange={e => setSNotes(e.target.value)} className={inputCls} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
            <button type="button" onClick={() => { setSFreeRows([...sFreeRows, { description: '', quantity: 1 }]); setSKey(crypto.randomUUID()); }} className={`${btnSecondary} !py-1.5 !text-[12.5px]`}>
              <i className="fa-solid fa-print" aria-hidden="true" />
              <span>{t('addFreePrintItem')}</span>
            </button>
            <div className="text-[16px] font-bold text-[var(--primary)] num">
              {t('total')}: {fmtMoney(calcTotal, t('currency'))}
            </div>
          </div>

          {sErr ? <div className="px-3 py-2 rounded-[8px] text-[13px] bg-[var(--status-error-bg)] text-[var(--status-error)]">{sErr}</div> : null}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={sBusy || hasMissingPrice} className={btnPrimary}>{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(detail)}
        title={detail ? `${detail.order_number || `SO-${detail.id}`} — ${detail.student_name}` : ''}
        onClose={() => {
          setDetail(null);
          setDelOpen(false);
        }}
        wide
        footer={
          <>
            {isStaffOrOwner && detail && Number(detail.outstanding) > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setPayAmt(detail.outstanding);
                  setPayMethod('CASH');
                  setPayDate('');
                  setPayRef('');
                  setPayNotes('');
                  setPayOpen(true);
                }}
                className={btnSecondary}
              >
                {t('partialPayment')}
              </button>
            ) : null}
            {isStaffOrOwner && detail && (detail.ordered - detail.cancelled - detail.delivered) > 0 ? (
              <button
                type="button"
                onClick={() => {
                  const first = (detail.items || []).find((i: any) => i.remaining > 0);
                  const firstFree = (detail.freePrinting || []).find((i: any) => i.remaining > 0);
                  setDelItemId(first ? String(first.id) : firstFree ? `fp:${firstFree.id}` : '');
                  setDelQty(String(first?.remaining || firstFree?.remaining || 1));
                  setDelDate('');
                  setDelNotes('');
                  setDelOpen(true);
                }}
                className={btnSecondary}
              >
                {t('partialDelivery')}
              </button>
            ) : null}
            {canReceive ? (
              <button
                type="button"
                onClick={() => {
                  setRecvMethod('CASH');
                  setRecvDate('');
                  setRecvRef('');
                  setRecvNotes('');
                  setRecvKey(crypto.randomUUID());
                  setRecvOpen(true);
                }}
                className={btnSuccess}
              >
                <i className="fa-solid fa-check" aria-hidden="true" />
                <span>{t('receiveBtn')}</span>
              </button>
            ) : null}
            {isOwner && detail && (detail.ordered - detail.cancelled - detail.delivered) > 0 ? (
              <button type="button" onClick={() => setCancelOpen(true)} className={btnDanger}>{t('cancelUndeliveredBtn')}</button>
            ) : null}
            {isOwner && detail && Number(detail.refund_due) > 0 ? (
              <button type="button" onClick={() => { setRefAmt(detail.refund_due); setRefMethod('CASH'); setRefNotes(''); setRefOpen(true); }} className={btnSecondary}>
                {t('refundStudentBtn')}
              </button>
            ) : null}
            <button type="button" onClick={() => { setDetail(null); setDelOpen(false); }} className={btnSecondary}>{t('close')}</button>
          </>
        }
      >
        {detail ? (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <KpiCard title={t('total')} value={fmtMoney(detail.total, t('currency'))} tone="primary" />
              <KpiCard title={t('paid')} value={fmtMoney(detail.paid, t('currency'))} tone="cash" />
              <KpiCard title={t('remaining')} value={fmtMoney(detail.outstanding, t('currency'))} tone="debt" />
              <KpiCard title={t('refundDue')} value={fmtMoney(detail.refund_due, t('currency'))} note={`${t('refunded')}: ${fmtMoney(detail.refunded, t('currency'))}`} tone="warn" />
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] m-0">
              {detail.teacher || t('freePrinting')} | {detail.student_phone || '—'} | {detail.delivered}/{detail.ordered - detail.cancelled}
              {detail.delivery_date ? ` | ${lang === 'ar' ? 'التسليم' : 'Delivery'}: ${fmtDate(detail.delivery_date, lang)}` : ''}
              {detail.invoice_number ? ` | ${detail.invoice_number}` : ''}
            </p>
            <DataTable
              columns={[t('studentOrderItem'), { label: t('quantity'), num: true }, { label: t('st_DELIVERED'), num: true }, { label: t('st_CANCELLED'), num: true }, { label: t('remaining'), num: true }, { label: t('fixedSellPrice'), num: true }]}
              rows={(detail.items || []).map((i: any) => [
                i.book_title,
                i.quantity,
                i.delivered,
                i.cancelled,
                i.remaining,
                fmtMoney(i.unit_sell_price, t('currency')),
              ])}
            />
            {detail.freePrinting?.length ? (
              <DataTable
                columns={[t('freePrintingItems'), { label: t('quantity'), num: true }, { label: t('delivered'), num: true }, { label: t('remaining'), num: true }, { label: t('unitPrice'), num: true }]}
                rows={detail.freePrinting.map((item: any) => [item.description, item.quantity, item.delivered, item.remaining, fmtMoney(item.unit_price, t('currency'))])}
              />
            ) : null}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <DataTable
                columns={[t('date'), { label: t('amount'), num: true }, t('method')]}
                rows={(detail.payments || []).map((p: any) => [
                  fmtDate(p.paid_at, lang),
                  fmtMoney(p.amount, t('currency')),
                  p.payment_method ? <StatusBadge key={p.id} code={p.payment_method} /> : '—',
                ])}
              />
              <DataTable
                columns={[t('studentOrderItem'), { label: t('quantity'), num: true }, t('date')]}
                rows={(detail.deliveries || []).map((d: any) => [
                  d.book_title,
                  d.quantity,
                  fmtDate(d.delivered_at, lang),
                ])}
              />
            </div>
            {detail.invoice_number ? (
              <button
                type="button"
                onClick={() => downloadPdf(`student-orders/${detail.id}/pdf`, `${detail.invoice_number || `SO-${detail.id}`}.pdf`).catch((err: any) => toast(err.message, 'error'))}
                className={btnSecondary}
              >
                {lang === 'ar' ? 'تحميل الفاتورة' : 'Download invoice'}
              </button>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Unified Receive Modal */}
      <Modal open={recvOpen} title={detail ? `${t('receiveTitle')}: ${detail.order_number || `SO-${detail.id}`}` : ''} onClose={() => setRecvOpen(false)}>
        <form onSubmit={submitReceive} className="flex flex-col gap-3.5">
          <div className="px-3.5 py-2.5 rounded-[8px] bg-[var(--primary-soft)] text-[var(--primary)] text-[13px]">
            {t('receiveNotice')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('method')}</label>
              <select value={recvMethod} onChange={e => setRecvMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHOD_CODES.map(c => <option key={c} value={c}>{t(`pm_${c}`)}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={recvDate} onChange={e => setRecvDate(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('reference')}</label>
              <input type="text" value={recvRef} onChange={e => setRecvRef(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('notes')}</label>
              <input type="text" value={recvNotes} onChange={e => setRecvNotes(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRecvOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" disabled={recvBusy} className={btnSuccess}>{t('receiveBtn')}</button>
          </div>
        </form>
      </Modal>

      {/* Partial Payment Modal */}
      <Modal open={payOpen} title={t('partialPayment')} onClose={() => setPayOpen(false)}>
        <form onSubmit={submitPay} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('amount')}</label>
              <input type="text" required value={payAmt} onChange={e => setPayAmt(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('method')}</label>
              <select value={payMethod} onChange={e => setPayMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHOD_CODES.map(c => <option key={c} value={c}>{t(`pm_${c}`)}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={payDate} onChange={e => setPayDate(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('reference')}</label>
              <input type="text" value={payRef} onChange={e => setPayRef(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <input type="text" value={payNotes} onChange={e => setPayNotes(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPayOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnPrimary}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>

      {/* Partial Delivery Modal */}
      <Modal open={delOpen && Boolean(detail)} title={t('partialDelivery')} onClose={() => setDelOpen(false)}>
        <form onSubmit={submitDeliver} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('book')}</label>
              <select
                required
                value={delItemId}
                onChange={e => setDelItemId(e.target.value)}
                className={inputCls}
              >
                <option value="">{t('chooseStudentOrderItem')}</option>
                {(detail?.items || []).filter((i: any) => i.remaining > 0).map((i: any) => <option key={`book-${i.id}`} value={i.id}>{i.book_title}</option>)}
                {(detail?.freePrinting || []).filter((i: any) => i.remaining > 0).map((i: any) => <option key={`fp-${i.id}`} value={`fp:${i.id}`}>{t('freePrinting')}: {i.description}</option>)}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('quantity')}</label>
              <input
                type="number"
                min={1}
                required
                value={delQty}
                onChange={e => setDelQty(e.target.value)}
                className={inputCls}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('date')}</label>
              <input type="date" value={delDate} onChange={e => setDelDate(e.target.value)} className={inputCls} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <input type="text" value={delNotes} onChange={e => setDelNotes(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDelOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnPrimary}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>

      {/* Cancel Undelivered Modal */}
      <Modal open={cancelOpen} title={t('cancelUndeliveredBtn')} onClose={() => setCancelOpen(false)}>
        <form onSubmit={submitCancel} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('reasonPrompt')}</label>
            <textarea required rows={2} value={cancelReason} onChange={e => setCancelReason(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCancelOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnDanger}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal open={refOpen} title={t('refundStudentBtn')} onClose={() => setRefOpen(false)}>
        <form onSubmit={submitRefund} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('amount')}</label>
              <input type="text" required value={refAmt} onChange={e => setRefAmt(e.target.value)} className={inputCls} />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-[13px] font-medium">{t('method')}</label>
              <select value={refMethod} onChange={e => setRefMethod(e.target.value)} className={inputCls}>
                {PAYMENT_METHOD_CODES.map(c => <option key={c} value={c}>{t(`pm_${c}`)}</option>)}
              </select>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[13px] font-medium">{t('notes')}</label>
            <input type="text" value={refNotes} onChange={e => setRefNotes(e.target.value)} className={inputCls} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRefOpen(false)} className={btnSecondary}>{t('cancelAction')}</button>
            <button type="submit" className={btnPrimary}>{t('confirmAction')}</button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}

export default function StudentOrdersPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <StudentOrdersContent />
    </Suspense>
  );
}

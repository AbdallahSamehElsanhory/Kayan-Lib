import { api, downloadCsv, getToken, getUser, setSession, clearSession, PAYMENT_METHOD_OPTIONS } from './api.js';
import { el, fmtMoney, fmtDate, fmtDateTime, badge, toast, openModal, closeModal, confirmDialog, renderTable, kpiCard, emptyIfNull } from './ui.js';

const state = {
  route: 'dashboard',
  user: getUser(),
  teachers: [],
  books: [],
  selectedTeacherId: null,
  teacherTab: 'overview',
  reportName: 'teachers-financial-summary',
};

const isOwner = () => state.user?.role === 'OWNER';
const isTeacher = () => state.user?.role === 'TEACHER';

const NAV = [
  { group: 'عام', items: [{ id: 'dashboard', label: 'لوحة التحكم', title: 'لوحة التحكم', sub: 'نظرة شاملة على الأرصدة والطلبات منفصلةً' }] },
  { group: 'الإدارة الأساسية', items: [
    { id: 'teachers', label: 'المدرسون', title: 'المدرسون', sub: 'إدارة المدرسين والأرصدة', hideForTeacher: true },
    { id: 'books', label: 'الكتب والمذكرات', title: 'الكتب والمذكرات', sub: 'الكتب المملوكة للمدرسين وأسعارها' },
  ]},
  { group: 'حسابات المدرسين', items: [
    { id: 'teacher-orders', label: 'طلبات المدرسين', title: 'طلبات المدرسين', sub: 'تُحسب كمديونية فورية على المدرس' },
    { id: 'teacher-payments', label: 'دفعات وتوزيعات المدرسين', title: 'دفعات المدرسين', sub: 'تسجيل الدفعات وتوزيعها على الطلبات' },
    { id: 'cash-account', label: 'الحساب النقدي', title: 'الحساب النقدي للمدرسين', sub: 'إيداعات وسحوبات منفصلة عن المديونية' },
  ]},
  { group: 'الطلاب والعمولات', items: [
    { id: 'student-orders', label: 'طلبات الطلاب', title: 'طلبات الطلاب', sub: 'إدارة طلبات الطلاب وتأكيد الاستلام', hideForTeacher: true },
    { id: 'commissions', label: 'عمولات المدرسين', title: 'عمولات المدرسين', sub: 'العمولات المعلقة والمؤكدة والمضافة للحساب' },
  ]},
  { group: 'المتابعة والإدارة', items: [
    { id: 'reports', label: 'التقارير والتصدير', title: 'مركز التقارير', sub: 'تقارير مالية قابلة للتصفية والتصدير', hideForTeacher: true },
    { id: 'audit-logs', label: 'سجل العمليات', title: 'سجل العمليات (التدقيق)', sub: 'تاريخ غير قابل للتعديل لجميع الإجراءات', owner: true },
    { id: 'users', label: 'المستخدمون', title: 'المستخدمون والصلاحيات', sub: 'إدارة حسابات المالك والموظفين والمدرسين', owner: true },
    { id: 'settings', label: 'الإعدادات وتيليجرام', title: 'إعدادات النظام وتيليجرام', sub: 'إعدادات المكتبة وإرسال تقارير تيليجرام', owner: true },
  ]},
];

const routeInfo = id => {
  for (const g of NAV) for (const it of g.items) if (it.id === id) return it;
  return NAV[0].items[0];
};

async function loadLookups() {
  const [tRes, bRes] = await Promise.all([api('teachers?pageSize=200'), api('books?pageSize=200')]);
  state.teachers = tRes.data || [];
  state.books = bRes.data || [];
}

function renderNav() {
  const nav = document.querySelector('#nav-menu');
  nav.replaceChildren(...NAV.map(g => {
    const visible = g.items.filter(it => (!it.owner || isOwner()) && (!it.hideForTeacher || !isTeacher()));
    if (!visible.length) return '';
    return el('div', {},
      el('div', { className: 'nav-section-label' }, g.group),
      ...visible.map(it => el('button', {
        type: 'button',
        className: `nav-item ${state.route === it.id ? 'active' : ''}`,
        onClick: () => navigate(it.id),
      }, it.label))
    );
  }));
}

function toggleSidebar(open) {
  document.querySelector('#sidebar').classList.toggle('open', open);
  document.querySelector('#sidebar-backdrop').hidden = !open;
}

async function navigate(id, opts = {}) {
  state.route = id;
  if (opts.teacherId) state.selectedTeacherId = String(opts.teacherId);
  if (opts.tab) state.teacherTab = opts.tab;
  const info = routeInfo(id);
  document.querySelector('#page-title').textContent = info.title;
  document.querySelector('#page-subtitle').textContent = info.sub;
  renderNav();
  toggleSidebar(false);
  const content = document.querySelector('#content');
  content.replaceChildren(el('div', { className: 'loading-bar' }, 'جارٍ تحميل البيانات...'));
  try {
    await loadLookups();
    const views = {
      dashboard: viewDashboard,
      teachers: viewTeachers,
      books: viewBooks,
      'teacher-orders': viewTeacherOrders,
      'teacher-payments': viewTeacherPayments,
      'cash-account': viewCashAccount,
      'student-orders': viewStudentOrders,
      commissions: viewCommissions,
      reports: viewReports,
      'audit-logs': viewAuditLogs,
      users: viewUsers,
      settings: viewSettings,
    };
    const node = await (views[id] || viewDashboard)();
    content.replaceChildren(node);
  } catch (err) {
    if (err.status === 401) { doLogout(true); return; }
    content.replaceChildren(el('div', { className: 'alert alert-error' }, err.message));
  }
}

// Helper for form modals with stable idempotency key per open
function openFormModal(title, fieldsNode, onSubmit, { submitLabel = 'حفظ', wide = false, notice = null } = {}) {
  let idemKey = crypto.randomUUID();
  const errBox = el('div', { className: 'alert alert-error', hidden: true, role: 'alert' });
  const btn = el('button', { type: 'submit', className: 'btn btn-primary' }, submitLabel);
  const form = el('form', { className: 'form-stack' },
    notice ? el('div', { className: 'alert alert-warn' }, notice) : null,
    fieldsNode,
    errBox,
    el('div', { className: 'modal-footer' },
      el('button', { type: 'button', className: 'btn btn-secondary', onClick: closeModal }, 'إلغاء'),
      btn
    )
  );
  form.addEventListener('input', () => { idemKey = crypto.randomUUID(); errBox.hidden = true; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    errBox.hidden = true;
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = 'جارٍ الحفظ...';
    try {
      await onSubmit(new FormData(form), idemKey, form);
      closeModal();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });
  openModal(title, form, { wide });
}

const activeTeachers = () => state.teachers.filter(t => t.is_active);
const activeBooks = (teacherId = null) => state.books.filter(b => b.is_active && (!teacherId || String(b.owner_teacher_id) === String(teacherId)));
const field = (label, input, hint = '') => el('div', { className: 'field' }, el('label', {}, label), input, hint ? el('span', { className: 'field-hint' }, hint) : null);
const teacherSelect = (name = 'teacherId', selected = '', onlyActive = true, includeAll = false) =>
  el('select', { name, required: !includeAll },
    includeAll ? el('option', { value: '' }, 'كل المدرسين') : el('option', { value: '' }, '— اختر المدرس —'),
    ...(onlyActive ? activeTeachers() : state.teachers).map(t =>
      el('option', { value: t.id, selected: String(t.id) === String(selected) }, t.name + (t.is_active ? '' : ' (معطّل)'))
    )
  );
const bookSelect = (name = 'bookId', selected = '', teacherId = null) =>
  el('select', { name, required: true },
    el('option', { value: '' }, '— اختر الكتاب —'),
    ...activeBooks(teacherId).map(b => el('option', { value: b.id, selected: String(b.id) === String(selected) }, `${b.title}${b.book_code ? ' [' + b.book_code + ']' : ''}`))
  );
const paymentMethodSelect = (name = 'paymentMethod', selected = 'CASH') =>
  el('select', { name, required: true },
    ...PAYMENT_METHOD_OPTIONS.map(([val, label]) => el('option', { value: val, selected: val === selected }, label))
  );

// ============================================================
// 1. DASHBOARD
// ============================================================
async function viewDashboard() {
  const { data: d } = await api('dashboard/summary');
  if (isTeacher()) {
    return el('div', { className: 'form-stack' },
      el('div', { className: 'alert alert-info' }, 'ملخص حسابك الشخصي في المكتبة — جميع الأرصدة منفصلة محاسبياً.'),
      el('div', { className: 'kpi-grid' },
        kpiCard('مديونية طلباتك للمكتبة', fmtMoney(d.teacher_order_debt_total), 'المتبقي من طلباتك غير الملغاة', 'debt'),
        kpiCard('دفعات غير موزعة', fmtMoney(d.teacher_unallocated_payments_total), 'دفعات مستلمة لم تُخصص لطلبات بعد', 'warn'),
        kpiCard('الرصيد النقدي المنفصل', fmtMoney(d.teacher_cash_account_balance_total), 'حساب مستقل عن المديونية', 'cash'),
        kpiCard('عمولات مؤكدة غير موزعة', fmtMoney(d.confirmed_teacher_commissions_total), 'عمولات طلبات مستلمة بانتظار التوزيع', 'comm'),
        kpiCard('عمولات معلقة (قيد الاستلام)', fmtMoney(d.pending_teacher_commissions_total), 'طلبات طلاب لم تُستلم بعد', 'student'),
        kpiCard('عمولات موزعة سابقاً', fmtMoney(d.credited_teacher_commissions_total), 'تمت إضافتها للحساب النقدي', 'cash'),
      ),
      el('div', { className: 'bento-card' },
        el('div', { className: 'quick-actions' },
          el('button', { className: 'btn btn-primary', onClick: () => modalCreateTeacherOrder(state.user.teacherId) }, '+ طلب جديد من كتبي'),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('books') }, 'عرض كتبي'),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('teacher-orders') }, 'طلباتي'),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('commissions') }, 'عمولاتي'),
        )
      )
    );
  }
  return el('div', { className: 'form-stack' },
    el('div', { className: 'alert alert-info' }, 'تنبيه محاسبي: الأرقام أدناه منفصلة محاسبياً ولا يتم دمج مديونية الطلبات مع الرصيد النقدي أو العمولات.'),
    el('div', { className: 'kpi-grid' },
      kpiCard('مديونية المدرسين للمكتبة', fmtMoney(d.teacher_order_debt_total), 'المتبقي من طلبات المدرسين غير الملغاة', 'debt'),
      kpiCard('دفعات مدرسين غير موزعة', fmtMoney(d.teacher_unallocated_payments_total), 'مستلمة ولم تُخصص لطلبات بعد', 'warn'),
      kpiCard('الرصيد النقدي للمدرسين', fmtMoney(d.teacher_cash_account_balance_total), 'حساب نقدي منفصل عن المديونية', 'cash'),
      kpiCard('عمولات مؤكدة غير موزعة', fmtMoney(d.confirmed_teacher_commissions_total), 'طلبات مستلمة لم تُضف للحساب النقدي بعد', 'comm'),
      kpiCard('عمولات معلقة (قيد الاستلام)', fmtMoney(d.pending_teacher_commissions_total), 'طلبات طلاب لم تُستلم بعد', 'student'),
      kpiCard('مستحقات تحصيل من الطلاب', fmtMoney(d.student_orders_outstanding_total), `إجمالي المبيعات: ${fmtMoney(d.student_orders_sales_total)}`, 'student'),
    ),
    el('div', { className: 'two-col' },
      el('div', { className: 'bento-card' },
        el('div', { className: 'bento-card-header' },
          el('div', {}, el('h3', { className: 'bento-card-title' }, 'آخر العمليات'), el('p', { className: 'bento-card-subtitle' }, 'أحدث 12 حركة مسجلة في النظام'))
        ),
        renderTable(
          ['العملية', 'المدرس', 'المستخدم', 'الوقت'],
          (d.recentActivity || []).map(l => [l.title || l.event_type, emptyIfNull(l.teacher_name), emptyIfNull(l.created_by), fmtDateTime(l.created_at)]),
          'لا توجد عمليات بعد', 'ابدأ بإضافة مدرس أو كتاب أو طلب جديد.'
        )
      ),
      el('div', { className: 'bento-card' },
        el('div', { className: 'bento-card-header' },
          el('div', {}, el('h3', { className: 'bento-card-title' }, 'إجراءات سريعة'), el('p', { className: 'bento-card-subtitle' }, 'الوصول المباشر لأكثر العمليات استخداماً'))
        ),
        el('div', { className: 'quick-actions' },
          el('button', { className: 'btn btn-primary', onClick: () => modalCreateTeacherOrder() }, '+ طلب مدرس'),
          el('button', { className: 'btn btn-secondary', onClick: () => modalRecordPayment() }, '+ دفعة مدرس'),
          el('button', { className: 'btn btn-secondary', onClick: () => modalCreateStudentOrder() }, '+ طلب طالب'),
          el('button', { className: 'btn btn-secondary', onClick: () => modalCashTx('DEPOSIT') }, '+ إيداع نقدي'),
          el('button', { className: 'btn btn-secondary', onClick: () => modalTeacherForm() }, '+ مدرس جديد'),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('commissions') }, 'مراجعة العمولات'),
        ),
        el('div', { style: 'margin-top:16px; display:grid; grid-template-columns:1fr 1fr; gap:10px' },
          el('div', { className: 'bento-card', style: 'padding:12px; background:var(--surface-muted)' },
            el('div', { className: 'kpi-label' }, 'مدرسون نشطون'),
            el('strong', { style: 'font-size:20px' }, d.active_teachers_count)
          ),
          el('div', { className: 'bento-card', style: 'padding:12px; background:var(--surface-muted)' },
            el('div', { className: 'kpi-label' }, 'كتب نشطة'),
            el('strong', { style: 'font-size:20px' }, d.active_books_count)
          ),
        )
      )
    )
  );
}

// ============================================================
// 2. TEACHERS (List + Detail Tabs + Pricing + Telegram)
// ============================================================
async function viewTeachers() {
  if (state.selectedTeacherId) return viewTeacherDetail(state.selectedTeacherId);
  let search = '';
  let statusFilter = '';
  const container = el('div', { className: 'form-stack' });
  const listWrap = el('div');

  const load = async () => {
    const qs = new URLSearchParams({ pageSize: '200' });
    if (search) qs.set('search', search);
    if (statusFilter) qs.set('status', statusFilter);
    const { data } = await api(`teachers?${qs}`);
    listWrap.replaceChildren(renderTable(
      ['المدرس', 'الهاتف', { label: 'مديونية الطلبات', num: true }, { label: 'دفعات غير موزعة', num: true }, { label: 'الرصيد النقدي', num: true }, { label: 'عمولات معلقة', num: true }, 'الحالة', ''],
      data.map(t => [
        el('button', { className: 'btn btn-ghost btn-sm', style: 'border:0;color:var(--primary);font-weight:700', onClick: () => { state.selectedTeacherId = t.id; state.teacherTab = 'overview'; navigate('teachers'); } }, t.name),
        emptyIfNull(t.phone_number),
        fmtMoney(t.order_debt),
        fmtMoney(t.unallocated_payments),
        fmtMoney(t.cash_balance),
        fmtMoney(t.pending_commission),
        badge(t.is_active ? 'PAID' : 'CANCELLED', t.is_active ? 'نشط' : 'معطّل'),
        el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => { state.selectedTeacherId = t.id; state.teacherTab = 'overview'; navigate('teachers'); } }, 'التفاصيل'),
          el('button', { className: 'btn btn-ghost btn-sm', onClick: () => modalTeacherForm(t) }, 'تعديل'),
        ),
      ]),
      'لا يوجد مدرسون', 'أضف أول مدرس لبدء تسجيل الطلبات والحسابات.'
    ));
  };

  const sInput = el('input', { type: 'search', placeholder: 'بحث بالاسم أو الهاتف...', onInput: e => { search = e.target.value.trim(); load(); } });
  const stSel = el('select', { onChange: e => { statusFilter = e.target.value; load(); } },
    el('option', { value: '' }, 'الكل'), el('option', { value: 'active' }, 'نشط فقط'), el('option', { value: 'inactive' }, 'معطّل فقط')
  );

  container.append(
    el('div', { className: 'bento-card' },
      el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
        el('div', { className: 'filter-row' }, sInput, stSel),
        el('button', { className: 'btn btn-primary', onClick: () => modalTeacherForm() }, '+ إضافة مدرس')
      ),
      listWrap
    )
  );
  await load();
  return container;
}

function modalTeacherForm(teacher = null) {
  openFormModal(
    teacher ? `تعديل بيانات المدرس: ${teacher.name}` : 'إضافة مدرس جديد',
    el('div', { className: 'form-grid' },
      field('اسم المدرس *', el('input', { name: 'name', required: true, value: teacher?.name || '' })),
      field('رقم الهاتف', el('input', { name: 'phone', value: teacher?.phone_number || '' })),
      field('واتساب', el('input', { name: 'whatsapp', value: teacher?.whatsapp_number || '' })),
      field('البريد الإلكتروني', el('input', { name: 'email', type: 'email', value: teacher?.email || '' })),
      field('ملاحظات', el('textarea', { name: 'notes' }, teacher?.notes || '')),
    ),
    async (fd, key) => {
      const payload = Object.fromEntries(fd);
      if (teacher) await api(`teachers/${teacher.id}`, { method: 'PATCH', body: payload });
      else await api('teachers', { body: payload, key });
      toast(teacher ? 'تم تعديل بيانات المدرس' : 'تمت إضافة المدرس بنجاح', 'success');
      navigate('teachers');
    }
  );
}

async function viewTeacherDetail(tid) {
  const { data: t } = await api(`teachers/${tid}`);
  const tabs = [
    ['overview', 'نظرة عامة'],
    ['orders', `الطلبات (${t.orders.length})`],
    ['payments', `الدفعات (${t.payments.length})`],
    ['account', `الحساب النقدي (${t.transactions.length})`],
    ['commissions', `العمولات (${t.commissions.length})`],
    ['books', `تسعير الكتب (${t.books.length})`],
  ];

  const tabBody = () => {
    switch (state.teacherTab) {
      case 'orders':
        return renderTable(['رقم الطلب', 'التاريخ', { label: 'الإجمالي', num: true }, { label: 'المسدد', num: true }, { label: 'المتبقي', num: true }, 'الحالة', ''],
          t.orders.map(o => [o.order_number, fmtDate(o.created_at), fmtMoney(o.total), fmtMoney(o.paid), fmtMoney(o.outstanding), badge(o.payment_status),
            el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalTeacherOrderDetail(o.order_id) }, 'فتح')]));
      case 'payments':
        return renderTable(['#', 'التاريخ', { label: 'المبلغ', num: true }, { label: 'الموزع', num: true }, { label: 'غير موزع', num: true }, 'الحالة', ''],
          t.payments.map(p => [p.id, fmtDate(p.occurred_at), fmtMoney(p.amount), fmtMoney(p.allocated), fmtMoney(p.unallocated), badge(p.allocation_status),
            Number(p.unallocated) > 0 ? el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalAllocatePayment(p.id) }, 'توزيع') : el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalPaymentDetail(p.id) }, 'تفاصيل')]));
      case 'account':
        return renderTable(['#', 'النوع', 'التاريخ', { label: 'المبلغ', num: true }, 'ملاحظات'],
          t.transactions.map(x => [x.id, badge(x.transaction_type), fmtDate(x.occurred_at), fmtMoney(x.amount), emptyIfNull(x.notes)]));
      case 'commissions':
        return renderTable(['#', 'الكتاب', 'الطالب', 'الكمية', { label: 'الصافي', num: true }, 'الحالة', ''],
          t.commissions.map(c => [c.id, c.book_title, c.student_name, c.quantity, fmtMoney(c.net), badge(c.status),
            isOwner() && c.status === 'PENDING' ? el('button', { className: 'btn btn-success btn-sm', onClick: () => creditSingleCommission(c) }, 'إضافة للحساب') : '']));
      case 'books':
        return el('div', { className: 'form-stack' },
          el('div', { className: 'toolbar' }, el('span', { className: 'field-hint' }, 'تغيير الأسعار هنا يطبق على الطلبات الجديدة فقط ولا يغير السجلات التاريخية.'),
            el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalTeacherBookForm(t.id) }, '+ تسعير كتاب')),
          renderTable(['الكتاب', { label: 'سعر المكتبة (للمدرس)', num: true }, { label: 'سعر بيع الطالب', num: true }, { label: 'عمولة النسخة', num: true }, 'الحالة', ''],
            t.books.map(tb => [tb.book_title, fmtMoney(tb.library_price), fmtMoney(tb.student_sell_price), fmtMoney(tb.teacher_commission_per_copy),
              badge(tb.is_active ? 'PAID' : 'CANCELLED', tb.is_active ? 'نشط' : 'غير نشط'),
              el('div', { className: 'row-actions' },
                el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalTeacherBookForm(t.id, tb) }, 'تعديل'),
                tb.is_active ? el('button', { className: 'btn btn-ghost btn-sm btn-danger-text', onClick: async () => {
                  if (!(await confirmDialog('إلغاء تسعير', `تعطيل تسعير "${tb.book_title}" لهذا المدرس؟`, 'تعطيل', true))) return;
                  await api(`teachers/${t.id}/books/${tb.id}`, { method: 'DELETE' });
                  toast('تم التعطيل', 'success'); navigate('teachers');
                } }, 'تعطيل') : '')]))
        );
      default:
        return el('div', { className: 'form-stack' },
          t.notes ? el('div', { className: 'alert alert-info' }, `ملاحظات: ${t.notes}`) : null,
          t.recoveries?.length ? el('div', { className: 'alert alert-warn' }, `يوجد مبالغ مستحقة الاسترداد من هذا المدرس بقيمة إجمالية: ${fmtMoney(t.recovery_due)}`) : null,
          renderTable(['العملية', 'المستخدم', 'الوقت'],
            (t.logs || []).slice(0, 15).map(l => [l.title || l.event_type, emptyIfNull(l.created_by), fmtDateTime(l.created_at)]),
            'لا توجد عمليات مسجلة لهذا المدرس بعد.')
        );
    }
  };

  return el('div', { className: 'form-stack' },
    el('div', { className: 'bento-card' },
      el('div', { className: 'toolbar' },
        el('div', {},
          el('button', { className: 'btn btn-ghost btn-sm', onClick: () => { state.selectedTeacherId = null; navigate('teachers'); } }, '→ العودة للقائمة'),
          el('h2', { style: 'margin:8px 0 2px; font-size:20px' }, t.name, ' ', badge(t.is_active ? 'PAID' : 'CANCELLED', t.is_active ? 'نشط' : 'معطّل')),
          el('p', { className: 'bento-card-subtitle' }, `الهاتف: ${emptyIfNull(t.phone_number)} | واتساب: ${emptyIfNull(t.whatsapp_number)}`)
        ),
        el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalTeacherForm(t) }, 'تعديل'),
          isOwner() ? el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalTelegramPreview(t.id, t.name) }, 'إرسال تفاصيل حساب المدرس') : null,
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalCreateTeacherOrder(t.id) }, '+ طلب مدرس'),
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalRecordPayment(t.id) }, '+ دفعة'),
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalCashTx('DEPOSIT', t.id) }, '+ إيداع'),
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalCashTx('WITHDRAWAL', t.id) }, '- سحب'),
          el('button', { className: `btn btn-sm ${t.is_active ? 'btn-ghost btn-danger-text' : 'btn-success'}`, onClick: async () => {
            const act = t.is_active ? 'deactivate' : 'reactivate';
            if (!(await confirmDialog(t.is_active ? 'تعطيل المدرس' : 'إعادة تفعيل المدرس', t.is_active ? 'سيتم منع إنشاء طلبات جديدة مع الحفاظ على كامل السجل المالي.' : 'سيُسمح بإنشاء طلبات جديدة لهذا المدرس.', 'تأكيد', t.is_active))) return;
            await api(`teachers/${t.id}/${act}`, { method: 'POST' });
            toast('تم تحديث حالة المدرس', 'success'); navigate('teachers');
          } }, t.is_active ? 'تعطيل' : 'تفعيل')
        )
      )
    ),
    el('div', { className: 'kpi-grid' },
      kpiCard('مديونية طلبات المدرس', fmtMoney(t.order_debt), 'المستحق للمكتبة من طلبات المدرس', 'debt'),
      kpiCard('دفعات غير موزعة', fmtMoney(t.unallocated_payments), 'متاحة للتوزيع على الطلبات المفتوحة', 'warn'),
      kpiCard('الرصيد النقدي المنفصل', fmtMoney(t.cash_balance), 'حساب مستقل عن مديونية الطلبات', 'cash'),
      kpiCard('عمولات مؤكدة غير موزعة', fmtMoney(t.confirmed_commission), 'من طلبات طلاب تم استلامها', 'comm'),
      kpiCard('عمولات معلقة (قيد الاستلام)', fmtMoney(t.pending_commission), 'طلبات طلاب لم تُستلم بعد', 'student'),
      kpiCard('عمولات موزعة تاريخياً', fmtMoney(t.credited_commission), 'تمت إضافتها للحساب سابقاً', 'cash'),
    ),
    el('div', { className: 'bento-card' },
      el('div', { className: 'tabs' }, ...tabs.map(([id, label]) =>
        el('button', { className: `tab-btn ${state.teacherTab === id ? 'active' : ''}`, onClick: () => { state.teacherTab = id; navigate('teachers'); } }, label)
      )),
      tabBody()
    )
  );
}

function modalTeacherBookForm(teacherId, tb = null) {
  openFormModal(
    tb ? 'تعديل تسعير الكتاب للمدرس' : 'إضافة تسعير كتاب للمدرس',
    el('div', { className: 'form-grid' },
      field('الكتاب *', bookSelect('bookId', tb?.book_id || '')),
      field('سعر المكتبة (على المدرس) *', el('input', { name: 'libraryPrice', required: true, value: tb?.library_price ?? '0' })),
      field('سعر البيع للطالب *', el('input', { name: 'studentSellPrice', required: true, value: tb?.student_sell_price ?? '0' })),
      field('عمولة المدرس للنسخة *', el('input', { name: 'teacherCommissionPerCopy', required: true, value: tb?.teacher_commission_per_copy ?? '0' })),
      field('ملاحظات', el('input', { name: 'notes', value: tb?.notes || '' })),
    ),
    async fd => {
      await api(`teachers/${teacherId}/books`, { body: Object.fromEntries(fd) });
      toast('تم حفظ اتفاقية التسعير', 'success');
      navigate('teachers');
    }
  );
}

// ============================================================
// 3. BOOKS (Strictly owned by registered teacher, fixed prices at creation)
// ============================================================
async function viewBooks() {
  let search = '';
  const listWrap = el('div');
  const load = async () => {
    const qs = new URLSearchParams({ pageSize: '200' });
    if (search) qs.set('search', search);
    const { data } = await api(`books?${qs}`);
    listWrap.replaceChildren(renderTable(
      ['الكود', 'عنوان الكتاب', 'المؤلف', 'الناشر', 'المدرس المالك', { label: 'سعر المكتبة', num: true }, { label: 'سعر البيع', num: true }, 'الحالة', ''],
      data.map(b => [
        el('strong', { className: 'ltr' }, emptyIfNull(b.book_code)),
        el('strong', {}, b.title),
        emptyIfNull(b.author),
        emptyIfNull(b.publisher),
        b.owner_teacher_name ? b.owner_teacher_name : badge('REVERSED', 'غير محدد'),
        b.library_price !== null ? fmtMoney(b.library_price) : '—',
        b.selling_price !== null ? fmtMoney(b.selling_price) : '—',
        badge(b.is_active ? 'PAID' : 'CANCELLED', b.is_active ? 'نشط' : 'معطّل'),
        isTeacher() ? '' : el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalBookForm(b) }, 'تعديل'),
          isOwner() ? el('button', { className: 'btn btn-ghost btn-sm', onClick: () => modalBookPricing(b) }, 'التسعير') : null,
          isOwner() && !b.owner_teacher_id ? el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalAssignBookOwner(b) }, 'تحديد المالك') : null,
          el('button', { className: `btn btn-sm ${b.is_active ? 'btn-ghost btn-danger-text' : 'btn-success'}`, onClick: async () => {
            await api(`books/${b.id}/${b.is_active ? 'deactivate' : 'reactivate'}`, { method: 'POST' });
            toast('تم تحديث حالة الكتاب', 'success'); navigate('books');
          } }, b.is_active ? 'تعطيل' : 'تفعيل')
        ),
      ]),
      'لا توجد كتب', isTeacher() ? 'لا توجد كتب مسجلة باسمك حالياً.' : 'أضف الكتب والمذكرات للبدء.'
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' }, el('input', { type: 'search', placeholder: 'بحث بالعنوان أو الكود أو المؤلف...', onInput: e => { search = e.target.value.trim(); load(); } })),
      !isTeacher() ? el('button', { className: 'btn btn-primary', onClick: () => {
        if (!activeTeachers().length) { toast('لا يمكن إضافة كتاب قبل تسجيل مدرس واحد على الأقل في النظام.', 'error'); return; }
        modalBookForm();
      } }, '+ إضافة كتاب') : null
    ),
    listWrap
  );
}

function modalBookForm(book = null) {
  if (!book) {
    // Creation form: includes Owner Teacher (required), Author, Publisher, Book Code, Selling Price, Library Price, and Teacher Commission (visible ONLY on creation)
    const libIn = el('input', { name: 'libraryPrice', required: true, placeholder: '50.00', value: '0.00' });
    const sellIn = el('input', { name: 'sellingPrice', required: true, placeholder: '65.00', value: '0.00' });
    const commIn = el('input', { name: 'teacherCommission', required: true, placeholder: '15.00', value: '0.00' });

    const syncFromPrices = () => {
      const lib = Number(libIn.value);
      const sell = Number(sellIn.value);
      if (Number.isFinite(lib) && Number.isFinite(sell)) {
        commIn.value = Math.max(0, sell - lib).toFixed(2);
      }
    };
    const syncFromCommission = () => {
      const lib = Number(libIn.value);
      const comm = Number(commIn.value);
      if (Number.isFinite(lib) && Number.isFinite(comm) && comm >= 0) {
        sellIn.value = (lib + comm).toFixed(2);
      }
    };
    libIn.addEventListener('input', syncFromPrices);
    sellIn.addEventListener('input', syncFromPrices);
    commIn.addEventListener('input', syncFromCommission);

    openFormModal(
      'إضافة كتاب جديد',
      el('div', { className: 'form-grid' },
        field('عنوان الكتاب *', el('input', { name: 'title', required: true })),
        field('كود الكتاب (فريد) *', el('input', { name: 'bookCode', required: true, placeholder: 'BK-101' })),
        field('المؤلف *', el('input', { name: 'author', required: true })),
        field('الناشر *', el('input', { name: 'publisher', required: true })),
        field('المدرس المالك *', teacherSelect('ownerTeacherId')),
        field('الطبعة', el('input', { name: 'edition' })),
        field('سعر المكتبة (جنيه) *', libIn),
        field('سعر البيع للطالب (جنيه) *', sellIn),
        field('عمولة المدرس للنسخة (جنيه) *', commIn, 'تعديل العمولة يعدّل سعر البيع تلقائياً مع ثبات سعر المكتبة'),
        field('وصف / ملاحظات', el('textarea', { name: 'description' })),
      ),
      async (fd, key) => {
        await api('books', { body: Object.fromEntries(fd), key });
        toast('تمت إضافة الكتاب وتثبيت أسعاره بنجاح', 'success');
        navigate('books');
      },
      { wide: true, notice: 'تصبح الأسعار ثابتة بمجرد إنشاء الكتاب وتُحفظ تلقائياً في الطلبات الجديدة.' }
    );
    return;
  }

  // Edit metadata only (no commission field, no silent price overwrite)
  openFormModal(
    `تعديل بيانات الكتاب: ${book.title}`,
    el('div', { className: 'form-grid' },
      field('عنوان الكتاب *', el('input', { name: 'title', required: true, value: book.title || '' })),
      field('كود الكتاب *', el('input', { name: 'bookCode', required: true, value: book.book_code || '' })),
      field('المؤلف *', el('input', { name: 'author', required: true, value: book.author || '' })),
      field('الناشر *', el('input', { name: 'publisher', required: true, value: book.publisher || '' })),
      field('الطبعة', el('input', { name: 'edition', value: book.edition || '' })),
      field('وصف / ملاحظات', el('textarea', { name: 'description' }, book.description || '')),
    ),
    async fd => {
      await api(`books/${book.id}`, { method: 'PATCH', body: Object.fromEntries(fd) });
      toast('تم تعديل بيانات الكتاب', 'success');
      navigate('books');
    }
  );
}

function modalBookPricing(book) {
  const libIn = el('input', { name: 'libraryPrice', required: true, value: book.library_price ?? '0.00' });
  const sellIn = el('input', { name: 'sellingPrice', required: true, value: book.selling_price ?? '0.00' });
  openFormModal(
    `تحديث تسعير الكتاب للطلبات الجديدة: ${book.title}`,
    el('div', { className: 'form-grid' },
      field('سعر المكتبة (جنيه) *', libIn),
      field('سعر البيع للطالب (جنيه) *', sellIn),
    ),
    async fd => {
      await api(`books/${book.id}/pricing`, { method: 'PATCH', body: Object.fromEntries(fd) });
      toast('تم تحديث التسعير للطلبات الجديدة فقط', 'success');
      navigate('books');
    },
    { notice: 'هذا التحديث يطبق على الطلبات المستقبلية فقط ولا يغير أسعار أو عمولات الطلبات التاريخية.' }
  );
}

function modalAssignBookOwner(book) {
  openFormModal(
    `تحديد المدرس المالك للكتاب: ${book.title}`,
    field('المدرس المالك *', teacherSelect('ownerTeacherId')),
    async fd => {
      await api(`books/${book.id}/assign-owner`, { method: 'POST', body: Object.fromEntries(fd) });
      toast('تم ربط الكتاب بالمدرس المالك', 'success');
      navigate('books');
    }
  );
}

// ============================================================
// 4. TEACHER ORDERS
// ============================================================
async function viewTeacherOrders() {
  let fTeacher = '', fStatus = '';
  const wrap = el('div');
  const load = async () => {
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fTeacher) qs.set('teacherId', fTeacher);
    if (fStatus) qs.set('paymentStatus', fStatus);
    const { data } = await api(`teacher-orders?${qs}`);
    wrap.replaceChildren(renderTable(
      ['رقم الطلب', 'المدرس', 'التاريخ', { label: 'الإجمالي', num: true }, { label: 'المسدد', num: true }, { label: 'المتبقي', num: true }, 'الحالة', ''],
      data.map(o => [
        el('strong', {}, o.order_number || `TO-${o.order_id}`), o.teacher_name, fmtDate(o.created_at),
        fmtMoney(o.total), fmtMoney(o.paid), fmtMoney(o.outstanding), badge(o.payment_status),
        el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalTeacherOrderDetail(o.order_id) }, 'التفاصيل')
      ]),
      'لا توجد طلبات مدرسين'
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' },
        !isTeacher() ? (() => { const sel = teacherSelect('t', '', false, true); sel.onchange = e => { fTeacher = e.target.value; load(); }; return sel; })() : null,
        el('select', { onChange: e => { fStatus = e.target.value; load(); } },
          el('option', { value: '' }, 'كل الحالات'),
          el('option', { value: 'UNPAID' }, 'غير مدفوع'),
          el('option', { value: 'PARTIAL' }, 'جزئي'),
          el('option', { value: 'PAID' }, 'مدفوع'),
          el('option', { value: 'CANCELLED' }, 'ملغى'),
        )
      ),
      el('button', { className: 'btn btn-primary', onClick: () => modalCreateTeacherOrder() }, '+ طلب مدرس جديد')
    ),
    wrap
  );
}

function modalCreateTeacherOrder(preTeacherId = '') {
  const effectivePre = isTeacher() ? String(state.user.teacherId) : preTeacherId;
  const rowsWrap = el('div', { className: 'items-list' });
  const totalOut = el('strong', { style: 'font-size:17px;color:var(--debt)' }, '0.00 جنيه');

  const getBook = id => state.books.find(b => String(b.id) === String(id));
  const currentTeacherId = () => (isTeacher() ? String(state.user.teacherId) : tSel.value);

  const calc = () => {
    let sum = 0;
    for (const row of rowsWrap.children) {
      const q = Number(row.querySelector('[name=quantity]').value || 0);
      const b = getBook(row.querySelector('[name=bookId]').value);
      const p = Number(b?.library_price || 0);
      if (q > 0 && p >= 0) sum += q * p;
    }
    totalOut.textContent = fmtMoney(sum);
  };

  const rebuildBookSelects = () => {
    const tid = currentTeacherId();
    for (const row of rowsWrap.children) {
      const oldSel = row.querySelector('[name=bookId]');
      const newSel = bookSelect('bookId', '', tid || '__none__');
      const priceOut = row.querySelector('[data-price]');
      newSel.onchange = () => {
        const b = getBook(newSel.value);
        priceOut.value = b ? fmtMoney(b.library_price) : '—';
        calc();
      };
      oldSel.replaceWith(newSel);
      priceOut.value = '—';
    }
    calc();
  };

  const addRow = () => {
    const tid = currentTeacherId();
    const bSel = bookSelect('bookId', '', tid || '__none__');
    const priceOut = el('input', { type: 'text', readOnly: true, value: '—', 'data-price': '1' });
    bSel.onchange = () => {
      const b = getBook(bSel.value);
      priceOut.value = b ? fmtMoney(b.library_price) : '—';
      calc();
    };
    const row = el('div', { className: 'item-row teacher-item' },
      field('الكتاب (المملوك للمدرس فقط) *', bSel),
      field('الكمية *', el('input', { name: 'quantity', type: 'number', min: '1', value: '1', required: true, onInput: calc })),
      field('سعر المكتبة المثبت', priceOut),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => { if (rowsWrap.children.length > 1) { row.remove(); calc(); } } }, 'حذف')
    );
    rowsWrap.append(row);
  };

  const tSel = isTeacher()
    ? el('input', { type: 'text', readOnly: true, value: state.teachers.find(t => String(t.id) === String(state.user.teacherId))?.name || 'حسابي' })
    : teacherSelect('teacherId', effectivePre);
  if (!isTeacher()) tSel.onchange = rebuildBookSelects;
  addRow();

  openFormModal(
    'إنشاء طلب مدرس جديد',
    el('div', { className: 'form-stack' },
      el('div', { className: 'form-grid' },
        field('المدرس *', tSel),
        field('تاريخ الطلب', el('input', { name: 'orderDate', type: 'date' })),
      ),
      rowsWrap,
      el('div', { className: 'toolbar' },
        el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: addRow }, '+ إضافة كتاب آخر'),
        el('div', {}, 'إجمالي المديونية الفورية: ', totalOut)
      ),
      field('ملاحظات', el('textarea', { name: 'notes' })),
    ),
    async (fd, key) => {
      const items = [...rowsWrap.children].map(r => ({
        bookId: r.querySelector('[name=bookId]').value,
        quantity: Number(r.querySelector('[name=quantity]').value),
      }));
      await api('teacher-orders', {
        body: { teacherId: isTeacher() ? state.user.teacherId : fd.get('teacherId'), orderDate: fd.get('orderDate'), notes: fd.get('notes'), items },
        key,
      });
      toast('تم تسجيل طلب المدرس وإضافته للمديونية', 'success');
      navigate(state.route);
    },
    { wide: true, submitLabel: 'تأكيد وحفظ الطلب', notice: 'يمكن طلب الكتب المملوكة لهذا المدرس فقط، ويتم احتساب السعر المثبت من النظام تلقائياً.' }
  );
}

async function modalTeacherOrderDetail(orderId) {
  const { data: o } = await api(`teacher-orders/${orderId}`);
  openModal(
    `تفاصيل طلب المدرس: ${o.order_number || 'TO-' + o.order_id}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard('الإجمالي', fmtMoney(o.total), '', 'comm'),
        kpiCard('المسدد والموزع', fmtMoney(o.paid), '', 'cash'),
        kpiCard('المتبقي', fmtMoney(o.outstanding), badge(o.payment_status).textContent, 'debt'),
      ),
      el('p', { className: 'bento-card-subtitle' }, `المدرس: ${o.teacher_name} | التاريخ: ${fmtDate(o.created_at)} | ملاحظات: ${emptyIfNull(o.notes)}`),
      el('h4', { style: 'margin:4px 0' }, 'الأصناف'),
      renderTable(['الكتاب', 'الكمية', { label: 'سعر النسخة', num: true }, { label: 'الإجمالي', num: true }],
        o.items.map(i => [i.book_title, i.quantity, fmtMoney(i.unit_price), fmtMoney(i.line_total)])),
      el('h4', { style: 'margin:4px 0' }, 'توزيعات الدفعات'),
      renderTable(['رقم الدفعة', 'التاريخ', { label: 'المبلغ', num: true }, 'الحالة', ''],
        o.allocations.map(a => [a.account_transaction_id, fmtDate(a.allocated_at), fmtMoney(a.amount),
          a.reversal_id ? badge('REVERSED', `معكوس (${a.reversal_reason})`) : badge('PAID', 'فعال'),
          isOwner() && !a.reversal_id ? el('button', { className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => modalReverseAllocation(a.account_transaction_id, a.id, a.amount, () => modalTeacherOrderDetail(orderId)) }, 'عكس التوزيع') : ''
        ]), 'لا توجد توزيعات بعد'),
    ),
    {
      wide: true,
      footer: [
        isOwner() && o.status !== 'CANCELLED' ? el('button', { className: 'btn btn-danger', onClick: () => modalCancelTeacherOrder(o.order_id) }, 'إلغاء الطلب') : null,
        el('button', { className: 'btn btn-secondary', onClick: closeModal }, 'إغلاق'),
      ],
    }
  );
}

function modalCancelTeacherOrder(orderId) {
  openFormModal('إلغاء طلب مدرس', field('سبب الإلغاء *', el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api('teacher-order-cancellations', { body: { orderId, reason: fd.get('reason') }, key });
    toast('تم إلغاء الطلب', 'success');
    navigate(state.route);
  }, { submitLabel: 'تأكيد الإلغاء', notice: 'لا يمكن إلغاء طلب عليه دفعات موزعة فعالة.' });
}

// ============================================================
// 5. TEACHER PAYMENTS & ALLOCATIONS
// ============================================================
async function viewTeacherPayments() {
  let fTeacher = '', fStatus = '';
  const wrap = el('div');
  const load = async () => {
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fTeacher) qs.set('teacherId', fTeacher);
    if (fStatus) qs.set('allocationStatus', fStatus);
    const { data } = await api(`teacher-payments?${qs}`);
    wrap.replaceChildren(renderTable(
      ['#', 'المدرس', 'التاريخ', { label: 'المستلم', num: true }, { label: 'الموزع', num: true }, { label: 'غير موزع', num: true }, 'الحالة', ''],
      data.map(p => [p.id, p.teacher_name, fmtDate(p.occurred_at), fmtMoney(p.amount), fmtMoney(p.allocated), fmtMoney(p.unallocated), badge(p.allocation_status),
        el('div', { className: 'row-actions' },
          !isTeacher() && Number(p.unallocated) > 0 ? el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalAllocatePayment(p.id) }, 'توزيع') : null,
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalPaymentDetail(p.id) }, 'تفاصيل')
        )]),
      'لا توجد دفعات مدرسين'
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' },
        !isTeacher() ? (() => { const sel = teacherSelect('t', '', false, true); sel.onchange = e => { fTeacher = e.target.value; load(); }; return sel; })() : null,
        el('select', { onChange: e => { fStatus = e.target.value; load(); } },
          el('option', { value: '' }, 'كل الحالات'),
          el('option', { value: 'UNALLOCATED' }, 'غير موزع'),
          el('option', { value: 'PARTIAL' }, 'موزع جزئياً'),
          el('option', { value: 'FULLY_ALLOCATED' }, 'موزع بالكامل'),
        )
      ),
      !isTeacher() ? el('button', { className: 'btn btn-primary', onClick: () => modalRecordPayment() }, '+ تسجيل دفعة مدرس') : null
    ),
    wrap
  );
}

function modalRecordPayment(preTeacherId = '') {
  openFormModal(
    'تسجيل دفعة من مدرس',
    el('div', { className: 'form-grid' },
      field('المدرس *', teacherSelect('teacherId', preTeacherId)),
      field('المبلغ المستلم (جنيه) *', el('input', { name: 'amount', required: true, placeholder: '1500.00' })),
      field('تاريخ الدفعة', el('input', { name: 'paymentDate', type: 'date' })),
      field('طريقة الدفع *', paymentMethodSelect('method', 'CASH')),
      field('رقم المرجع', el('input', { name: 'reference' })),
      field('ملاحظات', el('input', { name: 'notes' })),
    ),
    async (fd, key) => {
      const { data } = await api('teacher-payments', { body: Object.fromEntries(fd), key });
      toast('تم تسجيل الدفعة وأصبحت متاحة للتوزيع', 'success');
      navigate(state.route);
      if (await confirmDialog('توزيع الدفعة الآن؟', `تم تسجيل دفعة بقيمة ${fmtMoney(data.amount)}. هل تريد توزيعها على طلبات المدرس المفتوحة الآن؟`, 'توزيع الآن')) {
        modalAllocatePayment(data.id);
      }
    },
    { submitLabel: 'حفظ الدفعة', notice: 'تسجيل الدفعة لا يقلل المديونية تلقائياً حتى يتم توزيعها على الطلبات، ولا يؤثر على الرصيد النقدي المنفصل.' }
  );
}

async function modalAllocatePayment(paymentId) {
  const [{ data: p }, { data: orders }] = await Promise.all([
    api(`teacher-payments/${paymentId}`),
    api(`teacher-payments/${paymentId}`).then(r => api(`teacher-orders?teacherId=${r.data.teacher_id}&pageSize=200`)),
  ]);
  const openOrders = orders.filter(o => o.status !== 'CANCELLED' && Number(o.outstanding) > 0);
  if (!openOrders.length) { toast('لا توجد طلبات مفتوحة لهذا المدرس لتوزيع الدفعة عليها.', 'info'); return; }

  const inputs = new Map();
  const remLabel = el('strong', { style: 'color:var(--warn)' }, fmtMoney(p.unallocated));
  const updateRem = () => {
    let used = 0;
    for (const inp of inputs.values()) used += Number(inp.value || 0);
    remLabel.textContent = fmtMoney(Math.max(0, Number(p.unallocated) - used));
  };

  const rows = openOrders.map(o => {
    const inp = el('input', { type: 'text', placeholder: '0.00', style: 'width:110px', onInput: updateRem });
    inputs.set(o.order_id, inp);
    const fill = el('button', { type: 'button', className: 'btn btn-ghost btn-sm', onClick: () => {
      let other = 0;
      for (const [k, i] of inputs) if (k !== o.order_id) other += Number(i.value || 0);
      const avail = Math.max(0, Number(p.unallocated) - other);
      inp.value = Math.min(avail, Number(o.outstanding)).toFixed(2);
      updateRem();
    } }, 'تعبئة');
    return [o.order_number, fmtDate(o.created_at), fmtMoney(o.total), fmtMoney(o.outstanding), inp, fill];
  });

  openFormModal(
    `توزيع الدفعة #${p.id} — ${p.teacher_name}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'alert alert-info' }, 'المتاح للتوزيع: ', el('strong', {}, fmtMoney(p.unallocated)), ' | المتبقي بعد التوزيع: ', remLabel),
      renderTable(['رقم الطلب', 'التاريخ', { label: 'الإجمالي', num: true }, { label: 'المتبقي', num: true }, 'مبلغ التوزيع', ''], rows),
      field('ملاحظات التوزيع', el('input', { name: 'notes' }))
    ),
    async (fd, key) => {
      const allocations = [];
      for (const [teacherOrderId, inp] of inputs) {
        const val = inp.value.trim();
        if (val && Number(val) > 0) allocations.push({ teacherOrderId: String(teacherOrderId), amount: val });
      }
      if (!allocations.length) throw new Error('أدخل مبلغًا واحدًا على الأقل للتوزيع.');
      await api(`teacher-payments/${paymentId}/allocations`, { body: { allocations, notes: fd.get('notes') }, key });
      toast('تم توزيع الدفعة بنجاح', 'success');
      navigate(state.route);
    },
    { wide: true, submitLabel: 'تأكيد التوزيع' }
  );
}

async function modalPaymentDetail(paymentId) {
  const { data: p } = await api(`teacher-payments/${paymentId}`);
  openModal(`تفاصيل الدفعة #${p.id}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard('إجمالي الدفعة', fmtMoney(p.amount), '', 'comm'),
        kpiCard('الموزع', fmtMoney(p.allocated), '', 'cash'),
        kpiCard('غير موزع', fmtMoney(p.unallocated), '', 'warn'),
      ),
      renderTable(['الطلب', 'التاريخ', { label: 'المبلغ', num: true }, 'الحالة', ''],
        p.allocations.map(a => [a.order_number, fmtDate(a.allocated_at), fmtMoney(a.amount),
          a.reversal_id ? badge('REVERSED', `معكوس: ${a.reversal_reason}`) : badge('PAID', 'فعال'),
          isOwner() && !a.reversal_id ? el('button', { className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => modalReverseAllocation(p.id, a.id, a.amount, () => modalPaymentDetail(p.id)) }, 'عكس') : ''
        ]), 'لا توجد توزيعات لهذه الدفعة')
    ),
    { wide: true, footer: [Number(p.unallocated) > 0 ? el('button', { className: 'btn btn-primary', onClick: () => modalAllocatePayment(p.id) }, 'توزيع المتبقي') : null, el('button', { className: 'btn btn-secondary', onClick: closeModal }, 'إغلاق')] }
  );
}

function modalReverseAllocation(paymentId, allocId, amount, after) {
  openFormModal(`عكس توزيع بقيمة ${fmtMoney(amount)}`, field('سبب العكس *', el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api(`teacher-payments/${paymentId}/allocations/${allocId}/reverse`, { body: { reason: fd.get('reason') }, key });
    toast('تم عكس التوزيع وإعادة المبلغ للمتاح', 'success');
    if (after) await after(); else navigate(state.route);
  }, { submitLabel: 'تأكيد العكس', notice: 'لن يُحذف التوزيع القديم؛ سيتم إنشاء سجل عكسي مرتبط به للحفاظ على التدقيق.' });
}

// ============================================================
// 6. CASH ACCOUNT & RECOVERIES
// ============================================================
async function viewCashAccount() {
  const [{ data: txs }, { data: recs }] = await Promise.all([api('account-transactions'), api('recoveries')]);
  return el('div', { className: 'form-stack' },
    el('div', { className: 'bento-card' },
      el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
        el('div', {}, el('h3', { className: 'bento-card-title' }, 'حركات الحساب النقدي المنفصل'), el('p', { className: 'bento-card-subtitle' }, 'الإيداعات والسحوبات والعمولات المضافة — لا تؤثر على مديونية الطلبات.')),
        !isTeacher() ? el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-success', onClick: () => modalCashTx('DEPOSIT') }, '+ إيداع نقدي'),
          el('button', { className: 'btn btn-danger', onClick: () => modalCashTx('WITHDRAWAL') }, '- سحب نقدي'),
        ) : null
      ),
      renderTable(['#', 'المدرس', 'النوع', { label: 'المبلغ', num: true }, { label: 'الأثر', num: true }, 'التاريخ', 'ملاحظات', ''],
        txs.map(x => [x.id, x.teacher, badge(x.transaction_type), fmtMoney(x.amount), fmtMoney(x.balance_effect), fmtDate(x.occurred_at), emptyIfNull(x.notes),
          isOwner() && ['DEPOSIT', 'WITHDRAWAL'].includes(x.transaction_type) && !x.is_reversed && !x.reverses_transaction_id
            ? el('button', { className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => modalReverseTx(x.id, x.amount) }, 'عكس') : x.is_reversed ? badge('REVERSED', 'معكوسة') : '']),
        'لا توجد حركات نقدية بعد')
    ),
    recs.length ? el('div', { className: 'bento-card' },
      el('div', { className: 'bento-card-header' }, el('div', {}, el('h3', { className: 'bento-card-title' }, 'مبالغ مستحقة الاسترداد من المدرسين'), el('p', { className: 'bento-card-subtitle' }, 'ناتجة عن إلغاء طلبات بعد صرف وسحب العمولات'))),
      renderTable(['#', 'المدرس', { label: 'الأصل', num: true }, { label: 'المتبقي', num: true }, ''],
        recs.map(r => [r.id, r.teacher, fmtMoney(r.amount), fmtMoney(r.due),
          isOwner() ? el('div', { className: 'row-actions' },
            el('button', { className: 'btn btn-success btn-sm', onClick: () => modalSettleRecovery(r, 'CASH') }, 'تحصيل نقدي'),
            el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalSettleRecovery(r, 'ACCOUNT') }, 'خصم من الحساب'),
          ) : '']))
    ) : null
  );
}

function modalCashTx(type, preTeacherId = '') {
  const isDep = type === 'DEPOSIT';
  openFormModal(
    isDep ? 'إيداع في الحساب النقدي للمدرس' : 'سحب من الحساب النقدي للمدرس',
    el('div', { className: 'form-grid' },
      field('المدرس *', teacherSelect('teacherId', preTeacherId)),
      field('المبلغ (جنيه) *', el('input', { name: 'amount', required: true, placeholder: '200.00' })),
      field('طريقة الدفع *', paymentMethodSelect('method', 'CASH')),
      field('التاريخ', el('input', { name: 'date', type: 'date' })),
      field('المرجع', el('input', { name: 'reference' })),
      field('ملاحظات', el('input', { name: 'notes' })),
    ),
    async (fd, key) => {
      await api(isDep ? 'deposits' : 'withdrawals', { body: Object.fromEntries(fd), key });
      toast(isDep ? 'تم تسجيل الإيداع النقدي' : 'تم تسجيل السحب النقدي', 'success');
      navigate(state.route);
    },
    { submitLabel: isDep ? 'تأكيد الإيداع' : 'تأكيد السحب', notice: isDep ? 'الإيداع يزيد الرصيد النقدي المنفصل فقط ولا يقلل مديونية طلبات المدرس.' : 'السحب يخصم من الرصيد النقدي المنفصل ولا يغير مديونية الطلبات.' }
  );
}

function modalReverseTx(txId, amount) {
  openFormModal(`عكس حركة نقدية #${txId} (${fmtMoney(amount)})`, field('سبب العكس *', el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api(`account-transactions/${txId}/reverse`, { body: { reason: fd.get('reason') }, key });
    toast('تم تسجيل حركة العكس بنجاح', 'success');
    navigate(state.route);
  }, { submitLabel: 'تأكيد العكس', notice: 'تُنشأ حركة معاكسة جديدة مع بقاء الحركة الأصلية ظاهرة للتدقيق.' });
}

function modalSettleRecovery(r, source) {
  openFormModal(
    `تسوية استرداد من ${r.teacher} (${source === 'CASH' ? 'نقدي' : 'خصم من الحساب'})`,
    field('المبلغ (جنيه) *', el('input', { name: 'amount', required: true, value: r.due })),
    async (fd, key) => {
      await api('recovery-settlements', { body: { recoveryId: r.id, amount: fd.get('amount'), source }, key });
      toast('تم تسجيل تسوية الاسترداد', 'success');
      navigate(state.route);
    }
  );
}

// ============================================================
// 7. STUDENT ORDERS
// ============================================================
async function viewStudentOrders() {
  let fSearch = '', fPay = '', fDel = '';
  const wrap = el('div');
  const load = async () => {
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fSearch) qs.set('search', fSearch);
    if (fPay) qs.set('paymentStatus', fPay);
    if (fDel) qs.set('deliveryStatus', fDel);
    const { data } = await api(`student-orders?${qs}`);
    wrap.replaceChildren(renderTable(
      ['رقم الطلب', 'الطالب', 'المدرس', { label: 'الإجمالي', num: true }, { label: 'المدفوع', num: true }, { label: 'المتبقي', num: true }, 'السداد', 'التسليم', ''],
      data.map(o => [
        el('strong', {}, o.order_number || `SO-${o.id}`), o.student_name, o.teacher,
        fmtMoney(o.total), fmtMoney(o.paid), fmtMoney(o.outstanding),
        badge(o.payment_status), badge(o.delivery_status, `${o.delivered}/${o.ordered - o.cancelled}`),
        el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalStudentOrderDetail(o.id) }, 'التفاصيل')
      ]),
      'لا توجد طلبات طلاب'
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' },
        el('input', { type: 'search', placeholder: 'بحث بالطالب أو رقم الطلب...', onInput: e => { fSearch = e.target.value.trim(); load(); } }),
        el('select', { onChange: e => { fPay = e.target.value; load(); } }, el('option', { value: '' }, 'كل حالات السداد'), el('option', { value: 'UNPAID' }, 'غير مدفوع'), el('option', { value: 'PARTIAL' }, 'جزئي'), el('option', { value: 'PAID' }, 'مدفوع')),
        el('select', { onChange: e => { fDel = e.target.value; load(); } }, el('option', { value: '' }, 'كل حالات التسليم'), el('option', { value: 'NOT_DELIVERED' }, 'لم يُسلَّم'), el('option', { value: 'PARTIAL' }, 'جزئي'), el('option', { value: 'DELIVERED' }, 'تم التسليم')),
      ),
      el('button', { className: 'btn btn-primary', onClick: () => modalCreateStudentOrder() }, '+ طلب طالب جديد')
    ),
    wrap
  );
}

function modalCreateStudentOrder() {
  const rowsWrap = el('div', { className: 'items-list' });
  const sumOut = el('strong', { style: 'color:var(--student)' }, '0.00 جنيه');

  const getBook = id => state.books.find(b => String(b.id) === String(id));
  const calc = () => {
    let total = 0;
    for (const r of rowsWrap.children) {
      const q = Number(r.querySelector('[name=quantity]').value || 0);
      const b = getBook(r.querySelector('[name=bookId]').value);
      total += q * Number(b?.selling_price || 0);
    }
    sumOut.textContent = fmtMoney(total);
  };

  const tSel = teacherSelect('teacherId');
  const rebuildRows = () => {
    const tid = tSel.value || '__none__';
    for (const r of rowsWrap.children) {
      const oldSel = r.querySelector('[name=bookId]');
      const newSel = bookSelect('bookId', '', tid);
      const sp = r.querySelector('[data-sell-price]');
      newSel.onchange = () => {
        const b = getBook(newSel.value);
        sp.value = b ? fmtMoney(b.selling_price) : '—';
        calc();
      };
      oldSel.replaceWith(newSel);
      sp.value = '—';
    }
    calc();
  };

  const addRow = () => {
    const bSel = bookSelect('bookId', '', tSel.value || '__none__');
    const sp = el('input', { type: 'text', readOnly: true, value: '—', 'data-sell-price': '1' });
    bSel.onchange = () => {
      const b = getBook(bSel.value);
      sp.value = b ? fmtMoney(b.selling_price) : '—';
      calc();
    };
    const row = el('div', { className: 'item-row teacher-item' },
      field('الكتاب *', bSel),
      field('الكمية *', el('input', { name: 'quantity', type: 'number', min: '1', value: '1', required: true, onInput: calc })),
      field('سعر البيع المثبت', sp),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => { if (rowsWrap.children.length > 1) { row.remove(); calc(); } } }, 'حذف')
    );
    rowsWrap.append(row);
  };

  tSel.onchange = rebuildRows;
  addRow();

  openFormModal(
    'إنشاء طلب طالب جديد',
    el('div', { className: 'form-stack' },
      el('div', { className: 'form-grid' },
        field('اسم الطالب *', el('input', { name: 'studentName', required: true })),
        field('هاتف الطالب', el('input', { name: 'studentPhone' })),
        field('المدرس *', tSel),
        field('تاريخ الطلب', el('input', { name: 'orderDate', type: 'date' })),
      ),
      rowsWrap,
      el('div', { className: 'toolbar' },
        el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: addRow }, '+ إضافة كتاب'),
        el('div', {}, 'إجمالي البيع: ', sumOut)
      ),
      field('ملاحظات', el('textarea', { name: 'notes' })),
    ),
    async (fd, key) => {
      const items = [...rowsWrap.children].map(r => ({
        bookId: r.querySelector('[name=bookId]').value,
        quantity: Number(r.querySelector('[name=quantity]').value),
      }));
      await api('student-orders', {
        body: { studentName: fd.get('studentName'), studentPhone: fd.get('studentPhone'), teacherId: fd.get('teacherId'), orderDate: fd.get('orderDate'), notes: fd.get('notes'), items },
        key,
      });
      toast('تم إنشاء طلب الطالب بنجاح', 'success');
      navigate('student-orders');
    },
    { wide: true, submitLabel: 'حفظ طلب الطالب', notice: 'تُستخدم أسعار البيع المثبتة في النظام. يتم تأكيد الاستلام والدفع معاً عبر زر "تم الاستلام".' }
  );
}

async function modalStudentOrderDetail(orderId) {
  const { data: o } = await api(`student-orders/${orderId}`);
  const canReceive = Number(o.outstanding) > 0 || (o.ordered - o.cancelled - o.delivered) > 0;
  openModal(
    `طلب طالب: ${o.order_number || 'SO-' + o.id} — ${o.student_name}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard('الإجمالي بعد الإلغاء', fmtMoney(o.total), '', 'student'),
        kpiCard('المدفوع', fmtMoney(o.paid), badge(o.payment_status).textContent, 'cash'),
        kpiCard('المتبقي على الطالب', fmtMoney(o.outstanding), '', 'debt'),
        kpiCard('مستحق رده للطالب', fmtMoney(o.refund_due), `تم رده: ${fmtMoney(o.refunded)}`, 'warn'),
      ),
      el('p', { className: 'bento-card-subtitle' }, `المدرس: ${o.teacher} | الهاتف: ${emptyIfNull(o.student_phone)} | التسليم: ${o.delivered} من ${o.ordered - o.cancelled} (ملغى: ${o.cancelled})`),
      renderTable(['الكود', 'الكتاب', 'المطلوب', 'المسلّم', 'ملغى', 'متبقي للاستلام', { label: 'سعر البيع', num: true }],
        o.items.map(i => [emptyIfNull(i.book_code), i.book_title, i.quantity, i.delivered, i.cancelled, i.remaining, fmtMoney(i.unit_sell_price)])),
      el('div', { className: 'two-col' },
        el('div', {}, el('h4', { style: 'margin:4px 0' }, 'الدفعات'), renderTable(['التاريخ', { label: 'المبلغ', num: true }, 'الطريقة'], o.payments.map(p => [fmtDate(p.paid_at), fmtMoney(p.amount), p.payment_method ? badge(p.payment_method) : '—']), 'لا توجد دفعات')),
        el('div', {}, el('h4', { style: 'margin:4px 0' }, 'الاستلام والتسليم'), renderTable(['الكتاب', 'الكمية', 'التاريخ'], o.deliveries.map(d => [d.book_title, d.quantity, fmtDate(d.delivered_at)]), 'لم يتم الاستلام بعد'))
      ),
    ),
    {
      wide: true,
      footer: [
        canReceive ? el('button', { className: 'btn btn-success', onClick: () => modalReceiveStudentOrder(o) }, 'تم الاستلام') : null,
        isOwner() && (o.ordered - o.cancelled - o.delivered) > 0 ? el('button', { className: 'btn btn-danger', onClick: () => modalCancelStudentOrder(o) }, 'إلغاء غير المسلّم') : null,
        isOwner() && Number(o.refund_due) > 0 ? el('button', { className: 'btn btn-secondary', onClick: () => modalStudentRefund(o) }, 'رد مبلغ للطالب') : null,
        el('button', { className: 'btn btn-secondary', onClick: closeModal }, 'إغلاق'),
      ],
    }
  );
}

function modalReceiveStudentOrder(o) {
  openFormModal(
    `تأكيد استلام وسداد الطلب: ${o.order_number || 'SO-' + o.id}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'alert alert-info' },
        `الطالب: ${o.student_name} | المبلغ المستحق سداده: ${fmtMoney(o.outstanding)} | النسخ المتبقية للاستلام: ${o.ordered - o.cancelled - o.delivered}`
      ),
      el('div', { className: 'form-grid' },
        field('طريقة الدفع *', paymentMethodSelect('paymentMethod', 'CASH')),
        field('تاريخ الاستلام والسداد', el('input', { name: 'date', type: 'date' })),
        field('رقم المرجع', el('input', { name: 'reference' })),
        field('ملاحظات', el('input', { name: 'notes' })),
      )
    ),
    async (fd, key) => {
      await api(`student-orders/${o.id}/receive`, { body: Object.fromEntries(fd), key });
      toast('تم تأكيد الاستلام والسداد وتأكيد عمولة المدرس بنجاح', 'success');
      navigate('student-orders');
    },
    { submitLabel: 'تأكيد تم الاستلام', notice: 'هذه العملية تسجل استلام الكتب وسداد كامل المبلغ وتأكيد عمولة المدرس في خطوة واحدة.' }
  );
}

function modalStudentRefund(o) {
  openFormModal(`رد مبلغ للطالب (${o.student_name})`,
    el('div', { className: 'form-grid' },
      field(`المبلغ (المستحق رده: ${fmtMoney(o.refund_due)}) *`, el('input', { name: 'amount', required: true, value: o.refund_due })),
      field('طريقة الرد *', paymentMethodSelect('paymentMethod', 'CASH')),
      field('التاريخ', el('input', { name: 'date', type: 'date' })),
      field('ملاحظات', el('input', { name: 'notes' })),
    ),
    async (fd, key) => {
      await api('student-refunds', { body: { orderId: o.id, ...Object.fromEntries(fd) }, key });
      toast('تم تسجيل الاسترداد للطالب', 'success');
      navigate('student-orders');
    }
  );
}

function modalCancelStudentOrder(o) {
  openFormModal('إلغاء النسخ غير المسلّمة', field('سبب الإلغاء *', el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api('student-cancellations', { body: { orderId: o.id, reason: fd.get('reason') }, key });
    toast('تم إلغاء النسخ غير المسلّمة وتعديل العمولة', 'success');
    navigate('student-orders');
  }, { submitLabel: 'تأكيد الإلغاء', notice: 'النسخ المسلّمة لا تُلغى. يتم عكس العمولة المطابقة تلقائياً عبر قيد عكسي.' });
}

// ============================================================
// 8. COMMISSIONS
// ============================================================
async function creditSingleCommission(c) {
  if (!(await confirmDialog('إضافة عمولة للحساب النقدي', `إضافة مبلغ ${fmtMoney(c.net)} كعمولة للمدرس ${c.teacher_name || c.teacher} إلى حسابه النقدي؟ لا يمكن تكرار هذه العملية.`, 'تأكيد الإضافة'))) return;
  await api('commission-credits', { body: { commissionId: c.id }, key: crypto.randomUUID() });
  toast('تمت إضافة العمولة للحساب النقدي', 'success');
  navigate(state.route);
}

async function viewCommissions() {
  let fStatus = '', fTeacher = '';
  const selected = new Set();
  const wrap = el('div');
  const bulkBtn = el('button', { className: 'btn btn-success btn-sm', disabled: true, onClick: async () => {
    const ids = [...selected];
    if (!ids.length) return;
    if (!(await confirmDialog('إضافة جماعية للعمولات', `إضافة ${ids.length} عمولة إلى حسابات المدرسين النقدية؟`, 'تأكيد الإضافة'))) return;
    await api('teacher-commissions/bulk-credit', { body: { commissionIds: ids }, key: crypto.randomUUID() });
    toast('تمت إضافة العمولات المحددة', 'success');
    selected.clear();
    navigate('commissions');
  } }, 'إضافة المحدد للحساب (0)');
  const updateBulk = () => { bulkBtn.disabled = !selected.size; bulkBtn.textContent = `إضافة المحدد للحساب (${selected.size})`; };

  const canCredit = status => status === 'CONFIRMED' || status === 'PENDING';

  const load = async () => {
    const qs = new URLSearchParams({ pageSize: '100' });
    if (fStatus) qs.set('status', fStatus);
    if (fTeacher) qs.set('teacherId', fTeacher);
    const { data } = await api(`teacher-commissions?${qs}`);
    wrap.replaceChildren(renderTable(
      [isOwner() ? '' : '#', 'المدرس', 'الطالب', 'الكتاب', 'الكمية', { label: 'الصافي', num: true }, 'الحالة', ''],
      data.map(c => {
        const chk = isOwner() && canCredit(c.status)
          ? el('input', { type: 'checkbox', checked: selected.has(c.id), onChange: e => { if (e.target.checked) selected.add(c.id); else selected.delete(c.id); updateBulk(); } })
          : c.id;
        return [chk, c.teacher_name, c.student_name, c.book_title, c.quantity, fmtMoney(c.net), badge(c.status),
          isOwner() && canCredit(c.status) ? el('button', { className: 'btn btn-success btn-sm', onClick: () => creditSingleCommission(c) }, 'إضافة للحساب') : ''];
      }),
      'لا توجد عمولات'
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' },
        !isTeacher() ? (() => { const s = teacherSelect('t', '', false, true); s.onchange = e => { fTeacher = e.target.value; load(); }; return s; })() : null,
        el('select', { onChange: e => { fStatus = e.target.value; load(); } },
          el('option', { value: '' }, 'كل الحالات'),
          el('option', { value: 'CONFIRMED' }, 'مؤكدة غير موزعة'),
          el('option', { value: 'PENDING' }, 'معلقة (قيد الاستلام)'),
          el('option', { value: 'CREDITED' }, 'مضافة للحساب'),
          el('option', { value: 'REVERSED' }, 'ملغاة')
        ),
      ),
      isOwner() ? bulkBtn : null
    ),
    wrap
  );
}

// ============================================================
// 9. REPORTS
// ============================================================
const REPORTS = [
  ['teachers-financial-summary', 'الملخص المالي للمدرسين'],
  ['teacher-order-debt', 'مديونية طلبات المدرسين'],
  ['student-sales', 'مبيعات وطلبات الطلاب'],
  ['student-collections', 'تحصيلات الطلاب'],
  ['teacher-account-ledger', 'كشف الحساب النقدي'],
  ['teacher-commissions', 'تقرير العمولات'],
];

async function viewReports() {
  const wrap = el('div');
  const repSel = el('select', { onChange: e => { state.reportName = e.target.value; run(); } },
    ...REPORTS.map(([k, l]) => el('option', { value: k, selected: state.reportName === k }, l)));
  const tSel = teacherSelect('teacherId', '', false, true);
  const fromIn = el('input', { type: 'date' });
  const toIn = el('input', { type: 'date' });

  const buildQs = () => {
    const qs = new URLSearchParams();
    if (tSel.value) qs.set('teacherId', tSel.value);
    if (fromIn.value) qs.set('fromDate', fromIn.value);
    if (toIn.value) qs.set('toDate', toIn.value);
    return qs.toString();
  };

  const run = async () => {
    wrap.replaceChildren(el('div', { className: 'loading-bar' }, 'جارٍ تشغيل التقرير...'));
    const qs = buildQs();
    const { data } = await api(`reports/${state.reportName}${qs ? '?' + qs : ''}`);
    const heads = data.columns.map(([, label]) => label);
    const rows = data.rows.map(r => data.columns.map(([k]) => emptyIfNull(r[k])));
    wrap.replaceChildren(renderTable(heads, rows, 'لا توجد نتائج للتقرير'));
  };

  await run();
  return el('div', { className: 'bento-card form-stack' },
    el('div', { className: 'toolbar' },
      el('div', { className: 'filter-row' }, repSel, tSel, fromIn, toIn, el('button', { className: 'btn btn-primary btn-sm', onClick: run }, 'تشغيل')),
      el('div', { className: 'row-actions' },
        el('button', { className: 'btn btn-secondary btn-sm', onClick: () => window.print() }, 'طباعة'),
        el('button', { className: 'btn btn-success btn-sm', onClick: () => downloadCsv(`reports/${state.reportName}/export?${buildQs()}`, `${state.reportName}.csv`).catch(e => toast(e.message, 'error')) }, 'تصدير CSV'),
      )
    ),
    wrap
  );
}

// ============================================================
// 10. AUDIT LOGS (OWNER)
// ============================================================
async function viewAuditLogs() {
  const { data } = await api('audit-logs?pageSize=100');
  return el('div', { className: 'bento-card' },
    renderTable(['الوقت', 'العملية', 'المدرس', 'المستخدم', 'الكيان', 'تفاصيل'],
      data.map(l => [fmtDateTime(l.created_at), l.title || l.event_type, emptyIfNull(l.teacher_name), emptyIfNull(l.created_by), l.entity_type,
        el('span', { className: 'ltr', style: 'font-size:11px;color:var(--text-muted)' }, JSON.stringify(l.details || {}))]),
      'لا توجد سجلات تدقيق')
  );
}

// ============================================================
// 11. USERS / STAFF (OWNER)
// ============================================================
async function viewUsers() {
  const { data } = await api('users');
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('span', { className: 'bento-card-subtitle' }, 'إدارة حسابات المالك والموظفين الداخليين'),
      el('button', { className: 'btn btn-primary', onClick: () => modalCreateUser() }, '+ إضافة مستخدم')
    ),
    renderTable(['اسم المستخدم', 'الاسم المعروض', 'الصلاحية', 'المدرس المرتبط', 'الحالة', ''],
      data.map(u => [u.username, emptyIfNull(u.display_name),
        badge(u.role === 'OWNER' ? 'blue' : u.role === 'TEACHER' ? 'amber' : 'sky', u.role === 'OWNER' ? 'مالك' : u.role === 'TEACHER' ? 'مدرس' : 'موظف'),
        emptyIfNull(u.teacher_name),
        badge(u.is_active ? 'PAID' : 'CANCELLED', u.is_active ? 'نشط' : 'معطّل'),
        el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalResetPw(u) }, 'كلمة المرور'),
          u.username !== state.user.username ? el('button', { className: `btn btn-sm ${u.is_active ? 'btn-ghost btn-danger-text' : 'btn-success'}`, onClick: async () => {
            await api(`users/${u.id}/${u.is_active ? 'deactivate' : 'reactivate'}`, { method: 'POST', key: crypto.randomUUID() });
            toast('تم تحديث حالة المستخدم', 'success'); navigate('users');
          } }, u.is_active ? 'تعطيل' : 'تفعيل') : ''
        )]))
  );
}

function modalCreateUser() {
  const roleSel = el('select', { name: 'role' },
    el('option', { value: 'STAFF' }, 'موظف'),
    el('option', { value: 'TEACHER' }, 'مدرس (يطلب كتبه فقط)'),
    el('option', { value: 'OWNER' }, 'مالك')
  );
  const tWrap = field('المدرس المرتبط *', teacherSelect('teacherId', '', false, false));
  tWrap.hidden = true;
  tWrap.querySelector('select').required = false;
  roleSel.onchange = () => {
    const isT = roleSel.value === 'TEACHER';
    tWrap.hidden = !isT;
    tWrap.querySelector('select').required = isT;
  };
  openFormModal('إضافة مستخدم جديد',
    el('div', { className: 'form-grid' },
      field('اسم المستخدم (إنجليزي) *', el('input', { name: 'username', required: true, placeholder: 'staff1' })),
      field('الاسم المعروض', el('input', { name: 'displayName', placeholder: 'الاسم' })),
      field('كلمة المرور (10+ أحرف) *', el('input', { name: 'password', type: 'password', required: true })),
      field('الصلاحية', roleSel),
      tWrap,
    ),
    async (fd, key) => {
      await api('users', { body: Object.fromEntries(fd), key });
      toast('تم إنشاء المستخدم بنجاح', 'success');
      navigate('users');
    }
  );
}

function modalResetPw(u) {
  openFormModal(`إعادة تعيين كلمة مرور: ${u.username}`,
    field('كلمة المرور الجديدة (10+ أحرف) *', el('input', { name: 'password', type: 'password', required: true })),
    async (fd, key) => {
      await api(`users/${u.id}/reset-password`, { body: { password: fd.get('password') }, key });
      toast('تم تحديث كلمة المرور', 'success');
    }
  );
}

// ============================================================
// 12. SETTINGS & TELEGRAM (OWNER)
// ============================================================
async function viewSettings() {
  const [{ data: gen }, { data: tg }] = await Promise.all([api('settings'), api('telegram/settings')]);
  const pick = teacherSelect('teacherId', '', false, false);
  const out = el('div');

  const genForm = el('form', { className: 'form-stack', onSubmit: async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await api('settings', { method: 'PATCH', body: Object.fromEntries(fd) });
    document.querySelector('#sidebar-app-name').textContent = fd.get('app_name') || 'مكتبة كيان';
    toast('تم حفظ إعدادات المكتبة', 'success');
  } },
    el('div', { className: 'form-grid' },
      field('اسم المكتبة', el('input', { name: 'app_name', value: gen.app_name || 'مكتبة كيان' })),
      field('العملة', el('input', { name: 'currency', value: gen.currency || 'EGP' })),
    ),
    el('button', { type: 'submit', className: 'btn btn-primary', style: 'align-self:flex-start' }, 'حفظ الإعدادات العامة')
  );

  const tgForm = el('form', { className: 'form-stack', onSubmit: async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('telegram/settings', { body: { botToken: fd.get('botToken'), chatId: fd.get('chatId') } });
      toast('تم حفظ إعدادات تيليجرام بشكل مشفر', 'success');
      navigate('settings');
    } catch (err) { toast(err.message, 'error'); }
  } },
    el('div', { className: 'alert alert-info' }, `الحالة: ${tg.tokenConfigured ? `رمز البوت محفوظ ومقنّع (${tg.maskedToken})` : 'غير مضبوط بعد'} | المحادثة: ${tg.maskedChatId || 'غير محددة'}`),
    el('div', { className: 'form-grid' },
      field('رمز البوت (اتركه فارغاً للإبقاء على المحفوظ)', el('input', { name: 'botToken', type: 'password', placeholder: '123456:ABC...' })),
      field('معرّف محادثة المالك (Chat ID) *', el('input', { name: 'chatId', required: true, value: tg.chatId || '' })),
    ),
    el('div', { className: 'row-actions' },
      el('button', { type: 'submit', className: 'btn btn-primary' }, 'حفظ إعدادات تيليجرام'),
      el('button', { type: 'button', className: 'btn btn-secondary', onClick: async () => {
        try { await api('telegram/test', { body: {} }); toast('تم إرسال رسالة اختبار بنجاح', 'success'); }
        catch (err) { toast(err.message, 'error'); }
      } }, 'اختبار الاتصال')
    )
  );

  return el('div', { className: 'form-stack' },
    el('div', { className: 'bento-card' }, el('h3', { className: 'bento-card-title', style: 'margin-bottom:12px' }, 'الإعدادات العامة'), genForm),
    el('div', { className: 'bento-card' }, el('h3', { className: 'bento-card-title', style: 'margin-bottom:12px' }, 'إعدادات بوت تيليجرام (مشفر)'), tgForm),
    el('div', { className: 'bento-card form-stack' },
      el('h3', { className: 'bento-card-title' }, 'معاينة وإرسال ملخص مديونية مدرس'),
      el('div', { className: 'toolbar' }, pick,
        el('button', { className: 'btn btn-primary btn-sm', onClick: () => { if (pick.value) modalTelegramPreview(pick.value, pick.selectedOptions[0]?.textContent || ''); else toast('اختر مدرساً أولاً', 'error'); } }, 'معاينة وإرسال')),
      out
    )
  );
}

async function modalTelegramPreview(teacherId, name) {
  let reportType = 'FINANCIAL';
  let current = await api(`telegram/preview?teacherId=${teacherId}&reportType=${reportType}`).then(r => r.data);

  const typeSel = el('select', { style: 'min-width:240px' },
    el('option', { value: 'FINANCIAL', selected: true }, 'تقرير الحساب المالي للمدرس'),
    el('option', { value: 'INVENTORY' }, 'تقرير جردي كامل للمدرس'),
  );
  const statusEl = el('div', { className: 'alert alert-info' }, current.chatConfigured ? `سيتم الإرسال إلى محادثة المدرس/المستلم المحددة: ${current.maskedChatId}` : 'إعدادات تيليجرام غير مكتملة — يمكنك نسخ الرسالة لإرسالها يدوياً.');
  const box = el('div', { className: 'preview-box' }, current.message);

  typeSel.onchange = async () => {
    reportType = typeSel.value;
    box.textContent = 'جارٍ تجهيز التقرير...';
    current = (await api(`telegram/preview?teacherId=${teacherId}&reportType=${reportType}`)).data;
    box.textContent = current.message;
  };

  openModal(
    `معاينة تقرير المدرس عبر تيليجرام — ${name}`,
    el('div', { className: 'form-stack' },
      field('نوع التقرير المرسل للمدرس', typeSel),
      statusEl,
      box
    ),
    {
      wide: true,
      footer: [
        el('button', { className: 'btn btn-secondary', onClick: async () => { await navigator.clipboard.writeText(current.message); toast('تم نسخ الرسالة للحافظة', 'success'); } }, 'نسخ الرسالة'),
        current.chatConfigured ? el('button', { className: 'btn btn-primary', onClick: async () => {
          try {
            await api('telegram/send', { body: { teacherId, reportType, message: current.message, at: current.at } });
            toast('تم إرسال التقرير عبر تيليجرام بنجاح', 'success');
            closeModal();
          } catch (err) { toast(err.message, 'error'); }
        } }, 'إرسال التقرير عبر تيليجرام') : null,
        el('button', { className: 'btn btn-ghost', onClick: closeModal }, 'إغلاق'),
      ],
    }
  );
}

// ============================================================
// GLOBAL SEARCH & AUTH FLOW
// ============================================================
let searchTimer;
const searchInput = document.querySelector('#global-search');
const searchDrop = document.querySelector('#search-results');
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (!q) { searchDrop.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    try {
      const { data } = await api(`search?q=${encodeURIComponent(q)}`);
      const groups = [
        ['المدرسون', data.teachers.map(t => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; navigate('teachers', { teacherId: t.id, tab: 'overview' }); } }, t.name, 'مدرس'))],
        ['الكتب', data.books.map(b => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; navigate('books'); } }, b.title, 'كتاب'))],
        ['طلبات المدرسين', data.teacherOrders.map(o => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; modalTeacherOrderDetail(o.order_id); } }, `${o.order_number} — ${o.teacher_name}`, fmtMoney(o.outstanding)))],
        ['طلبات الطلاب', data.studentOrders.map(o => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; modalStudentOrderDetail(o.id); } }, `${o.order_number} — ${o.student_name}`, fmtMoney(o.outstanding)))],
      ].filter(([, arr]) => arr.length);
      if (!groups.length) searchDrop.replaceChildren(el('div', { className: 'empty-state', style: 'padding:12px' }, 'لا توجد نتائج'));
      else searchDrop.replaceChildren(...groups.flatMap(([title, hits]) => [el('div', { className: 'search-group-title' }, title), ...hits]));
      searchDrop.hidden = false;
    } catch { searchDrop.hidden = true; }
  }, 220);
});
document.addEventListener('click', e => { if (!searchDrop.contains(e.target) && e.target !== searchInput) searchDrop.hidden = true; });

function showApp() {
  document.querySelector('#login-view').hidden = true;
  document.querySelector('#app-shell').hidden = false;
  document.querySelector('#user-display-name').textContent = state.user?.displayName || state.user?.username || 'مستخدم';
  document.querySelector('#user-avatar').textContent = (state.user?.displayName || state.user?.username || 'م').slice(0, 1);
  document.querySelector('#user-role-badge').textContent = isOwner() ? 'مالك النظام' : isTeacher() ? 'مدرس' : 'موظف';
  navigate('dashboard');
}

function doLogout(silent = false) {
  if (!silent && getToken()) api('auth/logout', { method: 'POST' }).catch(() => {});
  clearSession();
  state.user = null;
  document.querySelector('#app-shell').hidden = true;
  document.querySelector('#login-view').hidden = false;
}

document.querySelector('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = document.querySelector('#login-btn');
  const errBox = document.querySelector('#login-error');
  errBox.hidden = true;
  btn.disabled = true;
  try {
    const fd = new FormData(e.target);
    const { data } = await api('auth/login', { body: { username: fd.get('username'), password: fd.get('password') } });
    setSession(data.token, data.user);
    state.user = data.user;
    showApp();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.hidden = false;
  } finally { btn.disabled = false; }
});

document.querySelector('#btn-logout').onclick = () => doLogout(false);
document.querySelector('#btn-refresh').onclick = () => navigate(state.route);
document.querySelector('#menu-toggle').onclick = () => toggleSidebar(true);
document.querySelector('#sidebar-close').onclick = () => toggleSidebar(false);
document.querySelector('#sidebar-backdrop').onclick = () => toggleSidebar(false);
document.querySelector('#btn-change-pw').onclick = () => {
  openFormModal('تغيير كلمة المرور',
    el('div', { className: 'form-stack' },
      field('كلمة المرور الحالية *', el('input', { name: 'currentPassword', type: 'password', required: true })),
      field('كلمة المرور الجديدة (10+ أحرف) *', el('input', { name: 'newPassword', type: 'password', required: true })),
    ),
    async (fd, key) => {
      await api('auth/change-password', { body: Object.fromEntries(fd), key });
      toast('تم تغيير كلمة المرور، يرجى تسجيل الدخول مجددًا', 'success');
      doLogout(true);
    }
  );
};

// Boot
if (getToken()) {
  api('auth/me').then(({ data }) => { state.user = data; setSession(getToken(), data); showApp(); }).catch(() => doLogout(true));
}

import { api, downloadCsv, getToken, getUser, setSession, clearSession, getPaymentMethodOptions } from './api.js';
import { el, fmtMoney, fmtDate, fmtDateTime, badge, toast, openModal, closeModal, confirmDialog, renderTable, kpiCard, emptyIfNull } from './ui.js';
import { t, getLang, setLang, applyDocumentLang } from './i18n.js';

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

const NAV_DEF = [
  { groupKey: 'grpGeneral', items: [{ id: 'dashboard', labelKey: 'navDashboard', subKey: 'subDashboard' }] },
  { groupKey: 'grpBasic', items: [
    { id: 'teachers', labelKey: 'navTeachers', subKey: 'subTeachers', hideForTeacher: true },
    { id: 'books', labelKey: 'navBooks', subKey: 'subBooks' },
  ]},
  { groupKey: 'grpTeacherAcc', items: [
    { id: 'teacher-orders', labelKey: 'navTeacherOrders', subKey: 'subTeacherOrders' },
    { id: 'teacher-payments', labelKey: 'navTeacherPayments', subKey: 'subTeacherPayments' },
    { id: 'cash-account', labelKey: 'navCashAccount', subKey: 'subCashAccount' },
  ]},
  { groupKey: 'grpStudents', items: [
    { id: 'student-orders', labelKey: 'navStudentOrders', subKey: 'subStudentOrders', hideForTeacher: true },
    { id: 'commissions', labelKey: 'navCommissions', subKey: 'subCommissions' },
  ]},
  { groupKey: 'grpAdmin', items: [
    { id: 'reports', labelKey: 'navReports', subKey: 'subReports', hideForTeacher: true },
    { id: 'audit-logs', labelKey: 'navAuditLogs', subKey: 'subAuditLogs', owner: true },
    { id: 'users', labelKey: 'navUsers', subKey: 'subUsers', owner: true },
    { id: 'settings', labelKey: 'navSettings', subKey: 'subSettings', owner: true },
  ]},
];

const routeInfo = id => {
  for (const g of NAV_DEF) for (const it of g.items) if (it.id === id) return it;
  return NAV_DEF[0].items[0];
};

function applyStaticTranslations() {
  document.title = `${t('appName')} — ${t('appSubtitle')}`;
  document.querySelector('.login-title').textContent = t('appName');
  document.querySelector('.login-subtitle').textContent = t('appSubtitle');
  document.querySelector('label[for="login-username"]').textContent = t('username');
  document.querySelector('#login-username').placeholder = t('usernamePlaceholder');
  document.querySelector('label[for="login-password"]').textContent = t('password');
  document.querySelector('#login-btn').textContent = t('loginBtn');
  document.querySelector('.login-footnote').textContent = t('internalUseOnly');
  document.querySelector('#sidebar-app-name').textContent = t('appName');
  document.querySelector('.brand-text span').textContent = t('internalSystem');
  document.querySelector('#btn-change-pw').textContent = t('changePassword');
  document.querySelector('#btn-logout').textContent = t('logout');
  document.querySelector('#global-search').placeholder = t('searchPlaceholder');
  document.querySelector('#btn-refresh').textContent = t('refresh');
  document.querySelector('#btn-lang').textContent = t('switchLang');
  document.querySelector('#btn-lang-login').textContent = t('switchLang');
  document.querySelector('#sidebar-close').textContent = t('close');
  document.querySelector('#menu-toggle').textContent = getLang() === 'en' ? 'Menu' : 'القائمة';
  if (state.user) {
    document.querySelector('#user-role-badge').textContent = isOwner() ? t('roleOwner') : isTeacher() ? t('roleTeacher') : t('roleStaff');
  }
}

async function loadLookups() {
  const [tRes, bRes] = await Promise.all([api('teachers?pageSize=200'), api('books?pageSize=200')]);
  state.teachers = tRes.data || [];
  state.books = bRes.data || [];
}

function renderNav() {
  const nav = document.querySelector('#nav-menu');
  nav.replaceChildren(...NAV_DEF.map(g => {
    const visible = g.items.filter(it => (!it.owner || isOwner()) && (!it.hideForTeacher || !isTeacher()));
    if (!visible.length) return '';
    return el('div', {},
      el('div', { className: 'nav-section-label' }, t(g.groupKey)),
      ...visible.map(it => el('button', {
        type: 'button',
        className: `nav-item ${state.route === it.id ? 'active' : ''}`,
        onClick: () => navigate(it.id),
      }, t(it.labelKey)))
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
  document.querySelector('#page-title').textContent = t(info.labelKey);
  document.querySelector('#page-subtitle').textContent = t(info.subKey);
  renderNav();
  toggleSidebar(false);
  const content = document.querySelector('#content');
  content.replaceChildren(el('div', { className: 'loading-bar' }, t('loading')));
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

function openFormModal(title, fieldsNode, onSubmit, { submitLabel = t('save'), wide = false, notice = null } = {}) {
  let idemKey = crypto.randomUUID();
  const errBox = el('div', { className: 'alert alert-error', hidden: true, role: 'alert' });
  const btn = el('button', { type: 'submit', className: 'btn btn-primary' }, submitLabel);
  const form = el('form', { className: 'form-stack' },
    notice ? el('div', { className: 'alert alert-warn' }, notice) : null,
    fieldsNode,
    errBox,
    el('div', { className: 'modal-footer' },
      el('button', { type: 'button', className: 'btn btn-secondary', onClick: closeModal }, t('cancelAction')),
      btn
    )
  );
  form.addEventListener('input', () => { idemKey = crypto.randomUUID(); errBox.hidden = true; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    errBox.hidden = true;
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = t('saving');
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
    includeAll ? el('option', { value: '' }, t('allTeachers')) : el('option', { value: '' }, t('chooseTeacher')),
    ...(onlyActive ? activeTeachers() : state.teachers).map(tr =>
      el('option', { value: tr.id, selected: String(tr.id) === String(selected) }, tr.name + (tr.is_active ? '' : ` (${t('inactive')})`))
    )
  );
const bookSelect = (name = 'bookId', selected = '', teacherId = null) =>
  el('select', { name, required: true },
    el('option', { value: '' }, t('chooseBook')),
    ...activeBooks(teacherId).map(b => el('option', { value: b.id, selected: String(b.id) === String(selected) }, b.title))
  );
const paymentMethodSelect = (name = 'paymentMethod', selected = 'CASH') =>
  el('select', { name, required: true },
    ...getPaymentMethodOptions().map(([val, label]) => el('option', { value: val, selected: val === selected }, label))
  );

// ============================================================
// 1. DASHBOARD
// ============================================================
async function viewDashboard() {
  const { data: d } = await api('dashboard/summary');
  if (isTeacher()) {
    return el('div', { className: 'form-stack' },
      el('div', { className: 'alert alert-info' }, t('teacherDashNotice')),
      el('div', { className: 'kpi-grid' },
        kpiCard(t('myDebt'), fmtMoney(d.teacher_order_debt_total), t('kpiTeacherDebtNote'), 'debt'),
        kpiCard(t('myUnallocated'), fmtMoney(d.teacher_unallocated_payments_total), t('kpiUnallocatedNote'), 'warn'),
        kpiCard(t('myCashBalance'), fmtMoney(d.teacher_cash_account_balance_total), t('kpiCashBalanceNote'), 'cash'),
        kpiCard(t('myConfirmedComm'), fmtMoney(d.confirmed_teacher_commissions_total), t('kpiConfirmedCommNote'), 'comm'),
        kpiCard(t('myPendingComm'), fmtMoney(d.pending_teacher_commissions_total), t('kpiPendingCommNote'), 'student'),
        kpiCard(t('myCreditedComm'), fmtMoney(d.credited_teacher_commissions_total), '', 'cash'),
      ),
      el('div', { className: 'bento-card' },
        el('div', { className: 'quick-actions' },
          el('button', { className: 'btn btn-primary', onClick: () => modalCreateTeacherOrder(state.user.teacherId) }, t('btnNewTeacherOrder')),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('books') }, t('navBooks')),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('teacher-orders') }, t('navTeacherOrders')),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('commissions') }, t('navCommissions')),
        )
      )
    );
  }
  return el('div', { className: 'form-stack' },
    el('div', { className: 'alert alert-info' }, t('dashNotice')),
    el('div', { className: 'kpi-grid' },
      kpiCard(t('kpiTeacherDebt'), fmtMoney(d.teacher_order_debt_total), t('kpiTeacherDebtNote'), 'debt'),
      kpiCard(t('kpiUnallocated'), fmtMoney(d.teacher_unallocated_payments_total), t('kpiUnallocatedNote'), 'warn'),
      kpiCard(t('kpiCashBalance'), fmtMoney(d.teacher_cash_account_balance_total), t('kpiCashBalanceNote'), 'cash'),
      kpiCard(t('kpiConfirmedComm'), fmtMoney(d.confirmed_teacher_commissions_total), t('kpiConfirmedCommNote'), 'comm'),
      kpiCard(t('kpiPendingComm'), fmtMoney(d.pending_teacher_commissions_total), t('kpiPendingCommNote'), 'student'),
      kpiCard(t('kpiStudentOut'), fmtMoney(d.student_orders_outstanding_total), `${t('kpiStudentSalesPrefix')}: ${fmtMoney(d.student_orders_sales_total)}`, 'student'),
    ),
    el('div', { className: 'two-col' },
      el('div', { className: 'bento-card' },
        el('div', { className: 'bento-card-header' },
          el('div', {}, el('h3', { className: 'bento-card-title' }, t('kpiRecentOps')), el('p', { className: 'bento-card-subtitle' }, t('kpiRecentOpsSub')))
        ),
        renderTable(
          [t('status'), t('navTeachers'), t('username'), t('date')],
          (d.recentActivity || []).map(l => [l.title || l.event_type, emptyIfNull(l.teacher_name), emptyIfNull(l.created_by), fmtDateTime(l.created_at)]),
          t('noData'), ''
        )
      ),
      el('div', { className: 'bento-card' },
        el('div', { className: 'bento-card-header' },
          el('div', {}, el('h3', { className: 'bento-card-title' }, t('kpiQuickActions')), el('p', { className: 'bento-card-subtitle' }, t('kpiQuickActionsSub')))
        ),
        el('div', { className: 'quick-actions' },
          el('button', { className: 'btn btn-primary', onClick: () => modalCreateTeacherOrder() }, t('btnNewTeacherOrder')),
          el('button', { className: 'btn btn-secondary', onClick: () => modalRecordPayment() }, t('btnRecordPayment')),
          el('button', { className: 'btn btn-secondary', onClick: () => modalCreateStudentOrder() }, t('btnNewStudentOrder')),
          el('button', { className: 'btn btn-secondary', onClick: () => modalCashTx('DEPOSIT') }, t('btnDeposit')),
          el('button', { className: 'btn btn-secondary', onClick: () => modalTeacherForm() }, t('btnAddTeacher')),
          el('button', { className: 'btn btn-secondary', onClick: () => navigate('commissions') }, t('btnReviewCommissions')),
        ),
        el('div', { style: 'margin-top:16px; display:grid; grid-template-columns:1fr 1fr; gap:10px' },
          el('div', { className: 'bento-card', style: 'padding:12px; background:var(--surface-muted)' },
            el('div', { className: 'kpi-label' }, t('activeTeachers')),
            el('strong', { style: 'font-size:20px' }, d.active_teachers_count)
          ),
          el('div', { className: 'bento-card', style: 'padding:12px; background:var(--surface-muted)' },
            el('div', { className: 'kpi-label' }, t('activeBooks')),
            el('strong', { style: 'font-size:20px' }, d.active_books_count)
          ),
        )
      )
    )
  );
}

// ============================================================
// 2. TEACHERS (List + Detail Tabs + Settle Debt + Telegram)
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
      [t('navTeachers'), t('phone'), { label: t('kpiTeacherDebt'), num: true }, { label: t('unallocated'), num: true }, { label: t('availableBalance'), num: true }, { label: t('kpiConfirmedComm'), num: true }, t('status'), ''],
      data.map(tr => [
        el('button', { className: 'btn btn-ghost btn-sm', style: 'border:0;color:var(--primary);font-weight:700', onClick: () => { state.selectedTeacherId = tr.id; state.teacherTab = 'overview'; navigate('teachers'); } }, tr.name),
        emptyIfNull(tr.phone_number),
        fmtMoney(tr.order_debt),
        fmtMoney(tr.unallocated_payments),
        fmtMoney(tr.cash_balance),
        fmtMoney(tr.confirmed_commission),
        badge(tr.is_active ? 'PAID' : 'CANCELLED', tr.is_active ? t('active') : t('inactive')),
        el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => { state.selectedTeacherId = tr.id; state.teacherTab = 'overview'; navigate('teachers'); } }, t('details')),
          el('button', { className: 'btn btn-ghost btn-sm', onClick: () => modalTeacherForm(tr) }, t('edit')),
        ),
      ]),
      t('noData'), ''
    ));
  };

  const sInput = el('input', { type: 'search', placeholder: t('searchTeacherPh'), onInput: e => { search = e.target.value.trim(); load(); } });
  const stSel = el('select', { onChange: e => { statusFilter = e.target.value; load(); } },
    el('option', { value: '' }, t('all')), el('option', { value: 'active' }, t('activeOnly')), el('option', { value: 'inactive' }, t('inactiveOnly'))
  );

  container.append(
    el('div', { className: 'bento-card' },
      el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
        el('div', { className: 'filter-row' }, sInput, stSel),
        el('button', { className: 'btn btn-primary', onClick: () => modalTeacherForm() }, t('btnAddTeacher'))
      ),
      listWrap
    )
  );
  await load();
  return container;
}

function modalTeacherForm(teacher = null) {
  openFormModal(
    teacher ? `${t('editTeacher')}: ${teacher.name}` : t('addTeacher'),
    el('div', { className: 'form-grid' },
      field(t('teacherName'), el('input', { name: 'name', required: true, value: teacher?.name || '' })),
      field(t('phone'), el('input', { name: 'phone', value: teacher?.phone_number || '' })),
      field(t('whatsapp'), el('input', { name: 'whatsapp', value: teacher?.whatsapp_number || '' })),
      field(t('email'), el('input', { name: 'email', type: 'email', value: teacher?.email || '' })),
      field(t('notes'), el('textarea', { name: 'notes' }, teacher?.notes || '')),
    ),
    async (fd, key) => {
      const payload = Object.fromEntries(fd);
      if (teacher) await api(`teachers/${teacher.id}`, { method: 'PATCH', body: payload });
      else await api('teachers', { body: payload, key });
      toast(t('savedOk'), 'success');
      navigate('teachers');
    }
  );
}

async function viewTeacherDetail(tid) {
  const { data: tr } = await api(`teachers/${tid}`);
  const tabs = [
    ['overview', t('tabOverview')],
    ['orders', `${t('tabOrders')} (${tr.orders.length})`],
    ['payments', `${t('tabPayments')} (${tr.payments.length})`],
    ['account', `${t('tabAccount')} (${tr.transactions.length})`],
    ['commissions', `${t('tabCommissions')} (${tr.commissions.length})`],
    ['books', `${t('tabBooks')} (${tr.books.length})`],
  ];

  const tabBody = () => {
    switch (state.teacherTab) {
      case 'orders':
        return renderTable([t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('paid'), num: true }, { label: t('remaining'), num: true }, t('status'), ''],
          tr.orders.map(o => [o.order_number, fmtDate(o.created_at), fmtMoney(o.total), fmtMoney(o.paid), fmtMoney(o.outstanding), badge(o.payment_status),
            el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalTeacherOrderDetail(o.order_id) }, t('open'))]));
      case 'payments':
        return renderTable(['#', t('date'), { label: t('amount'), num: true }, { label: t('allocated'), num: true }, { label: t('unallocated'), num: true }, t('status'), ''],
          tr.payments.map(p => [p.id, fmtDate(p.occurred_at), fmtMoney(p.amount), fmtMoney(p.allocated), fmtMoney(p.unallocated), badge(p.allocation_status),
            Number(p.unallocated) > 0 ? el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalAllocatePayment(p.id) }, t('allocate')) : el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalPaymentDetail(p.id) }, t('details'))]));
      case 'account':
        return renderTable(['#', t('status'), t('date'), { label: t('amount'), num: true }, t('notes')],
          tr.transactions.map(x => [x.id, badge(x.transaction_type), fmtDate(x.occurred_at), fmtMoney(x.amount), emptyIfNull(x.notes)]));
      case 'commissions':
        return renderTable(['#', t('navBooks'), t('studentName'), t('quantity'), { label: t('total'), num: true }, t('status'), ''],
          tr.commissions.map(c => [c.id, c.book_title, c.student_name, c.quantity, fmtMoney(c.net), badge(c.status),
            isOwner() && ['PENDING', 'CONFIRMED'].includes(c.status) ? el('button', { className: 'btn btn-success btn-sm', onClick: () => creditSingleCommission(c) }, t('creditToBalance')) : '']));
      case 'books':
        return renderTable([t('bookTitle'), { label: t('libraryPrice'), num: true }, { label: t('sellingPrice'), num: true }, t('status')],
          tr.books.map(b => [b.title, fmtMoney(b.library_price), fmtMoney(b.selling_price), badge(b.is_active ? 'PAID' : 'CANCELLED', b.is_active ? t('active') : t('inactive'))]));
      default:
        return el('div', { className: 'form-stack' },
          tr.notes ? el('div', { className: 'alert alert-info' }, `${t('notes')}: ${tr.notes}`) : null,
          renderTable([t('status'), t('username'), t('date')],
            (tr.logs || []).slice(0, 15).map(l => [l.title || l.event_type, emptyIfNull(l.created_by), fmtDateTime(l.created_at)]),
            t('noData'), '')
        );
    }
  };

  return el('div', { className: 'form-stack' },
    el('div', { className: 'bento-card' },
      el('div', { className: 'toolbar' },
        el('div', {},
          el('button', { className: 'btn btn-ghost btn-sm', onClick: () => { state.selectedTeacherId = null; navigate('teachers'); } }, t('backToList')),
          el('h2', { style: 'margin:8px 0 2px; font-size:20px' }, tr.name, ' ', badge(tr.is_active ? 'PAID' : 'CANCELLED', tr.is_active ? t('active') : t('inactive'))),
          el('p', { className: 'bento-card-subtitle' }, `${t('phone')}: ${emptyIfNull(tr.phone_number)} | ${t('whatsapp')}: ${emptyIfNull(tr.whatsapp_number)}`)
        ),
        el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalTeacherForm(tr) }, t('edit')),
          isOwner() && Number(tr.order_debt) > 0 && Number(tr.cash_balance) > 0
            ? el('button', { className: 'btn btn-success btn-sm', onClick: () => modalSettleTeacherDebt(tr.id) }, t('settleDebtBtn')) : null,
          isOwner() ? el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalTelegramPreview(tr.id, tr.name) }, t('sendTelegramBtn')) : null,
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalCreateTeacherOrder(tr.id) }, t('btnNewTeacherOrder')),
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalRecordPayment(tr.id) }, t('btnRecordPayment')),
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalCashTx('DEPOSIT', tr.id) }, t('btnDeposit')),
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalCashTx('WITHDRAWAL', tr.id) }, t('btnWithdraw')),
          el('button', { className: `btn btn-sm ${tr.is_active ? 'btn-ghost btn-danger-text' : 'btn-success'}`, onClick: async () => {
            const act = tr.is_active ? 'deactivate' : 'reactivate';
            if (!(await confirmDialog(tr.is_active ? t('deactivate') : t('activate'), tr.name, t('confirmAction'), tr.is_active))) return;
            await api(`teachers/${tr.id}/${act}`, { method: 'POST' });
            toast(t('updatedOk'), 'success'); navigate('teachers');
          } }, tr.is_active ? t('deactivate') : t('activate'))
        )
      )
    ),
    el('div', { className: 'kpi-grid' },
      kpiCard(t('outstandingDebt'), fmtMoney(tr.order_debt), t('kpiTeacherDebtNote'), 'debt'),
      kpiCard(t('unallocated'), fmtMoney(tr.unallocated_payments), t('kpiUnallocatedNote'), 'warn'),
      kpiCard(t('availableBalance'), fmtMoney(tr.cash_balance), t('kpiCashBalanceNote'), 'cash'),
      kpiCard(t('kpiConfirmedComm'), fmtMoney(tr.confirmed_commission), t('kpiConfirmedCommNote'), 'comm'),
      kpiCard(t('kpiPendingComm'), fmtMoney(tr.pending_commission), t('kpiPendingCommNote'), 'student'),
      kpiCard(t('myCreditedComm'), fmtMoney(tr.credited_commission), '', 'cash'),
    ),
    el('div', { className: 'bento-card' },
      el('div', { className: 'tabs' }, ...tabs.map(([id, label]) =>
        el('button', { className: `tab-btn ${state.teacherTab === id ? 'active' : ''}`, onClick: () => { state.teacherTab = id; navigate('teachers'); } }, label)
      )),
      tabBody()
    )
  );
}

// Pay/Settle Teacher Debt from Available Cash Balance
async function modalSettleTeacherDebt(teacherId) {
  const [{ data: tr }, { data: orders }] = await Promise.all([
    api(`teachers/${teacherId}`),
    api(`teacher-orders?teacherId=${teacherId}&pageSize=200`),
  ]);
  const openOrders = orders.filter(o => o.status !== 'CANCELLED' && Number(o.outstanding) > 0);
  if (!openOrders.length || Number(tr.cash_balance) <= 0) {
    toast(t('noDebtOrBalance'), 'info');
    return;
  }

  const maxSettle = Math.min(Number(tr.order_debt), Number(tr.cash_balance)).toFixed(2);
  const amtInput = el('input', { name: 'amount', required: true, value: maxSettle });
  const allocInputs = new Map();

  const syncFromAllocs = () => {
    let sum = 0;
    for (const inp of allocInputs.values()) sum += Number(inp.value || 0);
    if (sum > 0) amtInput.value = sum.toFixed(2);
  };

  const rows = openOrders.map(o => {
    const inp = el('input', { type: 'text', placeholder: '0.00', style: 'width:110px', onInput: syncFromAllocs });
    allocInputs.set(o.order_id, inp);
    return [o.order_number, fmtDate(o.created_at), fmtMoney(o.total), fmtMoney(o.outstanding), inp];
  });

  openFormModal(
    `${t('settleDebtTitle')} — ${tr.name}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard(t('outstandingDebt'), fmtMoney(tr.order_debt), '', 'debt'),
        kpiCard(t('availableBalance'), fmtMoney(tr.cash_balance), '', 'cash'),
      ),
      field(t('amountToSettle'), amtInput),
      el('p', { className: 'field-hint' }, t('autoAllocateHint')),
      renderTable([t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('remaining'), num: true }, t('allocate')], rows),
      field(t('notes'), el('input', { name: 'notes' })),
    ),
    async (fd, key) => {
      const allocations = [];
      for (const [teacherOrderId, inp] of allocInputs) {
        const val = inp.value.trim();
        if (val && Number(val) > 0) allocations.push({ teacherOrderId: String(teacherOrderId), amount: val });
      }
      const body = allocations.length
        ? { allocations, notes: fd.get('notes') }
        : { amount: fd.get('amount'), notes: fd.get('notes') };
      await api(`teachers/${teacherId}/settle-debt`, { body, key });
      toast(t('settledOk'), 'success');
      navigate(state.route);
    },
    { wide: true, submitLabel: t('confirmAction'), notice: t('settleNotice') }
  );
}

// ============================================================
// 3. BOOKS (No Code/Author/Publisher/Edition; Unified Pricing Create & Edit)
// ============================================================
async function viewBooks() {
  let search = '';
  const listWrap = el('div');
  const load = async () => {
    const qs = new URLSearchParams({ pageSize: '200' });
    if (search) qs.set('search', search);
    const { data } = await api(`books?${qs}`);
    listWrap.replaceChildren(renderTable(
      [t('bookTitle'), t('ownerTeacher'), { label: t('libraryPrice'), num: true }, { label: t('sellingPrice'), num: true }, ...(isOwner() ? [{ label: t('teacherCommission'), num: true }] : []), t('status'), ''],
      data.map(b => [
        el('strong', {}, b.title),
        b.owner_teacher_name ? b.owner_teacher_name : badge('REVERSED', t('inactive')),
        b.library_price !== null ? fmtMoney(b.library_price) : '—',
        b.selling_price !== null ? fmtMoney(b.selling_price) : '—',
        ...(isOwner() ? [b.teacher_commission !== undefined && b.teacher_commission !== null ? fmtMoney(b.teacher_commission) : '—'] : []),
        badge(b.is_active ? 'PAID' : 'CANCELLED', b.is_active ? t('active') : t('inactive')),
        isTeacher() ? '' : el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalBookForm(b) }, t('edit')),
          el('button', { className: `btn btn-sm ${b.is_active ? 'btn-ghost btn-danger-text' : 'btn-success'}`, onClick: async () => {
            await api(`books/${b.id}/${b.is_active ? 'deactivate' : 'reactivate'}`, { method: 'POST' });
            toast(t('updatedOk'), 'success'); navigate('books');
          } }, b.is_active ? t('deactivate') : t('activate'))
        ),
      ]),
      t('noData'), ''
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' }, el('input', { type: 'search', placeholder: t('searchBookPh'), onInput: e => { search = e.target.value.trim(); load(); } })),
      !isTeacher() ? el('button', { className: 'btn btn-primary', onClick: () => {
        if (!activeTeachers().length) { toast(t('needTeacherFirst'), 'error'); return; }
        modalBookForm();
      } }, t('btnAddBook')) : null
    ),
    listWrap
  );
}

function modalBookForm(book = null) {
  const isEdit = !!book;
  const showPricing = !isEdit || isOwner();

  const libIn = el('input', { name: 'libraryPrice', required: true, placeholder: '50.00', value: book?.library_price ?? '0.00' });
  const sellIn = el('input', { name: 'sellingPrice', required: true, placeholder: '65.00', value: book?.selling_price ?? '0.00' });
  const commVal = book?.teacher_commission ?? (book ? Math.max(0, Number(book.selling_price || 0) - Number(book.library_price || 0)).toFixed(2) : '0.00');
  const commIn = el('input', { name: 'teacherCommission', required: true, placeholder: '15.00', value: commVal });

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
    isEdit ? `${t('editBook')}: ${book.title}` : t('addBook'),
    el('div', { className: 'form-grid' },
      field(t('bookTitle'), el('input', { name: 'title', required: true, value: book?.title || '' })),
      !isEdit ? field(t('ownerTeacher'), teacherSelect('ownerTeacherId')) : null,
      showPricing ? field(t('libraryPrice'), libIn) : null,
      showPricing ? field(t('sellingPrice'), sellIn) : null,
      showPricing ? field(t('teacherCommission'), commIn, t('commissionHint')) : null,
      field(t('notes'), el('textarea', { name: 'description' }, book?.description || '')),
    ),
    async (fd, key) => {
      const body = Object.fromEntries(fd);
      if (isEdit) await api(`books/${book.id}`, { method: 'PATCH', body });
      else await api('books', { body, key });
      toast(t('savedOk'), 'success');
      navigate('books');
    },
    { wide: true, notice: showPricing ? t('pricingNotice') : null }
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
      [t('orderNumber'), t('navTeachers'), t('date'), { label: t('total'), num: true }, { label: t('paid'), num: true }, { label: t('remaining'), num: true }, t('status'), ''],
      data.map(o => [
        el('strong', {}, o.order_number || `TO-${o.order_id}`), o.teacher_name, fmtDate(o.created_at),
        fmtMoney(o.total), fmtMoney(o.paid), fmtMoney(o.outstanding), badge(o.payment_status),
        el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalTeacherOrderDetail(o.order_id) }, t('details'))
      ]),
      t('noData')
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' },
        !isTeacher() ? (() => { const sel = teacherSelect('t', '', false, true); sel.onchange = e => { fTeacher = e.target.value; load(); }; return sel; })() : null,
        el('select', { onChange: e => { fStatus = e.target.value; load(); } },
          el('option', { value: '' }, t('allStatuses')),
          el('option', { value: 'UNPAID' }, t('st_UNPAID')),
          el('option', { value: 'PARTIAL' }, t('st_PARTIAL')),
          el('option', { value: 'PAID' }, t('st_PAID')),
          el('option', { value: 'CANCELLED' }, t('st_CANCELLED')),
        )
      ),
      el('button', { className: 'btn btn-primary', onClick: () => modalCreateTeacherOrder() }, t('btnNewTeacherOrder'))
    ),
    wrap
  );
}

function modalCreateTeacherOrder(preTeacherId = '') {
  const effectivePre = isTeacher() ? String(state.user.teacherId) : preTeacherId;
  const rowsWrap = el('div', { className: 'items-list' });
  const totalOut = el('strong', { style: 'font-size:17px;color:var(--debt)' }, fmtMoney(0));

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
      field(t('navBooks'), bSel),
      field(t('quantity'), el('input', { name: 'quantity', type: 'number', min: '1', value: '1', required: true, onInput: calc })),
      field(t('fixedLibPrice'), priceOut),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => { if (rowsWrap.children.length > 1) { row.remove(); calc(); } } }, t('delete'))
    );
    rowsWrap.append(row);
  };

  const tSel = isTeacher()
    ? el('input', { type: 'text', readOnly: true, value: state.teachers.find(tr => String(tr.id) === String(state.user.teacherId))?.name || '' })
    : teacherSelect('teacherId', effectivePre);
  if (!isTeacher()) tSel.onchange = rebuildBookSelects;
  addRow();

  openFormModal(
    t('btnNewTeacherOrder'),
    el('div', { className: 'form-stack' },
      el('div', { className: 'form-grid' },
        field(t('navTeachers'), tSel),
        field(t('date'), el('input', { name: 'orderDate', type: 'date' })),
      ),
      rowsWrap,
      el('div', { className: 'toolbar' },
        el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: addRow }, t('btnAddBook')),
        el('div', {}, `${t('total')}: `, totalOut)
      ),
      field(t('notes'), el('textarea', { name: 'notes' })),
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
      toast(t('savedOk'), 'success');
      navigate(state.route);
    },
    { wide: true, submitLabel: t('confirmAction') }
  );
}

async function modalTeacherOrderDetail(orderId) {
  const { data: o } = await api(`teacher-orders/${orderId}`);
  openModal(
    `${t('orderNumber')}: ${o.order_number || 'TO-' + o.order_id}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard(t('total'), fmtMoney(o.total), '', 'comm'),
        kpiCard(t('paid'), fmtMoney(o.paid), '', 'cash'),
        kpiCard(t('remaining'), fmtMoney(o.outstanding), badge(o.payment_status).textContent, 'debt'),
      ),
      el('p', { className: 'bento-card-subtitle' }, `${o.teacher_name} | ${fmtDate(o.created_at)} | ${emptyIfNull(o.notes)}`),
      renderTable([t('navBooks'), t('quantity'), { label: t('fixedLibPrice'), num: true }, { label: t('total'), num: true }],
        o.items.map(i => [i.book_title, i.quantity, fmtMoney(i.unit_price), fmtMoney(i.line_total)])),
      renderTable(['#', t('date'), { label: t('amount'), num: true }, t('status'), ''],
        o.allocations.map(a => [a.account_transaction_id, fmtDate(a.allocated_at), fmtMoney(a.amount),
          a.reversal_id ? badge('REVERSED', `${t('st_REVERSED')} (${a.reversal_reason})`) : badge('PAID', t('active')),
          isOwner() && !a.reversal_id ? el('button', { className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => modalReverseAllocation(a.account_transaction_id, a.id, a.amount, () => modalTeacherOrderDetail(orderId)) }, t('reverse')) : ''
        ]), t('noData')),
    ),
    {
      wide: true,
      footer: [
        isOwner() && o.status !== 'CANCELLED' ? el('button', { className: 'btn btn-danger', onClick: () => modalCancelTeacherOrder(o.order_id) }, t('cancelOrder')) : null,
        el('button', { className: 'btn btn-secondary', onClick: closeModal }, t('close')),
      ],
    }
  );
}

function modalCancelTeacherOrder(orderId) {
  openFormModal(t('cancelOrder'), field(t('reasonPrompt'), el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api('teacher-order-cancellations', { body: { orderId, reason: fd.get('reason') }, key });
    toast(t('updatedOk'), 'success');
    navigate(state.route);
  }, { submitLabel: t('confirmAction') });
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
      ['#', t('navTeachers'), t('date'), { label: t('amount'), num: true }, { label: t('allocated'), num: true }, { label: t('unallocated'), num: true }, t('status'), ''],
      data.map(p => [p.id, p.teacher_name, fmtDate(p.occurred_at), fmtMoney(p.amount), fmtMoney(p.allocated), fmtMoney(p.unallocated), badge(p.allocation_status),
        el('div', { className: 'row-actions' },
          !isTeacher() && Number(p.unallocated) > 0 ? el('button', { className: 'btn btn-primary btn-sm', onClick: () => modalAllocatePayment(p.id) }, t('allocate')) : null,
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalPaymentDetail(p.id) }, t('details'))
        )]),
      t('noData')
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' },
        !isTeacher() ? (() => { const sel = teacherSelect('t', '', false, true); sel.onchange = e => { fTeacher = e.target.value; load(); }; return sel; })() : null,
        el('select', { onChange: e => { fStatus = e.target.value; load(); } },
          el('option', { value: '' }, t('allStatuses')),
          el('option', { value: 'UNALLOCATED' }, t('st_UNALLOCATED')),
          el('option', { value: 'PARTIAL' }, t('st_PARTIAL')),
          el('option', { value: 'FULLY_ALLOCATED' }, t('st_FULLY_ALLOCATED')),
        )
      ),
      !isTeacher() ? el('button', { className: 'btn btn-primary', onClick: () => modalRecordPayment() }, t('btnRecordPayment')) : null
    ),
    wrap
  );
}

function modalRecordPayment(preTeacherId = '') {
  openFormModal(
    t('btnRecordPayment'),
    el('div', { className: 'form-grid' },
      field(t('navTeachers'), teacherSelect('teacherId', preTeacherId)),
      field(t('amount'), el('input', { name: 'amount', required: true, placeholder: '1500.00' })),
      field(t('date'), el('input', { name: 'paymentDate', type: 'date' })),
      field(t('method'), paymentMethodSelect('method', 'CASH')),
      field(t('reference'), el('input', { name: 'reference' })),
      field(t('notes'), el('input', { name: 'notes' })),
    ),
    async (fd, key) => {
      const { data } = await api('teacher-payments', { body: Object.fromEntries(fd), key });
      toast(t('savedOk'), 'success');
      navigate(state.route);
      if (await confirmDialog(t('allocate'), `${t('amount')}: ${fmtMoney(data.amount)}`, t('allocate'))) {
        modalAllocatePayment(data.id);
      }
    },
    { submitLabel: t('save') }
  );
}

async function modalAllocatePayment(paymentId) {
  const { data: p } = await api(`teacher-payments/${paymentId}`);
  const { data: orders } = await api(`teacher-orders?teacherId=${p.teacher_id}&pageSize=200`);
  const openOrders = orders.filter(o => o.status !== 'CANCELLED' && Number(o.outstanding) > 0);
  if (!openOrders.length) { toast(t('noData'), 'info'); return; }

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
    } }, t('allocate'));
    return [o.order_number, fmtDate(o.created_at), fmtMoney(o.total), fmtMoney(o.outstanding), inp, fill];
  });

  openFormModal(
    `${t('allocate')} #${p.id} — ${p.teacher_name}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'alert alert-info' }, `${t('unallocated')}: `, el('strong', {}, fmtMoney(p.unallocated)), ` | ${t('remaining')}: `, remLabel),
      renderTable([t('orderNumber'), t('date'), { label: t('total'), num: true }, { label: t('remaining'), num: true }, t('amount'), ''], rows),
      field(t('notes'), el('input', { name: 'notes' }))
    ),
    async (fd, key) => {
      const allocations = [];
      for (const [teacherOrderId, inp] of inputs) {
        const val = inp.value.trim();
        if (val && Number(val) > 0) allocations.push({ teacherOrderId: String(teacherOrderId), amount: val });
      }
      if (!allocations.length) throw new Error(t('err_AMOUNT_MUST_BE_POSITIVE'));
      await api(`teacher-payments/${paymentId}/allocations`, { body: { allocations, notes: fd.get('notes') }, key });
      toast(t('savedOk'), 'success');
      navigate(state.route);
    },
    { wide: true, submitLabel: t('confirmAction') }
  );
}

async function modalPaymentDetail(paymentId) {
  const { data: p } = await api(`teacher-payments/${paymentId}`);
  openModal(`#${p.id}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard(t('total'), fmtMoney(p.amount), '', 'comm'),
        kpiCard(t('allocated'), fmtMoney(p.allocated), '', 'cash'),
        kpiCard(t('unallocated'), fmtMoney(p.unallocated), '', 'warn'),
      ),
      renderTable([t('orderNumber'), t('date'), { label: t('amount'), num: true }, t('status'), ''],
        p.allocations.map(a => [a.order_number, fmtDate(a.allocated_at), fmtMoney(a.amount),
          a.reversal_id ? badge('REVERSED', `${t('st_REVERSED')}: ${a.reversal_reason}`) : badge('PAID', t('active')),
          isOwner() && !a.reversal_id ? el('button', { className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => modalReverseAllocation(p.id, a.id, a.amount, () => modalPaymentDetail(p.id)) }, t('reverse')) : ''
        ]), t('noData'))
    ),
    { wide: true, footer: [!isTeacher() && Number(p.unallocated) > 0 ? el('button', { className: 'btn btn-primary', onClick: () => modalAllocatePayment(p.id) }, t('allocate')) : null, el('button', { className: 'btn btn-secondary', onClick: closeModal }, t('close'))] }
  );
}

function modalReverseAllocation(paymentId, allocId, amount, after) {
  openFormModal(`${t('reverse')} (${fmtMoney(amount)})`, field(t('reasonPrompt'), el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api(`teacher-payments/${paymentId}/allocations/${allocId}/reverse`, { body: { reason: fd.get('reason') }, key });
    toast(t('updatedOk'), 'success');
    if (after) await after(); else navigate(state.route);
  }, { submitLabel: t('confirmAction') });
}

// ============================================================
// 6. CASH ACCOUNT & DEBT SETTLEMENT
// ============================================================
async function viewCashAccount() {
  const [{ data: txs }, { data: recs }] = await Promise.all([api('account-transactions'), api('recoveries')]);
  return el('div', { className: 'form-stack' },
    el('div', { className: 'bento-card' },
      el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
        el('div', {}, el('h3', { className: 'bento-card-title' }, t('navCashAccount')), el('p', { className: 'bento-card-subtitle' }, t('subCashAccount'))),
        !isTeacher() ? el('div', { className: 'row-actions' },
          isOwner() ? el('button', { className: 'btn btn-primary', onClick: () => {
            const pick = teacherSelect('t');
            openFormModal(t('settleDebtBtn'), field(t('navTeachers'), pick), async () => {
              if (pick.value) setTimeout(() => modalSettleTeacherDebt(pick.value), 50);
            }, { submitLabel: t('open') });
          } }, t('settleDebtBtn')) : null,
          el('button', { className: 'btn btn-success', onClick: () => modalCashTx('DEPOSIT') }, t('btnDeposit')),
          el('button', { className: 'btn btn-danger', onClick: () => modalCashTx('WITHDRAWAL') }, t('btnWithdraw')),
        ) : null
      ),
      renderTable(['#', t('navTeachers'), t('status'), { label: t('amount'), num: true }, { label: t('total'), num: true }, t('date'), t('notes'), ''],
        txs.map(x => [x.id, x.teacher, badge(x.transaction_type), fmtMoney(x.amount), fmtMoney(x.balance_effect), fmtDate(x.occurred_at), emptyIfNull(x.notes),
          isOwner() && ['DEPOSIT', 'WITHDRAWAL'].includes(x.transaction_type) && !x.is_reversed && !x.reverses_transaction_id
            ? el('button', { className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => modalReverseTx(x.id, x.amount) }, t('reverse')) : x.is_reversed ? badge('REVERSED', t('st_REVERSED')) : '']),
        t('noData'))
    ),
    recs.length ? el('div', { className: 'bento-card' },
      renderTable(['#', t('navTeachers'), { label: t('total'), num: true }, { label: t('remaining'), num: true }, ''],
        recs.map(r => [r.id, r.teacher, fmtMoney(r.amount), fmtMoney(r.due),
          isOwner() ? el('div', { className: 'row-actions' },
            el('button', { className: 'btn btn-success btn-sm', onClick: () => modalSettleRecovery(r, 'CASH') }, t('pm_CASH')),
            el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalSettleRecovery(r, 'ACCOUNT') }, t('availableBalance')),
          ) : '']))
    ) : null
  );
}

function modalCashTx(type, preTeacherId = '') {
  const isDep = type === 'DEPOSIT';
  openFormModal(
    isDep ? t('btnDeposit') : t('btnWithdraw'),
    el('div', { className: 'form-grid' },
      field(t('navTeachers'), teacherSelect('teacherId', preTeacherId)),
      field(t('amount'), el('input', { name: 'amount', required: true, placeholder: '200.00' })),
      field(t('method'), paymentMethodSelect('method', 'CASH')),
      field(t('date'), el('input', { name: 'date', type: 'date' })),
      field(t('reference'), el('input', { name: 'reference' })),
      field(t('notes'), el('input', { name: 'notes' })),
    ),
    async (fd, key) => {
      await api(isDep ? 'deposits' : 'withdrawals', { body: Object.fromEntries(fd), key });
      toast(t('savedOk'), 'success');
      navigate(state.route);
    },
    { submitLabel: t('confirmAction') }
  );
}

function modalReverseTx(txId, amount) {
  openFormModal(`${t('reverse')} #${txId} (${fmtMoney(amount)})`, field(t('reasonPrompt'), el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api(`account-transactions/${txId}/reverse`, { body: { reason: fd.get('reason') }, key });
    toast(t('updatedOk'), 'success');
    navigate(state.route);
  }, { submitLabel: t('confirmAction') });
}

function modalSettleRecovery(r, source) {
  openFormModal(
    `${r.teacher} (${source === 'CASH' ? t('pm_CASH') : t('availableBalance')})`,
    field(t('amount'), el('input', { name: 'amount', required: true, value: r.due })),
    async (fd, key) => {
      await api('recovery-settlements', { body: { recoveryId: r.id, amount: fd.get('amount'), source }, key });
      toast(t('savedOk'), 'success');
      navigate(state.route);
    }
  );
}

// ============================================================
// 7. STUDENT ORDERS (Unified "تم الاستلام" / "Received")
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
      [t('orderNumber'), t('studentName'), t('navTeachers'), { label: t('total'), num: true }, { label: t('paid'), num: true }, { label: t('remaining'), num: true }, t('paymentStatus'), t('deliveryStatus'), ''],
      data.map(o => [
        el('strong', {}, o.order_number || `SO-${o.id}`), o.student_name, o.teacher,
        fmtMoney(o.total), fmtMoney(o.paid), fmtMoney(o.outstanding),
        badge(o.payment_status), badge(o.delivery_status, `${o.delivered}/${o.ordered - o.cancelled}`),
        el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalStudentOrderDetail(o.id) }, t('details'))
      ]),
      t('noData')
    ));
  };
  await load();
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('div', { className: 'filter-row' },
        el('input', { type: 'search', placeholder: t('searchPlaceholder'), onInput: e => { fSearch = e.target.value.trim(); load(); } }),
        el('select', { onChange: e => { fPay = e.target.value; load(); } }, el('option', { value: '' }, t('allStatuses')), el('option', { value: 'UNPAID' }, t('st_UNPAID')), el('option', { value: 'PARTIAL' }, t('st_PARTIAL')), el('option', { value: 'PAID' }, t('st_PAID'))),
        el('select', { onChange: e => { fDel = e.target.value; load(); } }, el('option', { value: '' }, t('allStatuses')), el('option', { value: 'NOT_DELIVERED' }, t('st_NOT_DELIVERED')), el('option', { value: 'PARTIAL' }, t('st_PARTIAL')), el('option', { value: 'DELIVERED' }, t('st_DELIVERED'))),
      ),
      el('button', { className: 'btn btn-primary', onClick: () => modalCreateStudentOrder() }, t('btnNewStudentOrder'))
    ),
    wrap
  );
}

function modalCreateStudentOrder() {
  const rowsWrap = el('div', { className: 'items-list' });
  const sumOut = el('strong', { style: 'color:var(--student)' }, fmtMoney(0));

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
      field(t('navBooks'), bSel),
      field(t('quantity'), el('input', { name: 'quantity', type: 'number', min: '1', value: '1', required: true, onInput: calc })),
      field(t('fixedSellPrice'), sp),
      el('button', { type: 'button', className: 'btn btn-ghost btn-sm btn-danger-text', onClick: () => { if (rowsWrap.children.length > 1) { row.remove(); calc(); } } }, t('delete'))
    );
    rowsWrap.append(row);
  };

  tSel.onchange = rebuildRows;
  addRow();

  openFormModal(
    t('btnNewStudentOrder'),
    el('div', { className: 'form-stack' },
      el('div', { className: 'form-grid' },
        field(t('studentName'), el('input', { name: 'studentName', required: true })),
        field(t('studentPhone'), el('input', { name: 'studentPhone' })),
        field(t('navTeachers'), tSel),
        field(t('date'), el('input', { name: 'orderDate', type: 'date' })),
      ),
      rowsWrap,
      el('div', { className: 'toolbar' },
        el('button', { type: 'button', className: 'btn btn-secondary btn-sm', onClick: addRow }, t('btnAddBook')),
        el('div', {}, `${t('total')}: `, sumOut)
      ),
      field(t('notes'), el('textarea', { name: 'notes' })),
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
      toast(t('savedOk'), 'success');
      navigate('student-orders');
    },
    { wide: true, submitLabel: t('save') }
  );
}

async function modalStudentOrderDetail(orderId) {
  const { data: o } = await api(`student-orders/${orderId}`);
  const canReceive = Number(o.outstanding) > 0 || (o.ordered - o.cancelled - o.delivered) > 0;
  openModal(
    `${o.order_number || 'SO-' + o.id} — ${o.student_name}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard(t('total'), fmtMoney(o.total), '', 'student'),
        kpiCard(t('paid'), fmtMoney(o.paid), badge(o.payment_status).textContent, 'cash'),
        kpiCard(t('remaining'), fmtMoney(o.outstanding), '', 'debt'),
        kpiCard(t('refundDue'), fmtMoney(o.refund_due), `${t('refunded')}: ${fmtMoney(o.refunded)}`, 'warn'),
      ),
      el('p', { className: 'bento-card-subtitle' }, `${o.teacher} | ${emptyIfNull(o.student_phone)} | ${o.delivered}/${o.ordered - o.cancelled}`),
      renderTable([t('navBooks'), t('quantity'), t('st_DELIVERED'), t('st_CANCELLED'), t('remaining'), { label: t('fixedSellPrice'), num: true }],
        o.items.map(i => [i.book_title, i.quantity, i.delivered, i.cancelled, i.remaining, fmtMoney(i.unit_sell_price)])),
      el('div', { className: 'two-col' },
        el('div', {}, renderTable([t('date'), { label: t('amount'), num: true }, t('method')], o.payments.map(p => [fmtDate(p.paid_at), fmtMoney(p.amount), p.payment_method ? badge(p.payment_method) : '—']), t('noData'))),
        el('div', {}, renderTable([t('navBooks'), t('quantity'), t('date')], o.deliveries.map(d => [d.book_title, d.quantity, fmtDate(d.delivered_at)]), t('noData')))
      ),
    ),
    {
      wide: true,
      footer: [
        canReceive ? el('button', { className: 'btn btn-success', onClick: () => modalReceiveStudentOrder(o) }, t('receiveBtn')) : null,
        isOwner() && (o.ordered - o.cancelled - o.delivered) > 0 ? el('button', { className: 'btn btn-danger', onClick: () => modalCancelStudentOrder(o) }, t('cancelUndeliveredBtn')) : null,
        isOwner() && Number(o.refund_due) > 0 ? el('button', { className: 'btn btn-secondary', onClick: () => modalStudentRefund(o) }, t('refundStudentBtn')) : null,
        el('button', { className: 'btn btn-secondary', onClick: closeModal }, t('close')),
      ],
    }
  );
}

function modalReceiveStudentOrder(o) {
  openFormModal(
    `${t('receiveTitle')}: ${o.order_number || 'SO-' + o.id}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'alert alert-info' },
        `${o.student_name} | ${t('remaining')}: ${fmtMoney(o.outstanding)} | ${t('quantity')}: ${o.ordered - o.cancelled - o.delivered}`
      ),
      el('div', { className: 'form-grid' },
        field(t('method'), paymentMethodSelect('paymentMethod', 'CASH')),
        field(t('date'), el('input', { name: 'date', type: 'date' })),
        field(t('reference'), el('input', { name: 'reference' })),
        field(t('notes'), el('input', { name: 'notes' })),
      )
    ),
    async (fd, key) => {
      await api(`student-orders/${o.id}/receive`, { body: Object.fromEntries(fd), key });
      toast(t('receivedOk'), 'success');
      navigate('student-orders');
    },
    { submitLabel: t('receiveBtn'), notice: t('receiveNotice') }
  );
}

function modalCancelStudentOrder(o) {
  openFormModal(t('cancelUndeliveredBtn'), field(t('reasonPrompt'), el('textarea', { name: 'reason', required: true })), async (fd, key) => {
    await api('student-cancellations', { body: { orderId: o.id, reason: fd.get('reason') }, key });
    toast(t('updatedOk'), 'success');
    navigate('student-orders');
  }, { submitLabel: t('confirmAction') });
}

function modalStudentRefund(o) {
  openFormModal(`${t('refundStudentBtn')} (${o.student_name})`,
    el('div', { className: 'form-grid' },
      field(`${t('amount')} (${fmtMoney(o.refund_due)})`, el('input', { name: 'amount', required: true, value: o.refund_due })),
      field(t('method'), paymentMethodSelect('paymentMethod', 'CASH')),
      field(t('date'), el('input', { name: 'date', type: 'date' })),
      field(t('notes'), el('input', { name: 'notes' })),
    ),
    async (fd, key) => {
      await api('student-refunds', { body: { orderId: o.id, ...Object.fromEntries(fd) }, key });
      toast(t('savedOk'), 'success');
      navigate('student-orders');
    }
  );
}

// ============================================================
// 8. COMMISSIONS
// ============================================================
async function creditSingleCommission(c) {
  if (!(await confirmDialog(t('creditToBalance'), `${c.teacher_name || c.teacher}: ${fmtMoney(c.net)}`, t('confirmAction')))) return;
  await api('commission-credits', { body: { commissionId: c.id }, key: crypto.randomUUID() });
  toast(t('savedOk'), 'success');
  navigate(state.route);
}

async function confirmAndDistributeBook({ teacherId, bookId, teacherName, bookTitle, totalEligible, ordersCount, reopenDetails = false }) {
  const confirmBody = el('div', { className: 'form-stack' },
    el('div', { className: 'alert alert-info' }, t('distributeConfirmMsg')),
    el('div', { className: 'kpi-grid' },
      kpiCard(t('navTeachers'), teacherName, '', 'comm'),
      kpiCard(t('navBooks'), bookTitle, '', 'student'),
      kpiCard(t('totalOutstandingComm'), fmtMoney(totalEligible), '', 'cash'),
      kpiCard(t('ordersCount'), String(ordersCount), '', 'warn'),
    )
  );
  const ok = await new Promise(resolve => {
    openModal(t('distributeFullBtn'), confirmBody, {
      footer: [
        el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => { closeModal(); resolve(false); } }, t('cancelAction')),
        el('button', { type: 'button', className: 'btn btn-success', onClick: () => resolve(true) }, t('confirmAction')),
      ],
    });
  });
  if (!ok) {
    if (reopenDetails) await modalBookCommissionDetails(teacherId, bookId);
    return;
  }
  const idemKey = crypto.randomUUID();
  try {
    await api('teacher-commissions/distribute-book', {
      body: { teacherId, bookId },
      key: idemKey,
    });
    closeModal();
    toast(t('distributedOk'), 'success');
    await navigate('commissions');
  } catch (err) {
    toast(err.message, 'error');
    if (reopenDetails) await modalBookCommissionDetails(teacherId, bookId);
  }
}

async function viewCommissions() {
  let fTeacher = '';
  const wrap = el('div');

  const load = async () => {
    const qs = new URLSearchParams();
    if (fTeacher) qs.set('teacherId', fTeacher);
    const { data } = await api(`teacher-commissions/aggregated${qs.toString() ? '?' + qs : ''}`);
    const hideTeacherCol = isTeacher() || !!fTeacher;
    const headers = [
      ...(hideTeacherCol ? [] : [t('navTeachers')]),
      t('navBooks'),
      { label: t('totalOutstandingComm'), num: true },
      '',
    ];
    const rows = data.map(row => [
      ...(hideTeacherCol ? [] : [row.teacher_name]),
      el('strong', {}, row.book_title),
      fmtMoney(row.total_outstanding),
      el('div', { className: 'row-actions' },
        el('button', {
          className: 'btn btn-secondary btn-sm',
          onClick: () => modalBookCommissionDetails(row.teacher_id, row.book_id),
        }, t('details')),
        isOwner() && Number(row.total_outstanding) > 0 ? el('button', {
          className: 'btn btn-success btn-sm',
          onClick: () => confirmAndDistributeBook({
            teacherId: row.teacher_id,
            bookId: row.book_id,
            teacherName: row.teacher_name,
            bookTitle: row.book_title,
            totalEligible: row.total_outstanding,
            ordersCount: row.orders_count,
            reopenDetails: false,
          }),
        }, t('distributeFullBtn')) : null
      ),
    ]);
    wrap.replaceChildren(renderTable(headers, rows, t('noData'), t('commAggSubtitle')));
  };

  await load();
  return el('div', { className: 'bento-card form-stack' },
    el('div', { className: 'toolbar' },
      el('div', { className: 'filter-row' },
        !isTeacher() ? (() => { const s = teacherSelect('t', '', false, true); s.onchange = e => { fTeacher = e.target.value; load(); }; return s; })() : null,
        el('span', { className: 'bento-card-subtitle' }, t('commAggSubtitle'))
      )
    ),
    wrap
  );
}

async function modalBookCommissionDetails(teacherId, bookId) {
  const { data: d } = await api(`teacher-commissions/book-details?teacherId=${teacherId}&bookId=${bookId}`);
  const distBtn = isOwner() && Number(d.totalEligible) > 0
    ? el('button', {
        className: 'btn btn-success',
        onClick: () => confirmAndDistributeBook({
          teacherId,
          bookId,
          teacherName: d.teacherName,
          bookTitle: d.bookTitle,
          totalEligible: d.totalEligible,
          ordersCount: d.ordersCount,
          reopenDetails: true,
        }),
      }, t('distributeFullBtn'))
    : null;

  openModal(
    `${d.bookTitle} — ${d.teacherName}`,
    el('div', { className: 'form-stack' },
      el('div', { className: 'kpi-grid' },
        kpiCard(t('navTeachers'), d.teacherName, '', 'comm'),
        kpiCard(t('navBooks'), d.bookTitle, '', 'student'),
        kpiCard(t('totalOutstandingComm'), fmtMoney(d.totalEligible), `${t('ordersCount')}: ${d.ordersCount}`, 'cash'),
      ),
      renderTable(
        [
          t('orderNumber'),
          t('studentName'),
          t('date'),
          { label: t('quantity'), num: true },
          { label: t('commPerCopy'), num: true },
          { label: t('orderTotalComm'), num: true },
          { label: t('alreadyDistributed'), num: true },
          { label: t('remainingEligible'), num: true },
        ],
        d.orders.map(o => [
          el('strong', {}, o.order_reference),
          emptyIfNull(o.student_name),
          fmtDate(o.order_date),
          o.quantity,
          fmtMoney(o.commission_per_copy),
          fmtMoney(o.total_commission),
          fmtMoney(o.amount_distributed),
          el('strong', { style: 'color:var(--cash)' }, fmtMoney(o.remaining_eligible)),
        ]),
        t('noData')
      )
    ),
    {
      wide: true,
      footer: [
        distBtn,
        el('button', { className: 'btn btn-secondary', onClick: closeModal }, t('close')),
      ],
    }
  );
}

// ============================================================
// 9. REPORTS
// ============================================================
const REPORTS = [
  ['teachers-financial-summary', 'الملخص المالي للمدرسين', 'Teachers Financial Summary'],
  ['teacher-order-debt', 'مديونية طلبات المدرسين', 'Teacher Order Debt'],
  ['student-sales', 'مبيعات وطلبات الطلاب', 'Student Sales'],
  ['student-collections', 'تحصيلات الطلاب', 'Student Collections'],
  ['teacher-account-ledger', 'كشف الحساب النقدي', 'Teacher Cash Ledger'],
  ['teacher-commissions', 'تقرير العمولات', 'Commissions Report'],
];

async function viewReports() {
  const wrap = el('div');
  const repSel = el('select', { onChange: e => { state.reportName = e.target.value; run(); } },
    ...REPORTS.map(([k, ar, en]) => el('option', { value: k, selected: state.reportName === k }, getLang() === 'en' ? en : ar)));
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
    wrap.replaceChildren(el('div', { className: 'loading-bar' }, t('loading')));
    const qs = buildQs();
    const { data } = await api(`reports/${state.reportName}${qs ? '?' + qs : ''}`);
    const heads = data.columns.map(([k, label]) => getLang() === 'en' ? k : label);
    const rows = data.rows.map(r => data.columns.map(([k]) => emptyIfNull(r[k])));
    wrap.replaceChildren(renderTable(heads, rows, t('noData')));
  };

  await run();
  return el('div', { className: 'bento-card form-stack' },
    el('div', { className: 'toolbar' },
      el('div', { className: 'filter-row' }, repSel, tSel, fromIn, toIn, el('button', { className: 'btn btn-primary btn-sm', onClick: run }, t('runReport'))),
      el('div', { className: 'row-actions' },
        el('button', { className: 'btn btn-secondary btn-sm', onClick: () => window.print() }, t('print')),
        el('button', { className: 'btn btn-success btn-sm', onClick: () => downloadCsv(`reports/${state.reportName}/export?${buildQs()}`, `${state.reportName}.csv`).catch(e => toast(e.message, 'error')) }, t('exportCsv')),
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
    renderTable([t('date'), t('status'), t('navTeachers'), t('username'), 'Entity', t('notes')],
      data.map(l => [fmtDateTime(l.created_at), l.title || l.event_type, emptyIfNull(l.teacher_name), emptyIfNull(l.created_by), l.entity_type,
        el('span', { className: 'ltr', style: 'font-size:11px;color:var(--text-muted)' }, JSON.stringify(l.details || {}))]),
      t('noData'))
  );
}

// ============================================================
// 11. USERS / STAFF (OWNER)
// ============================================================
async function viewUsers() {
  const { data } = await api('users');
  return el('div', { className: 'bento-card' },
    el('div', { className: 'toolbar', style: 'margin-bottom:14px' },
      el('span', { className: 'bento-card-subtitle' }, t('subUsers')),
      el('button', { className: 'btn btn-primary', onClick: () => modalCreateUser() }, `+ ${t('navUsers')}`)
    ),
    renderTable([t('username'), 'Name', t('status'), t('navTeachers'), t('active'), ''],
      data.map(u => [u.username, emptyIfNull(u.display_name),
        badge(u.role === 'OWNER' ? 'blue' : u.role === 'TEACHER' ? 'amber' : 'sky', u.role === 'OWNER' ? t('roleOwner') : u.role === 'TEACHER' ? t('roleTeacher') : t('roleStaff')),
        emptyIfNull(u.teacher_name),
        badge(u.is_active ? 'PAID' : 'CANCELLED', u.is_active ? t('active') : t('inactive')),
        el('div', { className: 'row-actions' },
          el('button', { className: 'btn btn-secondary btn-sm', onClick: () => modalResetPw(u) }, t('changePassword')),
          u.username !== state.user.username ? el('button', { className: `btn btn-sm ${u.is_active ? 'btn-ghost btn-danger-text' : 'btn-success'}`, onClick: async () => {
            await api(`users/${u.id}/${u.is_active ? 'deactivate' : 'reactivate'}`, { method: 'POST', key: crypto.randomUUID() });
            toast(t('updatedOk'), 'success'); navigate('users');
          } }, u.is_active ? t('deactivate') : t('activate')) : ''
        )]))
  );
}

function modalCreateUser() {
  const roleSel = el('select', { name: 'role' },
    el('option', { value: 'STAFF' }, t('roleStaff')),
    el('option', { value: 'TEACHER' }, t('roleTeacher')),
    el('option', { value: 'OWNER' }, t('roleOwner'))
  );
  const tWrap = field(t('navTeachers'), teacherSelect('teacherId', '', false, false));
  tWrap.hidden = true;
  tWrap.querySelector('select').required = false;
  roleSel.onchange = () => {
    const isT = roleSel.value === 'TEACHER';
    tWrap.hidden = !isT;
    tWrap.querySelector('select').required = isT;
  };
  openFormModal(t('navUsers'),
    el('div', { className: 'form-grid' },
      field(t('username'), el('input', { name: 'username', required: true })),
      field('Display Name', el('input', { name: 'displayName' })),
      field(t('newPassword'), el('input', { name: 'password', type: 'password', required: true })),
      field(t('status'), roleSel),
      tWrap,
    ),
    async (fd, key) => {
      await api('users', { body: Object.fromEntries(fd), key });
      toast(t('savedOk'), 'success');
      navigate('users');
    }
  );
}

function modalResetPw(u) {
  openFormModal(`${t('changePassword')}: ${u.username}`,
    field(t('newPassword'), el('input', { name: 'password', type: 'password', required: true })),
    async (fd, key) => {
      await api(`users/${u.id}/reset-password`, { body: { password: fd.get('password') }, key });
      toast(t('updatedOk'), 'success');
    }
  );
}

// ============================================================
// 12. SETTINGS & TELEGRAM (OWNER) + ARC AGENCY FOOTER
// ============================================================
const svgIcon = pathD => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('class', 'contact-icon');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', pathD);
  s.append(p);
  return s;
};

const ICON_USER = 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z';
const ICON_PHONE = 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.58 2.81.7A2 2 0 0 1 22 16.92z';
const ICON_MSG = 'M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z';
const ICON_MAIL = 'M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z M22 6l-10 7L2 6';
const ICON_GLOBE = 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z';

function formatWaHref(num) {
  const digits = String(num || '').replace(/\D/g, '');
  if (!digits) return '#';
  const intl = digits.startsWith('0') ? '2' + digits : digits;
  return `https://wa.me/${intl}`;
}

function renderSettingsFooter(ownerContact) {
  const hasOwnerInfo = ownerContact.name || ownerContact.phone || ownerContact.whatsapp || ownerContact.email;
  return el('footer', { className: 'bento-card settings-footer' },
    el('div', { className: 'settings-footer-grid' },
      // 1. Branding Section (Fixed ARC Agency)
      el('div', { className: 'footer-col' },
        el('a', { href: 'https://arcagency.tech', target: '_blank', rel: 'noopener noreferrer', className: 'arc-brand-box', style: 'text-decoration:none' },
          el('img', { src: '/images/arc-agency-logo.png', alt: 'ARC Agency', className: 'arc-logo' }),
          el('span', { className: 'arc-powered' }, t('poweredByArc'))
        ),
        el('div', { className: 'contact-row' },
          svgIcon(ICON_GLOBE),
          el('a', { href: 'https://arcagency.tech', target: '_blank', rel: 'noopener noreferrer', className: 'contact-link' }, `${t('contactWebsite')}: arcagency.tech`)
        )
      ),
      // 2. Contact Admin Section (Editable Library Owner)
      el('div', { className: 'footer-col' },
        el('h4', { className: 'footer-col-title' }, t('contactAdmin')),
        hasOwnerInfo ? el('div', { className: 'contact-list' },
          ownerContact.name ? el('div', { className: 'contact-row' }, svgIcon(ICON_USER), el('span', {}, `${t('contactName')}: ${ownerContact.name}`)) : null,
          ownerContact.phone ? el('div', { className: 'contact-row' }, svgIcon(ICON_PHONE), el('a', { href: `tel:${ownerContact.phone}`, className: 'contact-link ltr' }, ownerContact.phone)) : null,
          ownerContact.whatsapp ? el('div', { className: 'contact-row' }, svgIcon(ICON_MSG), el('a', { href: formatWaHref(ownerContact.whatsapp), target: '_blank', rel: 'noopener noreferrer', className: 'contact-link ltr' }, `${t('contactWhatsapp')}: ${ownerContact.whatsapp}`)) : null,
          ownerContact.email ? el('div', { className: 'contact-row' }, svgIcon(ICON_MAIL), el('a', { href: `mailto:${ownerContact.email}`, className: 'contact-link ltr' }, ownerContact.email)) : null,
        ) : el('p', { className: 'bento-card-subtitle' }, t('noContactInfo'))
      ),
      // 3. Technical Support Section (Fixed ARC Agency)
      el('div', { className: 'footer-col' },
        el('h4', { className: 'footer-col-title' }, t('technicalSupport')),
        el('div', { className: 'contact-list' },
          el('div', { className: 'contact-row' }, svgIcon(ICON_MSG), el('a', { href: 'https://wa.me/201026477287', target: '_blank', rel: 'noopener noreferrer', className: 'contact-link ltr' }, `${t('contactWhatsapp')}: 01026477287`)),
          el('div', { className: 'contact-row' }, svgIcon(ICON_MAIL), el('a', { href: 'mailto:abdallah.sameh.elsanhory@gmail.com', className: 'contact-link ltr' }, 'abdallah.sameh.elsanhory@gmail.com')),
          el('div', { className: 'contact-row' }, svgIcon(ICON_GLOBE), el('a', { href: 'https://arcagency.tech', target: '_blank', rel: 'noopener noreferrer', className: 'contact-link' }, `${t('contactWebsite')}: arcagency.tech`)),
        )
      )
    )
  );
}

async function refreshAppFooter() {
  const host = document.querySelector('#app-footer');
  if (!host || !state.user) return;
  try {
    const { data } = await api('owner-contact');
    host.replaceChildren(renderSettingsFooter(data));
  } catch {
    host.replaceChildren(renderSettingsFooter({}));
  }
}

async function viewSettings() {
  const [{ data: gen }, { data: tg }] = await Promise.all([api('settings'), api('telegram/settings')]);
  const pick = teacherSelect('teacherId', '', false, false);

  const genForm = el('form', { className: 'form-stack', onSubmit: async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('settings', { method: 'PATCH', body: Object.fromEntries(fd) });
      toast(t('savedOk'), 'success');
    } catch (err) { toast(err.message, 'error'); }
  } },
    el('div', { className: 'form-grid' },
      field(t('appName'), el('input', { name: 'app_name', value: gen.app_name || 'مكتبة كيان' })),
      field(t('currency'), el('input', { name: 'currency', value: gen.currency || 'EGP' })),
    ),
    el('button', { type: 'submit', className: 'btn btn-primary', style: 'align-self:flex-start' }, t('saveChanges'))
  );

  const contactForm = el('form', { className: 'form-stack', onSubmit: async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('settings', { method: 'PATCH', body: Object.fromEntries(fd) });
      await refreshAppFooter();
      toast(t('savedOk'), 'success');
    } catch (err) { toast(err.message, 'error'); }
  } },
    el('p', { className: 'bento-card-subtitle', style: 'margin:0' }, t('ownerContactSubtitle')),
    el('div', { className: 'form-grid' },
      field(t('contactName'), el('input', { name: 'owner_contact_name', value: gen.owner_contact_name || '' })),
      field(t('contactPhone'), el('input', { name: 'owner_contact_phone', value: gen.owner_contact_phone || '' })),
      field(t('contactWhatsapp'), el('input', { name: 'owner_contact_whatsapp', value: gen.owner_contact_whatsapp || '' })),
      field(t('contactEmail'), el('input', { name: 'owner_contact_email', type: 'email', value: gen.owner_contact_email || '' })),
    ),
    el('button', { type: 'submit', className: 'btn btn-primary', style: 'align-self:flex-start' }, t('saveChanges'))
  );

  const tgForm = el('form', { className: 'form-stack', onSubmit: async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('telegram/settings', { body: { botToken: fd.get('botToken'), chatId: fd.get('chatId') } });
      toast(t('savedOk'), 'success');
      navigate('settings');
    } catch (err) { toast(err.message, 'error'); }
  } },
    el('div', { className: 'alert alert-info' }, `${tg.tokenConfigured ? tg.maskedToken : t('inactive')} | ${tg.maskedChatId || '—'}`),
    el('div', { className: 'form-grid' },
      field('Bot Token', el('input', { name: 'botToken', type: 'password', placeholder: '123456:ABC...' })),
      field('Chat ID *', el('input', { name: 'chatId', required: true, value: tg.chatId || '' })),
    ),
    el('div', { className: 'row-actions' },
      el('button', { type: 'submit', className: 'btn btn-primary' }, t('saveChanges')),
      el('button', { type: 'button', className: 'btn btn-secondary', onClick: async () => {
        try { await api('telegram/test', { body: {} }); toast(t('savedOk'), 'success'); }
        catch (err) { toast(err.message, 'error'); }
      } }, t('testConnection'))
    )
  );

  return el('div', { className: 'form-stack' },
    el('div', { className: 'bento-card' }, el('h3', { className: 'bento-card-title', style: 'margin-bottom:12px' }, t('navSettings')), genForm),
    el('div', { className: 'bento-card' }, el('h3', { className: 'bento-card-title', style: 'margin-bottom:12px' }, t('contactAdmin')), contactForm),
    el('div', { className: 'bento-card' }, el('h3', { className: 'bento-card-title', style: 'margin-bottom:12px' }, 'Telegram'), tgForm),
    el('div', { className: 'bento-card form-stack' },
      el('h3', { className: 'bento-card-title' }, t('sendTelegramBtn')),
      el('div', { className: 'toolbar' }, pick,
        el('button', { className: 'btn btn-primary btn-sm', onClick: () => { if (pick.value) modalTelegramPreview(pick.value, pick.selectedOptions[0]?.textContent || ''); else toast(t('chooseTeacher'), 'error'); } }, t('open'))),
    )
  );
}

async function modalTelegramPreview(teacherId, name) {
  let reportType = 'FINANCIAL';
  let current = await api(`telegram/preview?teacherId=${teacherId}&reportType=${reportType}`).then(r => r.data);

  const typeSel = el('select', { style: 'min-width:240px' },
    el('option', { value: 'FINANCIAL', selected: true }, t('tgFinancial')),
    el('option', { value: 'INVENTORY' }, t('tgInventory')),
  );
  const statusEl = el('div', { className: 'alert alert-info' }, current.chatConfigured ? `${current.maskedChatId}` : t('inactive'));
  const box = el('div', { className: 'preview-box' }, current.message);

  typeSel.onchange = async () => {
    reportType = typeSel.value;
    box.textContent = t('loading');
    current = (await api(`telegram/preview?teacherId=${teacherId}&reportType=${reportType}`)).data;
    box.textContent = current.message;
  };

  openModal(
    `${t('sendTelegramBtn')} — ${name}`,
    el('div', { className: 'form-stack' },
      field(t('tgReportType'), typeSel),
      statusEl,
      box
    ),
    {
      wide: true,
      footer: [
        el('button', { className: 'btn btn-secondary', onClick: async () => { await navigator.clipboard.writeText(current.message); toast(t('savedOk'), 'success'); } }, t('copyMessage')),
        current.chatConfigured ? el('button', { className: 'btn btn-primary', onClick: async () => {
          try {
            await api('telegram/send', { body: { teacherId, reportType, message: current.message, at: current.at } });
            toast(t('savedOk'), 'success');
            closeModal();
          } catch (err) { toast(err.message, 'error'); }
        } }, t('sendTelegram')) : null,
        el('button', { className: 'btn btn-ghost', onClick: closeModal }, t('close')),
      ],
    }
  );
}

// ============================================================
// GLOBAL SEARCH, LANGUAGE SWITCHER & AUTH FLOW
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
        [t('navTeachers'), data.teachers.map(tr => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; navigate('teachers', { teacherId: tr.id, tab: 'overview' }); } }, tr.name, t('roleTeacher')))],
        [t('navBooks'), data.books.map(b => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; navigate('books'); } }, b.title, t('navBooks')))],
        [t('navTeacherOrders'), data.teacherOrders.map(o => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; modalTeacherOrderDetail(o.order_id); } }, `${o.order_number} — ${o.teacher_name}`, fmtMoney(o.outstanding)))],
        [t('navStudentOrders'), data.studentOrders.map(o => el('button', { className: 'search-hit', onClick: () => { searchDrop.hidden = true; modalStudentOrderDetail(o.id); } }, `${o.order_number} — ${o.student_name}`, fmtMoney(o.outstanding)))],
      ].filter(([, arr]) => arr.length);
      if (!groups.length) searchDrop.replaceChildren(el('div', { className: 'empty-state', style: 'padding:12px' }, t('noData')));
      else searchDrop.replaceChildren(...groups.flatMap(([title, hits]) => [el('div', { className: 'search-group-title' }, title), ...hits]));
      searchDrop.hidden = false;
    } catch { searchDrop.hidden = true; }
  }, 220);
});
document.addEventListener('click', e => { if (!searchDrop.contains(e.target) && e.target !== searchInput) searchDrop.hidden = true; });

function switchLanguage() {
  setLang(getLang() === 'en' ? 'ar' : 'en');
  applyStaticTranslations();
  if (state.user) {
    navigate(state.route);
    refreshAppFooter();
  }
}

function showApp() {
  document.querySelector('#login-view').hidden = true;
  document.querySelector('#app-shell').hidden = false;
  document.querySelector('#user-display-name').textContent = state.user?.displayName || state.user?.username || '';
  document.querySelector('#user-avatar').textContent = (state.user?.displayName || state.user?.username || 'K').slice(0, 1);
  applyStaticTranslations();
  navigate('dashboard');
  refreshAppFooter();
}

function doLogout(silent = false) {
  if (!silent && getToken()) api('auth/logout', { method: 'POST' }).catch(() => {});
  clearSession();
  state.user = null;
  document.querySelector('#app-shell').hidden = true;
  document.querySelector('#login-view').hidden = false;
  applyStaticTranslations();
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
document.querySelector('#btn-lang').onclick = switchLanguage;
document.querySelector('#btn-lang-login').onclick = switchLanguage;
document.querySelector('#menu-toggle').onclick = () => toggleSidebar(true);
document.querySelector('#sidebar-close').onclick = () => toggleSidebar(false);
document.querySelector('#sidebar-backdrop').onclick = () => toggleSidebar(false);
document.querySelector('#btn-change-pw').onclick = () => {
  openFormModal(t('changePassword'),
    el('div', { className: 'form-stack' },
      field(t('currentPassword'), el('input', { name: 'currentPassword', type: 'password', required: true })),
      field(t('newPassword'), el('input', { name: 'newPassword', type: 'password', required: true })),
    ),
    async (fd, key) => {
      await api('auth/change-password', { body: Object.fromEntries(fd), key });
      toast(t('passwordChanged'), 'success');
      doLogout(true);
    }
  );
};

// Boot
applyDocumentLang();
applyStaticTranslations();
if (getToken()) {
  api('auth/me').then(({ data }) => { state.user = data; setSession(getToken(), data); showApp(); }).catch(() => doLogout(true));
}

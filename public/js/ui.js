import { t, getLang } from './i18n.js';

export const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'className') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'textContent') node.textContent = v;
    else if (k === 'checked' || k === 'disabled' || k === 'required' || k === 'selected' || k === 'hidden' || k === 'readOnly') node[k] = Boolean(v);
    else node.setAttribute(k, String(v));
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
};

export const fmtMoney = v => {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return `0.00 ${t('currency')}`;
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${t('currency')}`;
};

export const fmtDate = v => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'ar-EG', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Africa/Cairo',
  });
};

export const fmtDateTime = v => {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString(getLang() === 'en' ? 'en-GB' : 'ar-EG', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Cairo',
  });
};

const STATUS_COLORS = {
  PAID: 'green',
  PARTIAL: 'amber',
  UNPAID: 'red',
  CANCELLED: 'gray',
  UNALLOCATED: 'amber',
  FULLY_ALLOCATED: 'green',
  NOT_DELIVERED: 'red',
  DELIVERED: 'green',
  PENDING: 'amber',
  CONFIRMED: 'blue',
  CREDITED: 'green',
  REVERSED: 'gray',
  RECORDED: 'blue',
  DEPOSIT: 'green',
  WITHDRAWAL: 'red',
  COMMISSION_CREDIT: 'blue',
  COMMISSION_REVERSAL: 'amber',
  TEACHER_PAYMENT: 'sky',
  DEBT_SETTLEMENT: 'amber',
  CASH: 'green',
  VODAFONE_CASH: 'red',
  INSTA_PAY: 'blue',
  FAWRY: 'amber',
  OTHER: 'gray',
};

export const badge = (code, customLabel) => {
  const color = STATUS_COLORS[code] || 'gray';
  const label = customLabel || t(`st_${code}`) !== `st_${code}` ? t(`st_${code}`) : (t(`pm_${code}`) !== `pm_${code}` ? t(`pm_${code}`) : code || '—');
  return el('span', { className: `badge badge-${color}` }, customLabel || label);
};

export function toast(message, type = 'info') {
  const root = document.querySelector('#toast-root');
  const node = el('div', { className: `toast ${type}` }, message);
  root.append(node);
  setTimeout(() => node.remove(), 3800);
}

const modalRoot = () => document.querySelector('#modal-root');
const modalBox = () => document.querySelector('#modal-box');

export function closeModal() {
  modalRoot().hidden = true;
  modalBox().replaceChildren();
  modalBox().classList.remove('wide');
}

export function openModal(title, bodyNode, { wide = false, footer = null } = {}) {
  const box = modalBox();
  box.classList.toggle('wide', wide);
  const header = el('div', { className: 'modal-header' },
    el('h3', {}, title),
    el('button', { type: 'button', className: 'icon-btn', onClick: closeModal, 'aria-label': t('close') }, t('close'))
  );
  box.replaceChildren(header, bodyNode, footer ? el('div', { className: 'modal-footer' }, footer) : '');
  modalRoot().hidden = false;
  modalRoot().onclick = e => { if (e.target === modalRoot()) closeModal(); };
}

export function confirmDialog(title, message, confirmLabel = t('confirmAction'), danger = false) {
  return new Promise(resolve => {
    const done = val => { closeModal(); resolve(val); };
    openModal(
      title,
      el('div', { className: danger ? 'alert alert-error' : 'alert alert-info' }, message),
      {
        footer: [
          el('button', { type: 'button', className: 'btn btn-secondary', onClick: () => done(false) }, t('cancelAction')),
          el('button', { type: 'button', className: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onClick: () => done(true) }, confirmLabel),
        ],
      }
    );
  });
}

export function renderTable(headers, rows, emptyTitle = t('noData'), emptyNote = t('noDataHint')) {
  if (!rows.length) {
    return el('div', { className: 'empty-state' }, el('strong', {}, emptyTitle), el('span', {}, emptyNote));
  }
  return el('div', { className: 'table-wrap' },
    el('table', {},
      el('thead', {}, el('tr', {}, ...headers.map(h => {
        const isObj = typeof h === 'object' && h !== null;
        return el('th', { className: isObj && h.num ? 'num' : '' }, isObj ? h.label : h);
      }))),
      el('tbody', {}, ...rows.map(cells =>
        el('tr', {}, ...cells.map((c, idx) => {
          const h = headers[idx];
          const isNum = typeof h === 'object' && h?.num;
          return el('td', { className: isNum ? 'num' : '' }, c ?? '—');
        }))
      ))
    )
  );
}

export const kpiCard = (label, value, note, kind = '') =>
  el('div', { className: `kpi-card ${kind}` },
    el('span', { className: 'kpi-label' }, label),
    el('strong', { className: 'kpi-value' }, value),
    note ? el('span', { className: 'kpi-note' }, note) : null
  );

export const emptyIfNull = v => (v === null || v === undefined || v === '' ? '—' : v);

import PDFDocument from 'pdfkit';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const PAGE_MARGIN = 46;
const CONTENT_WIDTH = A4_WIDTH - PAGE_MARGIN * 2;
const FOOTER_Y = 805;

const colors = {
  ink: '#17352f',
  text: '#263a35',
  muted: '#6f7f79',
  line: '#dfe7e3',
  soft: '#f3f7f5',
  green: '#1f6f5c',
  gold: '#c29a5b',
  white: '#ffffff',
};

const fontRegular = path.resolve(process.cwd(), 'node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff');
const fontBold = path.resolve(process.cwd(), 'node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-700-normal.woff');
const arcLogoPath = path.resolve(process.cwd(), 'public/images/arc-agency-logo.png');
const kayanLogoPath = path.resolve(process.cwd(), 'public/assets/brand/kayan-logo-nobg.png');

function documentBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: PAGE_MARGIN,
      margins: { top: PAGE_MARGIN, bottom: 64, left: PAGE_MARGIN, right: PAGE_MARGIN },
      compress: true,
      info: {
        Title: 'Kayan Library Report',
        Author: 'Kayan Library',
        Subject: 'Financial and administrative report',
        Creator: 'Kayan Library',
        Producer: 'Kayan Library with PDFKit',
      },
    });
    let pageNumber = 0;
    if (existsSync(fontRegular)) doc.registerFont('KayanArabic', fontRegular);
    if (existsSync(fontBold)) doc.registerFont('KayanArabicBold', fontBold);
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

function arabic(doc, bold = false) {
  doc.font(existsSync(bold ? fontBold : fontRegular) ? (bold ? 'KayanArabicBold' : 'KayanArabic') : (bold ? 'Helvetica-Bold' : 'Helvetica'));
}

function moneyText(value) {
  const n = Number(value || 0);
  return `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`;
}

function cleanText(value) {
  return String(value ?? '').replace(/\r?\n/g, ' ').trim();
}

function addPageHeader(doc, { title, subtitle, documentLabel }) {
  const y = 38;
  if (existsSync(kayanLogoPath)) {
    try { doc.image(readFileSync(kayanLogoPath), PAGE_MARGIN, y - 4, { width: 44, height: 44 }); } catch {}
  }

  doc.fillColor(colors.ink); arabic(doc, true); doc.fontSize(16);
  doc.text(cleanText(title), PAGE_MARGIN + 62, y + 2, { width: CONTENT_WIDTH - 62, align: 'right' });

  doc.fillColor(colors.muted); arabic(doc); doc.fontSize(9);
  doc.text(cleanText(subtitle || 'مكتبة كيان'), PAGE_MARGIN + 62, y + 24, { width: CONTENT_WIDTH - 62, align: 'right' });

  doc.fillColor(colors.gold); doc.roundedRect(PAGE_MARGIN, y + 52, 104, 18, 9).fill();
  doc.fillColor(colors.white).font('Helvetica-Bold').fontSize(7.5);
  doc.text(cleanText(documentLabel || 'KAYAN REPORT').toUpperCase(), PAGE_MARGIN + 8, y + 57, { width: 88, align: 'center' });

  doc.moveTo(PAGE_MARGIN, y + 78).lineTo(A4_WIDTH - PAGE_MARGIN, y + 78).strokeColor(colors.line).lineWidth(0.8).stroke();
  doc.y = y + 96;
}

function addPageFooter(doc) {
  doc.moveTo(PAGE_MARGIN, FOOTER_Y - 16).lineTo(A4_WIDTH - PAGE_MARGIN, FOOTER_Y - 16).strokeColor(colors.line).lineWidth(0.7).stroke();
  doc.fillColor(colors.muted); doc.font('Helvetica').fontSize(8);
  doc._fragment('Powered by', PAGE_MARGIN + 168, FOOTER_Y - 2, { lineWidth: 62, textWidth: 62, align: 'right' });
  if (existsSync(arcLogoPath)) {
    try { doc.image(readFileSync(arcLogoPath), PAGE_MARGIN + 234, FOOTER_Y - 14, { width: 30, height: 30, link: 'https://arcagency.tech' }); } catch {}
  } else {
    doc.fillColor(colors.ink).font('Helvetica-Bold').fontSize(9);
    doc._fragment('ARC Agency', PAGE_MARGIN + 228, FOOTER_Y - 3, { lineWidth: 72, textWidth: 72, align: 'center', link: 'https://arcagency.tech' });
  }
  doc.fillColor(colors.ink).font('Helvetica-Bold').fontSize(8);
  doc._fragment('ARC Agency', PAGE_MARGIN + 268, FOOTER_Y - 2, { lineWidth: 82, textWidth: 82, align: 'left', link: 'https://arcagency.tech' });
}

function ensureSpace(doc, required, pageOptions) {
  if (doc.y + required <= FOOTER_Y - 28) return;
  addPageFooter(doc);
  doc.addPage();
  addPageHeader(doc, pageOptions);
  addPageFooter(doc);
}

function addMetaLine(doc, leftText, rightText) {
  doc.fillColor(colors.soft).roundedRect(PAGE_MARGIN, doc.y, CONTENT_WIDTH, 34, 7).fill();
  arabic(doc, true); doc.fillColor(colors.ink).fontSize(9);
  doc.text(cleanText(rightText), PAGE_MARGIN + 12, doc.y + 9, { width: 250, align: 'right' });
  arabic(doc); doc.fillColor(colors.muted);
  doc.text(cleanText(leftText), PAGE_MARGIN + 268, doc.y + 9, { width: 225, align: 'left' });
  doc.y += 46;
}

function addSectionTitle(doc, text) {
  doc.fillColor(colors.ink); arabic(doc, true); doc.fontSize(11);
  doc.text(cleanText(text), PAGE_MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'right' });
  doc.y += 20;
  doc.moveTo(PAGE_MARGIN, doc.y - 8).lineTo(A4_WIDTH - PAGE_MARGIN, doc.y - 8).strokeColor(colors.line).stroke();
}

function addKeyValueRows(doc, rows, pageOptions) {
  for (const [label, value] of rows || []) {
    ensureSpace(doc, 24, pageOptions);
    const y = doc.y;
    doc.fillColor(colors.text); arabic(doc, true); doc.fontSize(9);
    doc.text(cleanText(label), PAGE_MARGIN + 270, y, { width: 215, align: 'right' });
    doc.fillColor(colors.text); arabic(doc); doc.fontSize(9);
    doc.text(cleanText(value), PAGE_MARGIN, y, { width: 245, align: 'left' });
    doc.moveTo(PAGE_MARGIN, y + 17).lineTo(A4_WIDTH - PAGE_MARGIN, y + 17).strokeColor('#edf2ef').stroke();
    doc.y = y + 24;
  }
}

function addRowsTable(doc, columns, rows, pageOptions) {
  const tableY = doc.y;
  const rowHeight = 24;
  const headerHeight = 28;
  const widths = columns.map(col => col.width);
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  let x = PAGE_MARGIN + (CONTENT_WIDTH - totalWidth);

  ensureSpace(doc, headerHeight + rowHeight, pageOptions);
  let y = doc.y;

  doc.fillColor(colors.ink).rect(PAGE_MARGIN, y, CONTENT_WIDTH, headerHeight).fill();
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    const colX = i === 0 ? PAGE_MARGIN : PAGE_MARGIN + widths.slice(0, i).reduce((sum, width) => sum + width, 0);
    doc.fillColor(colors.white); arabic(doc, true); doc.fontSize(8.5);
    doc.text(cleanText(col.label), colX + 5, y + 9, { width: widths[i] - 10, align: 'right' });
  }
  y += headerHeight;

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    ensureSpace(doc, rowHeight, pageOptions);
    if (doc.y !== y) y = doc.y;

    if (rowIndex % 2 === 1) doc.fillColor(colors.soft).rect(PAGE_MARGIN, y, CONTENT_WIDTH, rowHeight).fill();
    for (let i = 0; i < columns.length; i++) {
      const col = columns[i];
      const colX = i === 0 ? PAGE_MARGIN : PAGE_MARGIN + widths.slice(0, i).reduce((sum, width) => sum + width, 0);
      doc.fillColor(colors.text); arabic(doc, false); doc.fontSize(8);
      doc.text(cleanText(row[col.key]), colX + 5, y + 7, { width: widths[i] - 10, align: 'right' });
    }
    doc.moveTo(PAGE_MARGIN, y + rowHeight).lineTo(A4_WIDTH - PAGE_MARGIN, y + rowHeight).strokeColor(colors.line).stroke();
    y += rowHeight;
    doc.y = y;
  }

  if (doc.y === tableY) doc.y += headerHeight;
}

export async function createSimpleReportPdf({ title, subtitle, teacherName, period, rows, totals, contact }) {
  const pageOptions = {
    title: title || 'تقرير المكتبة',
    subtitle: subtitle || 'مكتبة كيان',
    documentLabel: 'Kayan Library Report',
  };

  return documentBuffer(doc => {
    addPageHeader(doc, pageOptions);

    doc.fillColor(colors.ink); arabic(doc, true); doc.fontSize(11);
    doc.text(teacherName ? `المدرس: ${teacherName}` : 'تقرير مكتبة كيان', PAGE_MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'right' });
    doc.y += 22;

    addMetaLine(doc, period || 'جميع السجلات المسجلة', `تاريخ الإصدار: ${new Date().toLocaleString('ar-EG', dateLocaleOptions())}`);

    if (contact) {
      const contactValues = [contact.name, contact.phone, contact.whatsapp, contact.email].filter(Boolean);
      if (contactValues.length) {
        doc.fillColor(colors.muted); arabic(doc); doc.fontSize(8.5);
        doc.text(contactValues.join('  |  '), PAGE_MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'right' });
        doc.y += 20;
      }
    }

    addSectionTitle(doc, 'تفاصيل التقرير');

    for (const row of rows || []) {
      ensureSpace(doc, 30, pageOptions);
      const y = doc.y;
      doc.fillColor(colors.text); arabic(doc); doc.fontSize(9);
      doc.text(cleanText(row), PAGE_MARGIN + 18, y, { width: CONTENT_WIDTH - 36, align: 'right' });
      doc.y = y + 26;
      doc.moveTo(PAGE_MARGIN + 18, doc.y - 4).lineTo(A4_WIDTH - PAGE_MARGIN - 18, doc.y - 4).strokeColor('#edf2ef').stroke();
    }

    if (totals?.length) {
      ensureSpace(doc, totals.length * 26 + 38, pageOptions);
      doc.y += 8;
      doc.fillColor(colors.soft).roundedRect(PAGE_MARGIN, doc.y, CONTENT_WIDTH, totals.length * 27 + 24, 8).fill();
      let y = doc.y + 12;
      for (const total of totals) {
        doc.fillColor(colors.ink); arabic(doc, true); doc.fontSize(9.5);
        doc.text(cleanText(total), PAGE_MARGIN + 12, y, { width: CONTENT_WIDTH - 24, align: 'right' });
        y += 27;
      }
      doc.y = y + 8;
    }

    addPageFooter(doc);
  });
}

export async function createTeacherOrderPdf(order, contact) {
  const items = order.items || [];
  const pageOptions = {
    title: 'فاتورة طلب مدرس',
    subtitle: `رقم الفاتورة: ${order.invoiceNumber || order.invoice_number || `TO-${order.order_id}`}`,
    documentLabel: 'Teacher Order',
  };

  return documentBuffer(doc => {
    addPageHeader(doc, pageOptions);

    addMetaLine(doc,
      `التاريخ: ${order.created_at ? new Date(order.created_at).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' }) : '—'}`,
      `المدرس: ${order.teacher_name || '—'}`
    );

    if (contact) {
      const contactValues = [contact.name, contact.phone, contact.whatsapp, contact.email].filter(Boolean);
      if (contactValues.length) {
        doc.fillColor(colors.muted); arabic(doc); doc.fontSize(8.5);
        doc.text(contactValues.join('  |  '), PAGE_MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'right' });
        doc.y += 22;
      }
    }

    addSectionTitle(doc, 'تفاصيل المذكرة');

    const tableRows = items.map(item => ({
      book: item.book_title || item.booklet_name || '—',
      grade: `${item.educational_stage || ''} ${item.grade_year || ''}`.trim() || '—',
      quantity: String(item.quantity || 0),
      unit: moneyText(item.unit_price),
      total: moneyText(item.line_total || Number(item.quantity || 0) * Number(item.unit_price || 0)),
    }));

    addRowsTable(doc, [
      { key: 'book', label: 'المذكرة', width: 178 },
      { key: 'grade', label: 'المرحلة / الصف', width: 98 },
      { key: 'quantity', label: 'الكمية', width: 62 },
      { key: 'unit', label: 'سعر الوحدة', width: 79 },
      { key: 'total', label: 'الإجمالي', width: 86 },
    ], tableRows, pageOptions);

    ensureSpace(doc, 155, pageOptions);
    doc.y += 10;
    doc.fillColor(colors.ink).roundedRect(PAGE_MARGIN, doc.y, CONTENT_WIDTH, 112, 9).fill();

    const summaryY = doc.y + 14;
    const summary = [
      ['الإجمالي', moneyText(order.total)],
      ['المدفوع', moneyText(order.paid)],
      ['المتبقي', moneyText(order.outstanding)],
    ];
    summary.forEach(([label, value], index) => {
      const y = summaryY + index * 28;
      doc.fillColor(index === 2 ? colors.gold : colors.white); arabic(doc, true); doc.fontSize(10);
      doc.text(label, PAGE_MARGIN + 12, y, { width: 135, align: 'right' });
      doc.text(value, PAGE_MARGIN + 258, y, { width: 215, align: 'left' });
    });

    doc.y += 126;
    doc.fillColor(colors.muted); arabic(doc); doc.fontSize(8.5);
    doc.text(`الاستحقاق: ${order.due_date ? new Date(order.due_date).toLocaleDateString('ar-EG') : '—'}  |  حالة التسليم: ${order.delivery_status || 'مسجل'}`, PAGE_MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'right' });

    addPageFooter(doc);
  });
}

export async function createStudentOrderPdf(order, contact) {
  const items = order.items || [];
  const freePrinting = order.freePrinting || [];
  const pageOptions = {
    title: 'فاتورة طلب طالب',
    subtitle: `رقم الفاتورة: ${order.invoice_number || `SO-${order.id}`}`,
    documentLabel: 'Student Order',
  };

  return documentBuffer(doc => {
    addPageHeader(doc, pageOptions);

    addMetaLine(doc,
      `تاريخ الطلب: ${order.created_at ? new Date(order.created_at).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' }) : '—'}`,
      `الطالب: ${order.student_name || '—'}`
    );

    if (contact) {
      const contactValues = [contact.name, contact.phone, contact.whatsapp, contact.email].filter(Boolean);
      if (contactValues.length) {
        doc.fillColor(colors.muted); arabic(doc); doc.fontSize(8.5);
        doc.text(contactValues.join('  |  '), PAGE_MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'right' });
        doc.y += 22;
      }
    }

    addKeyValueRows(doc, [
      ['رقم الطلب', order.order_number || `SO-${order.id}`],
      ['رقم الفاتورة', order.invoice_number || `SO-${order.id}`],
      ['رقم الهاتف', order.student_phone || '—'],
      ['تاريخ التسليم', order.delivery_date ? new Date(`${order.delivery_date}T00:00:00`).toLocaleDateString('ar-EG', { timeZone: 'Africa/Cairo' }) : '—'],
    ], pageOptions);

    addSectionTitle(doc, 'تفاصيل الطلب');

    const tableRows = items.map(item => ({
      book: item.book_title || '—',
      context: `${item.educational_stage || ''} ${item.grade_year || ''}`.trim() || '—',
      quantity: String(item.quantity || 0),
      unit: moneyText(item.unit_sell_price),
      total: moneyText(Number(item.quantity || 0) * Number(item.unit_sell_price || 0)),
    })).concat(freePrinting.map(item => ({
      book: `طباعة حرة: ${item.description || '—'}`,
      context: 'طباعة حرة',
      quantity: String(item.quantity || 0),
      unit: moneyText(item.unit_price),
      total: moneyText(Number(item.quantity || 0) * Number(item.unit_price || 0)),
    })));

    addRowsTable(doc, [
      { key: 'book', label: 'المستند', width: 178 },
      { key: 'context', label: 'المرحلة / الصف', width: 98 },
      { key: 'quantity', label: 'الكمية', width: 62 },
      { key: 'unit', label: 'سعر الوحدة', width: 79 },
      { key: 'total', label: 'الإجمالي', width: 86 },
    ], tableRows, pageOptions);

    ensureSpace(doc, 155, pageOptions);
    doc.y += 10;
    doc.fillColor(colors.ink).roundedRect(PAGE_MARGIN, doc.y, CONTENT_WIDTH, 112, 9).fill();

    const summaryY = doc.y + 14;
    const summary = [
      ['الإجمالي', moneyText(order.total)],
      ['المدفوع عند التسجيل', moneyText(order.paid_amount)],
      ['إجمالي المدفوع', moneyText(order.paid)],
      ['المتبقي', moneyText(order.outstanding)],
    ];
    summary.forEach(([label, value], index) => {
      const y = summaryY + index * 22;
      doc.fillColor(index === 3 ? colors.gold : colors.white); arabic(doc, true); doc.fontSize(9.5);
      doc.text(label, PAGE_MARGIN + 12, y, { width: 155, align: 'right' });
      doc.text(value, PAGE_MARGIN + 258, y, { width: 215, align: 'left' });
    });

    doc.y += 126;
    doc.fillColor(colors.muted); arabic(doc); doc.fontSize(8.5);
    doc.text(`حالة الدفع: ${order.payment_status || '—'}  |  حالة التسليم: ${order.delivery_status || '—'}`, PAGE_MARGIN, doc.y, { width: CONTENT_WIDTH, align: 'right' });

    addPageFooter(doc);
  });
}

function dateLocaleOptions() {
  return { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' };
}

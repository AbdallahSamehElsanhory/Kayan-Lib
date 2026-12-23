import PDFDocument from 'pdfkit';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const arabicRegular = path.resolve(process.cwd(), 'node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff');
const arabicBold = path.resolve(process.cwd(), 'node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-700-normal.woff');

function setArabicFont(doc, bold = false) {
  doc.font(existsSync(bold ? arabicBold : arabicRegular) ? (bold ? 'KayanArabicBold' : 'KayanArabic') : (bold ? 'Helvetica-Bold' : 'Helvetica'));
}

function documentBuffer(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Creator: 'Kayan Library', Producer: 'Kayan Library' } });
    if (existsSync(arabicRegular)) doc.registerFont('KayanArabic', arabicRegular);
    if (existsSync(arabicBold)) doc.registerFont('KayanArabicBold', arabicBold);
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

function addHeader(doc, title, subtitle) {
  const logoPath = path.resolve(process.cwd(), 'public/assets/brand/icon-512.png');
  if (existsSync(logoPath)) {
    try { doc.image(readFileSync(logoPath), 48, 42, { width: 54, height: 54 }); } catch {}
  }
  doc.fillColor('#202b28'); setArabicFont(doc, true); doc.fontSize(16).text(title, 112, 48, { align: 'right' });
  if (subtitle) { doc.fillColor('#66756f'); setArabicFont(doc); doc.fontSize(9).text(subtitle, 112, 68, { align: 'right' }); }
  doc.fillColor('#718078'); doc.font('Helvetica').fontSize(8)
    .text(`Generated: ${new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo' })} (Africa/Cairo)`, 112, 88, { align: 'right' });
  doc.moveDown(1.5);
  doc.moveTo(48, 108).lineTo(547, 108).strokeColor('#d8e1dc').stroke();
}

function addFooter(doc) {
  const range = doc.bufferedPageRange();
  const logoPath = path.resolve(process.cwd(), 'public/images/arc-agency-logo.png');
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fillColor('#718078').font('Helvetica').fontSize(8).text('Powered by', 150, 790, { width: 90, align: 'right' });
    if (existsSync(logoPath)) {
      try { doc.image(readFileSync(logoPath), 245, 781, { fit: [28, 22], link: 'https://arcagency.net' }); } catch {}
    } else {
      doc.fillColor('#202b28').font('Helvetica-Bold').text('ARC Agency', 245, 790, { width: 75, align: 'center', link: 'https://arcagency.net' });
    }
    doc.fillColor('#718078'); setArabicFont(doc); doc.fontSize(8).text(`| صفحة ${i + 1}`, 325, 790, { width: 90, align: 'left' });
  }
}

function addContact(doc, contact, y) {
  if (!contact) return;
  const values = [contact.name, contact.phone, contact.whatsapp, contact.email].filter(Boolean);
  if (values.length) {
    doc.fillColor('#66756f'); setArabicFont(doc); doc.fontSize(8)
      .text(values.join('  |  '), 48, y, { width: 499, align: 'right' });
  }
}

export async function createSimpleReportPdf({ title, subtitle, teacherName, period, rows, totals, contact }) {
  return documentBuffer(doc => {
    addHeader(doc, title, subtitle);
    doc.fillColor('#202b28'); setArabicFont(doc, true); doc.fontSize(11).text(teacherName ? `المدرس: ${teacherName}` : 'تقرير المكتبة', 48, 124, { align: 'right' });
    setArabicFont(doc); doc.fontSize(9).fillColor('#66756f').text(period || 'جميع السجلات المسجلة', 48, 142, { align: 'right' });
    addContact(doc, contact, 158);

    let y = 182;
    setArabicFont(doc, true); doc.fillColor('#202b28').fontSize(9);
    doc.text('التفاصيل', 48, y, { width: 499, align: 'right' });
    y += 18;

    for (const row of rows || []) {
      if (y > 730) { doc.addPage(); y = 48; }
      setArabicFont(doc); doc.fillColor('#33413d').fontSize(9);
      doc.text(String(row), 48, y, { width: 499, align: 'right' });
      y += 16;
    }

    if (totals?.length) {
      y += 8;
      doc.moveTo(48, y).lineTo(547, y).strokeColor('#d8e1dc').stroke();
      y += 12;
      for (const total of totals) {
        setArabicFont(doc, true); doc.fillColor('#202b28').fontSize(10)
          .text(String(total), 48, y, { width: 499, align: 'right' });
        y += 18;
      }
    }
    addFooter(doc);
  });
}

export async function createTeacherOrderPdf(order, contact) {
  const items = order.items || [];
  return documentBuffer(doc => {
    addHeader(doc, 'فاتورة طلب مدرس', `رقم الفاتورة: ${order.invoiceNumber || order.invoice_number || `TO-${order.order_id}`}`);
    doc.fillColor('#202b28'); setArabicFont(doc, true); doc.fontSize(11)
      .text(`المدرس: ${order.teacher_name || ''}`, 48, 124, { align: 'right' });
    setArabicFont(doc); doc.fontSize(9).fillColor('#66756f')
      .text(`التاريخ: ${order.created_at ? new Date(order.created_at).toLocaleDateString('ar-EG') : ''}`, 48, 142, { align: 'right' });
    addContact(doc, contact, 158);

    let y = 182;
    setArabicFont(doc, true); doc.fillColor('#202b28').fontSize(9);
    doc.text('المذكرة', 48, y, { width: 220, align: 'right' });
    doc.text('الصف', 268, y, { width: 80, align: 'right' });
    doc.text('الكمية', 348, y, { width: 70, align: 'right' });
    doc.text('الإجمالي', 418, y, { width: 129, align: 'right' });
    y += 18;

    for (const item of items) {
      if (y > 720) { doc.addPage(); y = 48; }
      setArabicFont(doc); doc.fillColor('#33413d').fontSize(9);
      doc.text(String(item.book_title || item.booklet_name || ''), 48, y, { width: 220, align: 'right' });
      doc.text(`${item.educational_stage || ''} ${item.grade_year || ''}`, 268, y, { width: 80, align: 'right' });
      doc.text(String(item.quantity || 0), 348, y, { width: 70, align: 'right' });
      doc.text(`${Number(item.line_total || Number(item.quantity || 0) * Number(item.unit_price || 0)).toFixed(2)} EGP`, 418, y, { width: 129, align: 'right' });
      y += 18;
    }

    y += 10;
    doc.moveTo(48, y).lineTo(547, y).strokeColor('#d8e1dc').stroke();
    y += 16;
    setArabicFont(doc, true); doc.fillColor('#202b28').fontSize(11);
    doc.text(`الإجمالي: ${Number(order.total || 0).toFixed(2)} EGP`, 48, y, { width: 499, align: 'right' });
    y += 20;
    doc.text(`المدفوع: ${Number(order.paid || 0).toFixed(2)} EGP`, 48, y, { width: 499, align: 'right' });
    y += 20;
    doc.text(`المتبقي: ${Number(order.outstanding || 0).toFixed(2)} EGP`, 48, y, { width: 499, align: 'right' });
    y += 20;
    setArabicFont(doc); doc.fontSize(9).fillColor('#66756f')
      .text(`الاستحقاق: ${order.due_date ? new Date(order.due_date).toLocaleDateString('ar-EG') : '—'} | حالة التسليم: ${order.delivery_status || 'تم التسجيل'}`, 48, y, { width: 499, align: 'right' });
    addFooter(doc);
  });
}

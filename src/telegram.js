import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { AppError, id, positive, ownerOnly, need, one, log } from './services.js';
import { generateTeacherReport, REPORT_TYPES } from './teacher-reports.js';

const key = () => {
  const k = Buffer.from(process.env.SETTINGS_ENCRYPTION_KEY ?? '', 'hex');
  if (k.length !== 32) throw new AppError('ENCRYPTION_KEY_MISSING', 500);
  return k;
};

const seal = v => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const d = Buffer.concat([c.update(v, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64');
};

const open = v => {
  const b = Buffer.from(v, 'base64');
  const d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};

const maskChatId = chatId => {
  if (!chatId) return null;
  const s = String(chatId);
  return s.length <= 4 ? '••••' : '••••' + s.slice(-4);
};

const read = async db => Object.fromEntries(
  (await db.query(`SELECT key, value FROM settings WHERE key LIKE 'telegram_%'`)).rows.map(r => [r.key, r.value])
);

const save = (db, k, v) => db.query(
  'INSERT INTO settings(key, value) VALUES($1, $2) ON CONFLICT(key) DO UPDATE SET value=$2, updated_at=now()',
  [k, v]
);

export async function settings(db) {
  const s = await read(db);
  let maskedToken = null;
  if (s.telegram_token) {
    try {
      maskedToken = '••••' + open(s.telegram_token).slice(-4);
    } catch {
      maskedToken = '••••(مفتاح التشفير غير مطابق)';
    }
  }
  return {
    tokenConfigured: !!s.telegram_token,
    maskedToken,
    chatId: s.telegram_chat_id ?? null,
    maskedChatId: maskChatId(s.telegram_chat_id),
  };
}

export async function saveSettings(db, b, user) {
  const chatId = String(b.chatId ?? '').trim();
  need(/^-?\d{4,20}$/.test(chatId), 'INVALID_CHAT_ID');
  if (b.botToken && String(b.botToken).trim()) {
    const token = String(b.botToken).trim();
    need(/^\d+:[\w-]{20,}$/.test(token), 'INVALID_BOT_TOKEN');
    await save(db, 'telegram_token', seal(token));
  }
  await save(db, 'telegram_chat_id', chatId);
  await log(db, user, 'TELEGRAM_SETTINGS_UPDATED', 'settings', null, null, { chatId: maskChatId(chatId) }, 'تحديث إعدادات تيليجرام');
  return settings(db);
}

export async function preview(db, teacherId, reportType = REPORT_TYPES.FINANCIAL, at = new Date().toISOString()) {
  const s = await read(db);
  const rep = await generateTeacherReport(db, teacherId, reportType, at);
  return {
    reportType: rep.reportType,
    dto: rep.dto,
    message: rep.message,
    at: rep.at,
    maskedChatId: maskChatId(s.telegram_chat_id),
    chatConfigured: !!(s.telegram_token && s.telegram_chat_id),
  };
}

// Notification only: never touches financial records, and errors never carry the token.
async function send(db, messageText, user, teacherId) {
  const s = await read(db);
  need(s.telegram_token && s.telegram_chat_id, 'TELEGRAM_NOT_CONFIGURED');
  let ok = false;
  let botToken;
  try {
    botToken = open(s.telegram_token);
  } catch {
    throw new AppError('ENCRYPTION_KEY_MISSING', 500);
  }
  try {
    const baseUrl = process.env.TELEGRAM_API_URL ?? 'https://api.telegram.org';
    const r = await fetch(`${baseUrl}/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: s.telegram_chat_id, text: messageText }),
      signal: AbortSignal.timeout(8000),
    });
    const json = await r.json().catch(() => ({}));
    ok = r.ok && json.ok === true;
  } catch {
    ok = false;
  }
  await log(db, user, ok ? 'TELEGRAM_SENT' : 'TELEGRAM_FAILED', 'teacher', teacherId ?? null, teacherId ?? null,
    { ok }, ok ? 'تم إرسال ملخص الحساب عبر تيليجرام' : 'فشل إرسال رسالة تيليجرام');
  if (!ok) throw new AppError('TELEGRAM_SEND_FAILED', 502);
  return { sent: true };
}

export async function sendTelegramDocument(db, buffer, filename, caption, user, teacherId) {
  const s = await read(db);
  need(s.telegram_token && s.telegram_chat_id, 'TELEGRAM_NOT_CONFIGURED');
  let botToken;
  try { botToken = open(s.telegram_token); }
  catch { throw new AppError('ENCRYPTION_KEY_MISSING', 500); }

  const form = new FormData();
  form.set('chat_id', s.telegram_chat_id);
  form.set('caption', caption);
  form.set('document', new Blob([buffer], { type: 'application/pdf' }), filename);

  let ok = false;
  try {
    const baseUrl = process.env.TELEGRAM_API_URL ?? 'https://api.telegram.org';
    const r = await fetch(`${baseUrl}/bot${botToken}/sendDocument`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    });
    const json = await r.json().catch(() => ({}));
    ok = r.ok && json.ok === true;
  } catch { ok = false; }

  await log(db, user, ok ? 'TELEGRAM_PDF_SENT' : 'TELEGRAM_PDF_FAILED', 'teacher', teacherId ?? null, teacherId ?? null,
    { filename, ok }, ok ? 'تم إرسال تقرير PDF عبر تيليجرام' : 'فشل إرسال تقرير PDF عبر تيليجرام');
  if (!ok) throw new AppError('TELEGRAM_SEND_FAILED', 502);
  return { sent: true, filename };
}

export async function telegramRoute(db, method, path, query, b, u) {
  ownerOnly(u.role);
  if (method === 'GET' && path === 'telegram/settings') return settings(db);
  if (method === 'GET' && path === 'telegram/preview') {
    return preview(db, query.get('teacherId'), query.get('reportType') || REPORT_TYPES.FINANCIAL);
  }
  if (method === 'POST' && path === 'telegram/settings') return saveSettings(db, b, u.username);
  if (method === 'POST' && path === 'telegram/test') return send(db, 'اختبار اتصال نظام المكتبة', u.username, null);
  if (method === 'POST' && path === 'telegram/send') {
    const p = await preview(db, b.teacherId, b.reportType || REPORT_TYPES.FINANCIAL, b.at);
    if (p.message !== b.message) throw new AppError('MESSAGE_CHANGED', 409);
    return send(db, p.message, u.username, b.teacherId);
  }
  throw new AppError('NOT_FOUND', 404);
}

export async function settleRecovery(c, b, user, role) {
  ownerOnly(role);
  const r = await one(c, 'SELECT * FROM commission_recoveries WHERE id=$1 FOR UPDATE', [id(b.recoveryId)]);
  if (!r) throw new AppError('RECOVERY_NOT_FOUND', 404);
  const amount = positive(b.amount);
  let tx = null;
  need(['ACCOUNT', 'CASH'].includes(b.source), 'INVALID_SOURCE');
  if (b.source === 'ACCOUNT') {
    await c.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1) ON CONFLICT DO NOTHING', [r.teacher_id]);
    tx = (await one(c,
      `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, created_by, notes)
       SELECT id, 'COMMISSION_REVERSAL', $2::numeric, -$2::numeric, $3, 'تحصيل مبلغ مستحق الاسترداد #' || $4
       FROM teacher_accounts WHERE teacher_id=$1 RETURNING id`,
      [r.teacher_id, amount, user, r.id]
    )).id;
  }
  await c.query(
    'INSERT INTO recovery_settlements(recovery_id, amount, account_transaction_id, created_by) VALUES($1, $2, $3, $4)',
    [r.id, amount, tx, user]
  );
  await log(c, user, 'RECOVERY_SETTLED', 'recovery', r.id, r.teacher_id,
    { amount, source: b.source }, `تسوية مبلغ مستحق الاسترداد #${r.id} بقيمة ${amount}`);
  return one(c, 'SELECT * FROM v_recoveries WHERE id=$1', [r.id]);
}

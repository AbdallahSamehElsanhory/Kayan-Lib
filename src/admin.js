import { AppError, id, money, text, optText, optDate, ownerOnly, need, one, log, hashPassword, verifyPassword, pageParams } from './services.js';

// ------------------------------------------------------------
// Users / Staff Management (OWNER only)
// ------------------------------------------------------------
export async function listUsers(db) {
  return (await db.query(
    `SELECT u.id, u.username, u.display_name, u.role, u.teacher_id, t.name AS teacher_name, u.is_active, u.created_at, u.updated_at
     FROM users u LEFT JOIN teachers t ON t.id = u.teacher_id
     ORDER BY u.id`
  )).rows;
}

export async function createUser(c, b, user, role) {
  ownerOnly(role);
  const username = text(b.username, 'USERNAME_REQUIRED', 60).toLowerCase();
  need(/^[a-z0-9_.-]{3,60}$/.test(username), 'INVALID_USERNAME');
  const password = String(b.password ?? '');
  need(password.length >= 10, 'PASSWORD_TOO_SHORT');
  const userRole = ['OWNER', 'STAFF', 'TEACHER'].includes(b.role) ? b.role : 'STAFF';
  let teacherId = null;
  if (userRole === 'TEACHER') {
    teacherId = id(b.teacherId);
    need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1', [teacherId]), 'TEACHER_NOT_FOUND', 422);
  }
  const displayName = optText(b.displayName, 120) ?? username;
  const u = await one(c,
    `INSERT INTO users(username, password_hash, role, teacher_id, display_name, is_active)
     VALUES($1, $2, $3, $4, $5, true)
     RETURNING id, username, display_name, role, teacher_id, is_active, created_at`,
    [username, hashPassword(password), userRole, teacherId, displayName]
  );
  await log(c, user, 'USER_CREATED', 'user', u.id, teacherId, { username, role: userRole }, `إضافة مستخدم: ${username}`);
  return u;
}

export async function updateUser(c, targetId, b, user, role) {
  ownerOnly(role);
  const tid = id(targetId);
  const existing = await one(c, 'SELECT * FROM users WHERE id=$1 FOR UPDATE', [tid]);
  if (!existing) throw new AppError('USER_NOT_FOUND', 404);
  const displayName = b.displayName !== undefined ? optText(b.displayName, 120) : existing.display_name;
  const newRole = b.role !== undefined && ['OWNER', 'STAFF', 'TEACHER'].includes(b.role) ? b.role : existing.role;
  let teacherId = newRole === 'TEACHER' ? (b.teacherId !== undefined ? id(b.teacherId) : existing.teacher_id) : null;
  if (newRole === 'TEACHER') {
    need(teacherId && await one(c, 'SELECT 1 FROM teachers WHERE id=$1', [teacherId]), 'TEACHER_NOT_FOUND', 422);
  }
  const updated = await one(c,
    `UPDATE users SET display_name=$2, role=$3, teacher_id=$4, updated_at=now() WHERE id=$1
     RETURNING id, username, display_name, role, teacher_id, is_active, created_at, updated_at`,
    [tid, displayName, newRole, teacherId]
  );
  await log(c, user, 'USER_UPDATED', 'user', tid, teacherId, { role: newRole, displayName }, `تعديل بيانات المستخدم: ${existing.username}`);
  return updated;
}

export async function setUserActive(c, targetId, active, user, role, currentUserId) {
  ownerOnly(role);
  const tid = id(targetId);
  if (!active && String(currentUserId) === tid) throw new AppError('CANNOT_DEACTIVATE_SELF', 409);
  const u = await one(c,
    `UPDATE users SET is_active=$2, token_version = token_version + CASE WHEN $2 THEN 0 ELSE 1 END, updated_at=now()
     WHERE id=$1 RETURNING id, username, role, is_active`,
    [tid, !!active]
  );
  if (!u) throw new AppError('USER_NOT_FOUND', 404);
  await log(c, user, active ? 'USER_REACTIVATED' : 'USER_DEACTIVATED', 'user', tid, null, { is_active: !!active },
    active ? `تفعيل المستخدم: ${u.username}` : `تعطيل المستخدم: ${u.username}`);
  return u;
}

export async function resetUserPassword(c, targetId, b, user, role) {
  ownerOnly(role);
  const tid = id(targetId);
  const password = String(b.password ?? '');
  need(password.length >= 10, 'PASSWORD_TOO_SHORT');
  const u = await one(c,
    `UPDATE users SET password_hash=$2, token_version = token_version + 1, updated_at=now()
     WHERE id=$1 RETURNING id, username`,
    [tid, hashPassword(password)]
  );
  if (!u) throw new AppError('USER_NOT_FOUND', 404);
  await log(c, user, 'USER_PASSWORD_RESET', 'user', tid, null, {}, `إعادة تعيين كلمة مرور: ${u.username}`);
  return { id: u.id, username: u.username, reset: true };
}

export async function changeOwnPassword(c, userId, b, username) {
  const u = await one(c, 'SELECT * FROM users WHERE id=$1 FOR UPDATE', [id(userId)]);
  if (!u) throw new AppError('USER_NOT_FOUND', 404);
  if (!verifyPassword(b.currentPassword, u.password_hash)) throw new AppError('INVALID_CREDENTIALS', 401);
  const next = String(b.newPassword ?? '');
  need(next.length >= 10, 'PASSWORD_TOO_SHORT');
  await c.query(
    'UPDATE users SET password_hash=$2, token_version = token_version + 1, updated_at=now() WHERE id=$1',
    [u.id, hashPassword(next)]
  );
  await log(c, username, 'PASSWORD_CHANGED', 'user', u.id, null, {}, 'تغيير كلمة المرور');
  return { changed: true };
}

// ------------------------------------------------------------
// General & Owner Contact Settings (non-secret; Telegram keys excluded)
// ------------------------------------------------------------
const ALLOWED_SETTINGS = new Set([
  'app_name',
  'currency',
  'free_print_unit_price',
  'receipt_footer',
  'owner_contact_name',
  'owner_contact_phone',
  'owner_contact_whatsapp',
  'owner_contact_email',
]);

const CONTACT_KEYS = [
  'owner_contact_name',
  'owner_contact_phone',
  'owner_contact_whatsapp',
  'owner_contact_email',
];

function validateSettingValue(k, raw) {
  const val = optText(String(raw ?? ''), 200) ?? '';
  if (!val) return '';
  if (k === 'free_print_unit_price') return money(val);
  if (k === 'owner_contact_phone' || k === 'owner_contact_whatsapp') {
    need(/^[0-9+\-\s()]{5,30}$/.test(val), 'INVALID_PHONE', 422);
  }
  if (k === 'owner_contact_email') {
    need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), 'INVALID_EMAIL', 422);
  }
  return val;
}

export async function getOwnerContact(db) {
  const rows = (await db.query(
    `SELECT key, value FROM settings WHERE key = ANY($1::text[])`,
    [CONTACT_KEYS]
  )).rows;
  const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
  return {
    name: map.owner_contact_name || '',
    phone: map.owner_contact_phone || '',
    whatsapp: map.owner_contact_whatsapp || '',
    email: map.owner_contact_email || '',
  };
}

export async function getSettings(db, role) {
  ownerOnly(role);
  const rows = (await db.query(
    `SELECT key, value, description, updated_at FROM settings WHERE key NOT LIKE 'telegram_%' ORDER BY key`
  )).rows;
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
}

export async function updateSettings(c, b, user, role) {
  ownerOnly(role);
  for (const [k, v] of Object.entries(b ?? {})) {
    if (!ALLOWED_SETTINGS.has(k)) continue;
    const val = validateSettingValue(k, v);
    await c.query(
      'INSERT INTO settings(key, value, updated_at) VALUES($1, $2, now()) ON CONFLICT(key) DO UPDATE SET value=$2, updated_at=now()',
      [k, val]
    );
  }
  await log(c, user, 'SETTINGS_UPDATED', 'settings', null, null, {}, 'تحديث إعدادات النظام');
  return getSettings(c, role);
}

// ------------------------------------------------------------
// Audit Logs (OWNER only, read-only)
// ------------------------------------------------------------
export async function listAuditLogs(db, query, role) {
  ownerOnly(role);
  const conds = [];
  const params = [];
  if (query.get('teacherId')) { params.push(id(query.get('teacherId'))); conds.push(`l.teacher_id = $${params.length}`); }
  if (query.get('entityType')) { params.push(query.get('entityType')); conds.push(`l.entity_type = $${params.length}`); }
  if (query.get('eventType')) { params.push(query.get('eventType')); conds.push(`l.event_type = $${params.length}`); }
  if (query.get('actor')) { params.push(query.get('actor')); conds.push(`l.created_by = $${params.length}`); }
  if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conds.push(`l.created_at >= $${params.length}::date`); }
  if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conds.push(`l.created_at < ($${params.length}::date + 1)`); }
  const search = query.get('search')?.trim();
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(l.title ILIKE $${params.length} OR l.event_type ILIKE $${params.length} OR coalesce(l.created_by,'') ILIKE $${params.length} OR coalesce(t.name,'') ILIKE $${params.length})`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { page, pageSize, offset } = pageParams(query, 50, 200);
  const total = Number((await one(db, `SELECT count(*) AS c FROM logs l LEFT JOIN teachers t ON t.id=l.teacher_id ${where}`, params)).c);
  params.push(pageSize, offset);
  const rows = (await db.query(
    `SELECT l.*, t.name AS teacher_name
     FROM logs l LEFT JOIN teachers t ON t.id = l.teacher_id
     ${where} ORDER BY l.id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows;
  return { rows, meta: { page, pageSize, total } };
}

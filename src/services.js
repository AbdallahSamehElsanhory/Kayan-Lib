import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const PAYMENT_METHODS = ['CASH', 'VODAFONE_CASH', 'INSTA_PAY', 'FAWRY', 'OTHER'];

export class AppError extends Error {
  constructor(code, status = 422, details = undefined) {
    super(code);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export const need = (ok, code, status = 422) => {
  if (!ok) throw new AppError(code, status);
};

export const id = v => {
  need(/^[1-9]\d{0,14}$/.test(String(v ?? '')), 'INVALID_ID');
  return String(v);
};

export const money = v => {
  const s = typeof v === 'number' ? v.toFixed(2) : typeof v === 'string' ? v.trim() : '';
  need(/^\d{1,9}(\.\d{1,2})?$/.test(s), 'INVALID_AMOUNT');
  return s;
};

const optionalMoney = value => {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return null;
  return money(value);
};

export const toPiasters = v => {
  const s = money(v);
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
};

export const fromPiasters = p => {
  const neg = p < 0;
  const abs = Math.abs(Math.round(p));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}${whole}.${frac}`;
};

export const positive = v => {
  const s = money(v);
  need(/[1-9]/.test(s), 'AMOUNT_MUST_BE_POSITIVE');
  return s;
};

export const paidAmountOrZero = v => {
  if (v === undefined || v === null || v === '') return '0.00';
  const s = money(v);
  const [whole, frac = ''] = s.split('.');
  return `${whole}.${frac.padEnd(2, '0')}`;
};

export const paymentMethod = (v, required = false) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new AppError('INVALID_PAYMENT_METHOD', 422);
    return null;
  }
  const s = String(v).trim().toUpperCase();
  need(PAYMENT_METHODS.includes(s), 'INVALID_PAYMENT_METHOD', 422);
  return s;
};

export const text = (v, code = 'NAME_REQUIRED', max = 200) => {
  need(typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max, code);
  return v.trim();
};

export const optText = (v, max = 500) => {
  if (v === undefined || v === null || v === '') return null;
  need(typeof v === 'string' && v.trim().length <= max, 'INVALID_TEXT');
  return v.trim() || null;
};

export const optDate = v => {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  need(/^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s), 'INVALID_DATE');
  return s;
};

export const qty = v => {
  const n = typeof v === 'number' ? v : Number(v);
  need(Number.isInteger(n) && n > 0 && n <= 100000, 'INVALID_QUANTITY');
  return n;
};

export const ownerOnly = role => {
  if (role !== 'OWNER') throw new AppError('FORBIDDEN', 403);
};

export const staffOrOwner = role => {
  if (role !== 'OWNER' && role !== 'STAFF') throw new AppError('FORBIDDEN', 403);
};

export const hashPassword = password => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
};

export const verifyPassword = (password, storedHash) => {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) {
    scryptSync(String(password ?? ''), 'dummy-salt', 32);
    return false;
  }
  const [salt, hash] = storedHash.split(':');
  const got = scryptSync(String(password ?? ''), salt, 32).toString('hex');
  if (got.length !== hash.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(hash));
};

export const one = async (c, sql, p = []) => (await c.query(sql, p)).rows[0];

export const log = (c, user, type, entity, entityId, teacherId, details = {}, title = null) =>
  c.query(
    'INSERT INTO logs(event_type,entity_type,entity_id,teacher_id,title,details,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [type, entity, entityId ?? null, teacherId ?? null, title ?? type, JSON.stringify(details), user ?? null]
  );

// One transaction per write; the idempotency key commits or rolls back with it.
export async function write(pool, key, payload, fn) {
  need(typeof key === 'string' && key.trim().length >= 8 && key.trim().length <= 100, 'IDEMPOTENCY_KEY_REQUIRED');
  const cleanKey = key.trim();
  const hash = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const fresh = await c.query(
      'INSERT INTO idempotency_keys(key,request_hash) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [cleanKey, hash]
    );
    if (!fresh.rowCount) {
      const old = await one(c, 'SELECT * FROM idempotency_keys WHERE key=$1 FOR UPDATE', [cleanKey]);
      if (old.request_hash !== hash) throw new AppError('IDEMPOTENCY_KEY_REUSED', 409);
      await c.query('COMMIT');
      return old.response;
    }
    const out = await fn(c);
    await c.query('UPDATE idempotency_keys SET response=$2 WHERE key=$1', [cleanKey, JSON.stringify(out)]);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

export function pageParams(query, defaultSize = 50, maxSize = 100) {
  const page = Math.max(1, Number.parseInt(query.get('page') ?? '1', 10) || 1);
  const rawSize = Number.parseInt(query.get('pageSize') ?? String(defaultSize), 10) || defaultSize;
  const pageSize = Math.min(maxSize, Math.max(1, rawSize));
  const offset = (page - 1) * pageSize;
  return { page, pageSize, offset };
}

// ------------------------------------------------------------
// Teachers
// ------------------------------------------------------------
export async function listTeachers(db, query, user) {
  const conds = [];
  const params = [];
  if (user?.role === 'TEACHER') {
    params.push(id(user.teacher_id));
    conds.push(`t.id = $${params.length}`);
  }
  const search = query.get('search')?.trim();
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(t.name ILIKE $${params.length} OR coalesce(t.phone_number,'') ILIKE $${params.length} OR coalesce(t.notes,'') ILIKE $${params.length})`);
  }
  const status = query.get('status');
  if (status === 'active') conds.push('t.is_active = true');
  else if (status === 'inactive') conds.push('t.is_active = false');

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { page, pageSize, offset } = pageParams(query, 100, 200);
  const total = Number((await one(db, `SELECT count(*) AS c FROM teachers t ${where}`, params)).c);
  params.push(pageSize, offset);
  const rows = (await db.query(
    `SELECT t.id, t.name, t.phone_number, t.whatsapp_number, t.email, t.notes, t.is_active,
            t.created_at, t.updated_at,
            v.order_debt, v.cash_balance, v.pending_commission, v.confirmed_commission,
            v.unallocated_payments, v.credited_commission, v.recovery_due
     FROM teachers t
     JOIN v_teacher_summary v ON v.teacher_id = t.id
     ${where}
     ORDER BY t.id
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows;
  return { rows, meta: { page, pageSize, total } };
}

export async function getTeacherDetail(db, teacherId, user) {
  const tid = id(teacherId);
  if (user?.role === 'TEACHER' && String(user.teacher_id) !== tid) {
    throw new AppError('FORBIDDEN', 403);
  }
  const t = await one(db,
        `SELECT t.id, t.name, t.phone_number, t.whatsapp_number, t.email, t.notes, t.is_active,
            t.created_at, t.updated_at,
            v.order_debt, v.cash_balance, v.pending_commission, v.confirmed_commission,
          v.unallocated_payments, v.credited_commission, v.recovery_due,
          NOT EXISTS (SELECT 1 FROM teacher_orders x WHERE x.teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM student_orders x WHERE x.teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM student_order_items x WHERE x.teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM teacher_commissions x WHERE x.teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM teacher_books x WHERE x.teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM books x WHERE x.owner_teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM teacher_accounts a JOIN account_transactions x ON x.account_id=a.id WHERE a.teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM users x WHERE x.teacher_id=t.id)
          AND NOT EXISTS (SELECT 1 FROM logs x WHERE x.teacher_id=t.id) AS can_delete
     FROM teachers t
     JOIN v_teacher_summary v ON v.teacher_id = t.id
     WHERE t.id = $1`,
    [tid]
  );
  if (!t) throw new AppError('TEACHER_NOT_FOUND', 404);
  const orders = (await db.query('SELECT * FROM v_teacher_orders WHERE teacher_id = $1 ORDER BY order_id DESC LIMIT 50', [tid])).rows;
  const payments = (await db.query('SELECT * FROM v_teacher_payments WHERE teacher_id = $1 ORDER BY id DESC LIMIT 50', [tid])).rows;
  const transactions = (await db.query(
    `SELECT x.*, t.name AS teacher FROM account_transactions x
     JOIN teacher_accounts a ON a.id = x.account_id
     JOIN teachers t ON t.id = a.teacher_id
     WHERE a.teacher_id = $1 AND x.transaction_type <> 'TEACHER_PAYMENT'
     ORDER BY x.id DESC LIMIT 50`,
    [tid]
  )).rows;
  const commissions = (await db.query('SELECT * FROM v_commissions WHERE teacher_id = $1 ORDER BY id DESC LIMIT 50', [tid])).rows;
  const books = (await db.query(
    `SELECT b.id, b.title, b.description, b.library_price, b.selling_price, b.teacher_commission,
            b.educational_stage, b.grade_year, b.booklet_kind, b.is_active,
            tb.is_active AS teacher_book_active, tb.notes AS agreement_notes,
            NOT EXISTS (SELECT 1 FROM teacher_order_items x WHERE x.book_id=b.id)
            AND NOT EXISTS (SELECT 1 FROM student_order_items x WHERE x.book_id=b.id)
            AND NOT EXISTS (SELECT 1 FROM teacher_commissions x WHERE x.student_order_item_id IN
              (SELECT soi.id FROM student_order_items soi WHERE soi.book_id=b.id)) AS can_delete
     FROM books b LEFT JOIN teacher_books tb ON tb.book_id=b.id AND tb.teacher_id=$1
     WHERE b.owner_teacher_id = $1 ORDER BY b.title`,
    [tid]
  )).rows;
  const recoveries = (await db.query('SELECT * FROM v_recoveries WHERE teacher_id = $1 AND due > 0 ORDER BY id', [tid])).rows;
  const logs = user?.role === 'TEACHER' ? [] : (await db.query('SELECT * FROM logs WHERE teacher_id = $1 ORDER BY id DESC LIMIT 50', [tid])).rows;
  return { ...t, orders, payments, transactions, commissions, books, recoveries, logs };
}

export const createTeacher = async (c, b, user, role) => {
  staffOrOwner(role);
  const phone = optText(b.phone ?? b.phoneNumber, 40);
  const whatsapp = optText(b.whatsapp ?? b.whatsappNumber, 40) || phone;
  const t = await one(c,
    `INSERT INTO teachers(name, phone_number, whatsapp_number, email, notes)
     VALUES($1, $2, $3, $4, $5)
     RETURNING id, name, phone_number, whatsapp_number, email, notes, is_active, created_at, updated_at`,
    [text(b.name), phone, whatsapp, optText(b.email, 120), optText(b.notes, 1000)]
  );
  await c.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1) ON CONFLICT DO NOTHING', [t.id]);
  await log(c, user, 'TEACHER_CREATED', 'teacher', t.id, t.id, { name: t.name }, `إضافة المدرس: ${t.name}`);
  return t;
};

export const updateTeacher = async (c, teacherId, b, user, role) => {
  staffOrOwner(role);
  const tid = id(teacherId);
  const existing = await one(c, 'SELECT * FROM teachers WHERE id = $1 FOR UPDATE', [tid]);
  if (!existing) throw new AppError('TEACHER_NOT_FOUND', 404);
  const name = b.name !== undefined ? text(b.name) : existing.name;
  const phone = (b.phone !== undefined || b.phoneNumber !== undefined) ? optText(b.phone ?? b.phoneNumber, 40) : existing.phone_number;
  const requestedWhatsapp = (b.whatsapp !== undefined || b.whatsappNumber !== undefined) ? optText(b.whatsapp ?? b.whatsappNumber, 40) : existing.whatsapp_number;
  const whatsapp = requestedWhatsapp || phone;
  const email = b.email !== undefined ? optText(b.email, 120) : existing.email;
  const notes = b.notes !== undefined ? optText(b.notes, 1000) : existing.notes;
  const updated = await one(c,
    `UPDATE teachers SET name=$2, phone_number=$3, whatsapp_number=$4, email=$5, notes=$6, updated_at=now()
     WHERE id=$1
     RETURNING id, name, phone_number, whatsapp_number, email, notes, is_active, created_at, updated_at`,
    [tid, name, phone, whatsapp, email, notes]
  );
  await log(c, user, 'TEACHER_UPDATED', 'teacher', tid, tid, { name, phone, notes }, `تعديل بيانات المدرس: ${name}`);
  return updated;
};

export const setTeacherActive = async (c, teacherId, active, user, role) => {
  staffOrOwner(role);
  const tid = id(teacherId);
  const t = await one(c, 'UPDATE teachers SET is_active=$2, updated_at=now() WHERE id=$1 RETURNING id, name, is_active', [tid, !!active]);
  if (!t) throw new AppError('TEACHER_NOT_FOUND', 404);
  await log(c, user, active ? 'TEACHER_REACTIVATED' : 'TEACHER_DEACTIVATED', 'teacher', tid, tid, { is_active: !!active },
    active ? `إعادة تفعيل المدرس: ${t.name}` : `تعطيل المدرس: ${t.name}`);
  return t;
};

export async function deleteTeacher(c, teacherId, user, role) {
  ownerOnly(role);
  const tid = id(teacherId);
  const teacher = await one(c, 'SELECT id, name FROM teachers WHERE id=$1 FOR UPDATE', [tid]);
  if (!teacher) throw new AppError('TEACHER_NOT_FOUND', 404);
  const dependencies = await one(c,
    `SELECT
       EXISTS (SELECT 1 FROM teacher_orders WHERE teacher_id=$1) OR
       EXISTS (SELECT 1 FROM student_orders WHERE teacher_id=$1) OR
       EXISTS (SELECT 1 FROM student_order_items WHERE teacher_id=$1) OR
       EXISTS (SELECT 1 FROM teacher_commissions WHERE teacher_id=$1) OR
       EXISTS (SELECT 1 FROM teacher_books WHERE teacher_id=$1) OR
       EXISTS (SELECT 1 FROM books WHERE owner_teacher_id=$1) OR
       EXISTS (SELECT 1 FROM teacher_accounts a JOIN account_transactions x ON x.account_id=a.id WHERE a.teacher_id=$1) OR
       EXISTS (SELECT 1 FROM users WHERE teacher_id=$1) OR
       EXISTS (SELECT 1 FROM logs WHERE teacher_id=$1) AS has_history`, [tid]
  );
  need(!dependencies.has_history, 'TEACHER_HAS_HISTORY', 409);
  await c.query('DELETE FROM teacher_accounts WHERE teacher_id=$1', [tid]);
  await c.query('DELETE FROM teachers WHERE id=$1', [tid]);
  return { id: tid, deleted: true };
}

// ------------------------------------------------------------
// Books (Strictly owned by a registered teacher, fixed prices at creation)
// ------------------------------------------------------------
export async function listBooks(db, query, user) {
  const conds = [];
  const params = [];

  if (user?.role === 'TEACHER') {
    params.push(id(user.teacher_id));
    conds.push(`b.owner_teacher_id = $${params.length}`);
  } else if (query.get('ownerTeacherId') || query.get('teacherId')) {
    params.push(id(query.get('ownerTeacherId') || query.get('teacherId')));
    conds.push(`b.owner_teacher_id = $${params.length}`);
  }

  const search = query.get('search')?.trim();
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(b.title ILIKE $${params.length} OR coalesce(b.description,'') ILIKE $${params.length} OR coalesce(t.name,'') ILIKE $${params.length})`);
  }
  const status = query.get('status') ?? query.get('isActive');
  if (status === 'active' || status === 'true') conds.push('b.is_active = true');
  else if (status === 'inactive' || status === 'false') conds.push('b.is_active = false');

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { page, pageSize, offset } = pageParams(query, 100, 200);
  const total = Number((await one(db, `SELECT count(*) AS c FROM books b LEFT JOIN teachers t ON t.id = b.owner_teacher_id ${where}`, params)).c);
  params.push(pageSize, offset);

  const commSelect = user?.role === 'OWNER' ? 'b.teacher_commission,' : '';
  const rows = (await db.query(
    `SELECT b.id, b.title, b.description,
            b.owner_teacher_id, t.name AS owner_teacher_name,
            b.selling_price, b.library_price, b.educational_stage, b.grade_year, b.booklet_kind,
            b.external_portrait_price, b.external_landscape_price, b.subject_name, ${commSelect}
            b.is_active, b.created_at, b.updated_at
     FROM books b
     LEFT JOIN teachers t ON t.id = b.owner_teacher_id
     ${where}
     ORDER BY b.title, b.id
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows;
  return { rows, meta: { page, pageSize, total } };
}

export async function getBook(db, bookId, user) {
  const bid = id(bookId);
  const b = await one(db,
    `SELECT b.id, b.title, b.description, b.owner_teacher_id, t.name AS owner_teacher_name,
            b.selling_price, b.library_price, b.teacher_commission, b.educational_stage, b.grade_year, b.booklet_kind,
            b.external_portrait_price, b.external_landscape_price, b.subject_name, b.is_active, b.created_at, b.updated_at
     FROM books b LEFT JOIN teachers t ON t.id = b.owner_teacher_id
     WHERE b.id = $1`,
    [bid]
  );
  if (!b) throw new AppError('BOOK_NOT_FOUND', 404);
  if (user?.role === 'TEACHER' && String(b.owner_teacher_id) !== String(user.teacher_id)) {
    throw new AppError('FORBIDDEN', 403);
  }
  if (user?.role !== 'OWNER') delete b.teacher_commission;
  return b;
}

function resolveBookPricing(b) {
  const libStr = money(b.libraryPrice);
  const libP = toPiasters(libStr);
  let sellP;
  let commP;

  if (b.teacherCommission !== undefined && b.teacherCommission !== null && String(b.teacherCommission).trim() !== '') {
    commP = toPiasters(money(b.teacherCommission));
    if (b.sellingPrice !== undefined && b.sellingPrice !== null && String(b.sellingPrice).trim() !== '') {
      sellP = toPiasters(money(b.sellingPrice));
      need(sellP === libP + commP, 'INVALID_COMMISSION_CALCULATION', 422);
    } else {
      sellP = libP + commP;
    }
  } else {
    sellP = toPiasters(money(b.sellingPrice ?? b.studentSellPrice));
    commP = sellP - libP;
    need(commP >= 0, 'INVALID_COMMISSION_CALCULATION', 422);
  }
  return {
    libraryPrice: libStr,
    sellingPrice: fromPiasters(sellP),
    teacherCommission: fromPiasters(commP),
  };
}

export const createBook = async (c, b, user, role) => {
  staffOrOwner(role);
  const requestedKind = String(b.bookletKind ?? b.booklet_kind ?? (b.ownerTeacherId ?? b.teacherId ? 'TEACHER_BOOKLET' : 'EXTERNAL')).toUpperCase();
  need(['EXTERNAL', 'TEACHER_BOOKLET'].includes(requestedKind), 'INVALID_BOOKLET_KIND', 422);

  if (requestedKind === 'EXTERNAL') {
    const title = text(b.title, 'TITLE_REQUIRED', 200);
    const stage = b.educationalStage ?? b.educational_stage ?? null;
    const grade = b.gradeYear ?? b.grade_year ?? null;
    need(stage === null || ['PRIMARY','PREPARATORY','SECONDARY'].includes(String(stage).toUpperCase()), 'INVALID_EDUCATIONAL_STAGE', 422);
    need(grade === null || ['FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH'].includes(String(grade).toUpperCase()), 'INVALID_GRADE_YEAR', 422);
    if (stage && grade) {
      const normalizedStage = String(stage).toUpperCase();
      const normalizedGrade = String(grade).toUpperCase();
      need(normalizedStage === 'PRIMARY' || (['PREPARATORY','SECONDARY'].includes(normalizedStage) && ['FIRST','SECOND','THIRD'].includes(normalizedGrade)), 'INVALID_STAGE_GRADE_COMBINATION', 422);
    }
    const portraitPrice = b.portraitPrice === undefined && b.externalPortraitPrice === undefined
      ? null : optionalMoney(b.portraitPrice ?? b.externalPortraitPrice);
    const landscapePrice = b.landscapePrice === undefined && b.externalLandscapePrice === undefined
      ? null : optionalMoney(b.landscapePrice ?? b.externalLandscapePrice);
    const created = await one(c,
      `INSERT INTO books(title, description, educational_stage, grade_year, booklet_kind,
                         external_portrait_price, external_landscape_price, subject_name)
       VALUES($1,$2,$3,$4,'EXTERNAL',$5,$6,$7)
       RETURNING id, title, description, educational_stage, grade_year, booklet_kind,
                 external_portrait_price, external_landscape_price, subject_name, is_active, created_at, updated_at`,
      [title, optText(b.description, 1000), stage ? String(stage).toUpperCase() : null,
        grade ? String(grade).toUpperCase() : null, portraitPrice, landscapePrice, optText(b.subjectName ?? b.subject_name, 120)]
    );
    await log(c, user, 'EXTERNAL_BOOK_CREATED', 'book', created.id, null,
      { title, portraitPrice, landscapePrice }, `إضافة كتاب خارجي: ${title}`);
    return created;
  }

  const hasTeacher = await one(c, 'SELECT 1 FROM teachers WHERE is_active LIMIT 1');
  need(!!hasTeacher, 'NO_TEACHERS_EXIST', 422);

  const title = text(b.title, 'TITLE_REQUIRED', 200);
  const ownerTeacherId = id(b.ownerTeacherId ?? b.teacherId);
  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1 AND is_active', [ownerTeacherId]), 'TEACHER_UNAVAILABLE', 422);

  const stage = b.educationalStage ?? b.educational_stage ?? null;
  const grade = b.gradeYear ?? b.grade_year ?? null;
  need(stage === null || ['PRIMARY','PREPARATORY','SECONDARY'].includes(String(stage).toUpperCase()), 'INVALID_EDUCATIONAL_STAGE', 422);
  need(grade === null || ['FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH'].includes(String(grade).toUpperCase()), 'INVALID_GRADE_YEAR', 422);
  if (stage && grade) {
    const normalizedStage = String(stage).toUpperCase();
    const normalizedGrade = String(grade).toUpperCase();
    need(normalizedStage === 'PRIMARY' || (['PREPARATORY','SECONDARY'].includes(normalizedStage) && ['FIRST','SECOND','THIRD'].includes(normalizedGrade)), 'INVALID_STAGE_GRADE_COMBINATION', 422);
  }
  const normalizedStage = stage ? String(stage).toUpperCase() : null;
  const normalizedGrade = grade ? String(grade).toUpperCase() : null;
  const bookletKind = 'TEACHER_BOOKLET';

  const pricing = resolveBookPricing(b);

  const r = await one(c,
    `INSERT INTO books(title, description, owner_teacher_id, selling_price, library_price, teacher_commission, educational_stage, grade_year, booklet_kind)
     VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, title, description, owner_teacher_id, selling_price, library_price, teacher_commission, is_active, created_at, updated_at`,
    [title, optText(b.description, 1000), ownerTeacherId, pricing.sellingPrice, pricing.libraryPrice, pricing.teacherCommission, normalizedStage, normalizedGrade, bookletKind]
  );

  await c.query(
    `INSERT INTO teacher_books(teacher_id, book_id, library_price, student_sell_price, teacher_commission_per_copy, is_active)
     VALUES($1, $2, $3, $4, $5, true)
     ON CONFLICT (teacher_id, book_id) DO UPDATE SET
       library_price = EXCLUDED.library_price,
       student_sell_price = EXCLUDED.student_sell_price,
       teacher_commission_per_copy = EXCLUDED.teacher_commission_per_copy,
       is_active = true,
       updated_at = now()`,
    [ownerTeacherId, r.id, pricing.libraryPrice, pricing.sellingPrice, pricing.teacherCommission]
  );

  await log(c, user, 'BOOK_CREATED', 'book', r.id, ownerTeacherId,
    { title, sellingPrice: pricing.sellingPrice, libraryPrice: pricing.libraryPrice },
    `إضافة مذكرة مدرس: ${r.title}`);
  return r;
};

export const updateBook = async (c, bookId, b, user, role) => {
  staffOrOwner(role);
  const bid = id(bookId);
  const existing = await one(c, 'SELECT * FROM books WHERE id=$1 FOR UPDATE', [bid]);
  if (!existing) throw new AppError('BOOK_NOT_FOUND', 404);

  if (existing.booklet_kind === 'EXTERNAL') {
    const title = b.title !== undefined ? text(b.title, 'TITLE_REQUIRED', 200) : existing.title;
    const description = b.description !== undefined ? optText(b.description, 1000) : existing.description;
    const stageInput = b.educationalStage ?? b.educational_stage;
    const gradeInput = b.gradeYear ?? b.grade_year;
    const stage = stageInput === undefined ? existing.educational_stage : optText(stageInput, 30)?.toUpperCase() ?? null;
    const grade = gradeInput === undefined ? existing.grade_year : optText(gradeInput, 30)?.toUpperCase() ?? null;
    need(stage === null || ['PRIMARY','PREPARATORY','SECONDARY'].includes(stage), 'INVALID_EDUCATIONAL_STAGE', 422);
    need(grade === null || ['FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH'].includes(grade), 'INVALID_GRADE_YEAR', 422);
    if (stage && grade) need(stage === 'PRIMARY' || (['PREPARATORY','SECONDARY'].includes(stage) && ['FIRST','SECOND','THIRD'].includes(grade)), 'INVALID_STAGE_GRADE_COMBINATION', 422);
    const portraitInput = b.portraitPrice ?? b.externalPortraitPrice;
    const landscapeInput = b.landscapePrice ?? b.externalLandscapePrice;
    const portraitPrice = portraitInput === undefined ? existing.external_portrait_price : optionalMoney(portraitInput);
    const landscapePrice = landscapeInput === undefined ? existing.external_landscape_price : optionalMoney(landscapeInput);
    const subject = b.subjectName !== undefined || b.subject_name !== undefined
      ? optText(b.subjectName ?? b.subject_name, 120) : existing.subject_name;
    const updated = await one(c,
      `UPDATE books SET title=$2, description=$3, educational_stage=$4, grade_year=$5,
        external_portrait_price=$6, external_landscape_price=$7, subject_name=$8, updated_at=now()
       WHERE id=$1
       RETURNING id, title, description, owner_teacher_id, selling_price, library_price,
         educational_stage, grade_year, booklet_kind, external_portrait_price, external_landscape_price,
         subject_name, is_active, created_at, updated_at`,
      [bid, title, description, stage, grade, portraitPrice, landscapePrice, subject]
    );
    await log(c, user, 'EXTERNAL_BOOK_UPDATED', 'book', bid, null,
      { title, portraitPrice, landscapePrice, subject }, `تعديل بيانات الكتاب الخارجي: ${title}`);
    return updated;
  }

  const title = b.title !== undefined ? text(b.title, 'TITLE_REQUIRED', 200) : existing.title;
  const description = b.description !== undefined ? optText(b.description, 1000) : existing.description;

  const hasPricing = b.sellingPrice !== undefined || b.libraryPrice !== undefined || b.teacherCommission !== undefined;
  let pricing = {
    libraryPrice: existing.library_price,
    sellingPrice: existing.selling_price,
    teacherCommission: existing.teacher_commission,
  };
  if (hasPricing) {
    ownerOnly(role);
    pricing = resolveBookPricing({
      libraryPrice: b.libraryPrice ?? existing.library_price,
      sellingPrice: b.sellingPrice,
      teacherCommission: b.teacherCommission,
    });
  }

  const updated = await one(c,
    `UPDATE books
     SET title=$2, description=$3, selling_price=$4, library_price=$5, teacher_commission=$6, updated_at=now()
     WHERE id=$1
     RETURNING id, title, description, owner_teacher_id, selling_price, library_price, teacher_commission, is_active, created_at, updated_at`,
    [bid, title, description, pricing.sellingPrice, pricing.libraryPrice, pricing.teacherCommission]
  );

  if (hasPricing && existing.owner_teacher_id) {
    await c.query(
      `INSERT INTO teacher_books(teacher_id, book_id, library_price, student_sell_price, teacher_commission_per_copy, is_active)
       VALUES($1, $2, $3, $4, $5, true)
       ON CONFLICT (teacher_id, book_id) DO UPDATE SET
         library_price = EXCLUDED.library_price,
         student_sell_price = EXCLUDED.student_sell_price,
         teacher_commission_per_copy = EXCLUDED.teacher_commission_per_copy,
         updated_at = now()`,
      [existing.owner_teacher_id, bid, pricing.libraryPrice, pricing.sellingPrice, pricing.teacherCommission]
    );
  }

  if (role !== 'OWNER') delete updated.teacher_commission;
  await log(c, user, hasPricing ? 'BOOK_PRICING_UPDATED' : 'BOOK_UPDATED', 'book', bid, existing.owner_teacher_id,
    { title, sellingPrice: pricing.sellingPrice, libraryPrice: pricing.libraryPrice },
    `تعديل بيانات المذكرة: ${title}`);
  return updated;
};

export const updateBookPricing = async (c, bookId, b, user, role) => {
  ownerOnly(role);
  const bid = id(bookId);
  const existing = await one(c, 'SELECT * FROM books WHERE id=$1 FOR UPDATE', [bid]);
  if (!existing) throw new AppError('BOOK_NOT_FOUND', 404);

  const pricing = resolveBookPricing(b);

  const updated = await one(c,
    `UPDATE books SET selling_price=$2, library_price=$3, teacher_commission=$4, updated_at=now()
     WHERE id=$1 RETURNING id, title, owner_teacher_id, selling_price, library_price, teacher_commission`,
    [bid, pricing.sellingPrice, pricing.libraryPrice, pricing.teacherCommission]
  );
  if (existing.owner_teacher_id) {
    await c.query(
      `INSERT INTO teacher_books(teacher_id, book_id, library_price, student_sell_price, teacher_commission_per_copy, is_active)
       VALUES($1, $2, $3, $4, $5, true)
       ON CONFLICT (teacher_id, book_id) DO UPDATE SET
         library_price = EXCLUDED.library_price,
         student_sell_price = EXCLUDED.student_sell_price,
         teacher_commission_per_copy = EXCLUDED.teacher_commission_per_copy,
         updated_at = now()`,
      [existing.owner_teacher_id, bid, pricing.libraryPrice, pricing.sellingPrice, pricing.teacherCommission]
    );
  }
  await log(c, user, 'BOOK_PRICING_UPDATED', 'book', bid, existing.owner_teacher_id,
    { oldSelling: existing.selling_price, newSelling: pricing.sellingPrice, oldLibrary: existing.library_price, newLibrary: pricing.libraryPrice },
    `تحديث تسعير ${existing.booklet_kind === 'EXTERNAL' ? 'الكتاب الخارجي' : 'المذكرة'} للطلبات الجديدة: ${existing.title}`);
  return updated;
};

export const assignBookOwner = async (c, bookId, b, user, role) => {
  ownerOnly(role);
  const bid = id(bookId);
  const existing = await one(c, 'SELECT * FROM books WHERE id=$1 FOR UPDATE', [bid]);
  if (!existing) throw new AppError('BOOK_NOT_FOUND', 404);
  if (existing.owner_teacher_id) throw new AppError('BOOK_ALREADY_HAS_OWNER', 409);
  const ownerTeacherId = id(b.ownerTeacherId);
  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1 AND is_active', [ownerTeacherId]), 'TEACHER_UNAVAILABLE', 422);
  const updated = await one(c,
    'UPDATE books SET owner_teacher_id=$2, updated_at=now() WHERE id=$1 RETURNING id, title, owner_teacher_id',
    [bid, ownerTeacherId]
  );
  await log(c, user, 'BOOK_OWNER_ASSIGNED', 'book', bid, ownerTeacherId, {}, `تحديد مالك الكتاب: ${existing.title}`);
  return updated;
};

export const setBookActive = async (c, bookId, active, user, role) => {
  staffOrOwner(role);
  const bid = id(bookId);
  const r = await one(c, 'UPDATE books SET is_active=$2, updated_at=now() WHERE id=$1 RETURNING id, title, is_active, owner_teacher_id, booklet_kind', [bid, !!active]);
  if (!r) throw new AppError('BOOK_NOT_FOUND', 404);
  await log(c, user, active ? 'BOOK_REACTIVATED' : 'BOOK_DEACTIVATED', 'book', bid, r.owner_teacher_id, { is_active: !!active },
    active
      ? `إعادة تفعيل ${r.booklet_kind === 'TEACHER_BOOKLET' ? 'المذكرة' : 'الكتاب الخارجي'}: ${r.title}`
      : `تعطيل ${r.booklet_kind === 'TEACHER_BOOKLET' ? 'المذكرة' : 'الكتاب الخارجي'}: ${r.title}`);
  return r;
};

// ------------------------------------------------------------
// Teacher Booklets (Agreements between a teacher and their booklets)
// ------------------------------------------------------------
export async function listTeacherBooks(db, teacherId) {
  const tid = id(teacherId);
  return (await db.query(
    `SELECT tb.*, b.title AS book_title, b.educational_stage, b.grade_year, b.subject_name
     FROM teacher_books tb JOIN books b ON b.id=tb.book_id
     WHERE tb.teacher_id=$1 ORDER BY b.title, tb.id`,
    [tid]
  )).rows;
}

export async function upsertTeacherBook(c, teacherId, b, user) {
  const tid = id(teacherId);
  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1 AND is_active', [tid]), 'TEACHER_UNAVAILABLE', 422);
  const stage = String(b.educationalStage ?? b.educational_stage ?? '').toUpperCase();
  const grade = String(b.gradeYear ?? b.grade_year ?? '').toUpperCase();
  const subjectProvided = b.subjectName !== undefined || b.subject_name !== undefined;
  const subject = subjectProvided ? optText(b.subjectName ?? b.subject_name, 120) : null;
  need(['PRIMARY', 'PREPARATORY', 'SECONDARY'].includes(stage), 'INVALID_EDUCATIONAL_STAGE');
  need(['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH'].includes(grade), 'INVALID_GRADE_YEAR');
  need(stage === 'PRIMARY' || ['FIRST', 'SECOND', 'THIRD'].includes(grade), 'INVALID_STAGE_GRADE_COMBINATION');
  const lib = money(b.libraryPrice ?? b.library_price);
  const sell = money(b.sellingPrice ?? b.studentSellPrice ?? b.student_sell_price);
  const comm = b.teacherCommission !== undefined || b.teacher_commission_per_copy !== undefined
    ? money(b.teacherCommission ?? b.teacher_commission_per_copy)
    : fromPiasters(toPiasters(sell) - toPiasters(lib));
  need(toPiasters(comm) >= 0 && toPiasters(sell) === toPiasters(lib) + toPiasters(comm), 'INVALID_COMMISSION_CALCULATION', 422);
  let bid;
  const requestedBookId = b.bookId ?? b.book_id;
  if (requestedBookId === undefined || requestedBookId === null || requestedBookId === '') {
    const created = await one(c,
      `INSERT INTO books(title, description, owner_teacher_id, selling_price, library_price, teacher_commission, educational_stage, grade_year, subject_name, booklet_kind)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'TEACHER_BOOKLET') RETURNING id`,
      [text(b.title, 'TITLE_REQUIRED', 200), optText(b.notes ?? b.description, 1000), tid, sell, lib, comm, stage, grade, subject]
    );
    bid = created.id;
  } else {
    bid = id(requestedBookId);
    const book = await one(c, 'SELECT * FROM books WHERE id=$1 FOR UPDATE', [bid]);
    need(book, 'BOOK_UNAVAILABLE', 422);
    need(String(book.owner_teacher_id) === String(tid), 'BOOK_NOT_OWNED_BY_TEACHER', 422);
    await c.query(
      `UPDATE books SET title=$2, description=$3, selling_price=$4, library_price=$5, teacher_commission=$6,
        educational_stage=$7, grade_year=$8, subject_name=$9, booklet_kind='TEACHER_BOOKLET', is_active=true, updated_at=now() WHERE id=$1`,
      [bid, b.title === undefined ? book.title : text(b.title, 'TITLE_REQUIRED', 200),
        b.notes === undefined && b.description === undefined ? book.description : optText(b.notes ?? b.description, 1000),
        sell, lib, comm, stage, grade, subjectProvided ? subject : book.subject_name]
    );
  }
  const row = await one(c,
    `INSERT INTO teacher_books(teacher_id, book_id, library_price, student_sell_price, teacher_commission_per_copy, notes, is_active)
     VALUES($1,$2,$3,$4,$5,$6,true)
     ON CONFLICT (teacher_id, book_id) DO UPDATE SET
       library_price=EXCLUDED.library_price,
       student_sell_price=EXCLUDED.student_sell_price,
       teacher_commission_per_copy=EXCLUDED.teacher_commission_per_copy,
       notes=EXCLUDED.notes,
       is_active=true,
       updated_at=now()
     RETURNING *`,
    [tid, bid, lib, sell, comm, optText(b.notes, 1000)]
  );
  await c.query(`UPDATE books SET owner_teacher_id=$2, library_price=$3, selling_price=$4, teacher_commission=$5,
    booklet_kind='TEACHER_BOOKLET', is_active=true, updated_at=now() WHERE id=$1`, [bid, tid, lib, sell, comm]);
  await log(c, user, 'TEACHER_BOOK_UPDATED', 'teacher_book', row.id, tid, { bookId: bid, libraryPrice: lib, sellingPrice: sell, commission: comm }, `تحديث بيانات مذكرة المدرس`);
  return row;
}

export async function deleteTeacherBook(c, teacherId, bookId, user) {
  const tid = id(teacherId);
  const bid = id(bookId);
  const row = await one(c,
    `UPDATE teacher_books SET is_active=false, updated_at=now()
     WHERE teacher_id=$1 AND book_id=$2 AND is_active=true RETURNING *`,
    [tid, bid]
  );
  if (!row) throw new AppError('TEACHER_BOOK_NOT_FOUND', 404);
  await c.query('UPDATE books SET is_active=false, updated_at=now() WHERE id=$1 AND owner_teacher_id=$2', [bid, tid]);
  await log(c, user, 'TEACHER_BOOK_REMOVED', 'teacher_book', row.id, tid, { bookId: bid }, `إلغاء ارتباط المذكرة بالمدرس`);
  return { id: row.id, teacherId: tid, bookId: bid, isActive: false };
}

export async function deleteTeacherBooklet(c, teacherId, bookId, user, role) {
  ownerOnly(role);
  const tid = id(teacherId);
  const bid = id(bookId);
  const book = await one(c,
    'SELECT id, title, owner_teacher_id, booklet_kind FROM books WHERE id=$1 FOR UPDATE', [bid]
  );
  if (!book || String(book.owner_teacher_id) !== tid || book.booklet_kind !== 'TEACHER_BOOKLET') {
    throw new AppError('TEACHER_BOOK_NOT_FOUND', 404);
  }
  const dependencies = await one(c,
    `SELECT
       EXISTS (SELECT 1 FROM teacher_order_items WHERE book_id=$1) OR
       EXISTS (SELECT 1 FROM student_order_items WHERE book_id=$1) OR
       EXISTS (SELECT 1 FROM teacher_commissions c JOIN student_order_items i ON i.id=c.student_order_item_id WHERE i.book_id=$1) AS has_history`,
    [bid]
  );
  need(!dependencies.has_history, 'BOOKLET_HAS_HISTORY', 409);
  await c.query('DELETE FROM teacher_books WHERE teacher_id=$1 AND book_id=$2', [tid, bid]);
  await c.query('DELETE FROM books WHERE id=$1', [bid]);
  await log(c, user, 'TEACHER_BOOK_DELETED', 'book', bid, tid, { title: book.title }, `حذف مذكرة غير مستخدمة: ${book.title}`);
  return { id: bid, teacherId: tid, deleted: true };
}

// ------------------------------------------------------------
// Teacher Orders & Debt (Enforces Book Ownership & Stored Library Price)
// ------------------------------------------------------------
export async function listTeacherOrders(db, query, user) {
  const conds = [];
  const params = [];
  if (user?.role === 'TEACHER') {
    params.push(id(user.teacher_id));
    conds.push(`teacher_id = $${params.length}`);
  } else if (query.get('teacherId')) {
    params.push(id(query.get('teacherId')));
    conds.push(`teacher_id = $${params.length}`);
  }
  if (query.get('status')) { params.push(query.get('status')); conds.push(`status = $${params.length}`); }
  if (query.get('paymentStatus')) { params.push(query.get('paymentStatus')); conds.push(`payment_status = $${params.length}`); }
  if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conds.push(`created_at >= $${params.length}::date`); }
  if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conds.push(`created_at < ($${params.length}::date + 1)`); }
  const search = query.get('search')?.trim();
  if (search) { params.push(`%${search}%`); conds.push(`(order_number ILIKE $${params.length} OR teacher_name ILIKE $${params.length} OR coalesce(notes,'') ILIKE $${params.length})`); }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { page, pageSize, offset } = pageParams(query, 50, 200);
  const total = Number((await one(db, `SELECT count(*) AS c FROM v_teacher_orders ${where}`, params)).c);
  params.push(pageSize, offset);
  const rows = (await db.query(
    `SELECT * FROM v_teacher_orders ${where} ORDER BY order_id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows;
  return { rows, meta: { page, pageSize, total } };
}

export async function getTeacherOrderDetail(db, orderId, user) {
  const oid = id(orderId);
  const o = await one(db, 'SELECT * FROM v_teacher_orders WHERE order_id=$1', [oid]);
  if (!o) throw new AppError('ORDER_NOT_FOUND', 404);
  if (user?.role === 'TEACHER' && String(o.teacher_id) !== String(user.teacher_id)) {
    throw new AppError('FORBIDDEN', 403);
  }
  const items = (await db.query(
    `SELECT i.*, b.title AS book_title, (i.quantity * i.unit_price) AS line_total
     FROM teacher_order_items i JOIN books b ON b.id = i.book_id
     WHERE i.teacher_order_id = $1 ORDER BY i.id`,
    [oid]
  )).rows;
  const allocations = (await db.query(
    `SELECT tp.id, tp.account_transaction_id, tp.amount, tp.allocated_at, tp.notes,
            x.payment_method, x.reference_number, x.occurred_at AS payment_date,
            r.id AS reversal_id, r.reason AS reversal_reason, r.created_at AS reversed_at, r.created_by AS reversed_by
     FROM teacher_order_payments tp
     JOIN account_transactions x ON x.id = tp.account_transaction_id
     LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
     WHERE tp.teacher_order_id = $1 ORDER BY tp.id`,
    [oid]
  )).rows;
  return { ...o, items, allocations };
}

export async function createTeacherOrder(c, b, user, role, authTeacherId = null) {
  let teacher;
  if (role === 'TEACHER') {
    if (b.teacherId !== undefined && b.teacherId !== null && String(b.teacherId) !== String(authTeacherId)) {
      throw new AppError('FORBIDDEN', 403);
    }
    teacher = id(authTeacherId);
  } else {
    teacher = id(b.teacherId);
  }

  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1 AND is_active FOR SHARE', [teacher]), 'TEACHER_UNAVAILABLE');
  need(Array.isArray(b.items) && b.items.length > 0, 'ITEMS_REQUIRED');
  const orderDate = optDate(b.orderDate ?? b.date);
  const dueDate = optDate(b.dueDate);
  const paidInput = paidAmountOrZero(b.paidAmount);
  const o = await one(c,
    `INSERT INTO teacher_orders(teacher_id, status, notes, created_by, created_at, due_date, paid_amount, delivery_status, payment_status)
    VALUES($1, 'RECORDED', $2, $3, coalesce($4::date, now()), $5::date, 0, 'REGISTERED', 'UNPAID') RETURNING id`,
      [teacher, optText(b.notes, 1000), user, orderDate, dueDate]
  );

  for (const i of b.items) {
    const q = qty(i.quantity);
    const delivered = Number(i.deliveredQuantity ?? i.delivered_quantity ?? 0);
    need(Number.isSafeInteger(delivered) && delivered >= 0 && delivered <= q, 'INVALID_DELIVERED_QUANTITY', 422);
    const bookId = id(i.bookId);
    const book = await one(c, 'SELECT id, owner_teacher_id, library_price, is_active FROM books WHERE id=$1', [bookId]);
    need(book && book.is_active, 'BOOK_UNAVAILABLE', 422);
    if (String(book.owner_teacher_id) !== String(teacher)) {
      throw new AppError('BOOK_NOT_OWNED_BY_TEACHER', 403);
    }
    need(book.library_price !== null && book.library_price !== undefined, 'BOOK_PRICING_MISSING', 422);
    // Server always derives unit_price from stored book.library_price
    await c.query(
      'INSERT INTO teacher_order_items(teacher_order_id, book_id, quantity, unit_price, item_notes, educational_stage, grade_year, booklet_name, delivered_quantity) VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9)',
      [o.id, bookId, q, book.library_price, optText(i.notes, 300), i.educationalStage ? String(i.educationalStage).toUpperCase() : null, i.gradeYear ? String(i.gradeYear).toUpperCase() : null, i.bookletName ?? null, delivered]
    );
  }

  const fulfillment = await one(c,
    'SELECT coalesce(sum(quantity),0) AS ordered, coalesce(sum(delivered_quantity),0) AS delivered FROM teacher_order_items WHERE teacher_order_id=$1',
    [o.id]
  );
  const deliveredCount = Number(fulfillment.delivered);
  const orderedCount = Number(fulfillment.ordered);
  const deliveryStatus = deliveredCount >= orderedCount ? 'DELIVERED' : deliveredCount > 0 ? 'PARTIAL' : 'REGISTERED';
  await c.query('UPDATE teacher_orders SET delivery_status=$2 WHERE id=$1', [o.id, deliveryStatus]);

  await c.query(`UPDATE teacher_orders SET order_number='TO-'||id, invoice_number='TO-'||LPAD(id::text, 8, '0') WHERE id=$1`, [o.id]);
  const d = await one(c, 'SELECT * FROM v_teacher_order_debt WHERE order_id=$1', [o.id]);
  const totalP = toPiasters(d.total);
  const paidP = toPiasters(paidInput);
  need(paidP <= totalP, 'OVERPAYMENT', 409);

  if (paidP > 0) {
    await c.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1) ON CONFLICT DO NOTHING', [teacher]);
    const payment = await one(c,
      `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, occurred_at, payment_method, notes, created_by)
       SELECT id, 'TEACHER_PAYMENT', $2, 0, coalesce($3::date, now()), 'CASH', 'دفعة أولية لطلب مدرس', $4
       FROM teacher_accounts WHERE teacher_id=$1 RETURNING id`,
      [teacher, paidInput, orderDate, user]
    );
    await c.query(
      'INSERT INTO teacher_order_payments(teacher_order_id, account_transaction_id, amount, notes) VALUES($1,$2,$3,$4)',
      [o.id, payment.id, paidInput, 'دفعة أولية عند تسجيل طلب المدرس']
    );
  }

  const paidStatus = paidP === 0 ? 'UNPAID' : paidP === totalP ? 'PAID' : 'PARTIAL';
  await c.query(
    'UPDATE teacher_orders SET paid_amount=$2, payment_status=$3, updated_at=now() WHERE id=$1',
    [o.id, fromPiasters(paidP), paidStatus]
  );
  await log(c, user, 'TEACHER_ORDER_CREATED', 'teacher_order', o.id, teacher,
    { total: d.total, paidAmount: fromPiasters(paidP), remaining: fromPiasters(totalP-paidP), orderDate, dueDate, deliveryStatus },
    `إنشاء طلب مدرس TO-${o.id} بقيمة ${d.total}`);
  const result = await one(c, 'SELECT * FROM v_teacher_orders WHERE order_id=$1', [o.id]);
  if (!result) throw new AppError('ORDER_NOT_FOUND', 404);
  return { ...result, paid: fromPiasters(paidP), outstanding: fromPiasters(totalP-paidP), invoiceNumber: result.invoice_number };
}

export async function recordTeacherOrderPayment(c, orderId, b, user, role) {
  staffOrOwner(role);
  const oid = id(orderId);
  const order = await one(c, 'SELECT * FROM teacher_orders WHERE id=$1 FOR UPDATE', [oid]);
  if (!order) throw new AppError('ORDER_NOT_FOUND', 404);
  need(order.status !== 'CANCELLED', 'ORDER_CANCELLED', 409);
  const amount = positive(b.amount);
  const debt = await one(c, 'SELECT total, paid, outstanding FROM v_teacher_order_debt WHERE order_id=$1', [oid]);
  need(debt && toPiasters(amount) <= toPiasters(debt.outstanding), 'PAYMENT_EXCEEDS_REMAINING', 409);
  const method = paymentMethod(b.method ?? b.paymentMethod) ?? 'CASH';
  await c.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1) ON CONFLICT DO NOTHING', [order.teacher_id]);
  const tx = await one(c,
    `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, occurred_at, payment_method, reference_number, notes, created_by)
     SELECT id, 'TEACHER_PAYMENT', $2, 0, coalesce($3::date, now()), $4, $5, $6, $7
     FROM teacher_accounts WHERE teacher_id=$1 RETURNING id, amount, occurred_at`,
    [order.teacher_id, amount, optDate(b.date), method, optText(b.reference, 100), optText(b.notes, 500) ?? `سداد طلب مدرس TO-${oid}`, user]
  );
  await c.query('INSERT INTO teacher_order_payments(teacher_order_id, account_transaction_id, amount, notes) VALUES($1,$2,$3,$4)',
    [oid, tx.id, amount, optText(b.notes, 500)]);
  const paidP = toPiasters(debt.paid) + toPiasters(amount);
  const status = paidP >= toPiasters(debt.total) ? 'PAID' : 'PARTIAL';
  await c.query('UPDATE teacher_orders SET paid_amount=$2, payment_status=$3, updated_at=now() WHERE id=$1', [oid, fromPiasters(paidP), status]);
  await log(c, user, 'TEACHER_ORDER_PAYMENT', 'teacher_order', oid, order.teacher_id, { amount, transactionId: tx.id, method }, `سداد طلب المدرس TO-${oid} بقيمة ${amount}`);
  return { orderId: oid, transactionId: tx.id, amount, paymentStatus: status };
}

export async function deliverTeacherOrder(c, orderId, b, user, role) {
  staffOrOwner(role);
  const oid = id(orderId);
  const order = await one(c, 'SELECT * FROM teacher_orders WHERE id=$1 FOR UPDATE', [oid]);
  if (!order) throw new AppError('ORDER_NOT_FOUND', 404);
  need(order.status !== 'CANCELLED', 'ORDER_CANCELLED', 409);
  const rows = Array.isArray(b.items) && b.items.length
    ? b.items.map(item => ({ itemId: id(item.itemId ?? item.id), quantity: qty(item.quantity) }))
    : (await c.query('SELECT id, quantity-delivered_quantity AS remaining FROM teacher_order_items WHERE teacher_order_id=$1 AND quantity>delivered_quantity ORDER BY id FOR UPDATE', [oid])).rows
      .map(item => ({ itemId: item.id, quantity: Number(item.remaining) }));
  need(rows.length > 0, 'NOTHING_TO_DELIVER', 409);
  need(new Set(rows.map(item => item.itemId)).size === rows.length, 'DUPLICATE_ORDER_ITEM');
  const delivered = [];
  for (const item of rows) {
    const updated = await one(c,
      `UPDATE teacher_order_items SET delivered_quantity=delivered_quantity+$3
       WHERE id=$1 AND teacher_order_id=$2 AND delivered_quantity+$3<=quantity
       RETURNING id, delivered_quantity, quantity`, [item.itemId, oid, item.quantity]
    );
    need(updated, 'DELIVERY_EXCEEDS_REMAINING', 409);
    delivered.push(updated);
  }
  const state = await one(c, 'SELECT coalesce(sum(quantity),0) AS ordered, coalesce(sum(delivered_quantity),0) AS delivered FROM teacher_order_items WHERE teacher_order_id=$1', [oid]);
  const deliveryStatus = Number(state.delivered) >= Number(state.ordered) ? 'DELIVERED' : Number(state.delivered) > 0 ? 'PARTIAL' : 'REGISTERED';
  await c.query('UPDATE teacher_orders SET delivery_status=$2, fulfillment_notes=coalesce($3,fulfillment_notes), updated_at=now() WHERE id=$1',
    [oid, deliveryStatus, optText(b.notes, 500)]);
  await log(c, user, 'TEACHER_ORDER_DELIVERY', 'teacher_order', oid, order.teacher_id, { items: delivered, deliveryStatus }, `تحديث استلام طلب المدرس TO-${oid}`);
  return { orderId: oid, deliveryStatus, items: delivered };
}

// ------------------------------------------------------------
// Teacher Payments & Allocations
// ------------------------------------------------------------
export async function listTeacherPayments(db, query, user) {
  const conds = [];
  const params = [];
  if (user?.role === 'TEACHER') {
    params.push(id(user.teacher_id));
    conds.push(`teacher_id = $${params.length}`);
  } else if (query.get('teacherId')) {
    params.push(id(query.get('teacherId')));
    conds.push(`teacher_id = $${params.length}`);
  }
  if (query.get('allocationStatus')) { params.push(query.get('allocationStatus')); conds.push(`allocation_status = $${params.length}`); }
  if (query.get('fromDate')) { params.push(optDate(query.get('fromDate'))); conds.push(`occurred_at >= $${params.length}::date`); }
  if (query.get('toDate')) { params.push(optDate(query.get('toDate'))); conds.push(`occurred_at < ($${params.length}::date + 1)`); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const { page, pageSize, offset } = pageParams(query, 50, 200);
  const total = Number((await one(db, `SELECT count(*) AS c FROM v_teacher_payments ${where}`, params)).c);
  params.push(pageSize, offset);
  const rows = (await db.query(
    `SELECT * FROM v_teacher_payments ${where} ORDER BY id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows;
  return { rows, meta: { page, pageSize, total } };
}

export async function getTeacherPaymentDetail(db, paymentId, user) {
  const pid = id(paymentId);
  const p = await one(db, 'SELECT * FROM v_teacher_payments WHERE id=$1', [pid]);
  if (!p) throw new AppError('PAYMENT_NOT_FOUND', 404);
  if (user?.role === 'TEACHER' && String(p.teacher_id) !== String(user.teacher_id)) {
    throw new AppError('FORBIDDEN', 403);
  }
  const allocations = (await db.query(
    `SELECT tp.id, tp.teacher_order_id, o.order_number, tp.amount, tp.allocated_at, tp.notes,
            r.id AS reversal_id, r.reason AS reversal_reason, r.created_at AS reversed_at, r.created_by AS reversed_by
     FROM teacher_order_payments tp
     JOIN teacher_orders o ON o.id = tp.teacher_order_id
     LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
     WHERE tp.account_transaction_id = $1 ORDER BY tp.id`,
    [pid]
  )).rows;
  return { ...p, allocations };
}

export async function recordPayment(c, b, user, role) {
  staffOrOwner(role);
  const teacher = id(b.teacherId);
  const amount = positive(b.amount);
  const paymentDate = optDate(b.paymentDate ?? b.date);
  const method = paymentMethod(b.method ?? b.paymentMethod) ?? 'CASH';
  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1', [teacher]), 'TEACHER_NOT_FOUND', 404);
  await c.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1) ON CONFLICT DO NOTHING', [teacher]);
  const p = await one(c,
    `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, occurred_at, payment_method, reference_number, notes, created_by)
     SELECT id, 'TEACHER_PAYMENT', $2, 0, coalesce($3::date, now()), $4, $5, $6, $7
     FROM teacher_accounts WHERE teacher_id=$1
     RETURNING id, amount, payment_method, occurred_at`,
    [teacher, amount, paymentDate, method, optText(b.reference, 100), optText(b.notes, 1000), user]
  );
  await log(c, user, 'TEACHER_PAYMENT_RECORDED', 'payment', p.id, teacher, { amount, paymentDate, method }, `تسجيل دفعة مدرس بقيمة ${amount}`);
  return { id: p.id, amount: p.amount, payment_method: p.payment_method, unallocated: p.amount, occurred_at: p.occurred_at };
}

export async function allocate(c, paymentId, b, user, role) {
  staffOrOwner(role);
  const pid = id(paymentId);
  const p = await one(c,
    `SELECT x.amount, a.teacher_id FROM account_transactions x
     JOIN teacher_accounts a ON a.id = x.account_id
     WHERE x.id=$1 AND x.transaction_type='TEACHER_PAYMENT' FOR UPDATE OF x`,
    [pid]
  );
  if (!p) throw new AppError('PAYMENT_NOT_FOUND', 404);
  need(Array.isArray(b.allocations) && b.allocations.length > 0, 'ALLOCATIONS_REQUIRED');
  const rows = b.allocations
    .map(a => [id(a.teacherOrderId), positive(a.amount)])
    .sort((x, y) => Number(x[0]) - Number(y[0]));
  need(new Set(rows.map(r => r[0])).size === rows.length, 'DUPLICATE_ORDER');
  const note = optText(b.notes, 500);
  for (const [order, amount] of rows) {
    need(await one(c, 'SELECT 1 FROM teacher_orders WHERE id=$1', [order]), 'ORDER_NOT_FOUND', 404);
    await c.query(
      'INSERT INTO teacher_order_payments(teacher_order_id, account_transaction_id, amount, notes) VALUES($1, $2, $3, $4)',
      [order, pid, amount, note]
    );
  }
  await log(c, user, 'PAYMENT_ALLOCATED', 'payment', pid, p.teacher_id, { allocations: rows }, `توزيع دفعة #${pid}`);
  return one(c,
    `SELECT $1::bigint AS id,
            $2::numeric - coalesce(sum(tp.amount), 0) AS unallocated
     FROM teacher_order_payments tp
     LEFT JOIN teacher_order_payment_reversals r ON r.allocation_id = tp.id
     WHERE tp.account_transaction_id = $1 AND r.id IS NULL`,
    [pid, p.amount]
  );
}

export async function reverseAllocation(c, paymentId, allocationId, b, user, role) {
  ownerOnly(role);
  const pid = id(paymentId);
  const aid = id(allocationId);
  const reason = text(b.reason, 'REASON_REQUIRED', 500);
  const alloc = await one(c,
    `SELECT tp.*, a.teacher_id
     FROM teacher_order_payments tp
     JOIN account_transactions x ON x.id = tp.account_transaction_id
     JOIN teacher_accounts a ON a.id = x.account_id
     WHERE tp.id = $1 AND tp.account_transaction_id = $2 FOR UPDATE OF tp`,
    [aid, pid]
  );
  if (!alloc) throw new AppError('ALLOCATION_NOT_FOUND', 404);
  const already = await one(c, 'SELECT id FROM teacher_order_payment_reversals WHERE allocation_id = $1', [aid]);
  if (already) throw new AppError('ALLOCATION_ALREADY_REVERSED', 409);
  const rev = await one(c,
    `INSERT INTO teacher_order_payment_reversals(allocation_id, amount, reason, created_by)
     VALUES($1, $2, $3, $4) RETURNING *`,
    [aid, alloc.amount, reason, user]
  );
  await log(c, user, 'ALLOCATION_REVERSED', 'teacher_order_payment', aid, alloc.teacher_id,
    { paymentId: pid, orderId: alloc.teacher_order_id, amount: alloc.amount, reason },
    `عكس توزيع دفعة بقيمة ${alloc.amount}`);
  return rev;
}

// ------------------------------------------------------------
// Settle Teacher Order Debt from Available Cash Account Balance
// ------------------------------------------------------------
export async function settleTeacherDebtFromBalance(c, teacherId, b, user, role) {
  ownerOnly(role);
  const tid = id(teacherId);
  const teacher = await one(c, 'SELECT id, name FROM teachers WHERE id=$1 FOR UPDATE', [tid]);
  if (!teacher) throw new AppError('TEACHER_NOT_FOUND', 404);

  await c.query('INSERT INTO teacher_accounts(teacher_id) VALUES($1) ON CONFLICT DO NOTHING', [tid]);
  const acc = await one(c, 'SELECT id FROM teacher_accounts WHERE teacher_id=$1 FOR UPDATE', [tid]);

  const cashRow = await one(c, 'SELECT coalesce(sum(balance_effect), 0) AS bal FROM account_transactions WHERE account_id=$1', [acc.id]);
  const cashBalanceP = toPiasters(cashRow.bal);

  const openOrders = (await c.query(
    `SELECT order_id, outstanding FROM v_teacher_order_debt WHERE teacher_id=$1 AND outstanding > 0 ORDER BY order_id ASC`,
    [tid]
  )).rows;
  const totalDebtP = openOrders.reduce((sum, r) => sum + toPiasters(r.outstanding), 0);
  need(totalDebtP > 0, 'NO_OUTSTANDING_DEBT', 409);

  let allocs = [];
  let totalP = 0;

  if (Array.isArray(b.allocations) && b.allocations.length > 0) {
    const parsed = b.allocations
      .map(a => [id(a.teacherOrderId), positive(a.amount)])
      .sort((x, y) => Number(x[0]) - Number(y[0]));
    need(new Set(parsed.map(r => r[0])).size === parsed.length, 'DUPLICATE_ORDER');
    for (const [oid, amt] of parsed) {
      totalP += toPiasters(amt);
      allocs.push([oid, amt]);
    }
  } else {
    totalP = toPiasters(positive(b.amount));
    let remP = totalP;
    for (const o of openOrders) {
      if (remP <= 0) break;
      const outP = toPiasters(o.outstanding);
      const takeP = Math.min(remP, outP);
      if (takeP > 0) {
        allocs.push([o.order_id, takeP]);
        remP -= takeP;
      }
    }
    need(remP <= 0, 'INSUFFICIENT_CASH', 422);
  }
  const note = optText(b.notes, 500);
  const tx = await one(c,
    `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, occurred_at, payment_method, notes, created_by)
     SELECT id, 'TEACHER_PAYMENT', $2, 0, coalesce($3::date, now()), 'CASH', 'سداد ديون طلبات مدرس', $4
     FROM teacher_accounts WHERE teacher_id=$1 RETURNING id`,
    [tid, totalP, optDate(b.date), user]
  );
  await c.query(
    'INSERT INTO teacher_order_payments(teacher_order_id, account_transaction_id, amount, notes) VALUES($1,$2,$3,$4)',
    [openOrders[0].order_id, tx.id, totalP, 'سداد ديون طلبات مدرس']
  );
  for (const [oid, amt] of allocs) {
    await c.query(
      'INSERT INTO teacher_order_payments(teacher_order_id, account_transaction_id, amount, notes) VALUES($1, $2, $3, $4)',
      [oid, tx.id, amt, note]
    );
  }
  await c.query(`UPDATE teacher_orders SET payment_status=CASE WHEN paid_amount >= total THEN 'PAID' ELSE 'PARTIAL' END, updated_at=now() WHERE id=$1`, [openOrders[0].order_id]);
  await log(c, user, 'TEACHER_DEBT_SETTLED', 'teacher_order', openOrders[0].order_id, tid,
    { total: totalP, allocations: allocs },
    `سداد ديون طلب المدرس ${allocs.map(a => `#${a[0]}`).join(', ')}`);
  return { id: tx.id, transactionId: tx.id, amount: totalP, paymentStatus: 'PARTIAL' };
}

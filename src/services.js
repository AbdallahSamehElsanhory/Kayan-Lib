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
            v.unallocated_payments, v.credited_commission, v.recovery_due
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
    `SELECT id, title, description, library_price, selling_price, teacher_commission, is_active
     FROM books WHERE owner_teacher_id = $1 ORDER BY title`,
    [tid]
  )).rows;
  const recoveries = (await db.query('SELECT * FROM v_recoveries WHERE teacher_id = $1 AND due > 0 ORDER BY id', [tid])).rows;
  const logs = user?.role === 'TEACHER' ? [] : (await db.query('SELECT * FROM logs WHERE teacher_id = $1 ORDER BY id DESC LIMIT 50', [tid])).rows;
  return { ...t, orders, payments, transactions, commissions, books, recoveries, logs };
}

export const createTeacher = async (c, b, user, role) => {
  staffOrOwner(role);
  const t = await one(c,
    `INSERT INTO teachers(name, phone_number, whatsapp_number, email, notes)
     VALUES($1, $2, $3, $4, $5)
     RETURNING id, name, phone_number, whatsapp_number, email, notes, is_active, created_at, updated_at`,
    [text(b.name), optText(b.phone ?? b.phoneNumber, 40), optText(b.whatsapp ?? b.whatsappNumber, 40), optText(b.email, 120), optText(b.notes, 1000)]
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
  const whatsapp = (b.whatsapp !== undefined || b.whatsappNumber !== undefined) ? optText(b.whatsapp ?? b.whatsappNumber, 40) : existing.whatsapp_number;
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
            b.selling_price, b.library_price, ${commSelect}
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
            b.selling_price, b.library_price, b.teacher_commission, b.is_active, b.created_at, b.updated_at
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
  const hasTeacher = await one(c, 'SELECT 1 FROM teachers WHERE is_active LIMIT 1');
  need(!!hasTeacher, 'NO_TEACHERS_EXIST', 422);

  const title = text(b.title, 'TITLE_REQUIRED', 200);
  const ownerTeacherId = id(b.ownerTeacherId ?? b.teacherId);
  need(await one(c, 'SELECT 1 FROM teachers WHERE id=$1 AND is_active', [ownerTeacherId]), 'TEACHER_UNAVAILABLE', 422);

  const pricing = resolveBookPricing(b);

  const r = await one(c,
    `INSERT INTO books(title, description, owner_teacher_id, selling_price, library_price, teacher_commission)
     VALUES($1, $2, $3, $4, $5, $6)
     RETURNING id, title, description, owner_teacher_id, selling_price, library_price, teacher_commission, is_active, created_at, updated_at`,
    [title, optText(b.description, 1000), ownerTeacherId, pricing.sellingPrice, pricing.libraryPrice, pricing.teacherCommission]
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
    `إضافة كتاب: ${r.title}`);
  return r;
};

export const updateBook = async (c, bookId, b, user, role) => {
  staffOrOwner(role);
  const bid = id(bookId);
  const existing = await one(c, 'SELECT * FROM books WHERE id=$1 FOR UPDATE', [bid]);
  if (!existing) throw new AppError('BOOK_NOT_FOUND', 404);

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
    `تعديل بيانات الكتاب: ${title}`);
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
    `تحديث تسعير الكتاب للطلبات الجديدة: ${existing.title}`);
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
  const r = await one(c, 'UPDATE books SET is_active=$2, updated_at=now() WHERE id=$1 RETURNING id, title, is_active, owner_teacher_id', [bid, !!active]);
  if (!r) throw new AppError('BOOK_NOT_FOUND', 404);
  await log(c, user, active ? 'BOOK_REACTIVATED' : 'BOOK_DEACTIVATED', 'book', bid, r.owner_teacher_id, { is_active: !!active },
    active ? `إعادة تفعيل الكتاب: ${r.title}` : `تعطيل الكتاب: ${r.title}`);
  return r;
};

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
  const o = await one(c,
    `INSERT INTO teacher_orders(teacher_id, status, notes, created_by, created_at)
     VALUES($1, 'RECORDED', $2, $3, coalesce($4::date, now())) RETURNING id`,
    [teacher, optText(b.notes, 1000), user, orderDate]
  );

  for (const i of b.items) {
    const q = qty(i.quantity);
    const bookId = id(i.bookId);
    const book = await one(c, 'SELECT id, owner_teacher_id, library_price, is_active FROM books WHERE id=$1', [bookId]);
    need(book && book.is_active, 'BOOK_UNAVAILABLE', 422);
    if (String(book.owner_teacher_id) !== String(teacher)) {
      throw new AppError('BOOK_NOT_OWNED_BY_TEACHER', 403);
    }
    need(book.library_price !== null && book.library_price !== undefined, 'BOOK_PRICING_MISSING', 422);
    // Server always derives unit_price from stored book.library_price
    await c.query(
      'INSERT INTO teacher_order_items(teacher_order_id, book_id, quantity, unit_price, item_notes) VALUES($1, $2, $3, $4, $5)',
      [o.id, bookId, q, book.library_price, optText(i.notes, 300)]
    );
  }

  await c.query(`UPDATE teacher_orders SET order_number='TO-'||id WHERE id=$1`, [o.id]);
  const d = await one(c, 'SELECT * FROM v_teacher_order_debt WHERE order_id=$1', [o.id]);
  await log(c, user, 'TEACHER_ORDER_CREATED', 'teacher_order', o.id, teacher, { total: d.total, orderDate }, `إنشاء طلب مدرس TO-${o.id} بقيمة ${d.total}`);
  return d;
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
        allocs.push([String(o.order_id), fromPiasters(takeP)]);
        remP -= takeP;
      }
    }
  }

  if (totalP > cashBalanceP) throw new AppError('INSUFFICIENT_ACCOUNT_BALANCE', 409);
  if (totalP > totalDebtP) throw new AppError('ALLOCATION_EXCEEDS_ORDER_OUTSTANDING', 409);
  need(allocs.length > 0, 'ALLOCATIONS_REQUIRED');

  const settledAmount = fromPiasters(totalP);
  const note = optText(b.notes, 500) ?? 'دفع مديونية المدرس من الرصيد المتاح';
  const tx = await one(c,
    `INSERT INTO account_transactions(account_id, transaction_type, amount, balance_effect, occurred_at, notes, created_by)
     VALUES($1, 'DEBT_SETTLEMENT', $2::numeric, -$2::numeric, coalesce($3::date, now()), $4, $5)
     RETURNING id, amount, occurred_at`,
    [acc.id, settledAmount, optDate(b.date), note, user]
  );

  for (const [oid, amt] of allocs) {
    await c.query(
      'INSERT INTO teacher_order_payments(teacher_order_id, account_transaction_id, amount, notes) VALUES($1, $2, $3, $4)',
      [oid, tx.id, amt, note]
    );
  }

  await log(c, user, 'TEACHER_DEBT_SETTLED_FROM_BALANCE', 'account_transaction', tx.id, tid,
    { settledAmount, allocations: allocs }, `دفع مديونية المدرس من الرصيد المتاح بقيمة ${settledAmount}`);

  const summary = await one(c, 'SELECT order_debt, cash_balance FROM v_teacher_summary WHERE teacher_id=$1', [tid]);
  return {
    transactionId: tx.id,
    teacherId: tid,
    settledAmount,
    allocations: allocs.map(([teacherOrderId, amount]) => ({ teacherOrderId, amount })),
    cashBalance: summary.cash_balance,
    orderDebt: summary.order_debt,
  };
}

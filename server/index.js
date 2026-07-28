import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import crypto from 'crypto';
import { initDatabase, pool, query, withTransaction } from './db.js';
import { createDHash, similarityPercent } from './imageHash.js';
import { initEmbeddingModel, getEmbedding, cosineSimilarity } from './imageEmbedding.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const PgStore = connectPgSimple(session);

app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin) {
      try {
        if (new URL(origin).host !== req.get('host')) {
          return res.status(403).json({ message: 'تم رفض الطلب لحماية الجلسة.' });
        }
      } catch {
        return res.status(403).json({ message: 'مصدر الطلب غير صالح.' });
      }
    }
  }
  next();
});
app.use(session({
  store: new PgStore({ pool, createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || crypto.createHash('sha256').update(process.env.DATABASE_URL || 'nakheel-local-session').digest('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 12,
  },
}));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 6 },
  fileFilter: (_req, file, cb) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      cb(new Error('نوع الصورة غير مدعوم. استخدم JPG أو PNG أو WEBP.'));
      return;
    }
    cb(null, true);
  },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'محاولات كثيرة. انتظر قليلاً ثم حاول مجدداً.' },
});

const ROLES = {
  SUPER_ADMIN: 'مدير رئيسي',
  ASSISTANT_ADMIN: 'مساعد مدير',
  FLOOR_MANAGER: 'مسؤول طابق',
  CASHIER: 'كاشير',
};

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ message: 'يرجى تسجيل الدخول.' });
  next();
}

function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.session.user || !roles.includes(req.session.user.role)) {
      return res.status(403).json({ message: 'ليست لديك صلاحية لتنفيذ هذه العملية.' });
    }
    next();
  };
}

function normalizePhone(value) {
  return String(value || '').replace(/\s+/g, '').trim();
}

async function logActivity(req, action, entityType, entityId = null, details = {}) {
  const userId = req.session?.user?.id || null;
  await query(
    `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [userId, action, entityType, entityId ? String(entityId) : null, JSON.stringify(details), req.ip],
  );
}

function publicUser(row, showPassword = false) {
  return {
    id: row.id,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role,
    roleLabel: ROLES[row.role],
    floorId: row.floor_id,
    floorName: row.floor_name || null,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    passwordStatus: 'مشفرة',
    ...(showPassword ? { passwordPlain: row.password_plain || null } : {}),
  };
}

function limitedProduct(row) {
  return {
    id: row.id,
    modelName: row.model_name,
    barcode: row.barcode,
    price: Number(row.price),
    primaryImageId: row.primary_image_id,
  };
}

function fullProduct(row) {
  return {
    ...limitedProduct(row),
    modelNumber: row.model_number || null,
    floorId: row.floor_id,
    floorName: row.floor_name,
    sectionId: row.section_id,
    sectionName: row.section_name,
    quantity: row.quantity !== null && row.quantity !== undefined ? row.quantity : null,
    displayDate: row.display_date,
    color: row.color,
    size: row.size,
    notes: row.notes,
    createdByName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    imageIds: row.image_ids || [],
  };
}

function shapeProduct(row, role) {
  return ['SUPER_ADMIN', 'ASSISTANT_ADMIN'].includes(role) ? fullProduct(row) : limitedProduct(row);
}

const productSelect = `
  SELECT p.*,
    f.name AS floor_name,
    s.name AS section_name,
    u.full_name AS created_by_name,
    (SELECT pi.id FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.id LIMIT 1) AS primary_image_id,
    COALESCE((SELECT json_agg(pi.id ORDER BY pi.is_primary DESC, pi.id) FROM product_images pi WHERE pi.product_id = p.id), '[]'::json) AS image_ids
  FROM products p
  JOIN floors f ON f.id = p.floor_id
  JOIN sections s ON s.id = p.section_id
  JOIN users u ON u.id = p.created_by
`;

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'مجمع النخيل للأزياء' }));

app.post('/api/auth/login', loginLimiter, asyncRoute(async (req, res) => {
  const schema = z.object({ phone: z.string().min(7).max(20), password: z.string().min(6).max(120) });
  const { phone, password } = schema.parse(req.body);
  const found = await query(
    `SELECT u.*, f.name AS floor_name FROM users u LEFT JOIN floors f ON f.id = u.floor_id WHERE u.phone = $1 LIMIT 1`,
    [normalizePhone(phone)],
  );
  const user = found.rows[0];
  if (!user || !user.is_active || !(await bcrypt.compare(password, user.password_hash))) {
    await logActivity(req, 'LOGIN_FAILED', 'AUTH', null, { phone: normalizePhone(phone) });
    return res.status(401).json({ message: 'رقم الهاتف أو كلمة المرور غير صحيحة.' });
  }
  req.session.user = { id: user.id, role: user.role, floorId: user.floor_id };
  await query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
  await logActivity(req, 'LOGIN_SUCCESS', 'AUTH', user.id);
  res.json({ user: publicUser(user) });
}));

app.post('/api/auth/logout', requireAuth, asyncRoute(async (req, res) => {
  await logActivity(req, 'LOGOUT', 'AUTH', req.session.user.id);
  req.session.destroy(() => res.json({ ok: true }));
}));

app.get('/api/auth/me', requireAuth, asyncRoute(async (req, res) => {
  const found = await query(
    `SELECT u.*, f.name AS floor_name FROM users u LEFT JOIN floors f ON f.id = u.floor_id WHERE u.id = $1`,
    [req.session.user.id],
  );
  if (!found.rows[0]?.is_active) return res.status(401).json({ message: 'الحساب غير فعال.' });
  req.session.user.floorId = found.rows[0].floor_id;
  res.json({ user: publicUser(found.rows[0]) });
}));

app.patch('/api/settings/me', requireAuth, allowRoles('SUPER_ADMIN'), asyncRoute(async (req, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(160).optional(),
    phone: z.string().min(7).max(20).optional(),
    newPassword: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().min(8).max(120).optional()),
  });
  const data = schema.parse(req.body);
  const found = await query('SELECT * FROM users WHERE id = $1', [req.session.user.id]);
  const user = found.rows[0];
  const nextFullName = data.fullName ? data.fullName.trim() : user.full_name;
  const nextPhone = data.phone ? normalizePhone(data.phone) : user.phone;
  const nextHash = data.newPassword ? await bcrypt.hash(data.newPassword, 12) : user.password_hash;
  const nextPlain = data.newPassword ? data.newPassword : user.password_plain;
  await query(
    `UPDATE users SET full_name = $1, phone = $2, password_hash = $3, password_plain = $4, must_change_password = FALSE, updated_at = NOW() WHERE id = $5`,
    [nextFullName, nextPhone, nextHash, nextPlain, user.id],
  );
  await logActivity(req, 'UPDATE_OWN_CREDENTIALS', 'USER', user.id, { nameChanged: nextFullName !== user.full_name, phoneChanged: nextPhone !== user.phone, passwordChanged: Boolean(data.newPassword) });
  res.json({ message: 'تم تحديث البيانات بنجاح.' });
}));

app.get('/api/dashboard', requireAuth, asyncRoute(async (req, res) => {
  const role = req.session.user.role;
  if (role === 'CASHIER') {
    const total = await query('SELECT COUNT(*)::int AS products FROM products');
    return res.json({ products: total.rows[0].products });
  }
  const floorFilter = role === 'FLOOR_MANAGER' ? 'WHERE floor_id = $1' : '';
  const params = role === 'FLOOR_MANAGER' ? [req.session.user.floorId] : [];
  const stats = await query(
    `SELECT COUNT(*)::int AS products,
            COALESCE(SUM(quantity),0)::int AS total_quantity,
            COALESCE(SUM(quantity * price),0)::numeric AS inventory_value
     FROM products ${floorFilter}`,
    params,
  );
  const today = await query(
    `SELECT COUNT(*)::int AS today_receipts, COALESCE(SUM(quantity),0)::int AS today_quantity
     FROM products WHERE created_at::date = CURRENT_DATE ${role === 'FLOOR_MANAGER' ? 'AND floor_id = $1' : ''}`,
    params,
  );
  res.json({
    products: stats.rows[0].products,
    totalQuantity: stats.rows[0].total_quantity,
    inventoryValue: Number(stats.rows[0].inventory_value),
    todayReceipts: today.rows[0].today_receipts,
    todayQuantity: today.rows[0].today_quantity,
  });
}));

// ==================== FLOORS ====================

app.get('/api/floors', requireAuth, asyncRoute(async (_req, res) => {
  const result = await query(`
    SELECT f.*,
      COUNT(DISTINCT s.id)::int AS sections_count,
      COUNT(DISTINCT p.id)::int AS products_count
    FROM floors f
    LEFT JOIN sections s ON s.floor_id = f.id
    LEFT JOIN products p ON p.floor_id = f.id
    GROUP BY f.id
    ORDER BY f.display_order ASC, f.id ASC
  `);
  res.json({ floors: result.rows.map((row) => ({
    id: row.id, name: row.name, code: row.code, isActive: row.is_active,
    displayOrder: row.display_order,
    sectionsCount: row.sections_count, productsCount: row.products_count,
  })) });
}));

app.post('/api/floors', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const data = z.object({
    name: z.string().min(2).max(120),
    code: z.string().max(30).optional().nullable(),
    displayOrder: z.coerce.number().int().optional().default(0),
  }).parse(req.body);
  const result = await query(
    'INSERT INTO floors (name, code, display_order) VALUES ($1,$2,$3) RETURNING *',
    [data.name.trim(), data.code?.trim() || null, data.displayOrder],
  );
  await logActivity(req, 'CREATE_FLOOR', 'FLOOR', result.rows[0].id, data);
  res.status(201).json({ floor: result.rows[0] });
}));

app.patch('/api/floors/:id', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const data = z.object({
    name: z.string().min(2).max(120).optional(),
    code: z.string().max(30).optional().nullable(),
    isActive: z.boolean().optional(),
    displayOrder: z.coerce.number().int().optional(),
  }).parse(req.body);
  const result = await query(
    `UPDATE floors SET
      name=COALESCE($1,name), code=COALESCE($2,code), is_active=COALESCE($3,is_active),
      display_order=COALESCE($4,display_order), updated_at=NOW()
     WHERE id=$5 RETURNING *`,
    [data.name?.trim(), data.code?.trim() || null, data.isActive, data.displayOrder, id],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'الطابق غير موجود.' });
  await logActivity(req, 'UPDATE_FLOOR', 'FLOOR', id, data);
  res.json({ floor: result.rows[0] });
}));

app.delete('/api/floors/:id', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const used = await query('SELECT COUNT(*)::int AS count FROM products WHERE floor_id=$1', [id]);
  if (used.rows[0].count > 0) return res.status(409).json({ message: 'لا يمكن حذف طابق يحتوي على موديلات. يمكنك إيقافه بدلاً من ذلك.' });
  await query('DELETE FROM floors WHERE id=$1', [id]);
  await logActivity(req, 'DELETE_FLOOR', 'FLOOR', id);
  res.json({ ok: true });
}));

// ==================== SECTIONS ====================

app.get('/api/sections', requireAuth, asyncRoute(async (req, res) => {
  const floorId = req.query.floorId ? Number(req.query.floorId) : null;
  const result = floorId
    ? await query('SELECT * FROM sections WHERE floor_id=$1 ORDER BY display_order ASC, id ASC', [floorId])
    : await query('SELECT * FROM sections ORDER BY floor_id, display_order ASC, id ASC');
  res.json({ sections: result.rows.map((row) => ({
    id: row.id, floorId: row.floor_id, name: row.name, isActive: row.is_active, displayOrder: row.display_order,
  })) });
}));

app.post('/api/sections', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const data = z.object({
    floorId: z.coerce.number().int().positive(),
    name: z.string().min(2).max(120),
    displayOrder: z.coerce.number().int().optional().default(0),
  }).parse(req.body);
  const result = await query(
    'INSERT INTO sections (floor_id,name,display_order) VALUES ($1,$2,$3) RETURNING *',
    [data.floorId, data.name.trim(), data.displayOrder],
  );
  await logActivity(req, 'CREATE_SECTION', 'SECTION', result.rows[0].id, data);
  res.status(201).json({ section: result.rows[0] });
}));

app.patch('/api/sections/:id', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const data = z.object({
    name: z.string().min(2).max(120).optional(),
    isActive: z.boolean().optional(),
    displayOrder: z.coerce.number().int().optional(),
  }).parse(req.body);
  const result = await query(
    `UPDATE sections SET
      name=COALESCE($1,name), is_active=COALESCE($2,is_active),
      display_order=COALESCE($3,display_order), updated_at=NOW()
     WHERE id=$4 RETURNING *`,
    [data.name?.trim(), data.isActive, data.displayOrder, id],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'القسم غير موجود.' });
  await logActivity(req, 'UPDATE_SECTION', 'SECTION', id, data);
  res.json({ section: result.rows[0] });
}));

app.delete('/api/sections/:id', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const used = await query('SELECT COUNT(*)::int AS count FROM products WHERE section_id=$1', [id]);
  if (used.rows[0].count > 0) return res.status(409).json({ message: 'لا يمكن حذف قسم يحتوي على موديلات. يمكنك إيقافه بدلاً من ذلك.' });
  await query('DELETE FROM sections WHERE id=$1', [id]);
  await logActivity(req, 'DELETE_SECTION', 'SECTION', id);
  res.json({ ok: true });
}));

// ==================== USERS ====================

app.get('/api/users', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const result = await query(`
    SELECT u.*, f.name AS floor_name
    FROM users u LEFT JOIN floors f ON f.id=u.floor_id
    ORDER BY CASE u.role WHEN 'SUPER_ADMIN' THEN 1 WHEN 'ASSISTANT_ADMIN' THEN 2 WHEN 'FLOOR_MANAGER' THEN 3 ELSE 4 END, u.id
  `);
  const isSuperAdmin = req.session.user.role === 'SUPER_ADMIN';
  res.json({ users: result.rows.map((row) => publicUser(row, isSuperAdmin)) });
}));

app.post('/api/users', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const data = z.object({
    fullName: z.string().min(2).max(160),
    phone: z.string().min(7).max(20),
    password: z.string().min(8).max(120),
    role: z.enum(['ASSISTANT_ADMIN','FLOOR_MANAGER','CASHIER']),
    floorId: z.coerce.number().int().positive().optional().nullable(),
  }).parse(req.body);
  if (req.session.user.role === 'ASSISTANT_ADMIN' && data.role === 'ASSISTANT_ADMIN') {
    return res.status(403).json({ message: 'مساعد المدير لا يستطيع إضافة مساعد مدير آخر.' });
  }
  if (data.role === 'FLOOR_MANAGER' && !data.floorId) {
    return res.status(400).json({ message: 'يجب ربط مسؤول الطابق بطابق محدد.' });
  }
  const passwordHash = await bcrypt.hash(data.password, 12);
  const result = await query(
    `INSERT INTO users (full_name,phone,password_hash,password_plain,role,floor_id,must_change_password)
     VALUES ($1,$2,$3,$4,$5,$6,TRUE)
     RETURNING *`,
    [data.fullName.trim(), normalizePhone(data.phone), passwordHash, data.password, data.role, data.role === 'FLOOR_MANAGER' ? data.floorId : null],
  );
  await logActivity(req, 'CREATE_USER', 'USER', result.rows[0].id, { fullName: data.fullName, phone: data.phone, role: data.role, floorId: data.floorId });
  res.status(201).json({ user: publicUser(result.rows[0]), oneTimePassword: data.password });
}));

app.patch('/api/users/:id', requireAuth, allowRoles('SUPER_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const data = z.object({
    fullName: z.string().min(2).max(160),
    phone: z.string().min(7).max(20),
    role: z.enum(['ASSISTANT_ADMIN','FLOOR_MANAGER','CASHIER']),
    floorId: z.coerce.number().int().positive().optional().nullable(),
    isActive: z.boolean(),
  }).parse(req.body);
  const current = await query('SELECT * FROM users WHERE id=$1', [id]);
  if (!current.rows[0]) return res.status(404).json({ message: 'المستخدم غير موجود.' });
  if (current.rows[0].role === 'SUPER_ADMIN') return res.status(403).json({ message: 'بيانات المدير الرئيسي تتغير من الإعدادات فقط.' });
  if (data.role === 'FLOOR_MANAGER' && !data.floorId) return res.status(400).json({ message: 'يجب تحديد الطابق.' });
  const result = await query(
    `UPDATE users SET full_name=$1,phone=$2,role=$3,floor_id=$4,is_active=$5,updated_at=NOW() WHERE id=$6 RETURNING *`,
    [data.fullName.trim(), normalizePhone(data.phone), data.role, data.role === 'FLOOR_MANAGER' ? data.floorId : null, data.isActive, id],
  );
  await logActivity(req, 'UPDATE_USER', 'USER', id, { ...data, phone: normalizePhone(data.phone) });
  res.json({ user: publicUser(result.rows[0]) });
}));

app.delete('/api/users/:id', requireAuth, allowRoles('SUPER_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const found = await query('SELECT role, full_name FROM users WHERE id=$1', [id]);
  if (!found.rowCount) return res.status(404).json({ message: 'المستخدم غير موجود.' });
  if (found.rows[0].role === 'SUPER_ADMIN') return res.status(403).json({ message: 'لا يمكن حذف المدير الرئيسي.' });
  // Resolve all FK references atomically, then delete.
  // - audit_logs.user_id: nullable → set NULL
  // - products.updated_by: nullable → set NULL
  // - products.created_by: NOT NULL → reassign to deleting admin
  // - inventory_movements.created_by: NOT NULL → reassign to deleting admin
  const adminId = req.session.user.id;
  const fullName = found.rows[0].full_name;
  await withTransaction(async (client) => {
    await client.query('UPDATE audit_logs SET user_id = NULL WHERE user_id = $1', [id]);
    await client.query('UPDATE products SET updated_by = NULL WHERE updated_by = $1', [id]);
    await client.query('UPDATE products SET created_by = $1 WHERE created_by = $2', [adminId, id]);
    await client.query('UPDATE inventory_movements SET created_by = $1 WHERE created_by = $2', [adminId, id]);
    await client.query('DELETE FROM users WHERE id=$1', [id]);
  });
  await logActivity(req, 'DELETE_USER', 'USER', id, { fullName });
  res.json({ ok: true });
}));

app.patch('/api/users/:id/floor', requireAuth, allowRoles('SUPER_ADMIN', 'ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const { floorId } = z.object({ floorId: z.coerce.number().int().positive() }).parse(req.body);
  const result = await query(
    `UPDATE users SET floor_id=$1,updated_at=NOW() WHERE id=$2 AND role='FLOOR_MANAGER' RETURNING *`,
    [floorId, id],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'مسؤول الطابق غير موجود.' });
  await logActivity(req, 'MOVE_FLOOR_MANAGER', 'USER', id, { floorId });
  res.json({ user: publicUser(result.rows[0]) });
}));

app.post('/api/users/:id/reset-password', requireAuth, allowRoles('SUPER_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const body = z.object({ password: z.string().min(8).max(120).optional() }).parse(req.body);
  const temporaryPassword = body.password || `Nakheel@${crypto.randomInt(1000, 9999)}`;
  const hash = await bcrypt.hash(temporaryPassword, 12);
  const result = await query(
    `UPDATE users SET password_hash=$1,password_plain=$2,must_change_password=TRUE,updated_at=NOW() WHERE id=$3 AND role <> 'SUPER_ADMIN' RETURNING id`,
    [hash, temporaryPassword, id],
  );
  if (!result.rowCount) return res.status(404).json({ message: 'المستخدم غير موجود أو لا يمكن تغيير كلمة مروره من هنا.' });
  await logActivity(req, 'RESET_USER_PASSWORD', 'USER', id);
  res.json({ message: 'تمت إعادة تعيين كلمة المرور.', oneTimePassword: temporaryPassword });
}));

// ==================== PRODUCTS ====================

app.get('/api/products', requireAuth, asyncRoute(async (req, res) => {
  const role = req.session.user.role;
  const values = [];
  const conditions = [];

  if (role === 'FLOOR_MANAGER' && req.query.scope !== 'search') {
    values.push(req.session.user.floorId);
    conditions.push(`p.floor_id = $${values.length}`);
  }
  if (req.query.floorId && role !== 'FLOOR_MANAGER') {
    values.push(Number(req.query.floorId));
    conditions.push(`p.floor_id = $${values.length}`);
  }
  if (req.query.sectionId) {
    values.push(Number(req.query.sectionId));
    conditions.push(`p.section_id = $${values.length}`);
  }

  // Text search: only model_name and barcode
  const search = String(req.query.search || '').trim();
  if (search) {
    values.push(`%${search.toLowerCase()}%`);
    conditions.push(`(LOWER(p.model_name) LIKE $${values.length} OR LOWER(p.barcode) LIKE $${values.length})`);
  }

  // Price range
  if (req.query.minPrice) {
    values.push(Number(req.query.minPrice));
    conditions.push(`p.price >= $${values.length}`);
  }
  if (req.query.maxPrice) {
    values.push(Number(req.query.maxPrice));
    conditions.push(`p.price <= $${values.length}`);
  }

  // Display date range
  if (req.query.fromDate) {
    values.push(req.query.fromDate);
    conditions.push(`p.display_date >= $${values.length}`);
  }
  if (req.query.toDate) {
    values.push(req.query.toDate);
    conditions.push(`p.display_date <= $${values.length}`);
  }

  // Has color
  if (req.query.hasColor === 'true') conditions.push('p.color IS NOT NULL AND p.color <> \'\'');
  if (req.query.hasColor === 'false') conditions.push('(p.color IS NULL OR p.color = \'\')');

  // Has size
  if (req.query.hasSize === 'true') conditions.push('p.size IS NOT NULL AND p.size <> \'\'');
  if (req.query.hasSize === 'false') conditions.push('(p.size IS NULL OR p.size = \'\')');

  // Has quantity (not null and > 0)
  if (req.query.hasQuantity === 'true') conditions.push('p.quantity IS NOT NULL AND p.quantity > 0');
  if (req.query.hasQuantity === 'false') conditions.push('(p.quantity IS NULL OR p.quantity = 0)');

  values.push(Math.min(Number(req.query.limit || 50), 200));
  const sql = `${productSelect} ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''} ORDER BY p.created_at DESC LIMIT $${values.length}`;
  const result = await query(sql, values);
  res.json({ products: result.rows.map((row) => shapeProduct(row, role)) });
}));

app.get('/api/products/:id', requireAuth, asyncRoute(async (req, res) => {
  const result = await query(`${productSelect} WHERE p.id=$1`, [Number(req.params.id)]);
  const row = result.rows[0];
  if (!row) return res.status(404).json({ message: 'المنتج غير موجود.' });
  if (req.session.user.role === 'FLOOR_MANAGER' && row.floor_id !== req.session.user.floorId) {
    return res.status(403).json({ message: 'هذا المنتج خارج طابقك.' });
  }
  res.json({ product: shapeProduct(row, req.session.user.role) });
}));

app.post('/api/products', requireAuth, allowRoles('SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER'), upload.array('images', 6), asyncRoute(async (req, res) => {
  const schema = z.object({
    barcode: z.string().min(1).max(120),
    modelName: z.string().min(2).max(180),
    modelNumber: z.string().max(120).optional().nullable(),
    floorId: z.coerce.number().int().positive().optional(),
    sectionId: z.coerce.number().int().positive(),
    quantity: z.preprocess((v) => (v === '' || v === null || v === undefined ? null : v), z.coerce.number().int().min(0).nullable().optional()),
    price: z.coerce.number().min(0),
    displayDate: z.string().min(8).max(10).optional().nullable(),
    color: z.string().max(100).optional().nullable(),
    size: z.string().max(100).optional().nullable(),
    notes: z.string().max(1000).optional().nullable(),
  });
  const data = schema.parse(req.body);
  const role = req.session.user.role;
  const floorId = role === 'FLOOR_MANAGER' ? req.session.user.floorId : data.floorId;
  if (!floorId) return res.status(400).json({ message: 'يجب تحديد الطابق.' });
  const sectionCheck = await query('SELECT * FROM sections WHERE id=$1 AND floor_id=$2 AND is_active=TRUE', [data.sectionId, floorId]);
  if (!sectionCheck.rows[0]) return res.status(400).json({ message: 'القسم المختار لا يتبع الطابق المحدد.' });
  if (!req.files?.length) return res.status(400).json({ message: 'أضف صورة واحدة على الأقل للموديل.' });

  const productId = await withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO products
       (barcode,model_name,model_number,floor_id,section_id,quantity,price,display_date,color,size,notes,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [
        data.barcode.trim(), data.modelName.trim(), data.modelNumber?.trim() || null,
        floorId, data.sectionId, data.quantity ?? null, data.price,
        data.displayDate || null, data.color?.trim() || null,
        data.size?.trim() || null, data.notes?.trim() || null, req.session.user.id,
      ],
    );
    for (let i = 0; i < req.files.length; i += 1) {
      const file = req.files[i];
      const optimized = await sharp(file.buffer)
        .rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
      const hash = await createDHash(optimized);
      const embedding = await getEmbedding(optimized).catch(() => null);
      await client.query(
        `INSERT INTO product_images (product_id,mime_type,image_data,perceptual_hash,image_embedding,is_primary)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [inserted.rows[0].id, 'image/webp', optimized, hash, embedding ? JSON.stringify(embedding) : null, i === 0],
      );
    }
    const qty = data.quantity ?? 0;
    await client.query(
      `INSERT INTO inventory_movements (product_id,movement_type,quantity_change,balance_after,note,created_by)
       VALUES ($1,'RECEIPT',$2,$2,'إضافة موديل جديد',$3)`,
      [inserted.rows[0].id, qty, req.session.user.id],
    );
    return inserted.rows[0].id;
  });
  await logActivity(req, 'CREATE_PRODUCT', 'PRODUCT', productId, { barcode: data.barcode, modelName: data.modelName, floorId, sectionId: data.sectionId, quantity: data.quantity });
  const result = await query(`${productSelect} WHERE p.id=$1`, [productId]);
  res.status(201).json({ product: shapeProduct(result.rows[0], role) });
}));

app.post('/api/products/:id/images', requireAuth, allowRoles('SUPER_ADMIN','ASSISTANT_ADMIN'), upload.array('images', 6), asyncRoute(async (req, res) => {
  const productId = Number(req.params.id);
  if (!req.files?.length) return res.status(400).json({ message: 'اختر صورة واحدة على الأقل.' });
  const exists = await query('SELECT id FROM products WHERE id=$1', [productId]);
  if (!exists.rowCount) return res.status(404).json({ message: 'المنتج غير موجود.' });
  const current = await query('SELECT COUNT(*)::int AS count FROM product_images WHERE product_id=$1', [productId]);
  if (current.rows[0].count + req.files.length > 6) return res.status(400).json({ message: 'الحد الأعلى 6 صور لكل موديل.' });
  for (const file of req.files) {
    const optimized = await sharp(file.buffer)
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    const hash = await createDHash(optimized);
    const embedding = await getEmbedding(optimized).catch(() => null);
    await query(
      `INSERT INTO product_images (product_id,mime_type,image_data,perceptual_hash,image_embedding,is_primary)
       VALUES ($1,'image/webp',$2,$3,$4,FALSE)`,
      [productId, optimized, hash, embedding ? JSON.stringify(embedding) : null],
    );
  }
  await logActivity(req, 'ADD_PRODUCT_IMAGES', 'PRODUCT', productId, { count: req.files.length });
  const images = await query('SELECT id,is_primary FROM product_images WHERE product_id=$1 ORDER BY is_primary DESC,id', [productId]);
  res.json({ imageIds: images.rows.map((r) => r.id) });
}));

app.delete('/api/products/:productId/images/:imageId', requireAuth, allowRoles('SUPER_ADMIN','ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const productId = Number(req.params.productId);
  const imageId = Number(req.params.imageId);
  const images = await query('SELECT id,is_primary FROM product_images WHERE product_id=$1 ORDER BY is_primary DESC,id', [productId]);
  if (images.rows.length <= 1) return res.status(409).json({ message: 'يجب أن يبقى للموديل صورة واحدة على الأقل.' });
  const target = images.rows.find((r) => r.id === imageId);
  if (!target) return res.status(404).json({ message: 'الصورة غير موجودة.' });
  await withTransaction(async (client) => {
    await client.query('DELETE FROM product_images WHERE id=$1 AND product_id=$2', [imageId, productId]);
    if (target.is_primary) {
      await client.query(`UPDATE product_images SET is_primary=TRUE WHERE id=(SELECT id FROM product_images WHERE product_id=$1 ORDER BY id LIMIT 1)`, [productId]);
    }
  });
  await logActivity(req, 'DELETE_PRODUCT_IMAGE', 'PRODUCT', productId, { imageId });
  res.json({ ok: true });
}));

app.patch('/api/products/:id', requireAuth, allowRoles('SUPER_ADMIN','ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const data = z.object({
    barcode: z.string().min(1).max(120),
    modelName: z.string().min(2).max(180),
    modelNumber: z.string().max(120).optional().nullable(),
    floorId: z.coerce.number().int().positive(),
    sectionId: z.coerce.number().int().positive(),
    quantity: z.preprocess((v) => (v === '' || v === null || v === undefined ? null : v), z.coerce.number().int().min(0).nullable().optional()),
    price: z.coerce.number().min(0),
    displayDate: z.string().min(8).max(10).optional().nullable(),
    color: z.string().max(100).optional().nullable(),
    size: z.string().max(100).optional().nullable(),
    notes: z.string().max(1000).optional().nullable(),
  }).parse(req.body);
  const section = await query('SELECT id FROM sections WHERE id=$1 AND floor_id=$2', [data.sectionId, data.floorId]);
  if (!section.rowCount) return res.status(400).json({ message: 'القسم لا يتبع الطابق المحدد.' });
  const current = await query('SELECT quantity FROM products WHERE id=$1', [id]);
  if (!current.rowCount) return res.status(404).json({ message: 'المنتج غير موجود.' });
  const prevQty = current.rows[0].quantity ?? 0;
  const nextQty = data.quantity ?? null;
  const change = (nextQty ?? 0) - prevQty;
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE products SET barcode=$1,model_name=$2,model_number=$3,floor_id=$4,section_id=$5,quantity=$6,price=$7,display_date=$8,color=$9,size=$10,notes=$11,updated_by=$12,updated_at=NOW() WHERE id=$13`,
      [
        data.barcode.trim(), data.modelName.trim(), data.modelNumber?.trim() || null,
        data.floorId, data.sectionId, nextQty, data.price,
        data.displayDate || null, data.color?.trim() || null,
        data.size?.trim() || null, data.notes?.trim() || null, req.session.user.id, id,
      ],
    );
    if (change !== 0) {
      await client.query(
        `INSERT INTO inventory_movements (product_id,movement_type,quantity_change,balance_after,note,created_by)
         VALUES ($1,'ADJUSTMENT',$2,$3,'تعديل كمية الموديل',$4)`,
        [id, change, nextQty ?? 0, req.session.user.id],
      );
    }
  });
  await logActivity(req, 'UPDATE_PRODUCT', 'PRODUCT', id, { ...data, quantityChange: change });
  const result = await query(`${productSelect} WHERE p.id=$1`, [id]);
  res.json({ product: fullProduct(result.rows[0]) });
}));

app.delete('/api/products/:id', requireAuth, allowRoles('SUPER_ADMIN','ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const id = Number(req.params.id);
  const current = await query('SELECT barcode,model_name FROM products WHERE id=$1', [id]);
  if (!current.rowCount) return res.status(404).json({ message: 'المنتج غير موجود.' });
  await query('DELETE FROM products WHERE id=$1', [id]);
  await logActivity(req, 'DELETE_PRODUCT', 'PRODUCT', id, current.rows[0]);
  res.json({ ok: true });
}));

app.get('/api/images/:id', requireAuth, asyncRoute(async (req, res) => {
  const result = await query('SELECT mime_type,image_data FROM product_images WHERE id=$1', [Number(req.params.id)]);
  if (!result.rowCount) return res.status(404).end();
  res.setHeader('Content-Type', result.rows[0].mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.send(result.rows[0].image_data);
}));

// ==================== IMAGE SEARCH (CLIP) ====================

app.post('/api/search/image', requireAuth, upload.single('image'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'اختر صورة للبحث.' });

  const queryEmbedding = await getEmbedding(req.file.buffer).catch(() => null);
  const queryHash = await createDHash(req.file.buffer);
  const useClip = queryEmbedding !== null;

  const rows = await query(`
    SELECT pi.perceptual_hash, pi.image_embedding, p.*,
      f.name AS floor_name, s.name AS section_name, u.full_name AS created_by_name,
      (SELECT px.id FROM product_images px WHERE px.product_id=p.id ORDER BY px.is_primary DESC,px.id LIMIT 1) AS primary_image_id,
      COALESCE((SELECT json_agg(px.id ORDER BY px.is_primary DESC,px.id) FROM product_images px WHERE px.product_id=p.id),'[]'::json) AS image_ids
    FROM product_images pi
    JOIN products p ON p.id=pi.product_id
    JOIN floors f ON f.id=p.floor_id
    JOIN sections s ON s.id=p.section_id
    JOIN users u ON u.id=p.created_by
  `);

  // Compare query image against ALL images of each product, keep best match per product
  const bestByProduct = new Map();
  for (const row of rows.rows) {
    let similarity;
    if (useClip && row.image_embedding) {
      const storedEmbed = Array.isArray(row.image_embedding) ? row.image_embedding : row.image_embedding;
      similarity = Math.round(cosineSimilarity(queryEmbedding, storedEmbed) * 100);
    } else {
      // Fallback to dHash
      similarity = similarityPercent(queryHash, row.perceptual_hash);
    }
    const current = bestByProduct.get(row.id);
    if (!current || similarity > current.similarity) {
      bestByProduct.set(row.id, { row, similarity });
    }
  }

  // Only return results >= 85%, sorted descending, top 1 only
  const sorted = [...bestByProduct.values()]
    .sort((a, b) => b.similarity - a.similarity);

  const top = sorted[0];
  const matches = (top && top.similarity >= 85)
    ? [{ ...shapeProduct(top.row, req.session.user.role), similarity: top.similarity }]
    : [];

  await logActivity(req, 'IMAGE_SEARCH', 'SEARCH', null, {
    results: matches.length,
    bestSimilarity: sorted[0]?.similarity || 0,
    method: useClip ? 'clip' : 'dhash',
  });
  res.json({ matches, method: useClip ? 'clip' : 'perceptual-dhash', bestSimilarity: sorted[0]?.similarity || 0 });
}));

// ==================== REPORTS & AUDIT ====================

app.get('/api/reports', requireAuth, allowRoles('SUPER_ADMIN','ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const schema = z.object({ from: z.string().min(8).max(10), to: z.string().min(8).max(10) });
  const { from, to } = schema.parse(req.query);
  const summary = await query(`
    SELECT COUNT(*)::int AS products_added,
      COALESCE(SUM(quantity),0)::int AS quantity_received,
      COALESCE(SUM(quantity*price),0)::numeric AS received_value
    FROM products WHERE created_at::date BETWEEN $1 AND $2
  `, [from, to]);
  const byFloor = await query(`
    SELECT f.name, COUNT(p.id)::int AS products, COALESCE(SUM(p.quantity),0)::int AS quantity,
      COALESCE(SUM(p.quantity*p.price),0)::numeric AS value
    FROM floors f LEFT JOIN products p ON p.floor_id=f.id AND p.created_at::date BETWEEN $1 AND $2
    GROUP BY f.id ORDER BY f.display_order ASC, f.id ASC
  `, [from, to]);
  const byDay = await query(`
    SELECT created_at::date AS day, COUNT(*)::int AS products, SUM(quantity)::int AS quantity
    FROM products WHERE created_at::date BETWEEN $1 AND $2
    GROUP BY created_at::date ORDER BY day
  `, [from, to]);
  const users = await query(`
    SELECT u.full_name, COUNT(l.id)::int AS actions
    FROM users u LEFT JOIN audit_logs l ON l.user_id=u.id AND l.created_at::date BETWEEN $1 AND $2
    GROUP BY u.id ORDER BY actions DESC
  `, [from, to]);
  const floorsAdded = await query(
    `SELECT COUNT(*)::int AS count FROM floors WHERE created_at::date BETWEEN $1 AND $2`, [from, to]
  );
  const sectionsAdded = await query(
    `SELECT COUNT(*)::int AS count FROM sections WHERE created_at::date BETWEEN $1 AND $2`, [from, to]
  );
  res.json({
    summary: {
      productsAdded: summary.rows[0].products_added,
      quantityReceived: summary.rows[0].quantity_received,
      receivedValue: Number(summary.rows[0].received_value),
      floorsAdded: floorsAdded.rows[0].count,
      sectionsAdded: sectionsAdded.rows[0].count,
    },
    byFloor: byFloor.rows.map((r) => ({ name: r.name, products: r.products, quantity: r.quantity, value: Number(r.value) })),
    byDay: byDay.rows,
    users: users.rows,
  });
}));

app.get('/api/audit', requireAuth, allowRoles('SUPER_ADMIN','ASSISTANT_ADMIN'), asyncRoute(async (req, res) => {
  const limit = Math.min(Number(req.query.limit || 100), 300);
  const result = await query(`
    SELECT l.*, u.full_name, u.role
    FROM audit_logs l LEFT JOIN users u ON u.id=l.user_id
    ORDER BY l.created_at DESC LIMIT $1
  `, [limit]);
  res.json({ logs: result.rows.map((r) => ({
    id: r.id, fullName: r.full_name || 'النظام', role: r.role, action: r.action,
    entityType: r.entity_type, entityId: r.entity_id, details: r.details,
    ipAddress: r.ip_address, createdAt: r.created_at,
  })) });
}));

if (isProduction) {
  const dist = path.resolve(__dirname, '../client/dist');
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((error, _req, res, _next) => {
  console.error(error);
  if (error instanceof z.ZodError) {
    return res.status(400).json({ message: 'البيانات المدخلة غير صحيحة.', errors: error.flatten() });
  }
  if (error?.code === '23505') return res.status(409).json({ message: 'هذه البيانات مستخدمة مسبقاً (رقم الهاتف أو الباركود أو الاسم).' });
  if (error?.code === '23503') return res.status(409).json({ message: 'لا يمكن تنفيذ العملية لوجود بيانات مرتبطة.' });
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ message: 'حجم الصورة أكبر من 5 ميغابايت.' });
  res.status(500).json({ message: error.message || 'حدث خطأ غير متوقع في الخادم.' });
});

async function start() {
  await initDatabase();
  // Start loading CLIP model in background (non-blocking)
  initEmbeddingModel().catch(() => {});
  app.listen(PORT, '0.0.0.0', () => console.log(`مجمع النخيل يعمل على المنفذ ${PORT}`));
}

start().catch((error) => {
  console.error('تعذر تشغيل التطبيق:', error);
  process.exit(1);
});

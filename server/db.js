import pg from 'pg';
import bcrypt from 'bcryptjs';

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL غير موجود. أضف Replit PostgreSQL Database إلى المشروع ثم أعد التشغيل.');
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30000,
});

export async function query(text, params = []) {
  return pool.query(text, params);
}

export async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function initDatabase() {
  await query(`
    CREATE TABLE IF NOT EXISTS floors (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL UNIQUE,
      code VARCHAR(30),
      display_order INT NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS sections (
      id SERIAL PRIMARY KEY,
      floor_id INTEGER NOT NULL REFERENCES floors(id) ON DELETE CASCADE,
      name VARCHAR(120) NOT NULL,
      display_order INT NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(floor_id, name)
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      full_name VARCHAR(160) NOT NULL,
      phone VARCHAR(20) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role VARCHAR(30) NOT NULL CHECK (role IN ('SUPER_ADMIN','ASSISTANT_ADMIN','FLOOR_MANAGER','CASHIER')),
      floor_id INTEGER REFERENCES floors(id) ON DELETE SET NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
      last_login_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      barcode VARCHAR(120) NOT NULL UNIQUE,
      model_name VARCHAR(180) NOT NULL,
      model_number VARCHAR(120),
      floor_id INTEGER NOT NULL REFERENCES floors(id) ON DELETE RESTRICT,
      section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
      quantity INTEGER CHECK (quantity >= 0),
      price NUMERIC(14,2) NOT NULL CHECK (price >= 0),
      display_date DATE,
      color VARCHAR(100),
      size VARCHAR(100),
      notes TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      updated_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_model_name ON products(LOWER(model_name));
    CREATE INDEX IF NOT EXISTS idx_products_floor_section ON products(floor_id, section_id);

    CREATE TABLE IF NOT EXISTS product_images (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      mime_type VARCHAR(80) NOT NULL,
      image_data BYTEA NOT NULL,
      perceptual_hash VARCHAR(16) NOT NULL,
      image_embedding JSONB,
      is_primary BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images(product_id);

    CREATE TABLE IF NOT EXISTS inventory_movements (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      movement_type VARCHAR(30) NOT NULL CHECK (movement_type IN ('RECEIPT','ADJUSTMENT','CORRECTION')),
      quantity_change INTEGER NOT NULL,
      balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
      note TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      action VARCHAR(80) NOT NULL,
      entity_type VARCHAR(80) NOT NULL,
      entity_id VARCHAR(80),
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      ip_address VARCHAR(80),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
  `);

  // Migrations: add columns that may not exist on older schemas
  await runMigrations();
  await seedDatabase();
}

async function runMigrations() {
  const migrations = [
    `ALTER TABLE product_images ADD COLUMN IF NOT EXISTS image_embedding JSONB`,
    `ALTER TABLE floors ADD COLUMN IF NOT EXISTS display_order INT NOT NULL DEFAULT 0`,
    `ALTER TABLE sections ADD COLUMN IF NOT EXISTS display_order INT NOT NULL DEFAULT 0`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS password_plain TEXT`,
  ];

  for (const sql of migrations) {
    await query(sql).catch(() => {}); // ignore if column already exists or other benign errors
  }

  // Make model_number and quantity nullable (safe to run multiple times in PG)
  await query(`
    DO $$ BEGIN
      ALTER TABLE products ALTER COLUMN model_number DROP NOT NULL;
    EXCEPTION WHEN others THEN NULL;
    END $$;
  `).catch(() => {});

  await query(`
    DO $$ BEGIN
      ALTER TABLE products ALTER COLUMN quantity DROP NOT NULL;
    EXCEPTION WHEN others THEN NULL;
    END $$;
  `).catch(() => {});

  await query(`
    DO $$ BEGIN
      ALTER TABLE products ALTER COLUMN display_date DROP NOT NULL;
    EXCEPTION WHEN others THEN NULL;
    END $$;
  `).catch(() => {});
}

async function seedDatabase() {
  const floorOne = await query(`
    INSERT INTO floors (name, code, display_order)
    VALUES ('الطابق الأول', 'F1', 1)
    ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
    RETURNING id
  `);
  const floorTwo = await query(`
    INSERT INTO floors (name, code, display_order)
    VALUES ('الطابق الثاني', 'F2', 2)
    ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
    RETURNING id
  `);

  const floor1Id = floorOne.rows[0].id;
  const floor2Id = floorTwo.rows[0].id;

  const sectionSeeds = [
    [floor1Id, 'فساتين', 1],
    [floor1Id, 'عبايات', 2],
    [floor2Id, 'بدلات نسائية', 1],
    [floor2Id, 'ملابس أطفال', 2],
  ];
  for (const [floorId, name, displayOrder] of sectionSeeds) {
    await query(
      `INSERT INTO sections (floor_id, name, display_order) VALUES ($1, $2, $3) ON CONFLICT (floor_id, name) DO NOTHING`,
      [floorId, name, displayOrder],
    );
  }

  const users = [
    { fullName: 'المدير الرئيسي', phone: '07819090033', password: 'Taha@1999', role: 'SUPER_ADMIN', floorId: null },
    { fullName: 'مساعد مدير تجريبي', phone: '07800000001', password: 'Demo@1234', role: 'ASSISTANT_ADMIN', floorId: null },
    { fullName: 'مسؤول الطابق الأول', phone: '07800000002', password: 'Floor@1234', role: 'FLOOR_MANAGER', floorId: floor1Id },
    { fullName: 'كاشير تجريبي', phone: '07800000003', password: 'Cashier@1234', role: 'CASHIER', floorId: null },
  ];

  for (const user of users) {
    const passwordHash = await bcrypt.hash(user.password, 12);
    await query(
      `INSERT INTO users (full_name, phone, password_hash, password_plain, role, floor_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (phone) DO UPDATE SET password_plain = EXCLUDED.password_plain`,
      [user.fullName, user.phone, passwordHash, user.password, user.role, user.floorId],
    );
  }

  const productCount = await query('SELECT COUNT(*)::int AS count FROM products');
  if (productCount.rows[0].count === 0) {
    const admin = await query(`SELECT id FROM users WHERE role = 'SUPER_ADMIN' ORDER BY id LIMIT 1`);
    const sections = await query('SELECT id, floor_id, name FROM sections ORDER BY id LIMIT 3');
    const sampleProducts = [
      { barcode: 'NKH-1001', model: 'فستان سهرة أخضر', number: 'M-1001', qty: 12, price: 85000, color: 'أخضر', size: 'XL' },
      { barcode: 'NKH-1002', model: 'عباية مطرزة', number: 'M-1002', qty: 8, price: 95000, color: 'أسود وذهبي', size: 'فري سايز' },
      { barcode: 'NKH-2001', model: 'بدلة نسائية رسمية', number: 'M-2001', qty: 6, price: 110000, color: 'بيج', size: 'L' },
    ];
    for (let i = 0; i < Math.min(sampleProducts.length, sections.rows.length); i += 1) {
      const p = sampleProducts[i];
      const section = sections.rows[i];
      const inserted = await query(
        `INSERT INTO products
          (barcode, model_name, model_number, floor_id, section_id, quantity, price, display_date, color, size, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,CURRENT_DATE,$8,$9,$10)
         RETURNING id`,
        [p.barcode, p.model, p.number, section.floor_id, section.id, p.qty, p.price, p.color, p.size, admin.rows[0].id],
      );
      await query(
        `INSERT INTO inventory_movements
          (product_id, movement_type, quantity_change, balance_after, note, created_by)
         VALUES ($1,'RECEIPT',$2,$2,'بيانات تجريبية',$3)`,
        [inserted.rows[0].id, p.qty, admin.rows[0].id],
      );
    }
  }
}

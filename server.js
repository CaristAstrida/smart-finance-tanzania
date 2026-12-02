import express from 'express';
import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';

const app = express();
app.disable('x-powered-by');
const PORT = Number(process.env.PORT || 3001);
const DB_FILE = process.env.DB_FILE || './data/smart-finance.db';

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get()) {
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      account_name TEXT NOT NULL,
      amount INTEGER NOT NULL DEFAULT 0,
      type TEXT NOT NULL,
      occurred_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}

app.set('trust proxy', 1);
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

const passwordIsStrong = (password) =>
  typeof password === 'string' && password.length >= 8 && /[A-Z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);

const hashPassword = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');
const makeToken = () => crypto.randomBytes(32).toString('hex');
const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

async function currentUser(req) {
  const token = req.cookies?.smart_finance_session;
  if (!token) return null;
  const now = Date.now();
  const session = db.prepare('SELECT * FROM sessions WHERE token_hash=? AND expires_at>?').get(tokenHash(token), now);
  if (!session) return null;
  return db.prepare('SELECT id, full_name, email, phone, created_at FROM users WHERE id=?').get(session.user_id);
}

app.post('/api/auth/register', (req, res) => {
  const fullName = String(req.body.fullName || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const phone = String(req.body.phone || '').trim();
  const password = String(req.body.password || '');

  if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length === 0) {
    return res.status(400).json({ ok: false, error: 'Please provide your name, a valid email and password.' });
  }
  if (!passwordIsStrong(password)) return res.status(400).json({ ok: false, error: 'WEAK PASSWORD', passwordRule: true });

  const salt = crypto.randomBytes(16).toString('hex');
  try {
    const result = db.prepare(`INSERT INTO users(full_name,email,phone,password_hash,password_salt,created_at) VALUES(?,?,?,?,?,?)`).run(fullName, email, phone, hashPassword(password, salt), salt, Date.now());
    return res.status(201).json({ ok: true, userId: result.lastInsertRowid });
  } catch (error) {
    if (String(error).includes('UNIQUE')) return res.status(409).json({ ok: false, error: 'An account with this email already exists.' });
    return res.status(500).json({ ok: false, error: 'Unable to create account.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!passwordIsStrong(password)) return res.status(400).json({ ok: false, error: 'WEAK PASSWORD', passwordRule: true });

  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!user) return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
  if (user.locked_until > Date.now()) return res.status(423).json({ ok: false, error: 'Account temporarily locked. Try again later.' });

  const valid = crypto.timingSafeEqual(Buffer.from(user.password_hash, 'hex'), Buffer.from(hashPassword(password, user.password_salt), 'hex'));
  if (!valid) {
    const attempts = user.failed_attempts + 1;
    const lockedUntil = attempts >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
    db.prepare('UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?').run(attempts, lockedUntil, user.id);
    return res.status(401).json({ ok: false, error: 'Invalid email or password.' });
  }

  db.prepare('UPDATE users SET failed_attempts=0, locked_until=0 WHERE id=?').run(user.id);
  const token = makeToken();
  const expires = Date.now() + 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions(user_id,token_hash,expires_at,created_at) VALUES(?,?,?,?)').run(user.id, tokenHash(token), expires, Date.now());
  res.cookie('smart_finance_session', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 24 * 60 * 60 * 1000 });
  res.json({ ok: true, user: { id: user.id, fullName: user.full_name, email: user.email, phone: user.phone } });
});

app.get('/api/auth/me', async (req, res) => {
  const user = await currentUser(req);
  res.json({ authenticated: Boolean(user), user: user ? { id: user.id, fullName: user.full_name, email: user.email, phone: user.phone } : null });
});

app.post('/api/auth/logout', async (req, res) => {
  const token = req.cookies?.smart_finance_session;
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token));
  res.clearCookie('smart_finance_session');
  res.json({ ok: true });
});

app.get('/api/transactions', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  res.json(db.prepare('SELECT id,title,account_name AS account,amount,type,occurred_at AS time,category,source,reconciliation_status AS reconciliationStatus FROM transactions WHERE user_id=? ORDER BY occurred_at DESC').all(user.id));
});

app.post('/api/transactions', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const title = String(req.body.title || '').trim().slice(0, 120);
  const account = String(req.body.account || '').trim().slice(0, 80);
  const amount = Number(req.body.amount);
  const type = ['income', 'expense', 'transfer', 'fee'].includes(req.body.type) ? req.body.type : 'expense';
  if (!title || !account || !Number.isSafeInteger(amount)) return res.status(400).json({ error: 'Invalid transaction.' });
  const category = categorise(title, account);
  const result = db.prepare(`INSERT INTO transactions(user_id,title,account_name,amount,type,occurred_at,category,source,raw_text,reconciliation_status) VALUES(?,?,?,?,?,?,?,?,?,?)`).run(user.id, title, account, amount, type, Date.now(), category, 'manual', String(req.body.rawText || ''), 'unmatched');
  res.status(201).json({ ok: true, id: result.lastInsertRowid });
});

const ensureColumn = (table, column, definition) => {
  const exists = db.prepare(`PRAGMA table_info(${table})`).all().some((item) => item.name === column);
  if (!exists) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
};
ensureColumn('transactions', 'category', 'TEXT NOT NULL DEFAULT \'Other\'');
ensureColumn('transactions', 'source', 'TEXT NOT NULL DEFAULT \'manual\'');
ensureColumn('transactions', 'raw_text', 'TEXT NOT NULL DEFAULT \'\'');
ensureColumn('transactions', 'reconciliation_status', 'TEXT NOT NULL DEFAULT \'unmatched\'');

const categorise = (title, account = '') => {
  const text = `${title} ${account}`.toLowerCase();
  if (/salary|payroll|income|received|deposit/.test(text)) return 'Income';
  if (/m-pesa|airtel|mixx|mobile/.test(text)) return 'Mobile Money';
  if (/fuel|petrol|bus|taxi|daladala|transport/.test(text)) return 'Transport';
  if (/rent|electric|water|bill|utility/.test(text)) return 'Bills';
  if (/shop|market|purchase|supermarket|food|restaurant/.test(text)) return 'Purchases';
  return 'Other';
};

const parseSmsAmount = (text) => {
  const match = text.match(/(?:TZS|Tsh|\/=)\s*([0-9][0-9,.]*)|([0-9][0-9,.]*)\s*(?:TZS|Tsh)/i);
  if (!match) return null;
  return Number((match[1] || match[2]).replace(/,/g, ''));
};

app.post('/api/transactions/import', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const source = String(req.body.source || 'import');
  const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 500) : [];
  if (!rows.length) return res.status(400).json({ error: 'No transactions supplied.' });

  const insert = db.prepare(`INSERT INTO transactions(user_id,title,account_name,amount,type,occurred_at,category,source,raw_text,reconciliation_status) VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const importRows = db.transaction((items) => {
    let inserted = 0;
    for (const row of items) {
      const title = String(row.title || row.description || row.text || 'Imported transaction').trim().slice(0, 120);
      const account = String(row.account || row.account_name || 'Unknown').trim().slice(0, 80);
      const amount = Number(row.amount);
      if (!title || !Number.isSafeInteger(amount)) continue;
      const type = ['income', 'expense', 'transfer', 'fee'].includes(row.type) ? row.type : (amount >= 0 ? 'income' : 'expense');
      const time = Number.isFinite(Number(row.time)) ? Number(row.time) : Date.now();
      const category = categorise(title, account);
      insert.run(user.id, title, account, amount, type, time, category, source, String(row.rawText || row.text || '').slice(0, 500), 'unmatched');
      inserted++;
    }
    return inserted;
  });
  res.status(201).json({ ok: true, imported: importRows(rows) });
});

app.post('/api/transactions/sms', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const text = String(req.body.text || '').trim();
  const amount = parseSmsAmount(text);
  if (!amount) return res.status(400).json({ error: 'Could not extract a TZS amount from this SMS.' });
  const outgoing = /sent|paid|debit|purchase|charged/i.test(text);
  const accountMatch = text.match(/(?:from|to)\s+([A-Za-z0-9 -]{2,40})/i);
  const account = accountMatch?.[1]?.trim() || 'Mobile Money';
  const title = text.slice(0, 120);
  const type = outgoing ? 'expense' : 'income';
  const category = categorise(title, account);
  const signedAmount = type === 'expense' ? -Math.abs(amount) : Math.abs(amount);
  const result = db.prepare(`INSERT INTO transactions(user_id,title,account_name,amount,type,occurred_at,category,source,raw_text,reconciliation_status) VALUES(?,?,?,?,?,?,?,?,?,?)`).run(user.id, title, account, signedAmount, type, Date.now(), category, 'sms', text, 'unmatched');
  res.status(201).json({ ok: true, id: result.lastInsertRowid, transaction: { title, account, amount: signedAmount, type, category } });
});

app.get('/api/reconciliation', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const rows = db.prepare('SELECT * FROM transactions WHERE user_id=? ORDER BY occurred_at DESC').all(user.id);
  const unmatched = rows.filter((row) => row.reconciliation_status === 'unmatched');
  const matched = rows.filter((row) => row.reconciliation_status === 'matched');
  const internalTransfers = [];
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const one = rows[i];
      const two = rows[j];
      if (one.amount + two.amount === 0 && Math.abs(one.occurred_at - two.occurred_at) <= 24 * 60 * 60 * 1000) {
        internalTransfers.push({ fromId: one.id, toId: two.id, amount: Math.abs(one.amount) });
      }
    }
  }
  const duplicates = [];
  const seen = new Map();
  for (const row of rows) {
    const key = `${row.amount}|${row.occurred_at}|${row.title.toLowerCase()}`;
    if (seen.has(key)) duplicates.push({ firstId: seen.get(key), duplicateId: row.id });
    else seen.set(key, row.id);
  }
  res.json({ matched: matched.length, unmatched: unmatched.length, duplicates: duplicates.length, internalTransfers: internalTransfers.length, items: unmatched.slice(0, 50), duplicatePairs: duplicates, transferPairs: internalTransfers });
});

app.post('/api/reconciliation/:id', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const status = req.body.status === 'matched' ? 'matched' : 'unmatched';
  const result = db.prepare('UPDATE transactions SET reconciliation_status=? WHERE id=? AND user_id=?').run(status, Number(req.params.id), user.id);
  if (!result.changes) return res.status(404).json({ error: 'Transaction not found.' });
  res.json({ ok: true, status });
});

app.get('/api/reports', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const rows = db.prepare('SELECT amount,type,category,occurred_at FROM transactions WHERE user_id=?').all(user.id);
  const income = rows.filter((row) => row.type === 'income').reduce((sum, row) => sum + row.amount, 0);
  const expense = rows.filter((row) => ['expense', 'fee'].includes(row.type)).reduce((sum, row) => sum + Math.abs(row.amount), 0);
  const categories = {};
  rows.filter((row) => ['expense', 'fee'].includes(row.type)).forEach((row) => { categories[row.category] = (categories[row.category] || 0) + Math.abs(row.amount); });
  res.json({ income, expense, net: income - expense, transactionCount: rows.length, categories });
});

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'Smart Finance', timestamp: Date.now() }));

const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
  app.use((req, res) => res.status(404).json({ error: 'Endpoint not found.' }));
}

app.listen(PORT, '0.0.0.0', () => console.log(`Smart Finance secure app listening on port ${PORT}`));

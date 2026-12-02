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
  res.json(db.prepare('SELECT id,title,account_name AS account,amount,type,occurred_at AS time FROM transactions WHERE user_id=? ORDER BY occurred_at DESC').all(user.id));
});

app.post('/api/transactions', async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  const title = String(req.body.title || '').trim().slice(0, 120);
  const account = String(req.body.account || '').trim().slice(0, 80);
  const amount = Number(req.body.amount);
  const type = ['income', 'expense', 'transfer', 'fee'].includes(req.body.type) ? req.body.type : 'expense';
  if (!title || !account || !Number.isSafeInteger(amount)) return res.status(400).json({ error: 'Invalid transaction.' });
  const result = db.prepare('INSERT INTO transactions(user_id,title,account_name,amount,type,occurred_at) VALUES(?,?,?,?,?,?)').run(user.id, title, account, amount, type, Date.now());
  res.status(201).json({ ok: true, id: result.lastInsertRowid });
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

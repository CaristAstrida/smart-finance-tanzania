import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Bell, ChevronRight,
  CircleDollarSign, Database, Fingerprint, Home, ListFilter,
  MessageSquareText, Plus, Search, Settings, ShieldCheck, SlidersHorizontal,
  Upload, WalletCards, BarChart3, ReceiptText, Check, X, ScanText
} from 'lucide-react';
import './styles.css';

const money = (n) => `TZS ${n.toLocaleString('en-TZ')}`;

const initialTransactions = [];

const accounts = [
  { name: 'NMB Bank', type: 'Bank account', balance: 0, accent: 'nmb' },
  { name: 'CRDB Bank', type: 'Bank account', balance: 0, accent: 'crdb' },
  { name: 'M-Pesa', type: 'Mobile money', balance: 0, accent: 'mpesa' },
  { name: 'Airtel Money', type: 'Mobile money', balance: 0, accent: 'airtel' },
  { name: 'Mixx by Yas', type: 'Mobile money', balance: 0, accent: 'yas' },
];

function BrandMark({ small = false }) {
  return <div className={`brand-mark ${small ? 'small' : ''}`}><WalletCards size={small ? 18 : 26} /><span className="brand-dot" /></div>;
}

function PasswordStrength({ password }) {
  const strong = password.length >= 8 && /[A-Z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);
  return <div className="password-rules"><span className={/[A-Z]/.test(password) ? 'met' : ''}>A capital letter</span><span className={/[0-9]/.test(password) ? 'met' : ''}>A number</span><span className={/[^A-Za-z0-9]/.test(password) ? 'met' : ''}>A symbol</span><span className={strong ? 'met' : ''}>{strong ? 'Strong password' : 'Minimum 8 characters'}</span></div>;
}

function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const response = await fetch(mode === 'login' ? '/api/auth/login' : '/api/auth/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, phone, password }),
      });
      const data = await response.json();
      if (!response.ok) setError(data.passwordRule ? 'WEAK PASSWORD' : data.error || 'Unable to continue.');
      else if (mode === 'register') { setMode('login'); setPassword(''); setError('Account created. Please sign in.'); }
      else onAuthenticated(data.user);
    } catch { setError('Secure server is unavailable.'); }
    finally { setBusy(false); }
  };

  return <div className="auth-page">
    <div className="auth-brand"><div className="logo-ring"><BrandMark /></div><h1>Smart Finance</h1><p>Secure financial tracking for Tanzania</p></div>
    <form className="auth-card" onSubmit={submit}>
      <div className="auth-tabs"><button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>Sign In</button><button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>Create Account</button></div>
      {mode === 'register' && <><label>Full name<input value={fullName} onChange={e => setFullName(e.target.value)} required placeholder="Your full name" /></label><label>Phone number<input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+255 ..." /></label></>}
      <label>Email address<input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="name@example.com" /></label>
      <label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required placeholder="Enter a strong password" /></label>
      {mode === 'register' && <PasswordStrength password={password} />}
      {error && <div className={error === 'WEAK PASSWORD' ? 'auth-error weak' : 'auth-error'}>{error}</div>}
      <button className="primary-btn auth-submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign In Securely' : 'Create Secure Account'}</button>
      <div className="auth-security"><ShieldCheck size={16} /><span>Password protected • Database encrypted</span></div>
    </form>
  </div>;
}

function App() {
  const [page, setPage] = useState('home');
  const [authenticated, setAuthenticated] = useState(false);
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [transactions, setTransactions] = useState(initialTransactions);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState('');

  const notify = (text) => { setToast(text); setTimeout(() => setToast(''), 2600); };

  useEffect(() => {
    fetch('/api/auth/me').then(response => response.json()).then(data => {
      if (data.authenticated) { setUser(data.user); setAuthenticated(true); }
    }).catch(() => {}).finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    fetch('/api/transactions').then(response => response.ok ? response.json() : []).then(rows => {
      setTransactions(rows.map(row => ({ ...row, date: new Date(row.time).toLocaleDateString(), time: new Date(row.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })));
    }).catch(() => {});
  }, [authenticated]);

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthenticated(false); setUser(null); setPage('home');
  };

  if (!authChecked) return <div className="auth-loading"><BrandMark /><span>Loading Smart Finance…</span></div>;
  if (!authenticated) return <AuthScreen onAuthenticated={(details) => { setUser(details); setAuthenticated(true); }} />;
  if (onboarding) return <Onboarding onDone={() => setOnboarding(false)} />;

  return <div className="phone-shell">
    {toast && <div className="toast"><Check size={17} />{toast}</div>}
    <main className="app-main">
      {page === 'home' && <HomePage openAdd={() => setModal('add')} openPage={setPage} />}
      {page === 'transactions' && <TransactionsPage transactions={transactions} openAdd={() => setModal('add')} />}
      {page === 'reconciliation' && <ReconciliationPage notify={notify} />}
      {page === 'reports' && <ReportsPage />}
      {page === 'accounts' && <AccountsPage notify={notify} />}
      {page === 'settings' && <SettingsPage user={user} logout={logout} notify={notify} />}
    </main>
    <BottomNav page={page} setPage={setPage} />
    {modal && <AddModal close={() => setModal(null)} add={(tx) => { setTransactions(t => [tx, ...t]); setModal(null); notify('Transaction added successfully'); }} />}
  </div>;
}

function Header({ title, back, right }) {
  return <header className="app-header">
    {back ? <button className="icon-button" onClick={back}><ArrowLeftRight size={20} /></button> : <BrandMark small />}
    <h1>{title}</h1>
    {right || <button className="icon-button"><Search size={20} /></button>}
  </header>;
}

function Onboarding({ onDone }) {
  const [step, setStep] = useState(0);
  const slides = [
    { title: 'Track and reconcile every TZS', text: 'All your bank and mobile money transactions in one clear, private place.', icon: 'phone' },
    { title: 'Know where your money goes', text: 'See your income, spending and charges using simple local summaries.', icon: 'chart' },
    { title: 'Review uncertain matches', text: 'Confirm transfers between your own accounts while you stay in control.', icon: 'shield' },
  ];
  const slide = slides[step];
  return <div className="onboarding">
    <div className="splash-logo">
      <div className="logo-ring"><BrandMark /></div>
      <h2>Smart Finance</h2>
      <p>Track • Reconcile • Understand</p>
    </div>
    <div className="onboarding-card">
      <div className={`hero-illustration ${slide.icon}`}>
        {slide.icon === 'phone' && <><div className="phone-art"><BarChart3 size={54} /></div><div className="coin c1" /><div className="coin c2" /></>}
        {slide.icon === 'chart' && <div className="chart-art"><BarChart3 size={74} /><span /><span /><span /></div>}
        {slide.icon === 'shield' && <div className="shield-art"><ShieldCheck size={82} /></div>}
      </div>
      <h2>{slide.title}</h2>
      <p>{slide.text}</p>
      <div className="dots">{slides.map((_, i) => <span key={i} className={i === step ? 'active' : ''} />)}</div>
      <button className="primary-btn" onClick={() => step < 2 ? setStep(step + 1) : onDone()}>{step < 2 ? 'Continue' : 'Get Started'}</button>
    </div>
  </div>;
}

function HomePage({ openAdd, openPage }) {
  return <>
    <Header title="Smart Finance" right={<button className="icon-button"><Bell size={20} /></button>} />
    <div className="content home-content">
      <div className="greeting"><div><p>Hello!</p><span>Here is your financial overview.</span></div><button>This Month⌄</button></div>
      <section className="balance-card">
        <div><span>Total balance</span><strong>TZS 0</strong></div>
        <div><span>Net flow</span><strong>TZS 0</strong></div>
        <div className="balance-net"><span>Total spent</span><strong>TZS 0</strong></div>
      </section>
      <section className="quick-actions">
        <button onClick={openAdd}><span className="qa-icon"><ReceiptText /></span><strong>Transactions</strong></button>
        <button onClick={() => openPage('reconciliation')}><span className="qa-icon"><ArrowLeftRight /></span><strong>Reconciliation</strong></button>
        <button onClick={() => openPage('reports')}><span className="qa-icon"><BarChart3 /></span><strong>Reports</strong></button>
      </section>
      <section className="recent">
        <div className="section-title"><h2>Recent Transactions</h2><button onClick={() => openPage('transactions')}>View all</button></div>
        {initialTransactions.slice(0, 5).map((tx, i) => <TransactionRow tx={tx} key={i} />)}
      </section>
    </div>
  </>;
}

function TransactionRow({ tx }) {
  const Icon = tx.type === 'income' ? ArrowDownLeft : tx.type === 'transfer' ? ArrowLeftRight : ArrowUpRight;
  return <div className="transaction-row">
    <span className={`tx-icon ${tx.type}`}><Icon size={18} /></span>
    <div className="tx-copy"><strong>{tx.title}</strong><span>{tx.date}, {tx.time}</span></div>
    <strong className={tx.amount > 0 ? 'positive' : 'negative'}>{tx.amount > 0 ? '+' : '−'} TZS {Math.abs(tx.amount).toLocaleString('en-TZ')}</strong>
  </div>;
}

function TransactionsPage({ transactions, openAdd }) {
  const [filter, setFilter] = useState('All');
  const filtered = useMemo(() => filter === 'All' ? transactions : transactions.filter(t => t.type === filter.toLowerCase()), [filter, transactions]);
  return <>
    <Header title="Transactions" right={<button className="icon-button"><SlidersHorizontal size={20} /></button>} />
    <div className="content">
      <div className="filter-row"><Search size={17} /><input placeholder="Search transactions" /><button><ListFilter size={18} /></button></div>
      <div className="tabs">{['All','Income','Expense','Transfer'].map(t => <button key={t} onClick={() => setFilter(t)} className={filter === t ? 'active' : ''}>{t}</button>)}</div>
      <div className="date-group"><span>Today</span></div>
      {filtered.map(tx => <TransactionRow tx={tx} key={tx.id} />)}
      <button className="fab" onClick={openAdd}><Plus /></button>
    </div>
  </>;
}

function ReconciliationPage({ notify }) {
  const [result, setResult] = useState(null);
  const match = () => { setResult('matched'); notify('Transfer confirmed as matched'); };
  return <>
    <Header title="Reconciliation" right={<button className="icon-button"><SlidersHorizontal size={20} /></button>} />
    <div className="content reconciliation">
      <div className="reconcile-summary">
        <div><Check size={17} /><strong>0</strong><span>Matched</span></div>
        <div><ArrowLeftRight size={17} /><strong>0</strong><span>Unmatched</span></div>
        <div><CircleDollarSign size={17} /><strong>0</strong><span>Duplicates</span></div>
      </div>
      <h2>Transactions to review</h2>
      <p className="helper">No transactions are awaiting reconciliation.</p>
      <div className="empty-state"><ShieldCheck size={34} /><strong>No reconciliation items</strong><span>Added transactions will appear here for review.</span></div>
    </div>
  </>;
}

function ReportsPage() {
  const [tab, setTab] = useState('Spending');
  return <>
    <Header title="Reports" />
    <div className="content">
      <div className="tabs report-tabs">{['Spending','Income','Summary'].map(t => <button key={t} onClick={() => setTab(t)} className={tab === t ? 'active' : ''}>{t}</button>)}</div>
      <h2>{tab} Overview</h2>
      <div className="donut-wrap"><div className="donut empty-donut"><div><strong>TZS</strong><b>0</b></div></div></div>
      <div className="legend">
        {[['Bills','0%','#7865dc'],['Purchases','0%','#5dcae7'],['Transport','0%','#4a9e73'],['Other','0%','#e9a06f']].map(([name,pct,color]) => <div key={name}><i style={{background:color}} /><span>{name}</span><strong>{pct}</strong></div>)}
      </div>
    </div>
  </>;
}

function AccountsPage() {
  return <>
    <Header title="Accounts" />
    <div className="content">
      {accounts.map(a => <div className="account-card" key={a.name}><span className={`provider-logo ${a.accent}`}>{a.accent === 'nmb' ? 'NMB' : a.accent === 'crdb' ? 'CRDB' : a.name[0]}</span><div><strong>{a.name}</strong><span>{a.type}</span></div><div className="account-balance"><strong>{money(a.balance)}</strong><i /></div></div>)}
      <button className="primary-btn wide"><Plus size={18} /> Add Account</button>
    </div>
  </>;
}

function SettingsPage({ user, logout, notify }) {
  const rows = [[Bell,'SMS Processing','Manage SMS access and scan settings'],[Fingerprint,'Security','Fingerprint and app lock'],[Database,'Data & Storage','Encrypted database and backup options'],[ShieldCheck,'Privacy','About permissions and project information']];
  return <>
    <Header title="Settings" />
    <div className="content settings">
      <div className="profile-card"><span>{user?.fullName?.[0] || 'U'}</span><div><strong>{user?.fullName || 'User'}</strong><small>{user?.email}</small></div></div>
      {rows.map(([Icon,title,sub]) => <button className="settings-row" key={title} onClick={() => notify(`${title}: settings opened`)}><span className="settings-icon"><Icon size={20} /></span><div><strong>{title}</strong><span>{sub}</span></div><ChevronRight size={18} /></button>)}
      <div className="privacy-card"><ShieldCheck /><div><strong>Offline & private</strong><span>All records stay on this device.</span></div></div>
      <button className="logout-btn" onClick={logout}>Sign Out</button>
    </div>
  </>;
}

function BottomNav({ page, setPage }) {
  const items = [[Home,'home','Home'],[ReceiptText,'transactions','Transactions'],[BarChart3,'reports','Reports'],[Settings,'settings','Settings']];
  return <nav className="bottom-nav">{items.map(([Icon,key,label]) => <button key={key} className={page === key ? 'active' : ''} onClick={() => setPage(key)}><Icon size={21} /><span>{label}</span></button>)}</nav>;
}

function AddModal({ close, add }) {
  const [tab, setTab] = useState('manual');
  const [amount, setAmount] = useState('');
  const submit = async () => {
    if (!amount) return;
    const payload = { title: 'Manual – Transaction', account: 'NMB Bank', amount: Number(amount), type: Number(amount) > 0 ? 'income' : 'expense' };
    const response = await fetch('/api/transactions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (response.ok) add({ id: Date.now(), ...payload, time: 'Now', date: 'Today', icon: 'n' });
  };
  return <div className="modal-backdrop" onClick={close}><div className="add-modal" onClick={e => e.stopPropagation()}>
    <div className="modal-head"><button onClick={close}><X /></button><h2>Add Transactions</h2><span /></div>
    <div className="add-options">
      <button className={tab === 'sms' ? 'selected' : ''} onClick={() => setTab('sms')}><span><MessageSquareText /></span><div><strong>Auto Process SMS</strong><small>Scan permitted transaction messages</small></div><i /></button>
      <button className={tab === 'import' ? 'selected' : ''} onClick={() => setTab('import')}><span><Upload /></span><div><strong>Import from File</strong><small>CSV or text statement</small></div></button>
      <button className={tab === 'manual' ? 'selected' : ''} onClick={() => setTab('manual')}><span><ScanText /></span><div><strong>Manual Entry</strong><small>Add a transaction manually</small></div></button>
    </div>
    {tab === 'manual' && <div className="manual-form"><label>Amount (TZS)</label><input type="number" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" /><button className="primary-btn" onClick={submit}>Save Transaction</button></div>}
  </div></div>;
}

createRoot(document.getElementById('root')).render(<App />);

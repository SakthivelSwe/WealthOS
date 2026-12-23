import { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { DataProvider } from './hooks/useData';
import { LoginPage } from './components/auth/LoginPage';
import { AppShell } from './components/shared/AppShell';
import { Canvas3DBackground } from './components/shared/Canvas3DBackground';
import { NewTransactionModal } from './components/shared/NewTransactionModal';
import { Search } from 'lucide-react';

// Lazy-load main route screens for smaller initial JS bundle and crisp transitions
const Dashboard = lazy(() => import('./components/dashboard/Dashboard').then(m => ({ default: m.Dashboard })));
const AccountsPage = lazy(() => import('./components/accounts/AccountsPage').then(m => ({ default: m.AccountsPage })));
const LedgerPage = lazy(() => import('./components/ledger/LedgerPage').then(m => ({ default: m.LedgerPage })));
const InsightsPage = lazy(() => import('./components/insights/InsightsPage').then(m => ({ default: m.InsightsPage })));
const PlansPage = lazy(() => import('./components/plans/PlansPage').then(m => ({ default: m.PlansPage })));
const LifeEventsPage = lazy(() => import('./components/life-events/LifeEventsPage').then(m => ({ default: m.LifeEventsPage })));
const CashFlowPage = lazy(() => import('./components/v21/CashFlowPage').then(m => ({ default: m.CashFlowPage })));
const ReconciliationPage = lazy(() => import('./components/v21/ReconciliationPage').then(m => ({ default: m.ReconciliationPage })));
const SubscriptionsPage = lazy(() => import('./components/v21/SubscriptionsPage').then(m => ({ default: m.SubscriptionsPage })));
const NetWorthPage = lazy(() => import('./components/v21/NetWorthPage').then(m => ({ default: m.NetWorthPage })));
const NotificationsPage = lazy(() => import('./components/notifications/NotificationsPage').then(m => ({ default: m.NotificationsPage })));
const SettingsPage = lazy(() => import('./components/settings/SettingsPage').then(m => ({ default: m.SettingsPage })));

// ===== ROUTE SKELETON =====
function RouteSkeleton() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="bento-grid">
        <div className="col-span-5">
          <div className="skeleton-shimmer" style={{ height: 244 }} />
        </div>
        <div className="col-span-7">
          <div className="metric-grid-2">
            <div className="skeleton-shimmer" style={{ height: 114 }} />
            <div className="skeleton-shimmer" style={{ height: 114 }} />
            <div className="skeleton-shimmer" style={{ height: 114 }} />
            <div className="skeleton-shimmer" style={{ height: 114 }} />
          </div>
        </div>
      </div>
      <div className="skeleton-shimmer" style={{ height: 260 }} />
    </div>
  );
}

// ===== COMMAND PALETTE =====
function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const commands = [
    { label: 'Dashboard Overview', path: '/', shortcut: 'G D' },
    { label: 'Transactions & Ledger', path: '/ledger', shortcut: 'G L' },
    { label: 'Accounts & Wallets', path: '/accounts', shortcut: 'G A' },
    { label: 'Plans, Budgets & Goals', path: '/plans', shortcut: 'G P' },
    { label: 'Life Events & Marriage Planner', path: '/life-events', shortcut: 'G E' },
    { label: 'Cash-Flow Forecasting', path: '/cash-flow', shortcut: 'G F' },
    { label: 'Bank Reconciliation Centre', path: '/reconciliation', shortcut: 'G R' },
    { label: 'Bills & Subscriptions', path: '/subscriptions', shortcut: 'G B' },
    { label: 'Net Worth & Assets', path: '/net-worth', shortcut: 'G W' },
    { label: 'Insights & AI Coach', path: '/insights', shortcut: 'G I' },
    { label: 'Notifications', path: '/notifications', shortcut: 'G N' },
    { label: 'Settings & Encrypted Backup', path: '/settings', shortcut: 'G S' },
  ].filter(c => !query || c.label.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="command-palette-overlay" onClick={onClose}>
      <div className="command-palette" role="dialog" aria-modal="true" aria-label="Quick navigation" onClick={e => e.stopPropagation()}>
        <div style={{ position: 'relative' }}>
          <Search size={18} style={{ position: 'absolute', left: 18, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
          <input
            className="command-input"
            placeholder="Jump to screen..."
            value={query}
            onChange={e => { setQuery(e.target.value); setSelected(0); }}
            autoFocus
            onKeyDown={e => {
              if (e.key === 'ArrowDown') setSelected(s => Math.min(s + 1, commands.length - 1));
              if (e.key === 'ArrowUp') setSelected(s => Math.max(s - 1, 0));
              if (e.key === 'Enter' && commands[selected]) {
                navigate(commands[selected].path);
                onClose();
              }
              if (e.key === 'Escape') onClose();
            }}
          />
        </div>
        <div className="command-results">
          {commands.map((cmd, i) => (
            <button
              key={cmd.path + cmd.label}
              type="button"
              className={`command-item ${i === selected ? 'selected' : ''}`}
              style={{ width: '100%', textAlign: 'left', border: 'none', background: i === selected ? undefined : 'transparent' }}
              onClick={() => { navigate(cmd.path); onClose(); }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Search size={14} style={{ color: 'var(--accent-primary)' }} />
                <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>{cmd.label}</span>
              </div>
              {cmd.shortcut && <span className="hud-kbd">{cmd.shortcut}</span>}
            </button>
          ))}
          {commands.length === 0 && (
            <div style={{ padding: '16px 20px', color: 'var(--text-tertiary)', fontSize: '0.88rem' }}>
              No matching destinations found
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ===== LOADING SCREEN =====
function LoadingScreen() {
  return (
    <div className="loading-screen">
      <div
        style={{
          width: 60,
          height: 60,
          background: 'linear-gradient(135deg, var(--accent-primary) 0%, var(--accent-secondary) 100%)',
          borderRadius: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '1.7rem',
          fontWeight: 800,
          fontFamily: 'var(--font-outfit)',
          color: '#FFFFFF',
          marginBottom: 18,
          boxShadow: '0 10px 28px var(--accent-primary-dim)',
        }}
      >
        W
      </div>
      <div className="spinner" />
      <p style={{ color: 'var(--text-secondary)', fontSize: '0.86rem', marginTop: 14, fontFamily: 'var(--font-outfit)', fontWeight: 600 }}>
        Loading your WealthOS workspace...
      </p>
    </div>
  );
}

// ===== PROTECTED LAYOUT =====
function ProtectedLayout() {
  const { user, loading, isPasswordRecovery } = useAuth();
  const [showCommand, setShowCommand] = useState(false);
  const [showNewTxn, setShowNewTxn] = useState(false);

  useEffect(() => {
    const savedTheme = localStorage.getItem('wealthos_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowCommand(v => !v);
      }
      if (e.key === 'Escape') {
        setShowCommand(false);
        setShowNewTxn(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (loading) return <LoadingScreen />;
  if (!user || isPasswordRecovery) return <Navigate to="/login" replace />;

  return (
    <DataProvider>
      <Canvas3DBackground />
      <AppShell
        onOpenCommand={() => setShowCommand(true)}
        onOpenNewTxn={() => setShowNewTxn(true)}
      >
        <Suspense fallback={<RouteSkeleton />}>
          <Routes>
            <Route path="/" element={<Dashboard onOpenNewTxn={() => setShowNewTxn(true)} />} />
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/vaults" element={<AccountsPage />} />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/insights" element={<InsightsPage />} />
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/horizons" element={<PlansPage />} />
            <Route path="/life-events" element={<LifeEventsPage />} />
            <Route path="/cash-flow" element={<CashFlowPage />} />
            <Route path="/reconciliation" element={<ReconciliationPage />} />
            <Route path="/subscriptions" element={<SubscriptionsPage />} />
            <Route path="/net-worth" element={<NetWorthPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/config" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </AppShell>

      {showCommand && <CommandPalette onClose={() => setShowCommand(false)} />}
      {showNewTxn && <NewTransactionModal onClose={() => setShowNewTxn(false)} />}
    </DataProvider>
  );
}

// ===== PUBLIC LAYOUT =====
function PublicLayout() {
  const { user, loading, isPasswordRecovery } = useAuth();
  useEffect(() => {
    const savedTheme = localStorage.getItem('wealthos_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
  }, []);
  if (loading) return <LoadingScreen />;
  if (user && !isPasswordRecovery) return <Navigate to="/" replace />;
  return (
    <>
      <Canvas3DBackground />
      <LoginPage />
    </>
  );
}

// ===== ROOT APP =====
function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<PublicLayout />} />
          <Route path="/*" element={<ProtectedLayout />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;

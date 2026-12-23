import { useState, useRef, useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useData } from '../../hooks/useData';
import type { ThemeMode } from '../../types';
import {
  LayoutDashboard,
  Wallet,
  ScrollText,
  BarChart2,
  Target,
  Heart,
  Bell,
  Settings,
  Search,
  Plus,
  Eye,
  EyeOff,
  LogOut,
  Sun,
  Moon,
  Monitor,
  Menu,
  X,
  AlertTriangle,
  TrendingUp,
  GitCompare,
  CalendarClock,
  Landmark,
} from 'lucide-react';

interface AppShellProps {
  children: ReactNode;
  onOpenCommand: () => void;
  onOpenNewTxn: () => void;
}

interface PageMeta {
  title: string;
  subtitle: string;
}

const ROUTE_META: Record<string, PageMeta> = {
  '/': { title: 'Dashboard', subtitle: 'Overview of your balances, cash flow, and monthly budget' },
  '/accounts': { title: 'Accounts & Wallets', subtitle: 'Manage bank accounts, cards, roles, and net worth' },
  '/vaults': { title: 'Accounts & Wallets', subtitle: 'Manage bank accounts, cards, roles, and net worth' },
  '/ledger': { title: 'Transactions', subtitle: 'Double-entry ledger, filters, forensics, and bank imports' },
  '/insights': { title: 'Insights & Analytics', subtitle: 'Spending patterns, trends, and AI financial coaching' },
  '/plans': { title: 'Plans & Budgets', subtitle: 'Monthly salary plans, category limits, goals, and debt payoff' },
  '/horizons': { title: 'Plans & Budgets', subtitle: 'Monthly salary plans, category limits, goals, and debt payoff' },
  '/life-events': { title: 'Life Events & Marriage', subtitle: 'Marriage planner, vendor commitments, savings gap, and loan simulator' },
  '/cash-flow': { title: 'Cash-Flow Forecast', subtitle: '30d to 12m deterministic runway, obligations, and low-balance alerts' },
  '/reconciliation': { title: 'Bank Reconciliation', subtitle: 'Guided statement matching, duplicate prevention, and closing variance' },
  '/subscriptions': { title: 'Bills & Subscriptions', subtitle: 'Recurring due calendar, normalized costs, renewals, and price revisions' },
  '/net-worth': { title: 'Net Worth & Assets', subtitle: 'Currency-segregated assets, liabilities, and dated manual valuations' },
  '/notifications': { title: 'Notifications', subtitle: 'Budget alerts, reminders, and vault activity' },
  '/settings': { title: 'Settings', subtitle: 'Profile, appearance, privacy, sync, and encrypted backups' },
  '/config': { title: 'Settings', subtitle: 'Profile, appearance, privacy, sync, and encrypted backups' },
};

export function AppShell({ children, onOpenCommand, onOpenNewTxn }: AppShellProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, isDemo, signOut } = useAuth();
  const { settings, notifications, cloudConnected, syncError, syncState, clearSyncError, updateSettings } = useData();
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const isMasked = settings?.mask_amounts || false;
  const unreadCount = notifications.filter(n => !n.read).length;

  const currentTheme = (
    settings?.theme_mode?.toLowerCase() ||
    (typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null) ||
    localStorage.getItem('wealthos_theme') ||
    'dark'
  ) as 'dark' | 'light' | 'midnight';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', currentTheme);
  }, [currentTheme]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setProfileOpen(false);
        setMobileMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const primaryNav = [
    { path: '/', label: 'Dashboard', icon: LayoutDashboard, aliases: ['/'] },
    { path: '/ledger', label: 'Transactions', icon: ScrollText, aliases: ['/ledger'] },
    { path: '/accounts', label: 'Accounts', icon: Wallet, aliases: ['/accounts', '/vaults'] },
    { path: '/plans', label: 'Plans & Budgets', icon: Target, aliases: ['/plans', '/horizons'] },
    { path: '/life-events', label: 'Life Events', icon: Heart, aliases: ['/life-events'] },
    { path: '/cash-flow', label: 'Cash-Flow', icon: TrendingUp, aliases: ['/cash-flow'] },
    { path: '/reconciliation', label: 'Reconcile', icon: GitCompare, aliases: ['/reconciliation'] },
    { path: '/subscriptions', label: 'Bills & Subs', icon: CalendarClock, aliases: ['/subscriptions'] },
    { path: '/net-worth', label: 'Net Worth', icon: Landmark, aliases: ['/net-worth'] },
    { path: '/insights', label: 'Insights', icon: BarChart2, aliases: ['/insights'] },
  ];

  const utilityNav = [
    { path: '/notifications', label: 'Notifications', icon: Bell, aliases: ['/notifications'], badge: unreadCount },
    { path: '/settings', label: 'Settings', icon: Settings, aliases: ['/settings', '/config'] },
  ];

  const isPathActive = (aliases: string[]) => aliases.includes(location.pathname);

  const handleCycleTheme = () => {
    const order: ThemeMode[] = ['DARK', 'LIGHT', 'MIDNIGHT'];
    const currentUpper = currentTheme.toUpperCase() as ThemeMode;
    const nextMode = order[(order.indexOf(currentUpper) + 1) % order.length];
    const nextAttr = nextMode.toLowerCase();
    localStorage.setItem('wealthos_theme', nextAttr);
    document.documentElement.setAttribute('data-theme', nextAttr);
    updateSettings({ theme_mode: nextMode });
  };

  const handleToggleMask = () => {
    updateSettings({ mask_amounts: !isMasked });
  };

  const meta = ROUTE_META[location.pathname] || ROUTE_META['/'];
  const userName = settings?.user_name || (isDemo ? 'Demo User' : 'WealthOS User');

  const ThemeIcon = currentTheme === 'light' ? Sun : currentTheme === 'midnight' ? Monitor : Moon;
  const themeLabel = currentTheme === 'light' ? 'Light' : currentTheme === 'midnight' ? 'OLED' : 'Dark';

  return (
    <div className="app-shell">
      {/* Desktop Left Sidebar */}
      <aside className="app-sidebar" aria-label="Primary navigation">
        <div>
          <button type="button" className="sidebar-brand" onClick={() => navigate('/')}>
            <div className="brand-mark">W</div>
            <div>
              <div className="brand-name">WealthOS</div>
              <div className="brand-sub">Personal Finance OS</div>
            </div>
          </button>

          <div className="sidebar-quick-cta">
            <button
              type="button"
              className="btn btn-primary"
              onClick={onOpenNewTxn}
              style={{ width: '100%', justifyContent: 'center', borderRadius: 'var(--radius-md)' }}
            >
              <Plus size={16} /> New Transaction
            </button>
          </div>

          <div className="sidebar-section-title">Workspace</div>
          <nav className="sidebar-nav-list">
            {primaryNav.map(item => {
              const Icon = item.icon;
              const active = isPathActive(item.aliases);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`sidebar-nav-item ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="sidebar-section-title" style={{ marginTop: 10 }}>System</div>
          <nav className="sidebar-nav-list">
            {utilityNav.map(item => {
              const Icon = item.icon;
              const active = isPathActive(item.aliases);
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navigate(item.path)}
                  className={`sidebar-nav-item ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon size={18} />
                  <span>{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="sidebar-badge">{item.badge > 99 ? '99+' : item.badge}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="sidebar-footer">
          <div className="sidebar-sync-pill">
            <span className={`sync-dot ${syncState.status === 'SYNCED' && cloudConnected ? 'online' : isDemo ? 'demo' : 'offline'}`} />
            <span>
              {isDemo
                ? 'Demo Mode (Local)'
                : syncState.status === 'OFFLINE'
                  ? `Offline${syncState.pendingCount ? ` · ${syncState.pendingCount} queued` : ''}`
                  : syncState.status === 'PENDING'
                    ? `Pending Sync (${syncState.pendingCount})`
                    : syncState.status === 'FAILED'
                      ? 'Sync Attention Needed'
                      : cloudConnected
                        ? 'Cloud Synced'
                        : 'Local Vault Mode'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '4px 6px' }}>
            <div className="user-avatar-btn" style={{ width: 34, height: 34, fontSize: '0.85rem', cursor: 'default' }}>
              {userName.charAt(0).toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {userName}
              </div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user?.email || (isDemo ? 'Instant Preview' : 'Offline Session')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => signOut()}
              className="icon-pill-btn"
              title="Sign out"
              aria-label="Sign out"
              style={{ width: 32, height: 32, minWidth: 32, padding: 0 }}
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* Content Column */}
      <div className="app-content-column">
        {/* Clean Top Header */}
        <header className="app-topbar">
          <div className="topbar-left">
            <button type="button" className="topbar-mobile-brand" onClick={() => navigate('/')} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}>
              <div className="brand-mark" style={{ width: 32, height: 32, fontSize: '1rem' }}>W</div>
              <span className="brand-name" style={{ fontSize: '1.05rem' }}>WealthOS</span>
            </button>

            <div className="topbar-title-block">
              <div className="topbar-page-title">{meta.title}</div>
              <div className="topbar-page-sub">{meta.subtitle}</div>
            </div>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="icon-pill-btn"
              onClick={onOpenCommand}
              title="Quick Search (Ctrl+K)"
              aria-label="Open command search"
            >
              <Search size={15} />
              <kbd className="topbar-kbd">Ctrl+K</kbd>
            </button>

            <button
              type="button"
              className="icon-pill-btn"
              onClick={handleCycleTheme}
              title={`Theme: ${themeLabel} (click to switch)`}
              aria-label={`Switch theme (current ${themeLabel})`}
            >
              <ThemeIcon size={15} />
              <span className="topbar-theme-label">{themeLabel}</span>
            </button>

            <button
              type="button"
              className={`icon-pill-btn ${isMasked ? 'active' : ''}`}
              onClick={handleToggleMask}
              title={isMasked ? 'Reveal Balances' : 'Mask Balances'}
              aria-label={isMasked ? 'Reveal balances' : 'Mask balances'}
            >
              {isMasked ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>

            <button
              type="button"
              className="icon-pill-btn"
              onClick={() => navigate('/notifications')}
              title="Notifications"
              aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
            >
              <Bell size={15} />
              {unreadCount > 0 && <span className="topbar-unread-dot" />}
            </button>

            <button
              type="button"
              className="btn-add-entry topbar-add-desktop"
              onClick={onOpenNewTxn}
            >
              <Plus size={15} />
              <span>Add Entry</span>
            </button>

            <div className="profile-menu-wrapper" ref={profileRef}>
              <button
                type="button"
                className="user-avatar-btn"
                onClick={() => setProfileOpen(o => !o)}
                aria-label="Open profile menu"
                aria-expanded={profileOpen}
              >
                {userName.charAt(0).toUpperCase()}
              </button>

              {profileOpen && (
                <div className="profile-dropdown animate-pop">
                  <div className="dropdown-user-info">
                    <div className="user-name">{userName}</div>
                    <div className="user-sub">{user?.email || (isDemo ? 'Demo Mode' : 'Local Session')}</div>
                  </div>
                  <div className="dropdown-divider" />
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => { setProfileOpen(false); navigate('/notifications'); }}
                  >
                    <Bell size={15} />
                    <span>Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}</span>
                  </button>
                  <button
                    type="button"
                    className="dropdown-item"
                    onClick={() => { setProfileOpen(false); navigate('/settings'); }}
                  >
                    <Settings size={15} />
                    <span>Settings &amp; Backup</span>
                  </button>
                  <div className="dropdown-divider" />
                  <button
                    type="button"
                    className="dropdown-item danger"
                    onClick={() => { setProfileOpen(false); signOut(); }}
                  >
                    <LogOut size={15} />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="app-main-canvas">
          {syncError && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                padding: '10px 14px',
                marginBottom: 14,
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-orange-dim)',
                border: '1px solid var(--accent-orange)',
                color: 'var(--text-primary)',
                fontSize: '0.82rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertTriangle size={15} style={{ color: 'var(--accent-orange)', flexShrink: 0 }} />
                <span>Cloud sync warning: {syncError} (saved locally)</span>
              </div>
              <button type="button" className="icon-pill-btn" onClick={clearSyncError} aria-label="Dismiss sync warning">
                <X size={14} />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-nav-btn ${isPathActive(['/']) ? 'active' : ''}`}
          onClick={() => navigate('/')}
        >
          <LayoutDashboard size={20} />
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${isPathActive(['/ledger']) ? 'active' : ''}`}
          onClick={() => navigate('/ledger')}
        >
          <ScrollText size={20} />
          <span>Ledger</span>
        </button>

        <button
          type="button"
          className="mobile-nav-btn add-fab"
          onClick={onOpenNewTxn}
          aria-label="Add transaction"
        >
          <Plus size={22} />
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${isPathActive(['/plans', '/horizons']) ? 'active' : ''}`}
          onClick={() => navigate('/plans')}
        >
          <Target size={20} />
          <span>Plans</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${isPathActive(['/accounts', '/vaults', '/life-events', '/insights', '/notifications', '/settings', '/config']) ? 'active' : ''}`}
          onClick={() => setMobileMoreOpen(true)}
        >
          <Menu size={20} />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Sheet */}
      {mobileMoreOpen && (
        <div className="mobile-drawer-overlay" onClick={() => setMobileMoreOpen(false)}>
          <div className="mobile-drawer-sheet animate-pop" role="dialog" aria-modal="true" aria-label="Navigate WealthOS" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <span style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, fontSize: '1.05rem' }}>
                Navigate WealthOS
              </span>
              <button
                type="button"
                className="icon-pill-btn"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close menu"
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { path: '/life-events', label: 'Life Events & Marriage', icon: Heart },
                { path: '/cash-flow', label: 'Cash-Flow Forecast', icon: TrendingUp },
                { path: '/reconciliation', label: 'Bank Reconciliation', icon: GitCompare },
                { path: '/subscriptions', label: 'Bills & Subscriptions', icon: CalendarClock },
                { path: '/net-worth', label: 'Net Worth & Assets', icon: Landmark },
                { path: '/accounts', label: 'Accounts & Cards', icon: Wallet },
                { path: '/insights', label: 'Insights & AI', icon: BarChart2 },
                { path: '/notifications', label: unreadCount > 0 ? `Alerts (${unreadCount})` : 'Notifications', icon: Bell },
                { path: '/settings', label: 'Settings & Vault', icon: Settings },
              ].map(item => {
                const Icon = item.icon;
                const active = location.pathname === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => {
                      navigate(item.path);
                      setMobileMoreOpen(false);
                    }}
                    className={`sidebar-nav-item ${active ? 'active' : ''}`}
                    style={{
                      border: '1px solid var(--border-color)',
                      background: active ? 'var(--accent-primary-dim)' : 'var(--bg-secondary)',
                      padding: '12px 14px',
                    }}
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

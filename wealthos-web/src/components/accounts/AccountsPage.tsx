import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '../../hooks/useData';
import { useAuth } from '../../hooks/useAuth';
import {
  formatMoney,
  parseMoney,
  minorToInputString,
  ACCOUNT_TYPE_LABELS,
  POPULAR_BANKS,
  getBankColor,
  type Account,
  type AccountType,
  type AccountRole,
} from '../../types';
import { NightlyCheckInModal } from '../shared/NightlyCheckInModal';
import {
  Plus,
  Edit2,
  Archive,
  Wallet,
  TrendingUp,
  CreditCard,
  X,
  Shield,
  Building2,
  AlertTriangle,
  CheckCircle2,
  Moon,
  Zap,
  Sliders,
  Copy,
  Info,
  ArrowUpRight,
} from 'lucide-react';

const ACCOUNT_TYPES: AccountType[] = [
  'BANK', 'CASH', 'UPI_WALLET', 'SAVINGS', 'CREDIT_CARD', 'INVESTMENT', 'LOAN', 'OTHER_ASSET', 'OTHER_LIABILITY',
];

export const ACCOUNT_ROLES: { id: AccountRole; label: string; desc: string; badge: string; color: string }[] = [
  {
    id: 'INCOME_VAULT',
    label: 'Income Vault (Salary Account)',
    desc: 'Primary salary credit account. Do not link daily UPI apps here.',
    badge: 'Vault 🛡️',
    color: 'var(--accent-orange)',
  },
  {
    id: 'DAILY_UPI_SPEND',
    label: 'Daily UPI Spend Account',
    desc: 'Linked to UPI & UPI Lite apps for everyday scans and groceries.',
    badge: 'Daily UPI ⚡',
    color: 'var(--accent-blue)',
  },
  {
    id: 'EMERGENCY_RESERVE',
    label: 'Emergency Reserve Account',
    desc: 'Auto-sweep FD, RD, or liquid fund for 3–7 months safety runway.',
    badge: 'Emergency 🛟',
    color: 'var(--accent-mint)',
  },
  {
    id: 'WEALTH_PORTFOLIO',
    label: 'Wealth & Investment Account',
    desc: 'Mutual funds, index SIPs, gold, long-term wealth growth.',
    badge: 'Wealth 📈',
    color: 'var(--accent-primary)',
  },
  {
    id: 'LIABILITY_LOAN',
    label: 'Liability & Credit Cards',
    desc: 'Credit cards, personal loans, vehicle EMIs, BNPL accounts.',
    badge: 'Liability 💳',
    color: 'var(--accent-danger)',
  },
];

function AccountModal({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { addAccount, updateAccount, settings } = useData();
  const [name, setName] = useState(account?.name || '');
  const [type, setType] = useState<AccountType>(account?.type || 'BANK');
  const [role, setRole] = useState<AccountRole | ''>(account?.account_role || '');
  const [balance, setBalance] = useState(account ? minorToInputString(account.opening_balance_minor, account.currency) : '');
  const [institution, setInstitution] = useState(account?.institution || '');
  const [lastFour, setLastFour] = useState(account?.last_four || '');
  const [includeNW, setIncludeNW] = useState(account?.include_in_net_worth ?? true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const currency = settings?.currency || 'INR';

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loading, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!name.trim()) { setError('Account name is required.'); return; }
    setLoading(true);
    try {
      const now = Date.now();
      const roleToSave = (role as AccountRole) || null;

      if (account) {
        await updateAccount(account.id, {
          name: name.trim(),
          type,
          account_role: roleToSave,
          institution: institution.trim() || null,
          last_four: lastFour.trim() || null,
          include_in_net_worth: includeNW,
          updated_at: now,
        });
      } else {
        await addAccount({
          id: Math.random().toString(36).substring(2) + Date.now(),
          name: name.trim(),
          type,
          account_role: roleToSave,
          institution: institution.trim() || null,
          last_four: lastFour.trim() || null,
          opening_balance_minor: parseMoney(balance || '0', currency),
          currency,
          include_in_net_worth: includeNW,
          include_in_stats: true,
          archived: false,
          created_at: now,
          updated_at: now,
        });
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to save account.');
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !loading && onClose()}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-label={account ? 'Edit account' : 'Add account'} onClick={e => e.stopPropagation()} style={{ maxWidth: 540 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <h2 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.25rem', fontWeight: 800 }}>
            {account ? 'Edit Account' : 'Add New Account'}
          </h2>
          <button type="button" onClick={onClose} disabled={loading} className="icon-pill-btn" aria-label="Close modal" style={{ width: 34, height: 34, minWidth: 34, padding: 0 }}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {error && (
            <div role="alert" style={{ color: 'var(--accent-danger)', background: 'var(--accent-danger-dim)', padding: '9px 12px', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem', marginBottom: 14 }}>
              {error}
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Account / Wallet Name *</label>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Axis Salary, HDFC Savings, Cash" autoFocus required />
          </div>

          <div className="form-group">
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Shield size={14} style={{ color: 'var(--accent-primary)' }} /> Strategic Account Role
            </label>
            <select value={role} onChange={e => setRole(e.target.value as AccountRole | '')}>
              <option value="">General Account (No designated role)</option>
              {ACCOUNT_ROLES.map(r => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
          </div>

          {role === 'INCOME_VAULT' && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent-orange-dim)',
                border: '1px solid var(--accent-orange)',
                fontSize: '0.78rem',
                color: 'var(--text-primary)',
                lineHeight: 1.45,
                marginBottom: 14,
                display: 'flex',
                gap: 8,
                alignItems: 'flex-start',
              }}
            >
              <AlertTriangle size={16} style={{ color: 'var(--accent-orange)', flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Vault Isolation Protocol:</strong> Keep everyday UPI apps unlinked from this vault account to prevent accidental balance drain.
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Account Type</label>
              <select value={type} onChange={e => setType(e.target.value as AccountType)}>
                {ACCOUNT_TYPES.map(t => <option key={t} value={t}>{ACCOUNT_TYPE_LABELS[t]}</option>)}
              </select>
            </div>
            {!account && (
              <div className="form-group">
                <label className="form-label">Starting Balance ({currency})</label>
                <input type="number" step="any" value={balance} onChange={e => setBalance(e.target.value)} placeholder="0.00" />
              </div>
            )}
          </div>

          <div className="form-group">
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Building2 size={13} style={{ color: 'var(--accent-primary)' }} /> Quick Fill Institution (Manual Record)
            </label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
              {POPULAR_BANKS.map(bank => {
                const isSelected = institution.toLowerCase() === bank.name.toLowerCase();
                return (
                  <button
                    key={bank.id}
                    type="button"
                    onClick={() => {
                      setInstitution(bank.name);
                      if (!name || name.includes('Account')) {
                        setName(bank.sampleName);
                      }
                      setType(bank.defaultType);
                    }}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 'var(--radius-pill)',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      border: isSelected ? `1.5px solid ${bank.color}` : '1px solid var(--border-color)',
                      background: isSelected ? bank.badgeBg : 'var(--bg-secondary)',
                      color: isSelected ? bank.color : 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: bank.color }} />
                    {bank.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Institution Name</label>
              <input value={institution} onChange={e => setInstitution(e.target.value)} placeholder="e.g. Axis Bank, HDFC, SBI" />
            </div>
            <div className="form-group">
              <label className="form-label">Last 4 Digits</label>
              <input value={lastFour} onChange={e => setLastFour(e.target.value.slice(0, 4))} placeholder="4821" maxLength={4} />
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '10px 0 18px 0' }}>
            <input type="checkbox" id="nw" checked={includeNW} onChange={e => setIncludeNW(e.target.checked)} style={{ width: 18, height: 18, minHeight: 18, accentColor: 'var(--accent-primary)' }} />
            <label htmlFor="nw" style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
              Include balance in Aggregate Net Worth
            </label>
          </div>

          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading} style={{ flex: 1 }}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={loading} style={{ flex: 2 }}>
              {loading ? 'Saving...' : account ? 'Update Account' : 'Create Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AccountsPage() {
  const navigate = useNavigate();
  const { accounts, journalEntries, transactions, salaryCycles, financialProfile, dailyUpiMeter, addAccount, deleteAccount, settings } = useData();
  const [showModal, setShowModal] = useState(false);
  const [showNightlyModal, setShowNightlyModal] = useState(false);
  const [editAccount, setEditAccount] = useState<Account | undefined>();
  const [pendingArchiveAcc, setPendingArchiveAcc] = useState<Account | null>(null);
  const [copiedPlan, setCopiedPlan] = useState(false);
  const currency = settings?.currency || 'INR';
  const masked = settings?.mask_amounts || false;

  const { user, isDemo } = useAuth();
  const uid = user?.id || (isDemo ? 'demo_user' : 'guest_user');
  const upiPerTxnKey = `wealthos_upi_lite_per_txn_${uid}`;
  const upiCapKey = `wealthos_upi_lite_balance_cap_${uid}`;

  const [upiLitePerTxn, setUpiLitePerTxn] = useState<number>(() => {
    try {
      const s = localStorage.getItem(upiPerTxnKey);
      return s ? Number(s) : 500;
    } catch {
      return 500;
    }
  });

  const [upiLiteBalanceCap, setUpiLiteBalanceCap] = useState<number>(() => {
    try {
      const s = localStorage.getItem(upiCapKey);
      return s ? Number(s) : 2000;
    } catch {
      return 2000;
    }
  });

  useEffect(() => {
    try {
      const per = localStorage.getItem(upiPerTxnKey);
      const cap = localStorage.getItem(upiCapKey);
      setUpiLitePerTxn(per ? Number(per) : 500);
      setUpiLiteBalanceCap(cap ? Number(cap) : 2000);
    } catch {
      setUpiLitePerTxn(500);
      setUpiLiteBalanceCap(2000);
    }
  }, [upiPerTxnKey, upiCapKey]);

  const [editingUpiLite, setEditingUpiLite] = useState(false);

  const handleSaveUpiLite = (perTxn: number, cap: number) => {
    setUpiLitePerTxn(perTxn);
    setUpiLiteBalanceCap(cap);
    try {
      localStorage.setItem(upiPerTxnKey, String(perTxn));
      localStorage.setItem(upiCapKey, String(cap));
    } catch (e) {
      console.warn(e);
    }
    setEditingUpiLite(false);
  };

  const deletedTxnIds = useMemo(() => new Set(transactions.filter(t => t.deleted_at).map(t => t.id)), [transactions]);

  const computedAccounts = useMemo(() => accounts.map(acc => {
    const journalSum = journalEntries
      .filter(je => je.account_id === acc.id && !deletedTxnIds.has(je.txn_id))
      .reduce((sum, je) => sum + je.amount_minor, 0);
    const txnCount = transactions.filter(t => !t.deleted_at && (t.account_id === acc.id || t.to_account_id === acc.id)).length;
    return { ...acc, current_balance_minor: acc.opening_balance_minor + journalSum, txnCount };
  }), [accounts, journalEntries, transactions, deletedTxnIds]);

  const totalAssets = useMemo(() => computedAccounts
    .filter(a => a.include_in_net_worth && (a.currency || currency) === currency && (a.current_balance_minor || 0) > 0)
    .reduce((s, a) => s + (a.current_balance_minor || 0), 0), [computedAccounts, currency]);

  const totalLiabilities = useMemo(() => computedAccounts
    .filter(a => a.include_in_net_worth && (a.currency || currency) === currency && (a.current_balance_minor || 0) < 0)
    .reduce((s, a) => s + (a.current_balance_minor || 0), 0), [computedAccounts, currency]);

  const netWorth = totalAssets + totalLiabilities;

  const groupedByType = useMemo(() => {
    const map: Record<string, typeof computedAccounts> = {};
    computedAccounts.forEach(a => {
      if (!map[a.type]) map[a.type] = [];
      map[a.type].push(a);
    });
    return map;
  }, [computedAccounts]);

  const vaultAccount = computedAccounts.find(a => a.account_role === 'INCOME_VAULT') || computedAccounts.find(a => a.type === 'BANK');
  const dailyUpiAccount = computedAccounts.find(a => a.account_role === 'DAILY_UPI_SPEND') || computedAccounts.find(a => a.type === 'UPI_WALLET');
  const emergencyAccount = computedAccounts.find(a => a.account_role === 'EMERGENCY_RESERVE') || computedAccounts.find(a => a.type === 'SAVINGS');
  const wealthAccount = computedAccounts.find(a => a.account_role === 'WEALTH_PORTFOLIO') || computedAccounts.find(a => a.type === 'INVESTMENT');

  const activeCycle = salaryCycles[0] || null;
  const cycleSalaryPaise = activeCycle?.salary_paise || (financialProfile?.expected_salary_min_paise || 3220000);
  const baselinePaise = activeCycle?.baseline_paise || (financialProfile?.fixed_baseline_paise || 1771000);
  const emergencyTransferPaise = activeCycle?.jar_amounts?.LONG_TERM || Math.floor(cycleSalaryPaise * 0.1);
  const wealthTransferPaise = activeCycle?.jar_amounts?.FREEDOM_SIP || Math.floor(cycleSalaryPaise * 0.1);
  const weeklyUpiReloadPaise = (dailyUpiMeter.totalPaise > 0 ? dailyUpiMeter.totalPaise : 115000) * 7;

  const copyTransferSteps = () => {
    const text = [
      `WealthOS Payday Transfer Plan (${vaultAccount?.name || 'Income Vault'}):`,
      `1. Move ${formatMoney(emergencyTransferPaise, currency, false)} -> ${emergencyAccount?.name || 'Emergency Reserve'}`,
      `2. Move ${formatMoney(wealthTransferPaise, currency, false)} -> ${wealthAccount?.name || 'Wealth Portfolio'}`,
      `3. Move ${formatMoney(weeklyUpiReloadPaise, currency, false)} -> ${dailyUpiAccount?.name || 'Daily UPI Spend'} / UPI Lite`,
      `4. Retain ${formatMoney(baselinePaise, currency, false)} in Vault for Rent & EMI`,
    ].join('\n');

    navigator.clipboard.writeText(text);
    setCopiedPlan(true);
    setTimeout(() => setCopiedPlan(false), 2000);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.65rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
            Accounts &amp; Wallets
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 2 }}>
            Track bank balances, cards, investments, and strategic account roles
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowNightlyModal(true)}>
            <Moon size={15} /> Nightly Check-in
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setEditAccount(undefined); setShowModal(true); }}>
            <Plus size={15} /> Add Account
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="bento-grid">
        <div className="col-span-4">
          <div className="fintech-card">
            <div className="stat-label">
              <span>Net Worth</span>
              <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-primary-dim)', color: 'var(--accent-primary)' }}>
                <Wallet size={16} />
              </div>
            </div>
            <div className="stat-value" style={{ color: 'var(--accent-primary)' }}>
              {formatMoney(netWorth, currency, masked)}
            </div>
            <div className="stat-trend neutral">Assets minus liabilities</div>
          </div>
        </div>

        <div className="col-span-4">
          <div className="fintech-card">
            <div className="stat-label">
              <span>Total Assets</span>
              <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-mint-dim)', color: 'var(--accent-mint)' }}>
                <TrendingUp size={16} />
              </div>
            </div>
            <div className="stat-value" style={{ color: 'var(--accent-mint)' }}>
              {formatMoney(totalAssets, currency, masked)}
            </div>
            <div className="stat-trend positive">Bank, cash, savings &amp; investments</div>
          </div>
        </div>

        <div className="col-span-4">
          <div className="fintech-card">
            <div className="stat-label">
              <span>Total Liabilities</span>
              <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)' }}>
                <CreditCard size={16} />
              </div>
            </div>
            <div className="stat-value" style={{ color: 'var(--accent-danger)' }}>
              {formatMoney(Math.abs(totalLiabilities), currency, masked)}
            </div>
            <div className="stat-trend negative">Credit card dues &amp; loans</div>
          </div>
        </div>
      </div>

      {/* Payday Transfer Plan + UPI Lite Settings */}
      <div className="split-2-col">
        <div className="fintech-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="cyber-icon-badge" style={{ width: 36, height: 36, background: 'var(--accent-orange-dim)', color: 'var(--accent-orange)' }}>
                <Shield size={17} />
              </div>
              <div>
                <h3 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.02rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                  Payday Transfer Plan
                </h3>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                  First 48-hour routing from Salary Vault
                </div>
              </div>
            </div>

            <button type="button" className="btn btn-secondary btn-xs" onClick={copyTransferSteps}>
              {copiedPlan ? <CheckCircle2 size={12} /> : <Copy size={12} />}
              {copiedPlan ? 'Copied!' : 'Copy Plan'}
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--accent-orange-dim)', border: '1px solid rgba(255, 184, 107, 0.35)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}>
                <span style={{ fontWeight: 700, color: 'var(--accent-orange)' }}>SOURCE VAULT:</span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{vaultAccount?.name || 'Salary Bank Account'}</span>
              </div>
              <span className="badge badge-amber">Keep Daily UPI Unlinked</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              {[
                { step: '1. Emergency Reserve', amount: emergencyTransferPaise, target: emergencyAccount?.name || 'Liquid Savings', color: 'var(--accent-mint)' },
                { step: '2. Wealth & SIPs', amount: wealthTransferPaise, target: wealthAccount?.name || 'Investment Account', color: 'var(--accent-primary)' },
                { step: '3. Weekly UPI Reload', amount: weeklyUpiReloadPaise, target: dailyUpiAccount?.name || 'Daily UPI Wallet', color: 'var(--accent-blue)' },
                { step: '4. Retain for Fixed Bills', amount: baselinePaise, target: 'Stays in Vault (Rent/EMI)', color: 'var(--text-secondary)' },
              ].map(item => (
                <div key={item.step} style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)' }}>
                  <div style={{ fontSize: '0.72rem', color: item.color, fontWeight: 700, textTransform: 'uppercase' }}>{item.step}</div>
                  <div className="tabular-nums" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.05rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: 2 }}>
                    {formatMoney(item.amount, currency, masked)}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', marginTop: 2 }}>{item.target}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="fintech-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div className="cyber-icon-badge" style={{ width: 34, height: 34, background: 'var(--accent-blue-dim)', color: 'var(--accent-blue)' }}>
                  <Zap size={16} />
                </div>
                <h3 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.02rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                  UPI Lite Limits
                </h3>
              </div>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setEditingUpiLite(!editingUpiLite)}>
                <Sliders size={12} /> {editingUpiLite ? 'Close' : 'Configure'}
              </button>
            </div>

            <p style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', marginBottom: 12 }}>
              Configure personal pinless caps and wallet ceilings to isolate daily micro-spends.
            </p>

            {editingUpiLite ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <label className="form-label" style={{ fontSize: '0.74rem' }}>Per-Transaction Cap (₹)</label>
                  <input type="number" value={upiLitePerTxn} onChange={e => setUpiLitePerTxn(Number(e.target.value))} />
                </div>
                <div>
                  <label className="form-label" style={{ fontSize: '0.74rem' }}>Wallet Balance Cap (₹)</label>
                  <input type="number" value={upiLiteBalanceCap} onChange={e => setUpiLiteBalanceCap(Number(e.target.value))} />
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => handleSaveUpiLite(upiLitePerTxn, upiLiteBalanceCap)}>
                  Save Limits
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Per-Txn Pinless Cap</span>
                  <span className="tabular-nums" style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--accent-blue)' }}>₹{upiLitePerTxn}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Max Balance Cap</span>
                  <span className="tabular-nums" style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--accent-blue)' }}>₹{upiLiteBalanceCap}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '9px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Suggested Weekly Reload</span>
                  <span className="tabular-nums" style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--accent-mint)' }}>
                    {formatMoney(weeklyUpiReloadPaise, currency, masked)}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div style={{ marginTop: 12, fontSize: '0.72rem', color: 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: 5 }}>
            <Info size={12} /> Weekly reloads enforce natural impulse guardrails
          </div>
        </div>
      </div>

      {/* Account Groups */}
      {computedAccounts.length === 0 ? (
        <div className="fintech-card" style={{ padding: '48px 24px', textAlign: 'center', borderStyle: 'dashed' }}>
          <Building2 size={40} style={{ color: 'var(--accent-primary)', marginBottom: 14, opacity: 0.85 }} />
          <h2 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: 8 }}>
            No Accounts Added Yet
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', maxWidth: 460, margin: '0 auto 20px auto', lineHeight: 1.55 }}>
            Add your bank accounts, cards, UPI wallets, or investments to track balances accurately.
          </p>

          <button type="button" className="btn btn-primary btn-md" onClick={() => { setEditAccount(undefined); setShowModal(true); }} style={{ marginBottom: 24 }}>
            <Plus size={16} /> Add First Account
          </button>

          <div style={{ maxWidth: 640, margin: '0 auto' }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10 }}>
              Or Quick-Add Common Account Template
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              {POPULAR_BANKS.map(bank => (
                <button
                  key={bank.id}
                  type="button"
                  onClick={async () => {
                    const newId = 'acc_' + bank.id + '_' + Date.now();
                    await addAccount({
                      id: newId,
                      name: bank.sampleName,
                      type: bank.defaultType,
                      account_role: bank.id === 'axis' ? 'INCOME_VAULT' : 'DAILY_UPI_SPEND',
                      institution: bank.name,
                      last_four: null,
                      opening_balance_minor: 0,
                      currency,
                      include_in_net_worth: true,
                      include_in_stats: true,
                      archived: false,
                      created_at: Date.now(),
                      updated_at: Date.now(),
                    });
                  }}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 'var(--radius-pill)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    border: `1px solid ${bank.color}55`,
                    background: bank.badgeBg,
                    color: bank.color,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Plus size={13} /> {bank.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        Object.entries(groupedByType).map(([type, accs]) => (
          <div key={type}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ fontFamily: 'var(--font-outfit)', fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {ACCOUNT_TYPE_LABELS[type as AccountType]}
              </span>
              <span className="badge badge-purple">{accs.length}</span>
            </div>

            <div className="responsive-grid-cards">
              {accs.map(acc => {
                const balanceMinor = acc.current_balance_minor || 0;
                const isPositive = balanceMinor >= 0;
                const accentColor = getBankColor(acc.institution, acc.type);
                const isVault = acc.account_role === 'INCOME_VAULT';
                const roleMeta = ACCOUNT_ROLES.find(r => r.id === acc.account_role);

                return (
                  <div
                    key={acc.id}
                    className="fintech-card"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      borderLeft: `4px solid ${isVault ? 'var(--accent-orange)' : accentColor}`,
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {roleMeta && (
                            <span className="badge badge-purple" style={{ fontWeight: 700 }}>
                              {roleMeta.badge}
                            </span>
                          )}
                          {acc.institution && (
                            <span className="badge badge-secondary">{acc.institution}</span>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="icon-pill-btn"
                            aria-label={`Edit ${acc.name}`}
                            style={{ width: 32, height: 32, minWidth: 32, padding: 0 }}
                            onClick={() => { setEditAccount(acc); setShowModal(true); }}
                          >
                            <Edit2 size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-pill-btn"
                            aria-label={`Archive ${acc.name}`}
                            style={{ width: 32, height: 32, minWidth: 32, padding: 0, color: 'var(--accent-danger)' }}
                            onClick={() => setPendingArchiveAcc(acc)}
                          >
                            <Archive size={13} />
                          </button>
                        </div>
                      </div>

                      <div style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.12rem', fontWeight: 800, marginTop: 12, color: 'var(--text-primary)' }}>
                        {acc.name}
                      </div>

                      <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{acc.institution || ACCOUNT_TYPE_LABELS[acc.type]}</span>
                        {acc.last_four && <span style={{ fontFamily: 'var(--font-mono)' }}>•••• {acc.last_four}</span>}
                      </div>

                      {isVault && (
                        <div
                          style={{
                            marginTop: 10,
                            padding: '7px 10px',
                            background: 'var(--accent-orange-dim)',
                            border: '1px solid rgba(255, 184, 107, 0.35)',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.72rem',
                            color: 'var(--text-primary)',
                            lineHeight: 1.35,
                          }}
                        >
                          ⚠️ <strong>Vault Protected:</strong> Keep daily UPI apps unlinked.
                        </div>
                      )}
                    </div>

                    <div style={{ marginTop: 18, paddingTop: 12, borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
                      <div>
                        <div
                          className="tabular-nums"
                          style={{
                            fontFamily: 'var(--font-outfit)',
                            fontSize: '1.45rem',
                            fontWeight: 800,
                            letterSpacing: '-0.02em',
                            color: isPositive ? 'var(--text-primary)' : 'var(--accent-danger)',
                          }}
                        >
                          {formatMoney(balanceMinor, acc.currency, masked)}
                        </div>
                        {!acc.include_in_net_worth && (
                          <div style={{ fontSize: '0.68rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                            Excluded from net worth
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => navigate(`/ledger?account=${acc.id}`)}
                      >
                        {acc.txnCount} txns <ArrowUpRight size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}

      {/* Archive Confirmation Modal */}
      {pendingArchiveAcc && (
        <div className="modal-overlay" onClick={() => setPendingArchiveAcc(null)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-label="Archive account confirmation" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <h3 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 800, marginBottom: 8 }}>
              Archive {pendingArchiveAcc.name}?
            </h3>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginBottom: 18 }}>
              Archiving hides this account from active lists while preserving historical transaction integrity.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setPendingArchiveAcc(null)} style={{ flex: 1 }}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1 }}
                onClick={async () => {
                  await deleteAccount(pendingArchiveAcc.id);
                  setPendingArchiveAcc(null);
                }}
              >
                <Archive size={15} /> Archive
              </button>
            </div>
          </div>
        </div>
      )}

      {showModal && <AccountModal account={editAccount} onClose={() => setShowModal(false)} />}
      {showNightlyModal && <NightlyCheckInModal onClose={() => setShowNightlyModal(false)} />}
    </div>
  );
}

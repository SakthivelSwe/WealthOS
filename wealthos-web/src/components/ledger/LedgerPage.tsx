import { useState, useMemo, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useData } from '../../hooks/useData';
import {
  formatMoney,
  parseMoney,
  minorToInputString,
  getCategoryDisplayName,
  getCategoryEmoji,
  formatAccountLabel,
  type Transaction,
  type TxnType,
  type NeedWant,
} from '../../types';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  ArrowUpRight,
  ArrowDownRight,
  ArrowLeftRight,
  Clock,
  X,
  Check,
  Upload,
  HeartCrack,
  Activity,
  Flame,
  RotateCcw,
} from 'lucide-react';
import { format, startOfMonth } from 'date-fns';
import { ImportStatementModal } from './ImportStatementModal';
import { CycleForensicsCard } from './CycleForensicsCard';
import { JoylessLeakModal } from './JoylessLeakModal';

const PAGE_SIZE = 40;

function TxnModal({ txn, onClose }: { txn?: Transaction; onClose: () => void }) {
  const { addTransaction, updateTransaction, accounts, categories, settings } = useData();
  const currency = settings?.currency || 'INR';
  const [type, setType] = useState<TxnType>(txn?.type || 'EXPENSE');
  const [amount, setAmount] = useState(txn ? minorToInputString(txn.amount_minor, txn.currency) : '');
  const [date, setDate] = useState(txn?.local_date || format(new Date(), 'yyyy-MM-dd'));
  const [time, setTime] = useState(txn?.local_time || format(new Date(), 'HH:mm'));
  const [accountId, setAccountId] = useState(txn?.account_id || accounts[0]?.id || '');
  const [toAccountId, setToAccountId] = useState(txn?.to_account_id || '');
  const [categoryId, setCategoryId] = useState(txn?.category_id === 'cat_salary' ? 'cat_income_0' : (txn?.category_id || ''));
  const [merchant, setMerchant] = useState(txn?.merchant || '');
  const [description, setDescription] = useState(txn?.description || '');
  const [paymentMethod] = useState(txn?.payment_method || 'UPI');
  const [needWant, setNeedWant] = useState<NeedWant | ''>(txn?.need_want || 'NEED');
  const [spendEmotionTag, setSpendEmotionTag] = useState<string>((txn as any)?.spend_emotion_tag || 'NEED');
  const [paymentRail] = useState<string>((txn as any)?.payment_rail || 'UPI_P2M');
  const [rrn, setRrn] = useState<string>((txn as any)?.rrn || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loading, onClose]);

  const filteredCategories = useMemo(() => {
    const list = categories.filter(c => (type === 'INCOME' ? c.kind === 'INCOME' : c.kind === 'EXPENSE') && !c.archived);
    const seen = new Set<string>();
    return list.filter(c => {
      if (c.id === 'cat_salary' && list.some(o => o.id === 'cat_income_0')) return false;
      const label = getCategoryDisplayName(c.id, categories).trim();
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  }, [categories, type]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError('');
    if (!amount || parseMoney(amount, currency) <= 0) { setError('Enter a valid positive amount.'); return; }
    if (!accountId) { setError('Select an account.'); return; }
    if (type === 'TRANSFER') {
      if (!toAccountId) { setError('Select a destination account for the transfer.'); return; }
      if (accountId === toAccountId) { setError('Source and destination accounts must be different.'); return; }
    }
    setLoading(true);
    try {
      const amountMinor = parseMoney(amount, currency);
      if (amountMinor <= 0) {
        setError('Amount must be greater than zero.');
        setLoading(false);
        return;
      }
      const now = Date.now();
      const id = txn?.id || ('txn_' + Date.now());
      const effectiveCategoryId = type !== 'TRANSFER'
        ? (categoryId || (type === 'INCOME' ? 'cat_income_other' : 'cat_other'))
        : null;

      const journalEntries = type === 'TRANSFER'
        ? [
            { txn_id: id, account_id: accountId, category_id: null, amount_minor: -amountMinor },
            { txn_id: id, account_id: toAccountId, category_id: null, amount_minor: amountMinor },
          ]
        : [
            { txn_id: id, account_id: accountId, category_id: null, amount_minor: type === 'INCOME' ? amountMinor : -amountMinor },
            { txn_id: id, account_id: null, category_id: effectiveCategoryId, amount_minor: type === 'INCOME' ? -amountMinor : amountMinor },
          ];

      if (txn) {
        await updateTransaction(txn.id, {
          type, amount_minor: amountMinor, local_date: date, local_time: time,
          account_id: accountId, to_account_id: type === 'TRANSFER' ? toAccountId : null,
          category_id: effectiveCategoryId, merchant: merchant.trim() || null,
          description: description.trim() || null, notes: null,
          payment_method: paymentMethod || null, need_want: type === 'EXPENSE' ? (needWant as NeedWant || null) : null,
          updated_at: now,
          rrn: rrn.trim() || null,
          payment_rail: paymentRail || null,
          spend_emotion_tag: type === 'EXPENSE' ? spendEmotionTag : (type === 'INCOME' ? 'INCOME' : 'UNPLANNED_TRANSFER'),
          user_overridden: true,
        } as any, journalEntries);
      } else {
        await addTransaction({
          id, type, amount_minor: amountMinor, currency,
          local_date: date, local_time: time, account_id: accountId,
          to_account_id: type === 'TRANSFER' ? toAccountId : null,
          category_id: effectiveCategoryId, merchant: merchant.trim() || null,
          description: description.trim() || null, notes: null,
          payment_method: paymentMethod || null, need_want: type === 'EXPENSE' ? (needWant as NeedWant || null) : null,
          tags: [], imported: false, source: 'WEB_MANUAL',
          created_at: now, updated_at: now, deleted_at: null,
          rrn: rrn.trim() || null,
          payment_rail: paymentRail || null,
          spend_emotion_tag: type === 'EXPENSE' ? spendEmotionTag : (type === 'INCOME' ? 'INCOME' : 'UNPLANNED_TRANSFER'),
          user_overridden: true,
        } as any, journalEntries);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to save transaction.');
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => !loading && onClose()}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-label={txn ? 'Edit transaction' : 'Record transaction'} onClick={e => e.stopPropagation()} style={{ maxWidth: 540 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <h2 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.25rem', fontWeight: 800 }}>
            {txn ? 'Edit Transaction' : 'Record Transaction'}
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

          {/* Type Selector */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 16 }}>
            {([
              { id: 'EXPENSE', label: 'Expense', color: 'var(--accent-danger)', bg: 'var(--accent-danger-dim)' },
              { id: 'INCOME', label: 'Income', color: 'var(--accent-mint)', bg: 'var(--accent-mint-dim)' },
              { id: 'TRANSFER', label: 'Transfer', color: 'var(--accent-blue)', bg: 'var(--accent-blue-dim)' },
            ] as const).map(item => (
              <button
                key={item.id}
                type="button"
                onClick={() => setType(item.id)}
                style={{
                  padding: '10px 8px',
                  borderRadius: 'var(--radius-md)',
                  background: type === item.id ? item.bg : 'var(--bg-secondary)',
                  border: type === item.id ? `1.5px solid ${item.color}` : '1px solid var(--border-color)',
                  color: type === item.id ? item.color : 'var(--text-secondary)',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="form-group">
            <label className="form-label">Amount ({currency}) *</label>
            <input
              type="number"
              step="any"
              min="0.01"
              placeholder="0.00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              required
              autoFocus
              className="tabular-nums"
              style={{ fontSize: '1.25rem', fontWeight: 700, fontFamily: 'var(--font-outfit)' }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Date *</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Account *</label>
              <select value={accountId} onChange={e => setAccountId(e.target.value)} required>
                {accounts.map(a => <option key={a.id} value={a.id}>{formatAccountLabel(a)}</option>)}
              </select>
            </div>
          </div>

          {type === 'TRANSFER' && (
            <div className="form-group">
              <label className="form-label">Destination Account *</label>
              <select value={toAccountId} onChange={e => setToAccountId(e.target.value)} required>
                <option value="">Select recipient account</option>
                {accounts.filter(a => a.id !== accountId).map(a => (
                  <option key={a.id} value={a.id}>{formatAccountLabel(a)}</option>
                ))}
              </select>
            </div>
          )}

          {type !== 'TRANSFER' && (
            <div className="form-group">
              <label className="form-label">Category</label>
              <select value={categoryId} onChange={e => setCategoryId(e.target.value)}>
                <option value="">Uncategorised</option>
                {filteredCategories.map(c => (
                  <option key={c.id} value={c.id}>{getCategoryDisplayName(c.id, categories)}</option>
                ))}
              </select>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Merchant / Payee</label>
              <input placeholder="e.g. Swiggy, Amazon" value={merchant} onChange={e => setMerchant(e.target.value)} />
            </div>

            <div className="form-group">
              <label className="form-label">UPI Reference (RRN / UTR)</label>
              <input placeholder="12-digit RRN" value={rrn} onChange={e => setRrn(e.target.value)} />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Description / Memo</label>
            <input placeholder="Optional note" value={description} onChange={e => setDescription(e.target.value)} />
          </div>

          {type === 'EXPENSE' && (
            <div className="form-group">
              <label className="form-label">Spend Classification</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                {[
                  { tag: 'NEED', label: '🛡️ Need' },
                  { tag: 'PLANNED_WANT', label: '✨ Planned Want' },
                  { tag: 'REGRET_LEAK', label: '💔 Joyless Leak' },
                ].map(item => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => {
                      setSpendEmotionTag(item.tag);
                      setNeedWant(item.tag === 'NEED' ? 'NEED' : 'WANT');
                    }}
                    style={{
                      padding: '8px 4px',
                      borderRadius: 'var(--radius-md)',
                      background: spendEmotionTag === item.tag ? 'var(--accent-primary-dim)' : 'var(--bg-secondary)',
                      border: spendEmotionTag === item.tag ? '1.5px solid var(--accent-primary)' : '1px solid var(--border-color)',
                      color: spendEmotionTag === item.tag ? 'var(--text-primary)' : 'var(--text-secondary)',
                      fontSize: '0.76rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              <Check size={16} /> {loading ? 'Saving...' : 'Save Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function LedgerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { transactions, accounts, categories, deleteTransaction, salaryCycles, settings } = useData();
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [filterAccount, setFilterAccount] = useState<string>(() => searchParams.get('account') || '');
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [filterEmotion, setFilterEmotion] = useState<string>('ALL');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [sortBy, setSortBy] = useState<'DATE_DESC' | 'DATE_ASC' | 'AMOUNT_DESC' | 'AMOUNT_ASC'>('DATE_DESC');
  const [page, setPage] = useState(0);

  useEffect(() => {
    const accParam = searchParams.get('account');
    if (accParam !== null) {
      setFilterAccount(accParam);
    }
  }, [searchParams]);

  useEffect(() => {
    setPage(0);
  }, [search, filterType, filterAccount, filterCategory, filterEmotion, dateFrom, dateTo, sortBy]);

  const [showModal, setShowModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showJoylessModal, setShowJoylessModal] = useState(false);
  const [showForensics, setShowForensics] = useState(false);
  const [editTxn, setEditTxn] = useState<Transaction | undefined>();
  const [pendingDeleteTxn, setPendingDeleteTxn] = useState<Transaction | null>(null);

  const currency = settings?.currency || 'INR';
  const masked = settings?.mask_amounts || false;

  const activeCycle = salaryCycles[0] || null;
  const cycleSalary = activeCycle?.salary_paise || 3220000;
  const cyclePlayJar = activeCycle?.jar_amounts?.PLAY || activeCycle?.jar_amounts?.WANTS || Math.floor(cycleSalary * 0.1);

  const velocityMetrics = useMemo(() => {
    const cycleStart = activeCycle?.cycle_start_date || format(startOfMonth(new Date()), 'yyyy-MM-dd');
    const startMs = new Date(cycleStart + 'T00:00:00Z').getTime();
    const sevenDaysEndMs = startMs + 6 * 24 * 60 * 60 * 1000;
    const sevenDaysEndDate = new Date(sevenDaysEndMs).toISOString().split('T')[0];

    const first7DaysSpend = transactions
      .filter(t => !t.deleted_at && t.type === 'EXPENSE' && t.local_date >= cycleStart && t.local_date <= sevenDaysEndDate)
      .reduce((sum, t) => sum + t.amount_minor, 0);

    const velocityPct = cyclePlayJar > 0
      ? Math.min(100, Math.floor((first7DaysSpend * 100) / cyclePlayJar))
      : 0;

    return {
      first7DaysSpend,
      velocityPct,
      isAlert: velocityPct > 50,
    };
  }, [transactions, activeCycle, cyclePlayJar]);

  const uniqueFilterCategories = useMemo(() => {
    const seen = new Set<string>();
    return categories.filter(c => {
      if (c.id === 'cat_salary' && categories.some(o => o.id === 'cat_income_0')) return false;
      const label = (c.name || '').trim();
      if (seen.has(label)) return false;
      seen.add(label);
      return true;
    });
  }, [categories]);

  const filtered = useMemo(() => {
    let txns = transactions.filter(t => !t.deleted_at);
    if (filterType !== 'ALL') txns = txns.filter(t => t.type === filterType);
    if (filterAccount) txns = txns.filter(t => t.account_id === filterAccount || t.to_account_id === filterAccount);
    if (filterCategory) txns = txns.filter(t => t.category_id === filterCategory);
    if (filterEmotion !== 'ALL') {
      txns = txns.filter(t => (t as any).spend_emotion_tag === filterEmotion);
    }
    if (dateFrom) txns = txns.filter(t => t.local_date >= dateFrom);
    if (dateTo) txns = txns.filter(t => t.local_date <= dateTo);
    if (search) {
      const q = search.toLowerCase();
      txns = txns.filter(t =>
        t.merchant?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q) ||
        (t as any).rrn?.toLowerCase().includes(q)
      );
    }

    const sorted = [...txns];
    if (sortBy === 'DATE_DESC') sorted.sort((a, b) => b.local_date.localeCompare(a.local_date) || b.created_at - a.created_at);
    if (sortBy === 'DATE_ASC') sorted.sort((a, b) => a.local_date.localeCompare(b.local_date) || a.created_at - b.created_at);
    if (sortBy === 'AMOUNT_DESC') sorted.sort((a, b) => b.amount_minor - a.amount_minor);
    if (sortBy === 'AMOUNT_ASC') sorted.sort((a, b) => a.amount_minor - b.amount_minor);
    return sorted;
  }, [transactions, filterType, filterAccount, filterCategory, filterEmotion, dateFrom, dateTo, search, sortBy]);

  const paginated = filtered.slice(0, (page + 1) * PAGE_SIZE);
  const totalExpense = filtered.filter(t => t.type === 'EXPENSE').reduce((s, t) => s + t.amount_minor, 0);
  const totalIncome = filtered.filter(t => t.type === 'INCOME').reduce((s, t) => s + t.amount_minor, 0);

  const grouped = useMemo(() => {
    const groups: Record<string, typeof filtered> = {};
    paginated.forEach(txn => {
      const d = txn.local_date;
      if (!groups[d]) groups[d] = [];
      groups[d].push(txn);
    });
    const entries = Object.entries(groups);
    if (sortBy === 'DATE_ASC') return entries.sort((a, b) => a[0].localeCompare(b[0]));
    if (sortBy === 'DATE_DESC') return entries.sort((a, b) => b[0].localeCompare(a[0]));
    return entries;
  }, [paginated, sortBy]);

  const hasActiveFilters = Boolean(search || filterType !== 'ALL' || filterAccount || filterCategory || filterEmotion !== 'ALL' || dateFrom || dateTo);

  const resetFilters = () => {
    setSearch('');
    setFilterType('ALL');
    setFilterAccount('');
    setFilterCategory('');
    setFilterEmotion('ALL');
    setDateFrom('');
    setDateTo('');
    if (searchParams.has('account')) {
      searchParams.delete('account');
      setSearchParams(searchParams);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.65rem', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
            Transactions &amp; Ledger
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 2 }}>
            Double-entry records, bank statement reconciliation, and spend forensics
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn btn-sm ${showForensics ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setShowForensics(!showForensics)}
          >
            <Activity size={15} /> {showForensics ? 'Hide Forensics' : 'Cycle Forensics'}
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setShowJoylessModal(true)}
            style={{ color: 'var(--accent-danger)' }}
          >
            <HeartCrack size={15} /> Joyless Leaks
          </button>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setShowImportModal(true)}
          >
            <Upload size={15} /> Import Statement
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => { setEditTxn(undefined); setShowModal(true); }}
          >
            <Plus size={15} /> New Transaction
          </button>
        </div>
      </div>

      {/* 7-Day Velocity Bar */}
      <div
        className="fintech-card"
        style={{
          padding: '14px 18px',
          background: velocityMetrics.isAlert ? 'var(--accent-danger-dim)' : 'var(--bg-card)',
          borderColor: velocityMetrics.isAlert ? 'var(--accent-danger)' : 'var(--border-color)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {velocityMetrics.isAlert
              ? <Flame size={16} style={{ color: 'var(--accent-danger)' }} />
              : <Activity size={16} style={{ color: 'var(--accent-blue)' }} />}
            <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              7-Day Discretionary Velocity
            </span>
            {velocityMetrics.isAlert && (
              <span className="badge badge-rose">Alert: &gt;50% spent in first 7 days</span>
            )}
          </div>
          <span className="tabular-nums" style={{ fontFamily: 'var(--font-outfit)', fontSize: '0.86rem', fontWeight: 800, color: velocityMetrics.isAlert ? 'var(--accent-danger)' : 'var(--accent-blue)' }}>
            {velocityMetrics.velocityPct}% of Play Budget Spent
          </span>
        </div>

        <div className="cyber-progress-track" style={{ height: 6 }}>
          <div
            className="cyber-progress-fill"
            style={{
              width: `${Math.min(100, velocityMetrics.velocityPct)}%`,
              background: velocityMetrics.isAlert ? 'var(--accent-danger)' : 'var(--accent-blue)',
            }}
          />
        </div>
      </div>

      {showForensics && (
        <CycleForensicsCard onOpenJoylessReview={() => setShowJoylessModal(true)} />
      )}

      {/* Summary Cards */}
      <div className="bento-grid">
        <div className="col-span-4">
          <div className="fintech-card">
            <div className="stat-label">
              <span>Filtered Income</span>
              <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-mint-dim)', color: 'var(--accent-mint)' }}>
                <ArrowDownRight size={16} />
              </div>
            </div>
            <div className="stat-value" style={{ color: 'var(--accent-mint)' }}>
              +{formatMoney(totalIncome, currency, masked)}
            </div>
            <div className="stat-trend positive">{filtered.filter(t => t.type === 'INCOME').length} income records</div>
          </div>
        </div>

        <div className="col-span-4">
          <div className="fintech-card">
            <div className="stat-label">
              <span>Filtered Expenses</span>
              <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)' }}>
                <ArrowUpRight size={16} />
              </div>
            </div>
            <div className="stat-value" style={{ color: 'var(--accent-danger)' }}>
              -{formatMoney(totalExpense, currency, masked)}
            </div>
            <div className="stat-trend negative">{filtered.filter(t => t.type === 'EXPENSE').length} expense records</div>
          </div>
        </div>

        <div className="col-span-4">
          <div className="fintech-card">
            <div className="stat-label">
              <span>Net Cash Flow</span>
              <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-blue-dim)', color: 'var(--accent-blue)' }}>
                <ArrowLeftRight size={16} />
              </div>
            </div>
            <div className="stat-value" style={{ color: totalIncome - totalExpense >= 0 ? 'var(--accent-blue)' : 'var(--accent-danger)' }}>
              {formatMoney(totalIncome - totalExpense, currency, masked)}
            </div>
            <div className="stat-trend neutral">{filtered.length} matching records</div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="fintech-card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 240px' }}>
            <Search size={16} style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)' }} />
            <input
              placeholder="Search merchant, description, or RRN..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{ paddingLeft: 40 }}
            />
          </div>

          <div style={{ display: 'flex', gap: 4, background: 'var(--bg-secondary)', padding: 4, borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
            {['ALL', 'EXPENSE', 'INCOME', 'TRANSFER'].map(t => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`btn btn-xs ${filterType === t ? 'btn-primary' : 'btn-ghost'}`}
                style={{ border: 'none' }}
              >
                {t === 'ALL' ? 'All' : t.charAt(0) + t.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          {hasActiveFilters && (
            <button type="button" className="btn btn-xs btn-secondary" onClick={resetFilters}>
              <RotateCcw size={12} /> Reset Filters
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <select aria-label="Filter by account" value={filterAccount} onChange={e => setFilterAccount(e.target.value)}>
            <option value="">All Accounts</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>

          <select aria-label="Filter by category" value={filterCategory} onChange={e => setFilterCategory(e.target.value)}>
            <option value="">All Categories</option>
            {uniqueFilterCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>

          <select aria-label="Filter by classification" value={filterEmotion} onChange={e => setFilterEmotion(e.target.value)}>
            <option value="ALL">All Spend Tags</option>
            <option value="NEED">🛡️ Needs</option>
            <option value="PLANNED_WANT">✨ Planned Wants</option>
            <option value="REGRET_LEAK">💔 Joyless Leaks</option>
            <option value="UNPLANNED_TRANSFER">💸 Transfers</option>
          </select>

          <input type="date" aria-label="From date" title="From date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          <input type="date" aria-label="To date" title="To date" value={dateTo} onChange={e => setDateTo(e.target.value)} />

          <select aria-label="Sort transactions" value={sortBy} onChange={e => setSortBy(e.target.value as any)}>
            <option value="DATE_DESC">Newest First</option>
            <option value="DATE_ASC">Oldest First</option>
            <option value="AMOUNT_DESC">Highest Amount</option>
            <option value="AMOUNT_ASC">Lowest Amount</option>
          </select>
        </div>
      </div>

      {/* Grouped Transaction Stream */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {grouped.map(([dateStr, txns]) => (
          <div key={dateStr}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <span style={{ fontFamily: 'var(--font-outfit)', fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                {dateStr}
              </span>
              <span className="badge badge-purple">{txns.length} {txns.length === 1 ? 'entry' : 'entries'}</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {txns.map(txn => {
                const isExpense = txn.type === 'EXPENSE';
                const isIncome = txn.type === 'INCOME';
                const sign = isExpense ? '-' : isIncome ? '+' : '';
                const color = isExpense ? 'var(--accent-danger)' : isIncome ? 'var(--accent-mint)' : 'var(--accent-blue)';
                const bg = isExpense ? 'var(--accent-danger-dim)' : isIncome ? 'var(--accent-mint-dim)' : 'var(--accent-blue-dim)';
                const acc = accounts.find(a => a.id === txn.account_id);
                const toAcc = txn.to_account_id ? accounts.find(a => a.id === txn.to_account_id) : null;

                const emotionTag = (txn as any).spend_emotion_tag || (txn.need_want === 'NEED' ? 'NEED' : 'PLANNED_WANT');
                const paymentRail = (txn as any).payment_rail;
                const rrn = (txn as any).rrn;

                return (
                  <div
                    key={txn.id}
                    className="fintech-card"
                    style={{
                      padding: '12px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 12,
                          background: bg,
                          color,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          fontSize: '1.05rem',
                        }}
                      >
                        {txn.category_id ? (
                          getCategoryEmoji(txn.category_id, categories)
                        ) : isExpense ? (
                          <ArrowUpRight size={18} />
                        ) : isIncome ? (
                          <ArrowDownRight size={18} />
                        ) : (
                          <ArrowLeftRight size={18} />
                        )}
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.93rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {txn.merchant || txn.description || getCategoryDisplayName(txn.category_id, categories)}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
                          <span>{acc?.name || 'Account'}{toAcc ? ` → ${toAcc.name}` : ''}</span>
                          {txn.category_id && <span>• {getCategoryDisplayName(txn.category_id, categories)}</span>}
                          {paymentRail && <span className="badge badge-purple" style={{ padding: '1px 7px', fontSize: '0.66rem' }}>{paymentRail}</span>}
                          {isExpense && (
                            <span
                              className={`badge ${emotionTag === 'REGRET_LEAK' ? 'badge-rose' : emotionTag === 'NEED' ? 'badge-cyan' : 'badge-purple'}`}
                              style={{ padding: '1px 7px', fontSize: '0.66rem' }}
                            >
                              {emotionTag === 'REGRET_LEAK' ? '💔 Joyless' : emotionTag === 'NEED' ? 'Need' : 'Want'}
                            </span>
                          )}
                          {rrn && <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>RRN {rrn}</span>}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
                      <div
                        className="tabular-nums"
                        style={{
                          fontFamily: 'var(--font-outfit)',
                          fontWeight: 800,
                          fontSize: '1.08rem',
                          color,
                        }}
                      >
                        {sign}{formatMoney(txn.amount_minor, txn.currency || currency, masked)}
                      </div>

                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="icon-pill-btn"
                          aria-label="Edit transaction"
                          style={{ width: 32, height: 32, minWidth: 32, padding: 0 }}
                          onClick={() => { setEditTxn(txn); setShowModal(true); }}
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-pill-btn"
                          aria-label="Delete transaction"
                          style={{ width: 32, height: 32, minWidth: 32, padding: 0, color: 'var(--accent-danger)' }}
                          onClick={() => setPendingDeleteTxn(txn)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {grouped.length === 0 && (
          <div className="fintech-card" style={{ textAlign: 'center', padding: '54px 20px', color: 'var(--text-tertiary)' }}>
            <Clock size={34} style={{ margin: '0 auto 12px auto', color: 'var(--accent-primary)', opacity: 0.7 }} />
            <div style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {hasActiveFilters ? 'No Matching Transactions' : 'No Transactions Recorded Yet'}
            </div>
            <p style={{ fontSize: '0.84rem', margin: '6px auto 18px auto', maxWidth: 420 }}>
              {hasActiveFilters
                ? 'Try clearing your search or filter criteria.'
                : 'Add an expense, income, or import a bank CSV statement to populate your ledger.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
              {hasActiveFilters && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={resetFilters}>
                  Clear Filters
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { setEditTxn(undefined); setShowModal(true); }}>
                <Plus size={15} /> Add Transaction
              </button>
            </div>
          </div>
        )}

        {filtered.length > paginated.length && (
          <div style={{ textAlign: 'center', marginTop: 4 }}>
            <button type="button" className="btn btn-secondary btn-md" onClick={() => setPage(p => p + 1)}>
              Load More ({filtered.length - paginated.length} remaining)
            </button>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal (replaces window.confirm) */}
      {pendingDeleteTxn && (
        <div className="modal-overlay" onClick={() => setPendingDeleteTxn(null)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-label="Delete transaction confirmation" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <h3 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 800, marginBottom: 8 }}>
              Delete Transaction?
            </h3>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', marginBottom: 18 }}>
              This will remove <strong>{pendingDeleteTxn.merchant || pendingDeleteTxn.description || 'this transaction'}</strong> ({formatMoney(pendingDeleteTxn.amount_minor, pendingDeleteTxn.currency || currency, masked)}) and update your account balance.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setPendingDeleteTxn(null)} style={{ flex: 1 }}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1 }}
                onClick={async () => {
                  await deleteTransaction(pendingDeleteTxn.id);
                  setPendingDeleteTxn(null);
                }}
              >
                <Trash2 size={15} /> Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {showModal && <TxnModal txn={editTxn} onClose={() => setShowModal(false)} />}
      {showImportModal && <ImportStatementModal onClose={() => setShowImportModal(false)} />}
      {showJoylessModal && <JoylessLeakModal onClose={() => setShowJoylessModal(false)} />}
    </div>
  );
}

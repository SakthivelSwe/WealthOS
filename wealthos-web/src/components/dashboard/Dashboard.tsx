import { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, getCategoryDisplayName, getCategoryEmoji, getCurrencyInfo } from '../../types';
import { HoloCard3D } from '../shared/HoloCard3D';
import { PaydayWizardModal } from './PaydayWizardModal';
import {
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  ArrowLeftRight,
  Zap,
  Plus,
  PieChart as PieIcon,
  ChevronRight,
  Clock,
  Calendar,
  Target,
  Wallet,
  Sparkles,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { format, subMonths, startOfMonth, endOfMonth, addDays } from 'date-fns';
import { useNavigate } from 'react-router-dom';

interface DashboardProps {
  onOpenNewTxn?: () => void;
}

export function Dashboard({ onOpenNewTxn }: DashboardProps) {
  const navigate = useNavigate();
  const {
    accounts,
    transactions,
    journalEntries,
    settings,
    categories,
    recurringTxns,
    goals,
    loading,
    updateSettings,
    isSalaryWindowActive,
    isSurvivalMode,
    survivalDailyCapPaise,
  } = useData();
  const [showPaydayWizard, setShowPaydayWizard] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(() => format(new Date(), 'yyyy-MM'));
  const [chartMonths, setChartMonths] = useState<3 | 6>(6);

  const currency = settings?.currency || 'INR';
  const masked = settings?.mask_amounts || false;
  const userName = settings?.user_name || 'WealthOS User';

  const now = new Date();
  const greeting = now.getHours() < 12 ? 'Good morning' : now.getHours() < 17 ? 'Good afternoon' : 'Good evening';

  // Selected reporting month boundaries
  const [selYear, selMon] = selectedMonth.split('-').map(Number);
  const selectedDateObj = new Date(selYear || now.getFullYear(), (selMon || now.getMonth() + 1) - 1, 1);
  const currentMonthStart = format(startOfMonth(selectedDateObj), 'yyyy-MM-dd');
  const currentMonthEnd = format(endOfMonth(selectedDateObj), 'yyyy-MM-dd');

  const prevMonthDateObj = subMonths(selectedDateObj, 1);
  const prevMonthStart = format(startOfMonth(prevMonthDateObj), 'yyyy-MM-dd');
  const prevMonthEnd = format(endOfMonth(prevMonthDateObj), 'yyyy-MM-dd');

  const deletedTxnIds = useMemo(() => new Set(transactions.filter(t => t.deleted_at).map(t => t.id)), [transactions]);

  // Compute live account balances authoritatively across full journal history
  const computedAccounts = useMemo(() => accounts.map(acc => {
    const journalSum = journalEntries
      .filter(je => je.account_id === acc.id && !deletedTxnIds.has(je.txn_id))
      .reduce((sum, je) => sum + je.amount_minor, 0);
    return { ...acc, current_balance_minor: acc.opening_balance_minor + journalSum };
  }), [accounts, journalEntries, deletedTxnIds]);

  const liquidTypes = useMemo(() => ['BANK', 'CASH', 'UPI_WALLET', 'SAVINGS'], []);

  // Multi-currency aware balance aggregation
  const balancesByCurrency = useMemo(() => {
    const map = new Map<string, { netWorth: number; liquid: number; totalAssets: number; count: number }>();
    computedAccounts.forEach(a => {
      const cur = a.currency || currency;
      const bal = a.current_balance_minor || 0;
      const existing = map.get(cur) || { netWorth: 0, liquid: 0, totalAssets: 0, count: 0 };
      if (a.include_in_net_worth) {
        existing.netWorth += bal;
      }
      if (bal > 0) {
        existing.totalAssets += bal;
      }
      if (liquidTypes.includes(a.type)) {
        existing.liquid += bal;
      }
      existing.count++;
      map.set(cur, existing);
    });
    return map;
  }, [computedAccounts, currency, liquidTypes]);

  const primaryBalances = balancesByCurrency.get(currency) || { netWorth: 0, liquid: 0, totalAssets: 0, count: 0 };
  const netWorth = primaryBalances.netWorth;
  const liquidBalance = primaryBalances.liquid;

  // Monthly totals (filtered to primary currency)
  const monthlyExpense = transactions
    .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.local_date >= currentMonthStart && t.local_date <= currentMonthEnd && (!t.currency || t.currency === currency))
    .reduce((s, t) => s + t.amount_minor, 0);

  const monthlyIncome = transactions
    .filter(t => t.type === 'INCOME' && !t.deleted_at && t.local_date >= currentMonthStart && t.local_date <= currentMonthEnd && (!t.currency || t.currency === currency))
    .reduce((s, t) => s + t.amount_minor, 0);

  const prevMonthExpense = transactions
    .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.local_date >= prevMonthStart && t.local_date <= prevMonthEnd && (!t.currency || t.currency === currency))
    .reduce((s, t) => s + t.amount_minor, 0);

  const expenseDeltaPct = prevMonthExpense > 0
    ? Math.round(((monthlyExpense - prevMonthExpense) / prevMonthExpense) * 100)
    : null;

  // 50/30/20 breakdown
  const basisIncome = settings?.basis_income_minor || 0;
  const incomeBase = monthlyIncome > 0 ? monthlyIncome : basisIncome;

  const needsSpend = transactions
    .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.need_want === 'NEED' && t.local_date >= currentMonthStart && t.local_date <= currentMonthEnd && (!t.currency || t.currency === currency))
    .reduce((s, t) => s + t.amount_minor, 0);
  const wantsSpend = transactions
    .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.need_want === 'WANT' && t.local_date >= currentMonthStart && t.local_date <= currentMonthEnd && (!t.currency || t.currency === currency))
    .reduce((s, t) => s + t.amount_minor, 0);
  const savingsSpend = transactions
    .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.need_want === 'SAVING' && t.local_date >= currentMonthStart && t.local_date <= currentMonthEnd && (!t.currency || t.currency === currency))
    .reduce((s, t) => s + t.amount_minor, 0);

  const monthNetSurplus = monthlyIncome - monthlyExpense;
  const savingsRatePct = monthlyIncome > 0 ? Math.round((monthNetSurplus / monthlyIncome) * 100) : 0;
  const surplusToPace = monthNetSurplus > 0 ? monthNetSurplus : 0;
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysRemaining = daysInMonth - now.getDate() + 1;
  const dailyBudget = daysRemaining > 0 ? Math.floor(surplusToPace / daysRemaining) : 0;

  const todayStr = format(now, 'yyyy-MM-dd');
  const todayExpense = transactions
    .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.local_date === todayStr && (!t.currency || t.currency === currency))
    .reduce((s, t) => s + t.amount_minor, 0);

  const next14DaysStr = format(addDays(now, 14), 'yyyy-MM-dd');
  const upcomingBills = useMemo(() => {
    return (recurringTxns || [])
      .filter(r => r.type === 'EXPENSE' && r.active && r.next_run_date >= todayStr && r.next_run_date <= next14DaysStr)
      .map(r => ({
        ...r,
        categoryName: getCategoryDisplayName(r.category_id, categories),
      }));
  }, [recurringTxns, todayStr, next14DaysStr, categories]);

  const upcomingBillsTotal = upcomingBills.reduce((s, r) => s + r.amount_minor, 0);
  const hasBillShortfall = upcomingBillsTotal > 0 && liquidBalance < upcomingBillsTotal;

  // Historical Area Trend (filtered to primary currency with exact minor unit scaling)
  const currencyDivisor = Math.pow(10, getCurrencyInfo(currency).minorUnit);
  const trendData = useMemo(() => {
    const months = [];
    for (let i = chartMonths - 1; i >= 0; i--) {
      const d = subMonths(selectedDateObj, i);
      const mStart = format(startOfMonth(d), 'yyyy-MM-dd');
      const mEnd = format(endOfMonth(d), 'yyyy-MM-dd');
      const label = format(d, 'MMM');
      const income = transactions
        .filter(t => t.type === 'INCOME' && !t.deleted_at && t.local_date >= mStart && t.local_date <= mEnd && (!t.currency || t.currency === currency))
        .reduce((s, t) => s + t.amount_minor, 0);
      const expense = transactions
        .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.local_date >= mStart && t.local_date <= mEnd && (!t.currency || t.currency === currency))
        .reduce((s, t) => s + t.amount_minor, 0);
      months.push({ month: label, income: income / currencyDivisor, expense: expense / currencyDivisor });
    }
    return months;
  }, [transactions, selectedDateObj, chartMonths, currency, currencyDivisor]);

  const hasChartData = trendData.some(d => d.income > 0 || d.expense > 0);

  // Top Category Spending
  const topCategories = useMemo(() => {
    const catMap = new Map<string, number>();
    transactions
      .filter(t => t.type === 'EXPENSE' && !t.deleted_at && t.local_date >= currentMonthStart && t.local_date <= currentMonthEnd && t.category_id && (!t.currency || t.currency === currency))
      .forEach(t => catMap.set(t.category_id!, (catMap.get(t.category_id!) || 0) + t.amount_minor));
    return Array.from(catMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([catId, total]) => ({
        id: catId,
        name: getCategoryDisplayName(catId, categories),
        emoji: getCategoryEmoji(catId, categories),
        amount: total,
        pct: monthlyExpense > 0 ? Math.round((total / monthlyExpense) * 100) : 0,
      }));
  }, [transactions, categories, currentMonthStart, currentMonthEnd, monthlyExpense]);

  const recentTxns = useMemo(
    () => transactions.filter(t => !t.deleted_at).slice(0, 6),
    [transactions]
  );

  if (loading && accounts.length === 0 && transactions.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div className="skeleton-shimmer" style={{ height: 56 }} />
        <div className="bento-grid">
          <div className="col-span-5"><div className="skeleton-shimmer" style={{ height: 244 }} /></div>
          <div className="col-span-7">
            <div className="metric-grid-2">
              <div className="skeleton-shimmer" style={{ height: 114 }} />
              <div className="skeleton-shimmer" style={{ height: 114 }} />
              <div className="skeleton-shimmer" style={{ height: 114 }} />
              <div className="skeleton-shimmer" style={{ height: 114 }} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Welcome & Period Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-tertiary)' }}>
            {greeting}, {userName}
          </div>
          <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.7rem', fontWeight: 800, letterSpacing: '-0.025em', color: 'var(--text-primary)' }}>
            Financial Overview
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '4px 10px' }}>
            <Calendar size={14} style={{ color: 'var(--accent-primary)' }} />
            <input
              type="month"
              aria-label="Reporting month"
              value={selectedMonth}
              onChange={e => e.target.value && setSelectedMonth(e.target.value)}
              style={{ border: 'none', background: 'transparent', padding: '4px 2px', minHeight: 30, fontSize: '0.84rem', fontWeight: 600, width: 'auto' }}
            />
          </div>

          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/accounts')}>
            <Wallet size={14} /> Accounts
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/plans')}>
            <Target size={14} /> Budgets
          </button>
          {onOpenNewTxn && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onOpenNewTxn}>
              <Plus size={14} /> Add Transaction
            </button>
          )}
        </div>
      </div>

      {/* First-Time User Onboarding Hero */}
      {accounts.length === 0 && (
        <div
          className="fintech-card animate-pop"
          style={{
            background: 'linear-gradient(135deg, var(--accent-primary-dim) 0%, var(--accent-blue-dim) 100%)',
            borderColor: 'var(--accent-primary)',
            padding: '24px 26px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 18 }}>
            <div style={{ maxWidth: 620 }}>
              <span className="badge badge-purple" style={{ marginBottom: 10 }}>
                <Sparkles size={12} /> Get Started
              </span>
              <h2 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)', marginBottom: 6 }}>
                Set up your first account in WealthOS
              </h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.55 }}>
                Your financial vault starts clean today. Add a bank account, UPI wallet, or cash account to track real-time balances, cash flow, and monthly budgets.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary btn-md" onClick={() => navigate('/accounts')}>
                <Plus size={16} /> Add First Account
              </button>
              {onOpenNewTxn && (
                <button type="button" className="btn btn-secondary btn-md" onClick={onOpenNewTxn}>
                  <Zap size={15} /> Quick Entry
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Salary Window Banner */}
      {isSalaryWindowActive && (
        <div
          className="fintech-card"
          style={{
            padding: '14px 20px',
            background: 'var(--accent-mint-dim)',
            borderColor: 'var(--accent-mint)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text-primary)' }}>
              Salary Window Active — First 48-Hour Protocol
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Route your emergency reserve, SIPs, and weekly UPI allowance before discretionary spending begins.
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setShowPaydayWizard(true)}>
            Launch Payday Wizard
          </button>
        </div>
      )}

      {/* Survival Mode Banner */}
      {isSurvivalMode && (
        <div
          className="fintech-card"
          style={{
            padding: '14px 20px',
            background: 'var(--accent-danger-dim)',
            borderColor: 'var(--accent-danger)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--accent-danger)' }}>
              Survival Mode Active — Liquid Balance Below Critical Threshold
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              Daily discretionary allowance capped at {formatMoney(survivalDailyCapPaise || 0, currency, masked)}/day until next salary.
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-danger" onClick={() => navigate('/ledger')}>
            Review Leaks
          </button>
        </div>
      )}

      {/* Upcoming Bills Banner */}
      {upcomingBillsTotal > 0 && (
        <div
          className="fintech-card"
          style={{
            padding: '14px 20px',
            background: hasBillShortfall ? 'var(--accent-danger-dim)' : 'var(--bg-card)',
            borderColor: hasBillShortfall ? 'var(--accent-danger)' : 'var(--border-color)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.92rem', color: hasBillShortfall ? 'var(--accent-danger)' : 'var(--text-primary)' }}>
              {hasBillShortfall
                ? `Upcoming Bills Shortfall: ${formatMoney(upcomingBillsTotal, currency, masked)} due in 14 days`
                : `Upcoming Bills: ${formatMoney(upcomingBillsTotal, currency, masked)} due in the next 14 days`}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              {hasBillShortfall
                ? `Shortfall of ${formatMoney(upcomingBillsTotal - liquidBalance, currency, masked)} against liquid balance (${formatMoney(liquidBalance, currency, masked)}).`
                : `Liquid balance (${formatMoney(liquidBalance, currency, masked)}) covers all ${upcomingBills.length} scheduled bill(s).`}
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => navigate('/plans')}>
            View Schedule
          </button>
        </div>
      )}

      {/* Hero Row: Vault Card + 4 Primary KPIs */}
      <div className="bento-grid">
        <div className="col-span-5">
          <HoloCard3D
            netWorth={netWorth}
            liquidBalance={liquidBalance}
            userName={userName}
            currency={currency}
            masked={masked}
            accountCount={accounts.length}
            onToggleMask={() => updateSettings({ mask_amounts: !masked })}
          />
        </div>

        <div className="col-span-7">
          <div className="metric-grid-2">
            {/* Monthly Income */}
            <div className="fintech-card" style={{ padding: 18 }}>
              <div className="stat-label">
                <span>Monthly Income</span>
                <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-mint-dim)', color: 'var(--accent-mint)' }}>
                  <ArrowDownRight size={16} />
                </div>
              </div>
              <div className="stat-value" style={{ color: 'var(--accent-mint)' }}>
                +{formatMoney(monthlyIncome, currency, masked)}
              </div>
              <div className="stat-trend positive">
                <TrendingUp size={13} /> {format(selectedDateObj, 'MMMM yyyy')}
              </div>
            </div>

            {/* Monthly Expenses */}
            <div className="fintech-card" style={{ padding: 18 }}>
              <div className="stat-label">
                <span>Monthly Expenses</span>
                <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)' }}>
                  <ArrowUpRight size={16} />
                </div>
              </div>
              <div className="stat-value" style={{ color: 'var(--accent-danger)' }}>
                -{formatMoney(monthlyExpense, currency, masked)}
              </div>
              <div className="stat-trend" style={{ color: expenseDeltaPct !== null && expenseDeltaPct > 0 ? 'var(--accent-danger)' : 'var(--accent-mint)' }}>
                <TrendingDown size={13} />
                {expenseDeltaPct !== null
                  ? `${expenseDeltaPct > 0 ? '+' : ''}${expenseDeltaPct}% vs ${format(prevMonthDateObj, 'MMM')}`
                  : 'Recorded outflows'}
              </div>
            </div>

            {/* Net Savings & Daily Pace */}
            <div className="fintech-card" style={{ padding: 18 }}>
              <div className="stat-label">
                <span>Net Monthly Savings</span>
                <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-blue-dim)', color: 'var(--accent-blue)' }}>
                  <Zap size={16} />
                </div>
              </div>
              <div className="stat-value" style={{ color: monthNetSurplus >= 0 ? 'var(--accent-blue)' : 'var(--accent-danger)' }}>
                {formatMoney(monthNetSurplus, currency, masked)}
              </div>
              <div className="stat-trend neutral">
                {monthlyIncome > 0
                  ? `${savingsRatePct}% savings rate · ~${formatMoney(dailyBudget, currency, masked)}/day left`
                  : `Today's spend: ${formatMoney(todayExpense, currency, masked)}`}
              </div>
            </div>

            {/* 50/30/20 Budget Guide */}
            <div className="fintech-card" style={{ padding: 18 }}>
              <div className="stat-label" style={{ marginBottom: 8 }}>
                <span>Budget Guide (50/30/20)</span>
                <div className="cyber-icon-badge" style={{ width: 32, height: 32, background: 'var(--accent-primary-dim)', color: 'var(--accent-primary)' }}>
                  <PieIcon size={16} />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {[
                  { label: 'Needs', spend: needsSpend, target: settings?.needs_pct ?? 50, color: 'var(--accent-blue)' },
                  { label: 'Wants', spend: wantsSpend, target: settings?.wants_pct ?? 30, color: 'var(--accent-primary)' },
                  { label: 'Savings', spend: savingsSpend, target: settings?.savings_pct ?? 20, color: 'var(--accent-mint)' },
                ].map(item => {
                  const pct = incomeBase > 0 ? Math.round((item.spend / incomeBase) * 100) : 0;
                  return (
                    <div key={item.label}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--text-secondary)', marginBottom: 3 }}>
                        <span style={{ fontWeight: 600 }}>{item.label}: {pct}%</span>
                        <span>Target {item.target}%</span>
                      </div>
                      <div className="cyber-progress-track" style={{ height: 5 }}>
                        <div className="cyber-progress-fill" style={{ width: `${Math.min(100, pct)}%`, background: item.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Analytics Row: Cashflow Trend + Top Categories */}
      <div className="bento-grid">
        <div className="col-span-8">
          <div className="fintech-card" style={{ height: '100%' }}>
            <div className="cyber-header" style={{ flexWrap: 'wrap' }}>
              <div className="cyber-title-group">
                <div className="cyber-icon-badge" style={{ background: 'var(--accent-primary-dim)', color: 'var(--accent-primary)' }}>
                  <TrendingUp size={18} />
                </div>
                <div>
                  <div className="cyber-title">Income vs Spending Cash Flow</div>
                  <div className="cyber-subtitle">Last {chartMonths} months ending {format(selectedDateObj, 'MMM yyyy')}</div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', gap: 4, background: 'var(--bg-secondary)', padding: 3, borderRadius: 'var(--radius-pill)', border: '1px solid var(--border-color)' }}>
                  {([3, 6] as const).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setChartMonths(m)}
                      className={`btn btn-xs ${chartMonths === m ? 'btn-primary' : 'btn-ghost'}`}
                      style={{ borderRadius: 'var(--radius-pill)', border: 'none' }}
                    >
                      {m}M
                    </button>
                  ))}
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/insights')}>
                  Insights <ChevronRight size={14} />
                </button>
              </div>
            </div>

            {hasChartData ? (
              <>
                <div style={{ display: 'flex', gap: 18, marginBottom: 10, fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--accent-mint)' }} /> Income
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--accent-danger)' }} /> Expenses
                  </span>
                </div>
                <div style={{ height: 248, width: '100%' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendData} margin={{ top: 8, right: 12, left: 6, bottom: 0 }}>
                      <defs>
                        <linearGradient id="incomeGrad2" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#38D9A9" stopOpacity={0.32} />
                          <stop offset="95%" stopColor="#38D9A9" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="expenseGrad2" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#F43F5E" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#F43F5E" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                      <XAxis dataKey="month" tick={{ fill: 'var(--text-tertiary)', fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis
                        width={62}
                        tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(val: number) => {
                          const sym = getCurrencyInfo(currency).symbol;
                          return val >= 1000 ? `${sym}${(val / 1000).toFixed(0)}k` : `${sym}${val}`;
                        }}
                      />
                      <Tooltip
                        contentStyle={{
                          background: 'var(--tooltip-bg)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 12,
                          color: 'var(--text-primary)',
                          boxShadow: 'var(--shadow-md)',
                          fontSize: 12,
                        }}
                        labelStyle={{ color: 'var(--text-primary)', fontWeight: 700, marginBottom: 4 }}
                        formatter={(val: any) => formatMoney(Math.round(Number(val || 0) * currencyDivisor), currency, masked)}
                      />
                      <Area type="monotone" dataKey="income" stroke="var(--accent-mint)" strokeWidth={2.5} fill="url(#incomeGrad2)" name="Income" />
                      <Area type="monotone" dataKey="expense" stroke="var(--accent-danger)" strokeWidth={2.5} fill="url(#expenseGrad2)" name="Expense" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: '64px 20px', color: 'var(--text-tertiary)' }}>
                <TrendingUp size={30} style={{ marginBottom: 8, opacity: 0.5 }} />
                <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>No Cash Flow Data Yet</div>
                <p style={{ fontSize: '0.82rem' }}>Add income or expenses to visualize your monthly trends.</p>
              </div>
            )}
          </div>
        </div>

        {/* Top Spending Categories */}
        <div className="col-span-4">
          <div className="fintech-card" style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div className="cyber-header">
                <div className="cyber-title-group">
                  <div className="cyber-icon-badge" style={{ background: 'var(--accent-orange-dim)', color: 'var(--accent-orange)' }}>
                    <PieIcon size={18} />
                  </div>
                  <div>
                    <div className="cyber-title">Top Categories</div>
                    <div className="cyber-subtitle">{format(selectedDateObj, 'MMMM yyyy')} spending</div>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {topCategories.map((item, i) => {
                  const palette = ['var(--accent-primary)', 'var(--accent-blue)', 'var(--accent-mint)', 'var(--accent-orange)', 'var(--accent-danger)'];
                  const barColor = palette[i % palette.length];
                  return (
                    <div key={item.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem', marginBottom: 5, gap: 8 }}>
                        <span style={{ fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.name}
                        </span>
                        <span className="tabular-nums" style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', flexShrink: 0 }}>
                          {item.pct}% · {formatMoney(item.amount, currency, masked)}
                        </span>
                      </div>
                      <div className="cyber-progress-track" style={{ height: 6 }}>
                        <div className="cyber-progress-fill" style={{ width: `${item.pct}%`, background: barColor }} />
                      </div>
                    </div>
                  );
                })}

                {topCategories.length === 0 && (
                  <div style={{ textAlign: 'center', padding: '36px 0', color: 'var(--text-tertiary)', fontSize: '0.84rem' }}>
                    No expenses recorded for {format(selectedDateObj, 'MMMM yyyy')}
                  </div>
                )}
              </div>
            </div>

            {onOpenNewTxn && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenNewTxn} style={{ marginTop: 18, width: '100%' }}>
                <Plus size={14} /> Log Expense
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Recent Transactions + Upcoming / Goals */}
      <div className="bento-grid">
        <div className="col-span-8">
          <div className="fintech-card" style={{ height: '100%' }}>
            <div className="cyber-header">
              <div className="cyber-title-group">
                <div className="cyber-icon-badge" style={{ background: 'var(--accent-blue-dim)', color: 'var(--accent-blue)' }}>
                  <Clock size={18} />
                </div>
                <div>
                  <div className="cyber-title">Recent Transactions</div>
                  <div className="cyber-subtitle">Latest activity across all accounts</div>
                </div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/ledger')}>
                View All <ChevronRight size={14} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {recentTxns.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px 16px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px dashed var(--border-color)' }}>
                  <Clock size={26} style={{ color: 'var(--accent-primary)', opacity: 0.75, marginBottom: 8 }} />
                  <div style={{ fontSize: '0.94rem', fontWeight: 700, color: 'var(--text-primary)' }}>No Transactions Yet</div>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)', margin: '4px auto 14px auto', maxWidth: 400 }}>
                    Record your first expense, income, or account transfer to start tracking cash flow.
                  </p>
                  {onOpenNewTxn && (
                    <button type="button" className="btn btn-primary btn-sm" onClick={onOpenNewTxn}>
                      <Plus size={14} /> Add Transaction
                    </button>
                  )}
                </div>
              ) : (
                recentTxns.map(txn => {
                  const isExpense = txn.type === 'EXPENSE';
                  const isIncome = txn.type === 'INCOME';
                  const sign = isExpense ? '-' : isIncome ? '+' : '';
                  const amountColor = isExpense ? 'var(--accent-danger)' : isIncome ? 'var(--accent-mint)' : 'var(--accent-blue)';
                  const bgColor = isExpense ? 'var(--accent-danger-dim)' : isIncome ? 'var(--accent-mint-dim)' : 'var(--accent-blue-dim)';
                  const accountName = accounts.find(a => a.id === txn.account_id)?.name || 'Account';

                  return (
                    <div
                      key={txn.id}
                      onClick={() => navigate('/ledger')}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '11px 14px',
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-md)',
                        cursor: 'pointer',
                        transition: 'border-color 0.15s ease, background 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        <div
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 11,
                            background: bgColor,
                            color: amountColor,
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
                            <ArrowUpRight size={17} />
                          ) : isIncome ? (
                            <ArrowDownRight size={17} />
                          ) : (
                            <ArrowLeftRight size={17} />
                          )}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {txn.merchant || txn.description || getCategoryDisplayName(txn.category_id, categories)}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{txn.local_date}</span>
                            <span>•</span>
                            <span>{accountName}</span>
                            {txn.need_want && (
                              <span className={`badge ${txn.need_want === 'NEED' ? 'badge-cyan' : txn.need_want === 'WANT' ? 'badge-purple' : 'badge-green'}`} style={{ padding: '1px 7px', fontSize: '0.66rem' }}>
                                {txn.need_want}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        className="tabular-nums"
                        style={{
                          fontFamily: 'var(--font-outfit)',
                          fontWeight: 700,
                          fontSize: '1rem',
                          color: amountColor,
                          flexShrink: 0,
                        }}
                      >
                        {sign}{formatMoney(txn.amount_minor, txn.currency || currency, masked)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Upcoming Commitments & Goals Snapshot */}
        <div className="col-span-4">
          <div className="fintech-card" style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div className="cyber-header">
                <div className="cyber-title-group">
                  <div className="cyber-icon-badge" style={{ background: 'var(--accent-mint-dim)', color: 'var(--accent-mint)' }}>
                    <Target size={18} />
                  </div>
                  <div>
                    <div className="cyber-title">Upcoming &amp; Goals</div>
                    <div className="cyber-subtitle">Next 14 days bills &amp; active targets</div>
                  </div>
                </div>
              </div>

              {upcomingBills.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
                    Scheduled Bills ({upcomingBills.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {upcomingBills.slice(0, 3).map(bill => (
                      <div
                        key={bill.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '9px 12px',
                          background: 'var(--bg-secondary)',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {bill.description || bill.categoryName}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Due {bill.next_run_date}</div>
                        </div>
                        <div className="tabular-nums" style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--accent-orange)' }}>
                          {formatMoney(bill.amount_minor, bill.currency || currency, masked)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
                  Active Goals ({goals.length})
                </div>
                {goals.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {goals.slice(0, 3).map(goal => {
                      const pct = goal.target_amount_minor > 0
                        ? Math.min(100, Math.round((goal.current_amount_minor / goal.target_amount_minor) * 100))
                        : 0;
                      return (
                        <div key={goal.id} style={{ padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', marginBottom: 5 }}>
                            <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{goal.name}</span>
                            <span className="tabular-nums" style={{ fontWeight: 700, color: 'var(--accent-mint)' }}>{pct}%</span>
                          </div>
                          <div className="cyber-progress-track" style={{ height: 6 }}>
                            <div className="cyber-progress-fill" style={{ width: `${pct}%`, background: 'var(--accent-mint)' }} />
                          </div>
                          <div className="tabular-nums" style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
                            {formatMoney(goal.current_amount_minor, currency, masked)} of {formatMoney(goal.target_amount_minor, currency, masked)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div style={{ padding: '16px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem', color: 'var(--text-tertiary)', textAlign: 'center' }}>
                    No savings goals yet. Set one in Plans &amp; Budgets.
                  </div>
                )}
              </div>
            </div>

            <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/plans')} style={{ marginTop: 16, width: '100%' }}>
              Manage Plans &amp; Goals <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {showPaydayWizard && <PaydayWizardModal onClose={() => setShowPaydayWizard(false)} />}
    </div>
  );
}

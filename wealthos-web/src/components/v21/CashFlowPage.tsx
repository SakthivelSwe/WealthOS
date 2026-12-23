import { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, getCurrencyInfo } from '../../types';
import { computeCashFlowForecast, type ForecastScenario } from '../../lib/cashFlowForecast';
import { localDateIso } from '../../lib/backupRestore';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { AlertTriangle, Calendar, Info, TrendingDown, TrendingUp } from 'lucide-react';

export function CashFlowPage() {
  const {
    accounts,
    recurringTxns,
    debts,
    goals,
    lifeEvents,
    lifeEventExpenses,
    lifeEventPayments,
    settings,
    financialProfile,
  } = useData();

  const currency = settings?.currency || 'INR';
  const currencyInfo = getCurrencyInfo(currency);
  const divisor = Math.pow(10, currencyInfo.minorUnit);
  const masked = settings?.mask_amounts || false;

  const [scenario, setScenario] = useState<ForecastScenario>('EXPECTED');
  const [horizonDays, setHorizonDays] = useState<number>(90);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('ALL');
  const [excludeUncertain, setExcludeUncertain] = useState<boolean>(false);
  const [excludePlannedEvents, setExcludePlannedEvents] = useState<boolean>(false);

  const matchingAccounts = useMemo(
    () => accounts.filter(a => !a.archived && a.currency === currency),
    [accounts, currency]
  );

  const forecast = useMemo(() => {
    const todayYmd = localDateIso();
    const liquidTypes = new Set(['BANK', 'CASH', 'UPI_WALLET', 'SAVINGS']);
    const scopedAcct = selectedAccountId !== 'ALL' ? matchingAccounts.find(a => a.id === selectedAccountId) : null;
    const openingMinor = scopedAcct
      ? (scopedAcct.current_balance_minor ?? scopedAcct.opening_balance_minor ?? 0)
      : matchingAccounts
          .filter(a => liquidTypes.has(a.type))
          .reduce((s, a) => s + (a.current_balance_minor ?? a.opening_balance_minor ?? 0), 0);

    const activeEvents = lifeEvents.filter(e => !e.deleted_at && e.status === 'ACTIVE' && e.currency === currency);
    const eventObligations = activeEvents.flatMap(ev =>
      lifeEventExpenses
        .filter(ex => ex.event_id === ev.id && !ex.deleted_at && ex.due_date && !['CANCELLED', 'REFUNDED'].includes(ex.status))
        .map(ex => {
          const paid = lifeEventPayments
            .filter(p => p.expense_id === ex.id && !p.deleted_at)
            .reduce((s, p) => s + (p.payment_kind === 'REFUND' ? -p.amount_minor : p.amount_minor), 0);
          const target = ex.agreed_minor > 0 ? ex.agreed_minor : ex.estimated_minor;
          const remaining = Math.max(0, target - paid);
          return {
            id: ex.id,
            title: `${ev.name}: ${ex.title}`,
            remainingPayableMinor: remaining,
            currency: ev.currency,
            dueDate: ex.due_date!,
            isPlannedOnly: !ex.is_actual && ex.agreed_minor <= 0,
          };
        })
        .filter(o => o.remainingPayableMinor > 0)
    );

    return computeCashFlowForecast({
      todayYmd,
      horizonDays,
      currency,
      openingLiquidBalanceMinor: openingMinor,
      expectedSalaryMonthlyMinor: settings?.basis_income_minor || 0,
      salaryDayOfMonth: financialProfile?.payday_window_start_day ?? 1,
      salaryIsUncertain: financialProfile?.income_schedule_type === 'IRREGULAR',
      recurringRules: recurringTxns
        .filter(r => !r.deleted_at)
        .map(r => ({
          id: r.id,
          title: r.description || 'Recurring Item',
          type: r.type,
          amountMinor: r.amount_minor,
          currency: r.currency,
          accountId: r.account_id,
          frequency: r.frequency,
          nextRunDate: r.next_run_date,
          active: r.active,
          archived: Boolean(r.archived),
        })),
      debts: debts.map(d => ({
        id: d.id,
        name: d.name,
        monthlyEmiMinor: d.expected_monthly_payment_minor || 0,
        currency: d.currency,
        dueDayOfMonth: 5,
        archived: d.archived,
      })),
      savingsRules: goals.map(g => ({
        id: g.id,
        name: g.name,
        monthlyContributionMinor: g.planned_monthly_contribution_minor || 0,
        currency: g.currency,
        dayOfMonth: 10,
        archived: g.archived,
        affectsSelectedPool: scopedAcct !== null,
      })),
      eventObligations,
      scenario,
      excludeUncertainForecasts: excludeUncertain,
      excludePlannedOnlyEvents: excludePlannedEvents,
      accountScopeId: scopedAcct ? scopedAcct.id : null,
    });
  }, [
    matchingAccounts,
    selectedAccountId,
    horizonDays,
    currency,
    settings?.basis_income_minor,
    financialProfile,
    recurringTxns,
    debts,
    goals,
    lifeEvents,
    lifeEventExpenses,
    lifeEventPayments,
    scenario,
    excludeUncertain,
    excludePlannedEvents,
  ]);

  const chartData = useMemo(
    () =>
      forecast.timeline.map(pt => ({
        date: pt.dateYmd.slice(5),
        balance: pt.projectedBalanceMinor / divisor,
      })),
    [forecast.timeline, divisor]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.8rem', fontWeight: 800, margin: 0 }}>
            Cash-Flow Forecasting
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
            Deterministic runway projection from recurring bills, salary, EMIs, and Life Event obligations ({currency})
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="cyber-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Forecast scenario">
            {(['CONSERVATIVE', 'EXPECTED', 'OPTIMISTIC'] as ForecastScenario[]).map(sc => (
              <button
                key={sc}
                type="button"
                className={`btn btn-sm ${scenario === sc ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setScenario(sc)}
              >
                {sc.charAt(0) + sc.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="group" aria-label="Forecast horizon">
            {[
              { days: 30, label: '30 Days' },
              { days: 90, label: '90 Days' },
              { days: 180, label: '6 Months' },
              { days: 365, label: '12 Months' },
            ].map(h => (
              <button
                key={h.days}
                type="button"
                className={`btn btn-sm ${horizonDays === h.days ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setHorizonDays(h.days)}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 220 }}>
            <label htmlFor="cf-account-scope" className="form-label" style={{ marginBottom: 4 }}>Account Scope</label>
            <select id="cf-account-scope" value={selectedAccountId} onChange={e => setSelectedAccountId(e.target.value)}>
              <option value="ALL">All Liquid Accounts ({currency})</option>
              {matchingAccounts.map(a => (
                <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
              ))}
            </select>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={excludeUncertain} onChange={e => setExcludeUncertain(e.target.checked)} />
            <span>Exclude uncertain forecasts</span>
          </label>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', cursor: 'pointer' }}>
            <input type="checkbox" checked={excludePlannedEvents} onChange={e => setExcludePlannedEvents(e.target.checked)} />
            <span>Exclude planned-only Life Event estimates</span>
          </label>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="bento-grid">
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">Opening Cash Available</div>
            <div className="stat-value">{formatMoney(forecast.openingBalanceMinor, currency, masked)}</div>
            <div className="stat-trend neutral">Verified current ledger cash</div>
          </div>
        </div>
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">
              <span>Expected Inflows</span>
              <TrendingUp size={15} style={{ color: 'var(--accent-mint)' }} />
            </div>
            <div className="stat-value" style={{ color: 'var(--accent-mint)' }}>
              {formatMoney(forecast.totalExpectedIncomeMinor, currency, masked)}
            </div>
            <div className="stat-trend neutral">Future projected credits</div>
          </div>
        </div>
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">
              <span>Expected Outflows</span>
              <TrendingDown size={15} style={{ color: 'var(--accent-danger)' }} />
            </div>
            <div className="stat-value" style={{ color: 'var(--accent-danger)' }}>
              {formatMoney(forecast.totalExpectedExpenseMinor, currency, masked)}
            </div>
            <div className="stat-trend neutral">Bills, EMIs &amp; obligations</div>
          </div>
        </div>
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">Projected Closing</div>
            <div className="stat-value" style={{ color: forecast.closingBalanceMinor >= 0 ? 'var(--accent-blue)' : 'var(--accent-danger)' }}>
              {formatMoney(forecast.closingBalanceMinor, currency, masked)}
            </div>
            <div className="stat-trend neutral">
              Lowest: {formatMoney(forecast.lowestBalanceMinor, currency, masked)} ({forecast.lowestBalanceDateYmd})
            </div>
          </div>
        </div>
      </div>

      {forecast.hasNegativeRisk && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-danger-dim)',
            border: '1px solid var(--accent-danger)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <AlertTriangle size={18} style={{ color: 'var(--accent-danger)', flexShrink: 0 }} />
          <div style={{ fontSize: '0.85rem' }}>
            <strong>Projected Low/Negative Balance:</strong> Balance dips to{' '}
            {formatMoney(forecast.lowestBalanceMinor, currency, masked)} starting around {forecast.firstNegativeDateYmd}.
          </div>
        </div>
      )}

      {/* Timeline Chart */}
      <div className="cyber-card">
        <div className="cyber-header">
          <div className="cyber-title-group">
            <div className="cyber-icon-badge" style={{ background: 'var(--accent-primary-dim)', color: 'var(--accent-primary)' }}>
              <Calendar size={18} />
            </div>
            <div>
              <div className="cyber-title">Projected Cash Runway ({horizonDays} Days)</div>
              <div className="cyber-subtitle">Scenario: {scenario} · Opening balance excludes unreceived income</div>
            </div>
          </div>
        </div>
        <div style={{ height: 260, width: '100%' }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 6, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
              <XAxis dataKey="date" tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis
                width={66}
                tick={{ fill: 'var(--text-tertiary)', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v: number) => `${currencyInfo.symbol}${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
              />
              <Tooltip
                contentStyle={{ background: 'var(--tooltip-bg)', border: '1px solid var(--border-color)', borderRadius: 10, fontSize: 12 }}
                formatter={(v: any) => formatMoney(Math.round(Number(v || 0) * divisor), currency, masked)}
              />
              <Area type="monotone" dataKey="balance" stroke="var(--accent-primary)" strokeWidth={2.4} fill="var(--accent-primary-dim)" name="Projected Balance" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Upcoming Obligations */}
      <div className="cyber-card">
        <div className="cyber-header">
          <div className="cyber-title-group">
            <div>
              <div className="cyber-title">Scheduled Cash Movements ({forecast.items.length})</div>
              <div className="cyber-subtitle">Ordered chronologically across the forecast window</div>
            </div>
          </div>
        </div>

        {forecast.items.length === 0 ? (
          <div style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.85rem' }}>
            No scheduled income or expense events fall within the next {horizonDays} days.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Description</th>
                  <th>Kind</th>
                  <th style={{ textAlign: 'right' }}>Impact</th>
                </tr>
              </thead>
              <tbody>
                {forecast.items.slice(0, 60).map(item => (
                  <tr key={`${item.sourceId}_${item.dateYmd}`}>
                    <td className="tabular-nums">{item.dateYmd}</td>
                    <td>{item.title}{item.isUncertain ? ' (Uncertain)' : ''}</td>
                    <td><span className="badge badge-cyan">{item.kind.replace(/_/g, ' ')}</span></td>
                    <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: item.isCredit ? 'var(--accent-mint)' : 'var(--accent-danger)' }}>
                      {item.isCredit ? '+' : '-'}{formatMoney(item.amountMinor, currency, masked)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Assumptions & Disclaimer */}
      <div
        style={{
          padding: 14,
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          fontSize: '0.8rem',
          color: 'var(--text-secondary)',
          display: 'flex',
          gap: 10,
          alignItems: 'flex-start',
        }}
      >
        <Info size={16} style={{ color: 'var(--accent-blue)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong style={{ color: 'var(--text-primary)' }}>Disclosure &amp; Assumptions:</strong> {forecast.disclaimer}{' '}
          {forecast.assumptions.join(' · ')}
        </div>
      </div>
    </div>
  );
}

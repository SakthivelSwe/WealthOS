import React, { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, getCurrencyInfo, type LifeEvent } from '../../types';
import { buildCategoryBudgetReport } from '../../lib/lifeEvents';
import { localDateIso } from '../../lib/backupRestore';
import { useIsMobile } from './ConfirmDialog';
import { Download, Printer, Calendar, AlertTriangle } from 'lucide-react';

interface Props {
  event: LifeEvent;
  masked: boolean;
}

function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  if (/^[\s\u0000-\u001F]*[=+\-@]|^[\t\r\n]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function LifeEventsReportsTab({ event, masked }: Props) {
  const {
    lifeEventDates,
    lifeEventCategories,
    lifeEventCategoryBudgets,
    lifeEventExpenses,
    lifeEventPayments,
  } = useData();

  const cur = event.currency || 'INR';
  const minorUnit = getCurrencyInfo(cur).minorUnit;
  const divisor = Math.pow(10, minorUnit);
  const isMobile = useIsMobile(680);

  const [monthFilter, setMonthFilter] = useState<string>('ALL');

  const eventDates = useMemo(
    () =>
      lifeEventDates
        .filter(d => d.event_id === event.id && !d.deleted_at)
        .sort((a, b) => a.event_date.localeCompare(b.event_date)),
    [lifeEventDates, event.id]
  );

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    lifeEventExpenses
      .filter(e => e.event_id === event.id && !e.deleted_at)
      .forEach(e => {
        const dt = e.expense_date || e.due_date;
        if (dt && dt.length >= 7) set.add(dt.slice(0, 7));
      });
    return Array.from(set).sort();
  }, [lifeEventExpenses, event.id]);

  const reportRows = useMemo(() => {
    const filteredExpenses = lifeEventExpenses
      .filter(e => e.event_id === event.id && !e.deleted_at)
      .filter(e => {
        if (monthFilter === 'ALL') return true;
        const dt = e.expense_date || e.due_date || '';
        return dt.startsWith(monthFilter);
      })
      .map(e => ({
        id: e.id,
        categoryId: e.category_id,
        vendorId: e.vendor_id,
        title: e.title,
        estimatedMinor: e.estimated_minor,
        agreedMinor: e.agreed_minor,
        status: e.status,
        dueDate: e.due_date,
        isActual: e.is_actual,
        deletedAt: e.deleted_at,
      }));

    const filteredPayments = lifeEventPayments
      .filter(p => p.event_id === event.id && !p.deleted_at)
      .filter(p => (monthFilter === 'ALL' ? true : p.payment_date.startsWith(monthFilter)))
      .map(p => ({
        id: p.id,
        expenseId: p.expense_id,
        paymentKind: p.payment_kind,
        amountMinor: p.amount_minor,
        paymentDate: p.payment_date,
        deletedAt: p.deleted_at,
      }));

    const budgets = lifeEventCategoryBudgets
      .filter(b => b.event_id === event.id)
      .map(b => ({ categoryId: b.category_id, allocatedMinor: b.allocated_minor }));

    return buildCategoryBudgetReport(budgets, filteredExpenses, filteredPayments).map(r => {
      const cat = lifeEventCategories.find(c => c.id === r.categoryId);
      return {
        ...r,
        groupCode: cat?.group_code || 'OTHER',
        categoryName: cat?.name || r.categoryId,
      };
    });
  }, [lifeEventExpenses, lifeEventPayments, lifeEventCategoryBudgets, lifeEventCategories, event.id, monthFilter]);

  const totals = useMemo(() => {
    return reportRows.reduce(
      (acc, r) => ({
        budgeted: acc.budgeted + r.budgetedMinor,
        paid: acc.paid + r.paidMinor,
        committed: acc.committed + r.committedMinor,
        planned: acc.planned + r.plannedOnlyMinor,
        variance: acc.variance + r.varianceMinor,
      }),
      { budgeted: 0, paid: 0, committed: 0, planned: 0, variance: 0 }
    );
  }, [reportRows]);

  const handleExportCsv = () => {
    const headers = [
      'Event',
      'MonthFilter',
      'Group',
      'Category',
      'Budgeted',
      'PlannedOnly',
      'Committed',
      'Paid',
      'Outstanding',
      'ProjectedTotal',
      'Variance',
      'UtilizationPct',
      'Overspent',
    ];
    const rows = reportRows.map(r => [
      event.name,
      monthFilter,
      r.groupCode,
      r.categoryName,
      (r.budgetedMinor / divisor).toFixed(minorUnit),
      (r.plannedOnlyMinor / divisor).toFixed(minorUnit),
      (r.committedMinor / divisor).toFixed(minorUnit),
      (r.paidMinor / divisor).toFixed(minorUnit),
      (r.outstandingMinor / divisor).toFixed(minorUnit),
      (r.projectedTotalMinor / divisor).toFixed(minorUnit),
      (r.varianceMinor / divisor).toFixed(minorUnit),
      `${r.utilizationPct}%`,
      r.isOverspent ? 'YES' : 'NO',
    ]);
    const csv = [headers, ...rows].map(row => row.map(sanitizeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wealthos-event-report-${localDateIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Event Timeline */}
      <div className="cyber-card" style={{ padding: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Calendar size={18} style={{ color: 'var(--accent-primary)' }} />
          <h3 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, margin: 0 }}>Event Milestones &amp; Timeline</h3>
        </div>
        {eventDates.length === 0 && !event.primary_date ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
            No milestone dates configured yet. Use &quot;Edit Plan&quot; to add Engagement, Wedding, Reception, or custom dates.
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {event.primary_date && (
              <div style={{ padding: '10px 14px', borderRadius: 12, background: 'var(--accent-primary-dim)', border: '1px solid var(--accent-primary)' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--accent-secondary)', letterSpacing: '0.03em' }}>PRIMARY EVENT DATE</div>
                <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, marginTop: 2 }}>{event.primary_date}</div>
              </div>
            )}
            {eventDates.map(d => (
              <div key={d.id} style={{ padding: '10px 14px', borderRadius: 12, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-primary)' }}>{d.label}</div>
                <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.86rem', color: 'var(--accent-blue)', marginTop: 2 }}>{d.event_date}</div>
                {d.notes && <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', marginTop: 2 }}>{d.notes}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Budget vs Actual Report Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, margin: 0 }}>Budget vs Actual Category Report</h3>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
            Reconciles budgeted allocations against committed, paid, and remaining amounts.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select value={monthFilter} onChange={e => setMonthFilter(e.target.value)} aria-label="Filter report by month" style={{ width: 'auto', minWidth: 130, minHeight: 34, padding: '6px 32px 6px 10px', fontSize: '0.8rem' }}>
            <option value="ALL">All Months</option>
            {availableMonths.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleExportCsv} disabled={reportRows.length === 0}>
            <Download size={14} /> Export CSV
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()}>
            <Printer size={14} /> Print / PDF
          </button>
        </div>
      </div>

      {reportRows.length === 0 ? (
        <div className="cyber-card" style={{ padding: 34, textAlign: 'center', color: 'var(--text-tertiary)' }}>
          Allocate category budgets or add expenses to generate your Budget vs Actual report.
        </div>
      ) : isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {reportRows.map(r => (
            <div key={r.categoryId} className="cyber-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{r.categoryName}</div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>{r.groupCode}</div>
                </div>
                <span className={`badge ${r.isOverspent || r.isUnbudgetedSpend ? 'badge-rose' : r.utilizationPct >= 85 ? 'badge-amber' : 'badge-green'}`}>
                  {r.isOverspent && <AlertTriangle size={11} style={{ marginRight: 3 }} />}
                  {r.isUnbudgetedSpend ? 'Unbudgeted' : `${r.utilizationPct}%`}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, padding: 10, borderRadius: 10, background: 'var(--bg-secondary)', fontSize: '0.8rem' }}>
                <div><span style={{ color: 'var(--text-tertiary)', fontSize: '0.7rem', display: 'block' }}>Budget</span><strong className="tabular-nums" style={{ fontFamily: 'var(--font-mono)' }}>{formatMoney(r.budgetedMinor, cur, masked)}</strong></div>
                <div><span style={{ color: 'var(--text-tertiary)', fontSize: '0.7rem', display: 'block' }}>Paid</span><strong className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-mint)' }}>{formatMoney(r.paidMinor, cur, masked)}</strong></div>
                <div><span style={{ color: 'var(--text-tertiary)', fontSize: '0.7rem', display: 'block' }}>Committed</span><strong className="tabular-nums" style={{ fontFamily: 'var(--font-mono)' }}>{formatMoney(r.committedMinor, cur, masked)}</strong></div>
                <div><span style={{ color: 'var(--text-tertiary)', fontSize: '0.7rem', display: 'block' }}>Variance</span><strong className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', color: r.varianceMinor < 0 ? 'var(--accent-danger)' : 'var(--accent-mint)' }}>{r.varianceMinor < 0 ? '-' : '+'}{formatMoney(Math.abs(r.varianceMinor), cur, masked)}</strong></div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="cyber-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', fontSize: '0.73rem', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>
                  <th style={{ padding: '12px 16px' }}>Category</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Budget</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Paid</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Committed</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Planned</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Variance</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Utilization</th>
                </tr>
              </thead>
              <tbody>
                {reportRows.map(r => (
                  <tr key={r.categoryId} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{r.categoryName}</div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>{r.groupCode}</div>
                    </td>
                    <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{formatMoney(r.budgetedMinor, cur, masked)}</td>
                    <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', color: 'var(--accent-mint)' }}>{formatMoney(r.paidMinor, cur, masked)}</td>
                    <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{formatMoney(r.committedMinor, cur, masked)}</td>
                    <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>{formatMoney(r.plannedOnlyMinor, cur, masked)}</td>
                    <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: r.varianceMinor < 0 ? 'var(--accent-danger)' : 'var(--accent-mint)' }}>
                      {r.varianceMinor < 0 ? '-' : '+'}{formatMoney(Math.abs(r.varianceMinor), cur, masked)}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      <span className={`badge ${r.isOverspent || r.isUnbudgetedSpend ? 'badge-rose' : r.utilizationPct >= 85 ? 'badge-amber' : 'badge-green'}`}>
                        {r.isOverspent && <AlertTriangle size={11} style={{ marginRight: 4 }} />}
                        {r.isUnbudgetedSpend ? 'Unbudgeted' : `${r.utilizationPct}%`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: 'var(--bg-secondary)', fontWeight: 800, fontSize: '0.84rem' }}>
                  <td style={{ padding: '12px 16px' }}>Total ({reportRows.length} categories)</td>
                  <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{formatMoney(totals.budgeted, cur, masked)}</td>
                  <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', color: 'var(--accent-mint)' }}>{formatMoney(totals.paid, cur, masked)}</td>
                  <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{formatMoney(totals.committed, cur, masked)}</td>
                  <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', color: 'var(--text-tertiary)' }}>{formatMoney(totals.planned, cur, masked)}</td>
                  <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', color: totals.variance < 0 ? 'var(--accent-danger)' : 'var(--accent-mint)' }}>
                    {totals.variance < 0 ? '-' : '+'}{formatMoney(Math.abs(totals.variance), cur, masked)}
                  </td>
                  <td style={{ padding: '12px 16px', textAlign: 'right' }}>—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

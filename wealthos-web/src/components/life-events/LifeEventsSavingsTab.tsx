import React, { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, parseMoney, type LifeEvent, type LifeEventSavingsAllocation } from '../../types';
import { type MarriageDashboardSummary } from '../../lib/lifeEvents';
import { localDateIso } from '../../lib/backupRestore';
import { ConfirmDialog, responsiveGridStyle, useEscapeKey, useIsMobile } from './ConfirmDialog';
import { Plus, Trash2, ArrowRightLeft, AlertTriangle, CheckCircle2, X, AlertCircle } from 'lucide-react';

interface Props {
  event: LifeEvent;
  dashboard: MarriageDashboardSummary;
  masked: boolean;
}

export function LifeEventsSavingsTab({ event, dashboard, masked }: Props) {
  const {
    accounts,
    goals,
    lifeEventSavingsAllocations,
    recordLifeEventSavingsAllocation,
    deleteLifeEventSavingsAllocation,
  } = useData();

  const cur = event.currency || 'INR';
  const isMobile = useIsMobile(640);

  const [showModal, setShowModal] = useState(false);
  const [month, setMonth] = useState(localDateIso().slice(0, 7));
  const [planned, setPlanned] = useState('');
  const [actualSaved, setActualSaved] = useState('');
  const [fromAcctId, setFromAcctId] = useState('');
  const [toAcctId, setToAcctId] = useState(event.linked_account_id || '');
  const [goalId, setGoalId] = useState(event.linked_goal_id || '');
  const [allocDate, setAllocDate] = useState(localDateIso());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<LifeEventSavingsAllocation | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEscapeKey(showModal && !saving, () => setShowModal(false));

  const items = useMemo(
    () =>
      lifeEventSavingsAllocations
        .filter(s => s.event_id === event.id && !s.deleted_at)
        .sort((a, b) => a.month.localeCompare(b.month)),
    [lifeEventSavingsAllocations, event.id]
  );

  const openAdd = () => {
    setMonth(localDateIso().slice(0, 7));
    setPlanned('');
    setActualSaved('');
    setFromAcctId(accounts[0]?.id || '');
    setToAcctId(event.linked_account_id || accounts[1]?.id || '');
    setGoalId(event.linked_goal_id || '');
    setAllocDate(localDateIso());
    setNotes('');
    setError('');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const plannedMinor = parseMoney(planned || '0', cur);
    const actualMinor = parseMoney(actualSaved || '0', cur);
    if (plannedMinor < 0 || actualMinor < 0) {
      setError('Amounts cannot be negative.');
      return;
    }
    if (plannedMinor === 0 && actualMinor === 0) {
      setError('Enter a planned target or actual saved amount.');
      return;
    }
    if (fromAcctId && toAcctId && fromAcctId === toAcctId) {
      setError('Source and destination accounts must be different for an internal savings transfer.');
      return;
    }
    setSaving(true);
    try {
      const nowTs = Date.now();
      await recordLifeEventSavingsAllocation(
        {
          id: `lesav_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
          event_id: event.id,
          month,
          planned_minor: plannedMinor,
          actual_saved_minor: actualMinor,
          from_account_id: fromAcctId || null,
          to_account_id: toAcctId || null,
          goal_id: goalId || null,
          txn_id: null,
          allocation_date: allocDate || null,
          notes: notes.trim() || null,
          created_at: nowTs,
          updated_at: nowTs,
          deleted_at: null,
        },
        event
      );
      setShowModal(false);
    } catch (err: any) {
      setError(err?.message || 'Could not save allocation.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteLifeEventSavingsAllocation(deleteTarget.id);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const gapExplanation = useMemo(() => {
    if (dashboard.estimatedBudgetMinor === 0) {
      return 'Estimated budget is 0 — set an event budget to compute monthly savings targets.';
    }
    if (dashboard.remainingFundingGapMinor === 0) {
      return dashboard.fundingSurplusMinor > 0
        ? `Fully funded with a ${formatMoney(dashboard.fundingSurplusMinor, cur, masked)} surplus above budget.`
        : 'Fully funded! Confirmed savings and received contributions cover 100% of your estimated budget.';
    }
    if (dashboard.countdown.isPastDue) {
      return `Target date has passed. Full remaining gap (${formatMoney(dashboard.remainingFundingGapMinor, cur, masked)}) is due immediately.`;
    }
    if (dashboard.countdown.remainingSavingMonths === 0) {
      return `Less than 1 full month remains. Full remaining gap (${formatMoney(dashboard.remainingFundingGapMinor, cur, masked)}) is required immediately.`;
    }
    return `${formatMoney(dashboard.remainingFundingGapMinor, cur, masked)} ÷ ${dashboard.countdown.remainingSavingMonths} months = ${formatMoney(dashboard.requiredMonthlySavingsMinor, cur, masked)}/month.`;
  }, [dashboard, cur, masked]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, margin: 0 }}>Monthly Savings Planner</h3>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', margin: '2px 0 0 0' }}>
            {gapExplanation}
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
          <Plus size={15} /> Log Monthly Target / Transfer
        </button>
      </div>

      <div style={responsiveGridStyle(200, 12)}>
        <div className="cyber-card" style={{ padding: 16 }}>
          <div className="stat-label">Remaining Funding Gap</div>
          <div className="stat-value tabular-nums" style={{ color: dashboard.remainingFundingGapMinor > 0 ? 'var(--accent-orange)' : 'var(--accent-mint)' }}>
            {formatMoney(dashboard.remainingFundingGapMinor, cur, masked)}
          </div>
        </div>
        <div className="cyber-card" style={{ padding: 16 }}>
          <div className="stat-label">Required Monthly Savings</div>
          <div className="stat-value tabular-nums" style={{ color: 'var(--accent-blue)' }}>
            {formatMoney(dashboard.requiredMonthlySavingsMinor, cur, masked)}
          </div>
        </div>
        <div className="cyber-card" style={{ padding: 16 }}>
          <div className="stat-label">Declared Monthly Capacity</div>
          <div className="stat-value tabular-nums">
            {formatMoney(event.monthly_saving_capacity_minor, cur, masked)}
          </div>
          {event.monthly_saving_capacity_minor > 0 && dashboard.requiredMonthlySavingsMinor > event.monthly_saving_capacity_minor && (
            <div className="stat-trend negative">
              <AlertTriangle size={12} /> Shortfall vs target capacity
            </div>
          )}
          {event.monthly_saving_capacity_minor >= dashboard.requiredMonthlySavingsMinor && dashboard.remainingFundingGapMinor > 0 && (
            <div className="stat-trend positive">
              <CheckCircle2 size={12} /> Achievable within capacity
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, padding: '10px 14px', borderRadius: 'var(--radius-md)', background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
        <ArrowRightLeft size={16} style={{ color: 'var(--accent-mint)', flexShrink: 0, marginTop: 2 }} />
        <span>
          Internal transfers between your own accounts are posted as <strong>TRANSFER</strong> ledger entries and are never counted as income or expenses.
        </span>
      </div>

      {items.length === 0 ? (
        <div className="cyber-card" style={{ padding: 34, textAlign: 'center', color: 'var(--text-tertiary)' }}>
          <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>No monthly savings allocations logged yet</div>
          <div style={{ fontSize: '0.84rem', marginBottom: 14 }}>Record monthly targets and internal account transfers to track your savings pace.</div>
          <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
            <Plus size={14} /> Log First Allocation
          </button>
        </div>
      ) : isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map(s => {
            const pct = s.planned_minor > 0 ? Math.min(100, Math.round((s.actual_saved_minor * 100) / s.planned_minor)) : s.actual_saved_minor > 0 ? 100 : 0;
            return (
              <div key={s.id} className="cyber-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800 }}>{s.month}</span>
                  <button type="button" className="icon-pill-btn" style={{ height: 30, minWidth: 30 }} onClick={() => setDeleteTarget(s)} aria-label={`Delete allocation ${s.month}`}>
                    <Trash2 size={13} style={{ color: 'var(--accent-danger)' }} />
                  </button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Planned</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{formatMoney(s.planned_minor, cur, masked)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Actual Saved</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-mint)' }}>{formatMoney(s.actual_saved_minor, cur, masked)}</div>
                  </div>
                </div>
                <div className="cyber-progress-track">
                  <div className="cyber-progress-fill" style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--accent-mint)' : 'var(--accent-primary)' }} />
                </div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>
                  {s.txn_id ? 'Internal Account Transfer' : 'Planner Log'}
                  {s.notes ? ` • ${s.notes}` : ''}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="cyber-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 620 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', fontSize: '0.73rem', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>
                  <th style={{ padding: '12px 16px' }}>Month</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Planned Target</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Actual Saved</th>
                  <th style={{ padding: '12px 12px', width: 120 }}>Progress</th>
                  <th style={{ padding: '12px 12px' }}>Transfer / Goal</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map(s => {
                  const pct = s.planned_minor > 0 ? Math.min(100, Math.round((s.actual_saved_minor * 100) / s.planned_minor)) : s.actual_saved_minor > 0 ? 100 : 0;
                  return (
                    <tr key={s.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '12px 16px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{s.month}</td>
                      <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{formatMoney(s.planned_minor, cur, masked)}</td>
                      <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-mint)' }}>
                        {formatMoney(s.actual_saved_minor, cur, masked)}
                      </td>
                      <td style={{ padding: '12px 12px' }}>
                        <div className="cyber-progress-track">
                          <div className="cyber-progress-fill" style={{ width: `${pct}%`, background: pct >= 100 ? 'var(--accent-mint)' : 'var(--accent-primary)' }} />
                        </div>
                      </td>
                      <td style={{ padding: '12px 12px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {s.txn_id ? 'Internal Account Transfer' : 'Planner Log'}
                        {s.notes ? ` • ${s.notes}` : ''}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                        <button type="button" className="icon-pill-btn" onClick={() => setDeleteTarget(s)} aria-label={`Delete allocation ${s.month}`}>
                          <Trash2 size={14} style={{ color: 'var(--accent-danger)' }} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Savings Allocation?"
        message={`Remove the savings allocation for ${deleteTarget?.month || ''}?`}
        confirmLabel="Remove"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {showModal && (
        <div className="modal-overlay" onClick={() => !saving && setShowModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="le-savings-modal-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-savings-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>
                Log Monthly Savings &amp; Transfer
              </h2>
              <button type="button" className="icon-pill-btn" onClick={() => setShowModal(false)} aria-label="Close savings modal"><X size={16} /></button>
            </div>
            {error && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} /> {error}
              </div>
            )}
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-sav-month">Month (YYYY-MM)</label>
                  <input id="le-sav-month" type="month" value={month} onChange={e => setMonth(e.target.value)} required />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-sav-date">Transfer Date</label>
                  <input id="le-sav-date" type="date" value={allocDate} onChange={e => setAllocDate(e.target.value)} />
                </div>
              </div>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-sav-plan">Planned Target ({cur})</label>
                  <input id="le-sav-plan" inputMode="decimal" value={planned} onChange={e => setPlanned(e.target.value)} placeholder="e.g. 25000" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-sav-act">Actual Saved ({cur})</label>
                  <input id="le-sav-act" inputMode="decimal" value={actualSaved} onChange={e => setActualSaved(e.target.value)} placeholder="e.g. 25000" />
                </div>
              </div>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-sav-from">From Account (Optional)</label>
                  <select id="le-sav-from" value={fromAcctId} onChange={e => setFromAcctId(e.target.value)}>
                    <option value="">None (planner only)</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-sav-to">To Dedicated Savings</label>
                  <select id="le-sav-to" value={toAcctId} onChange={e => setToAcctId(e.target.value)}>
                    <option value="">None (planner only)</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </select>
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-sav-goal">Link to Savings Goal (Optional)</label>
                <select id="le-sav-goal" value={goalId} onChange={e => setGoalId(e.target.value)}>
                  <option value="">None</option>
                  {goals.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-sav-notes">Notes</label>
                <input id="le-sav-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Monthly savings transfer" />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save Allocation'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

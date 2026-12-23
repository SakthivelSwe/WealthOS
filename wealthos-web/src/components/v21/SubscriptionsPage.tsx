import { useEffect, useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, parseMoney, minorToInputString } from '../../types';
import { summarizeSubscriptions } from '../../lib/subscriptions';
import { localDateIso } from '../../lib/backupRestore';
import { Archive, CalendarClock, Edit2, PauseCircle, PlayCircle, Plus, Repeat, Trash2, X } from 'lucide-react';

export function SubscriptionsPage() {
  const { recurringTxns, accounts, settings, addRecurring, updateRecurring, deleteRecurring } = useData();
  const currency = settings?.currency || 'INR';
  const masked = settings?.mask_amounts || false;
  const activeAccounts = useMemo(() => accounts.filter(a => !a.archived), [accounts]);

  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [frequency, setFrequency] = useState<'DAILY' | 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY'>('MONTHLY');
  const [nextRunDate, setNextRunDate] = useState(localDateIso());
  const [renewalDate, setRenewalDate] = useState('');
  const [reminderDays, setReminderDays] = useState('3');
  const [accountId, setAccountId] = useState(() => activeAccounts[0]?.id || '');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!showModal) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !submitting) setShowModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showModal, submitting]);

  const overview = useMemo(
    () =>
      summarizeSubscriptions(
        recurringTxns
          .filter(r => !r.deleted_at)
          .map(r => ({
            id: r.id,
            title: r.description || 'Subscription',
            type: r.type,
            amountMinor: r.amount_minor,
            currency: r.currency,
            frequency: r.frequency,
            nextRunDate: r.next_run_date,
            renewalDate: r.renewal_date ?? null,
            active: r.active,
            archived: Boolean(r.archived),
            reminderDaysBefore: r.reminder_days_before ?? 3,
            cancellationNotes: r.cancellation_notes ?? null,
          })),
        new Set<string>(),
        localDateIso(),
        currency
      ),
    [recurringTxns, currency]
  );

  const openNew = () => {
    setEditingId(null);
    setTitle('');
    setAmountStr('');
    setFrequency('MONTHLY');
    setNextRunDate(localDateIso());
    setRenewalDate('');
    setReminderDays('3');
    setAccountId(activeAccounts[0]?.id || '');
    setNotes('');
    setFormError('');
    setShowModal(true);
  };

  const openEdit = (id: string) => {
    const rec = recurringTxns.find(r => r.id === id);
    if (!rec) return;
    setEditingId(rec.id);
    setTitle(rec.description || '');
    setAmountStr(minorToInputString(rec.amount_minor, rec.currency));
    setFrequency((rec.frequency as any) || 'MONTHLY');
    setNextRunDate(rec.next_run_date);
    setRenewalDate(rec.renewal_date || '');
    setReminderDays(String(rec.reminder_days_before ?? 3));
    setAccountId(rec.account_id);
    setNotes(rec.cancellation_notes || '');
    setFormError('');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const amt = parseMoney(amountStr, currency);
    if (!title.trim()) {
      setFormError('Subscription or bill title is required.');
      return;
    }
    if (amt <= 0) {
      setFormError('Enter an amount greater than zero.');
      return;
    }
    if (!accountId) {
      setFormError('Select a linked payment account.');
      return;
    }
    setSubmitting(true);
    try {
      const nowTs = Date.now();
      if (editingId) {
        await updateRecurring(editingId, {
          description: title.trim(),
          amount_minor: amt,
          frequency,
          next_run_date: nextRunDate,
          renewal_date: renewalDate || null,
          reminder_days_before: Math.max(0, parseInt(reminderDays, 10) || 3),
          account_id: accountId,
          cancellation_notes: notes.trim() || null,
        });
      } else {
        await addRecurring({
          id: `recur_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'EXPENSE',
          amount_minor: amt,
          currency,
          account_id: accountId,
          category_id: 'cat_utilities',
          description: title.trim(),
          frequency,
          next_run_date: nextRunDate,
          active: true,
          created_at: nowTs,
          updated_at: nowTs,
          renewal_date: renewalDate || null,
          reminder_days_before: Math.max(0, parseInt(reminderDays, 10) || 3),
          cancellation_notes: notes.trim() || null,
          archived: false,
          price_history: [],
          deleted_at: null,
        });
      }
      setShowModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to save subscription.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.8rem', fontWeight: 800, margin: 0 }}>
            Recurring Bills &amp; Subscriptions
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
            Track normalized monthly/annual commitments, renewal reminders, price changes, and cancellation notes
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
          <Plus size={15} /> Add Subscription / Bill
        </button>
      </div>

      {/* Overview Stats */}
      <div className="bento-grid">
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">Monthly Normalized</div>
            <div className="stat-value" style={{ color: 'var(--accent-primary)' }}>
              {formatMoney(overview.totalMonthlyNormalizedExpenseMinor, currency, masked)}
            </div>
            <div className="stat-trend neutral">Active bills in {currency}</div>
          </div>
        </div>
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">Annualized Outflow</div>
            <div className="stat-value" style={{ color: 'var(--accent-danger)' }}>
              {formatMoney(overview.totalAnnualNormalizedExpenseMinor, currency, masked)}
            </div>
            <div className="stat-trend neutral">Projected 12-month cost</div>
          </div>
        </div>
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">Upcoming This Month</div>
            <div className="stat-value">{formatMoney(overview.upcomingThisMonthMinor, currency, masked)}</div>
            <div className="stat-trend neutral">Planned unpaid obligations</div>
          </div>
        </div>
        <div className="col-span-3">
          <div className="cyber-card">
            <div className="stat-label">Subscriptions Listed</div>
            <div className="stat-value">{overview.items.length}</div>
            <div className="stat-trend neutral">Active, paused &amp; archived</div>
          </div>
        </div>
      </div>

      {/* Directory */}
      <div className="cyber-card">
        <div className="cyber-header">
          <div className="cyber-title-group">
            <div className="cyber-icon-badge" style={{ background: 'var(--accent-primary-dim)', color: 'var(--accent-primary)' }}>
              <CalendarClock size={18} />
            </div>
            <div>
              <div className="cyber-title">Subscription &amp; Bill Calendar</div>
              <div className="cyber-subtitle">Pause or archive without erasing historical records</div>
            </div>
          </div>
        </div>

        {overview.items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-tertiary)', fontSize: '0.86rem' }}>
            <Repeat size={28} style={{ opacity: 0.4, marginBottom: 8 }} />
            <div>No recurring bills or subscriptions configured in {currency} yet.</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {overview.items.map(({ record, status, normalizedMonthlyMinor, normalizedAnnualMinor }) => {
              const rawRec = recurringTxns.find(x => x.id === record.id);
              const history = rawRec?.price_history || [];
              return (
                <div
                  key={record.id}
                  style={{
                    padding: '14px 16px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 12,
                  }}
                >
                  <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: '0.95rem' }}>{record.title}</strong>
                      <span className={`badge ${status === 'DUE_SOON' || status === 'OVERDUE' ? 'badge-amber' : status === 'ARCHIVED' ? 'badge-red' : 'badge-cyan'}`}>
                        {status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
                      Next due: {record.nextRunDate} · {record.frequency}
                      {record.renewalDate ? ` · Renewal: ${record.renewalDate}` : ''}
                      {` · Reminds ${record.reminderDaysBefore}d before`}
                    </div>
                    {record.cancellationNotes && (
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 3 }}>
                        Note: {record.cancellationNotes}
                      </div>
                    )}
                    {history.length > 0 && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--accent-orange)', marginTop: 3 }}>
                        Price change history: {history.length} revision(s) recorded
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '1rem' }}>
                        {formatMoney(record.amountMinor, currency, masked)}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>
                        ~{formatMoney(normalizedMonthlyMinor, currency, masked)}/mo · {formatMoney(normalizedAnnualMinor, currency, masked)}/yr
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 4 }}>
                      <button type="button" className="icon-pill-btn" aria-label={`Edit ${record.title}`} onClick={() => openEdit(record.id)}>
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-pill-btn"
                        aria-label={record.active ? `Pause ${record.title}` : `Resume ${record.title}`}
                        onClick={() => updateRecurring(record.id, { active: !record.active })}
                      >
                        {record.active ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
                      </button>
                      <button
                        type="button"
                        className="icon-pill-btn"
                        aria-label={record.archived ? `Unarchive ${record.title}` : `Archive ${record.title}`}
                        onClick={() => updateRecurring(record.id, { archived: !record.archived })}
                      >
                        <Archive size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-pill-btn"
                        aria-label={`Delete ${record.title}`}
                        onClick={() => deleteRecurring(record.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => !submitting && setShowModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-label={editingId ? 'Edit subscription' : 'Add subscription'} onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, fontSize: '1.2rem', margin: 0 }}>
                {editingId ? 'Edit Subscription / Bill' : 'Add Subscription / Bill'}
              </h2>
              <button type="button" className="icon-pill-btn" aria-label="Close modal" onClick={() => !submitting && setShowModal(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSave}>
              {formError && (
                <div role="alert" style={{ padding: '8px 12px', marginBottom: 12, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                  {formError}
                </div>
              )}
              <div className="form-group">
                <label htmlFor="sub-title" className="form-label">Name *</label>
                <input id="sub-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Broadband Fiber / Netflix" required autoFocus />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label htmlFor="sub-amount" className="form-label">Amount ({currency}) *</label>
                  <input id="sub-amount" type="text" inputMode="decimal" value={amountStr} onChange={e => setAmountStr(e.target.value)} placeholder="799" required />
                </div>
                <div className="form-group">
                  <label htmlFor="sub-freq" className="form-label">Frequency *</label>
                  <select id="sub-freq" value={frequency} onChange={e => setFrequency(e.target.value as any)}>
                    <option value="MONTHLY">Monthly</option>
                    <option value="QUARTERLY">Quarterly</option>
                    <option value="YEARLY">Yearly</option>
                    <option value="WEEKLY">Weekly</option>
                    <option value="DAILY">Daily</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label htmlFor="sub-next" className="form-label">Next Due Date *</label>
                  <input id="sub-next" type="date" value={nextRunDate} onChange={e => setNextRunDate(e.target.value)} required />
                </div>
                <div className="form-group">
                  <label htmlFor="sub-renewal" className="form-label">Renewal Date</label>
                  <input id="sub-renewal" type="date" value={renewalDate} onChange={e => setRenewalDate(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label htmlFor="sub-acct" className="form-label">Payment Account *</label>
                  <select id="sub-acct" value={accountId} onChange={e => setAccountId(e.target.value)}>
                    {activeAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="sub-rem" className="form-label">Remind Days Before</label>
                  <input id="sub-rem" type="number" min={0} max={30} value={reminderDays} onChange={e => setReminderDays(e.target.value)} />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="sub-notes" className="form-label">Cancellation Notes (Optional)</label>
                <input id="sub-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="e.g. Cancel 48h prior in provider portal" />
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)} style={{ flex: 1 }}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting} style={{ flex: 2 }}>
                  {submitting ? 'Saving...' : 'Save Subscription'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import {
  formatMoney,
  parseMoney,
  type LifeEvent,
  type LifeEventContribution,
  type DbContributionStatus,
} from '../../types';
import { localDateIso } from '../../lib/backupRestore';
import { ConfirmDialog, minorToInputValue, responsiveGridStyle, useEscapeKey, useIsMobile } from './ConfirmDialog';
import { Plus, Edit3, Trash2, X, Info, AlertCircle } from 'lucide-react';

interface Props {
  event: LifeEvent;
  masked: boolean;
}

export function LifeEventsContributionsTab({ event, masked }: Props) {
  const { accounts, lifeEventContributions, upsertLifeEventContribution, deleteLifeEventContribution } = useData();
  const cur = event.currency || 'INR';
  const isMobile = useIsMobile(640);

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<LifeEventContribution | null>(null);
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [expected, setExpected] = useState('');
  const [received, setReceived] = useState('');
  const [status, setStatus] = useState<DbContributionStatus>('EXPECTED');
  const [date, setDate] = useState(localDateIso());
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<LifeEventContribution | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEscapeKey(showModal && !saving, () => setShowModal(false));

  const items = useMemo(
    () => lifeEventContributions.filter(c => c.event_id === event.id && !c.deleted_at),
    [lifeEventContributions, event.id]
  );

  const totals = useMemo(() => {
    let expectedTotal = 0;
    let receivedTotal = 0;
    for (const c of items) {
      if (c.status !== 'WAIVED') expectedTotal += c.expected_minor;
      receivedTotal += c.received_minor;
    }
    return {
      expectedTotal,
      receivedTotal,
      pendingExpected: Math.max(0, expectedTotal - receivedTotal),
    };
  }, [items]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setRelationship('');
    setExpected('');
    setReceived('0');
    setStatus('EXPECTED');
    setDate(localDateIso());
    setMethod('BANK_TRANSFER');
    setAccountId('');
    setNotes('');
    setFormError('');
    setShowModal(true);
  };

  const openEdit = (c: LifeEventContribution) => {
    setEditing(c);
    setName(c.contributor_name);
    setRelationship(c.relationship_label || '');
    setExpected(minorToInputValue(c.expected_minor, cur) || '0');
    setReceived(minorToInputValue(c.received_minor, cur) || '0');
    setStatus(c.status);
    setDate(c.contribution_date || localDateIso());
    setMethod(c.method || 'BANK_TRANSFER');
    setAccountId(c.account_id || '');
    setNotes(c.notes || '');
    setFormError('');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim()) {
      setFormError('Contributor name is required.');
      return;
    }
    const expMinor = parseMoney(expected || '0', cur);
    const recMinor = parseMoney(received || '0', cur);
    if (expMinor < 0 || recMinor < 0) {
      setFormError('Amounts cannot be negative.');
      return;
    }
    if (expMinor === 0 && recMinor === 0) {
      setFormError('Enter an expected or received contribution amount.');
      return;
    }
    setSaving(true);
    try {
      const nowTs = Date.now();
      let nextStatus = status;
      if (recMinor > 0 && expMinor > 0 && recMinor >= expMinor) nextStatus = 'RECEIVED';
      else if (recMinor > 0 && nextStatus === 'EXPECTED') nextStatus = 'PARTIAL';

      await upsertLifeEventContribution(
        {
          id: editing?.id || `lecon_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
          event_id: event.id,
          contributor_name: name.trim(),
          relationship_label: relationship.trim() || null,
          expected_minor: expMinor,
          received_minor: recMinor,
          contribution_date: date || null,
          method: method || null,
          account_id: accountId || null,
          txn_id: editing?.txn_id ?? null,
          status: nextStatus,
          notes: notes.trim() || null,
          created_at: editing?.created_at ?? nowTs,
          updated_at: nowTs,
          deleted_at: null,
        },
        event,
        recMinor > 0 ? accountId || null : null
      );
      setShowModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Could not save contribution.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteLifeEventContribution(deleteTarget.id);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const badgeCls = (s: DbContributionStatus) =>
    s === 'RECEIVED' ? 'badge-green' : s === 'PARTIAL' ? 'badge-amber' : s === 'WAIVED' ? 'badge-rose' : 'badge-cyan';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, margin: 0 }}>Family &amp; Contributor Tracking</h3>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', margin: '2px 0 0 0' }}>
            Multiple contributions from the same contributor are supported.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
          <Plus size={15} /> Add Contribution
        </button>
      </div>

      <div style={{ display: 'flex', gap: 10, padding: '10px 14px', borderRadius: 'var(--radius-md)', background: 'var(--accent-blue-dim)', border: '1px solid rgba(69,183,232,0.3)', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
        <Info size={16} style={{ color: 'var(--accent-blue)', flexShrink: 0, marginTop: 2 }} />
        <span>
          <strong>Accounting Rule:</strong> Expected contributions are never counted as available cash. Only <strong>received &amp; reconciled</strong> contributions reduce your funding gap.
        </span>
      </div>

      <div style={responsiveGridStyle(200, 12)}>
        <div className="cyber-card" style={{ padding: 16 }}>
          <div className="stat-label">Received (Confirmed Cash)</div>
          <div className="stat-value tabular-nums" style={{ color: 'var(--accent-mint)' }}>
            {formatMoney(totals.receivedTotal, cur, masked)}
          </div>
        </div>
        <div className="cyber-card" style={{ padding: 16 }}>
          <div className="stat-label">Pending Expected (Excluded)</div>
          <div className="stat-value tabular-nums" style={{ color: 'var(--accent-orange)' }}>
            {formatMoney(totals.pendingExpected, cur, masked)}
          </div>
        </div>
        <div className="cyber-card" style={{ padding: 16 }}>
          <div className="stat-label">Total Pledged (Non-Waived)</div>
          <div className="stat-value tabular-nums">
            {formatMoney(totals.expectedTotal, cur, masked)}
          </div>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="cyber-card" style={{ padding: 34, textAlign: 'center', color: 'var(--text-tertiary)' }}>
          <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>No family contributions recorded yet</div>
          <div style={{ fontSize: '0.84rem', marginBottom: 14 }}>
            Track pledged vs received support from family members without inflating available cash early.
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
            <Plus size={14} /> Add First Contribution
          </button>
        </div>
      ) : isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map(c => (
            <div key={c.id} className="cyber-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{c.contributor_name}</div>
                  {c.relationship_label && <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{c.relationship_label}</div>}
                </div>
                <span className={`badge ${badgeCls(c.status)}`}>{c.status}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, padding: 10, borderRadius: 10, background: 'var(--bg-secondary)' }}>
                <div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Expected</div>
                  <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{formatMoney(c.expected_minor, cur, masked)}</div>
                </div>
                <div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Received</div>
                  <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-mint)' }}>{formatMoney(c.received_minor, cur, masked)}</div>
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>
                  {c.contribution_date || '—'} {c.method ? `• ${c.method}` : ''}
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="icon-pill-btn" style={{ height: 30, minWidth: 30 }} onClick={() => openEdit(c)} aria-label={`Edit ${c.contributor_name}`}><Edit3 size={13} /></button>
                  <button type="button" className="icon-pill-btn" style={{ height: 30, minWidth: 30 }} onClick={() => setDeleteTarget(c)} aria-label={`Delete ${c.contributor_name}`}>
                    <Trash2 size={13} style={{ color: 'var(--accent-danger)' }} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="cyber-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', fontSize: '0.73rem', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>
                  <th style={{ padding: '12px 16px' }}>Contributor</th>
                  <th style={{ padding: '12px 12px' }}>Status</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Expected</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Received</th>
                  <th style={{ padding: '12px 12px' }}>Date / Method</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map(c => (
                  <tr key={c.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{c.contributor_name}</div>
                      {c.relationship_label && <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{c.relationship_label}</div>}
                    </td>
                    <td style={{ padding: '12px 12px' }}>
                      <span className={`badge ${badgeCls(c.status)}`}>{c.status}</span>
                    </td>
                    <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>{formatMoney(c.expected_minor, cur, masked)}</td>
                    <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-mint)' }}>
                      {formatMoney(c.received_minor, cur, masked)}
                    </td>
                    <td style={{ padding: '12px 12px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {c.contribution_date || '—'} {c.method ? `• ${c.method}` : ''} {c.txn_id ? '• Ledger' : ''}
                    </td>
                    <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 4 }}>
                        <button type="button" className="icon-pill-btn" onClick={() => openEdit(c)} aria-label={`Edit ${c.contributor_name}`}><Edit3 size={14} /></button>
                        <button type="button" className="icon-pill-btn" onClick={() => setDeleteTarget(c)} aria-label={`Delete ${c.contributor_name}`}>
                          <Trash2 size={14} style={{ color: 'var(--accent-danger)' }} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Contribution?"
        message={`Remove contribution record from "${deleteTarget?.contributor_name || ''}"? Any linked ledger income entry will also be reversed.`}
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {showModal && (
        <div className="modal-overlay" onClick={() => !saving && setShowModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="le-contrib-modal-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-contrib-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>
                {editing ? 'Edit Contribution' : 'Add Family Contribution'}
              </h2>
              <button type="button" className="icon-pill-btn" onClick={() => setShowModal(false)} aria-label="Close contribution modal"><X size={16} /></button>
            </div>
            {formError && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} /> {formError}
              </div>
            )}
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-name">Contributor Name *</label>
                  <input id="le-con-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Parents / Uncle" required />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-rel">Label / Relation</label>
                  <input id="le-con-rel" value={relationship} onChange={e => setRelationship(e.target.value)} placeholder="Optional" />
                </div>
              </div>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-exp">Expected Amount ({cur})</label>
                  <input id="le-con-exp" inputMode="decimal" value={expected} onChange={e => setExpected(e.target.value)} placeholder="0" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-rec">Received Amount ({cur})</label>
                  <input id="le-con-rec" inputMode="decimal" value={received} onChange={e => setReceived(e.target.value)} placeholder="0" />
                </div>
              </div>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-status">Status</label>
                  <select id="le-con-status" value={status} onChange={e => setStatus(e.target.value as DbContributionStatus)}>
                    <option value="EXPECTED">Expected</option>
                    <option value="PARTIAL">Partial</option>
                    <option value="RECEIVED">Received</option>
                    <option value="WAIVED">Waived</option>
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-date">Date</label>
                  <input id="le-con-date" type="date" value={date} onChange={e => setDate(e.target.value)} />
                </div>
              </div>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-method">Method</label>
                  <select id="le-con-method" value={method} onChange={e => setMethod(e.target.value)}>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="CHEQUE">Cheque</option>
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-con-acct">Deposit Received Into</label>
                  <select id="le-con-acct" value={accountId} onChange={e => setAccountId(e.target.value)}>
                    <option value="">Track in planner only</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </select>
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-con-notes">Notes</label>
                <input id="le-con-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional notes" />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save Contribution'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

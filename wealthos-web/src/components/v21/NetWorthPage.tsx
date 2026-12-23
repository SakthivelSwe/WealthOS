import { useEffect, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, parseMoney, type DbAssetValuationKind } from '../../types';
import { localDateIso } from '../../lib/backupRestore';
import { Info, Landmark, Plus, Trash2, X } from 'lucide-react';

export function NetWorthPage() {
  const {
    accounts,
    netWorthValuations,
    netWorthByCurrency,
    upsertNetWorthValuation,
    deleteNetWorthValuation,
    settings,
  } = useData();

  const defaultCurrency = settings?.currency || 'INR';
  const masked = settings?.mask_amounts || false;

  const [showModal, setShowModal] = useState(false);
  const [assetLabel, setAssetLabel] = useState('');
  const [assetKind, setAssetKind] = useState<DbAssetValuationKind>('INVESTMENT');
  const [valStr, setValStr] = useState('');
  const [valCurrency, setValCurrency] = useState(defaultCurrency);
  const [valDate, setValDate] = useState(localDateIso());
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!showModal) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !saving) setShowModal(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showModal, saving]);

  const handleSaveValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const minor = parseMoney(valStr, valCurrency);
    if (!assetLabel.trim()) {
      setFormError('Asset label is required.');
      return;
    }
    if (minor < 0) {
      setFormError('Valuation cannot be negative.');
      return;
    }
    setSaving(true);
    try {
      const nowTs = Date.now();
      await upsertNetWorthValuation({
        id: `nwv_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
        account_id: linkedAccountId || null,
        asset_label: assetLabel.trim(),
        asset_kind: assetKind,
        valuation_minor: minor,
        currency: valCurrency,
        valuation_date: valDate,
        fx_rate_bps: null,
        notes: notes.trim() || null,
        created_at: nowTs,
        updated_at: nowTs,
        deleted_at: null,
      });
      setAssetLabel('');
      setValStr('');
      setNotes('');
      setLinkedAccountId('');
      setShowModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to save valuation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.8rem', fontWeight: 800, margin: 0 }}>
            Net Worth &amp; Balance Sheet
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
            Currency-segregated assets &amp; liabilities using verified account ledger balances and dated valuations
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => { setFormError(''); setShowModal(true); }}>
          <Plus size={15} /> Add Manual Valuation
        </button>
      </div>

      {/* Per-currency breakdown cards */}
      {netWorthByCurrency.length === 0 ? (
        <div className="cyber-card" style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-tertiary)' }}>
          <Landmark size={30} style={{ opacity: 0.4, marginBottom: 8 }} />
          <div>Add accounts or manual valuations to view your net worth breakdown.</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 16 }}>
          {netWorthByCurrency.map(b => (
            <div key={b.currency} className="cyber-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="badge badge-cyan">{b.currency} Balance Sheet</span>
                <span style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>
                  {b.manualValuationsIncludedCount} manual valuation(s)
                </span>
              </div>
              <div>
                <div style={{ fontSize: '0.76rem', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Net Worth</div>
                <div style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.65rem', fontWeight: 900, color: b.netWorthMinor >= 0 ? 'var(--accent-mint)' : 'var(--accent-danger)' }}>
                  {formatMoney(b.netWorthMinor, b.currency, masked)}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: '0.82rem' }}>
                <div style={{ padding: 10, background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ color: 'var(--text-tertiary)', fontSize: '0.74rem' }}>Bank &amp; Cash</div>
                  <strong>{formatMoney(b.bankAndCashAssetsMinor, b.currency, masked)}</strong>
                </div>
                <div style={{ padding: 10, background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ color: 'var(--text-tertiary)', fontSize: '0.74rem' }}>Investments</div>
                  <strong>{formatMoney(b.investmentAssetsMinor, b.currency, masked)}</strong>
                </div>
                <div style={{ padding: 10, background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ color: 'var(--text-tertiary)', fontSize: '0.74rem' }}>Total Assets</div>
                  <strong style={{ color: 'var(--accent-mint)' }}>{formatMoney(b.totalAssetsMinor, b.currency, masked)}</strong>
                </div>
                <div style={{ padding: 10, background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <div style={{ color: 'var(--text-tertiary)', fontSize: '0.74rem' }}>Total Liabilities</div>
                  <strong style={{ color: 'var(--accent-danger)' }}>{formatMoney(b.totalLiabilitiesMinor, b.currency, masked)}</strong>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Manual Valuations List */}
      <div className="cyber-card">
        <div className="cyber-title" style={{ marginBottom: 12 }}>
          Manual Asset &amp; Investment Valuations ({netWorthValuations.filter(v => !v.deleted_at).length})
        </div>
        {netWorthValuations.filter(v => !v.deleted_at).length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)', padding: '12px 0' }}>
            No manual valuations added yet. Linked accounts count directly from your ledger balance.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {netWorthValuations
              .filter(v => !v.deleted_at)
              .map(v => (
                <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                  <div>
                    <div style={{ fontWeight: 700 }}>{v.asset_label}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                      {v.asset_kind.replace(/_/g, ' ')} · Valuation Date: {v.valuation_date}
                      {v.account_id ? ' · Overrides linked account balance' : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800 }}>
                      {formatMoney(v.valuation_minor, v.currency, masked)}
                    </span>
                    <button
                      type="button"
                      className="icon-pill-btn"
                      aria-label={`Delete valuation ${v.asset_label}`}
                      onClick={() => deleteNetWorthValuation(v.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>

      <div style={{ padding: 12, background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', gap: 8, alignItems: 'center' }}>
        <Info size={15} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
        <span>
          Manual asset &amp; investment valuations reflect user-entered values as of the explicit valuation date. WealthOS never fabricates live market prices or double-counts linked accounts.
        </span>
      </div>

      {showModal && (
        <div className="modal-overlay" onClick={() => !saving && setShowModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-label="Add net worth valuation" onClick={e => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h2 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, fontSize: '1.2rem', margin: 0 }}>Add Asset Valuation</h2>
              <button type="button" className="icon-pill-btn" aria-label="Close modal" onClick={() => !saving && setShowModal(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSaveValuation}>
              {formError && (
                <div role="alert" style={{ padding: '8px 12px', marginBottom: 12, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem' }}>
                  {formError}
                </div>
              )}
              <div className="form-group">
                <label htmlFor="nw-label" className="form-label">Asset / Liability Label *</label>
                <input id="nw-label" value={assetLabel} onChange={e => setAssetLabel(e.target.value)} placeholder="e.g. Nifty 50 Index Fund" required autoFocus />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label htmlFor="nw-kind" className="form-label">Category *</label>
                  <select id="nw-kind" value={assetKind} onChange={e => setAssetKind(e.target.value as DbAssetValuationKind)}>
                    <option value="INVESTMENT">Investment</option>
                    <option value="FIXED_DEPOSIT">Fixed Deposit</option>
                    <option value="GOLD">Gold / Bullion</option>
                    <option value="REAL_ESTATE">Real Estate</option>
                    <option value="RETIREMENT">Retirement (EPF/PPF/NPS)</option>
                    <option value="OTHER_ASSET">Other Asset</option>
                    <option value="LIABILITY">Other Liability</option>
                  </select>
                </div>
                <div className="form-group">
                  <label htmlFor="nw-cur" className="form-label">Currency *</label>
                  <select id="nw-cur" value={valCurrency} onChange={e => setValCurrency(e.target.value)}>
                    <option value="INR">INR</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="JPY">JPY</option>
                    <option value="KWD">KWD</option>
                  </select>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label htmlFor="nw-amt" className="form-label">Current Valuation *</label>
                  <input id="nw-amt" type="text" inputMode="decimal" value={valStr} onChange={e => setValStr(e.target.value)} placeholder="250000" required />
                </div>
                <div className="form-group">
                  <label htmlFor="nw-date" className="form-label">Valuation Date *</label>
                  <input id="nw-date" type="date" value={valDate} onChange={e => setValDate(e.target.value)} required />
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="nw-link" className="form-label">Override Linked Account (Optional, prevents double counting)</label>
                <select id="nw-link" value={linkedAccountId} onChange={e => setLinkedAccountId(e.target.value)}>
                  <option value="">Standalone (Not linked to an account)</option>
                  {accounts.filter(a => !a.archived && a.currency === valCurrency).map(a => (
                    <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="nw-notes" className="form-label">Notes (Optional)</label>
                <input id="nw-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Source statement or valuation reference" />
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)} style={{ flex: 1 }}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 2 }}>
                  {saving ? 'Saving...' : 'Save Valuation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

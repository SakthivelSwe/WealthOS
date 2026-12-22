import React, { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, parseMoney, type LifeEvent, type LifeEventVendor } from '../../types';
import { computeVendorSummary } from '../../lib/lifeEvents';
import { ConfirmDialog, minorToInputValue, responsiveGridStyle, useEscapeKey } from './ConfirmDialog';
import { Plus, Phone, MapPin, Star, Edit3, Trash2, X, Search, AlertCircle } from 'lucide-react';

interface Props {
  event: LifeEvent;
  masked: boolean;
}

export function LifeEventsVendorsTab({ event, masked }: Props) {
  const {
    lifeEventVendors,
    lifeEventExpenses,
    lifeEventPayments,
    lifeEventCategories,
    upsertLifeEventVendor,
    deleteLifeEventVendor,
  } = useData();

  const cur = event.currency || 'INR';

  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<LifeEventVendor | null>(null);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [contact, setContact] = useState('');
  const [location, setLocation] = useState('');
  const [quoted, setQuoted] = useState('');
  const [agreed, setAgreed] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [rating, setRating] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<LifeEventVendor | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEscapeKey(showModal && !saving, () => setShowModal(false));

  const vendors = useMemo(
    () =>
      lifeEventVendors
        .filter(v => v.event_id === event.id && !v.deleted_at)
        .filter(v => {
          if (!search.trim()) return true;
          const q = search.trim().toLowerCase();
          return `${v.name} ${v.location || ''} ${v.contact_number || ''} ${v.agreement_notes || ''}`.toLowerCase().includes(q);
        }),
    [lifeEventVendors, event.id, search]
  );

  const allVendorsCount = useMemo(
    () => lifeEventVendors.filter(v => v.event_id === event.id && !v.deleted_at).length,
    [lifeEventVendors, event.id]
  );

  const domainExpenses = useMemo(
    () =>
      lifeEventExpenses
        .filter(e => e.event_id === event.id && !e.deleted_at)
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
        })),
    [lifeEventExpenses, event.id]
  );

  const domainPayments = useMemo(
    () =>
      lifeEventPayments
        .filter(p => p.event_id === event.id && !p.deleted_at)
        .map(p => ({
          id: p.id,
          expenseId: p.expense_id,
          paymentKind: p.payment_kind,
          amountMinor: p.amount_minor,
          paymentDate: p.payment_date,
          deletedAt: p.deleted_at,
        })),
    [lifeEventPayments, event.id]
  );

  const openAdd = () => {
    setEditing(null);
    setName('');
    setCategoryId(lifeEventCategories[0]?.id || '');
    setContact('');
    setLocation('');
    setQuoted('');
    setAgreed('');
    setDueDate('');
    setRating('');
    setNotes('');
    setFormError('');
    setShowModal(true);
  };

  const openEdit = (v: LifeEventVendor) => {
    setEditing(v);
    setName(v.name);
    setCategoryId(v.category_id || '');
    setContact(v.contact_number || '');
    setLocation(v.location || '');
    setQuoted(minorToInputValue(v.quoted_minor, cur));
    setAgreed(minorToInputValue(v.agreed_minor, cur));
    setDueDate(v.due_date || '');
    setRating(v.rating ? String(v.rating) : '');
    setNotes(v.agreement_notes || '');
    setFormError('');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim()) {
      setFormError('Vendor name is required.');
      return;
    }
    const quotedMinor = parseMoney(quoted || '0', cur);
    const agreedMinor = agreed.trim() ? parseMoney(agreed, cur) : quotedMinor;
    if (quotedMinor < 0 || agreedMinor < 0) {
      setFormError('Quoted and agreed amounts cannot be negative.');
      return;
    }
    setSaving(true);
    try {
      const nowTs = Date.now();
      const parsedRating = rating ? Math.min(5, Math.max(1, parseInt(rating, 10) || 0)) : null;

      await upsertLifeEventVendor({
        id: editing?.id || `levend_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
        event_id: event.id,
        name: name.trim(),
        category_id: categoryId || null,
        contact_number: contact.trim() || null,
        location: location.trim() || null,
        quoted_minor: quotedMinor,
        agreed_minor: agreedMinor,
        due_date: dueDate || null,
        agreement_notes: notes.trim() || null,
        rating: parsedRating,
        created_at: editing?.created_at ?? nowTs,
        updated_at: nowTs,
        deleted_at: null,
      });
      setShowModal(false);
    } catch (err: any) {
      setFormError(err?.message || 'Could not save vendor.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteLifeEventVendor(deleteTarget.id);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, margin: 0 }}>Vendor Directory</h3>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', margin: '2px 0 0 0' }}>
            Track quotations, negotiated savings, advances paid from linked expenses, and remaining balances.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {allVendorsCount > 0 && (
            <div style={{ position: 'relative', minWidth: 190 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)', pointerEvents: 'none' }} />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search vendors..."
                aria-label="Search vendors"
                style={{ paddingLeft: 32, minHeight: 36, fontSize: '0.82rem' }}
              />
            </div>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
            <Plus size={15} /> Add Vendor
          </button>
        </div>
      </div>

      {vendors.length === 0 ? (
        <div className="cyber-card" style={{ padding: 34, textAlign: 'center', color: 'var(--text-tertiary)' }}>
          <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
            {allVendorsCount === 0 ? 'No vendors added yet' : 'No vendors match your search'}
          </div>
          <div style={{ fontSize: '0.84rem', marginBottom: 14 }}>
            {allVendorsCount === 0
              ? 'Add caterers, photographers, decorators, or venues to compare quoted vs agreed pricing.'
              : 'Try a different keyword or clear the search box.'}
          </div>
          {allVendorsCount === 0 ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}>
              <Plus size={14} /> Add First Vendor
            </button>
          ) : (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSearch('')}>
              Clear Search
            </button>
          )}
        </div>
      ) : (
        <div className="responsive-grid-cards">
          {vendors.map(v => {
            const summary = computeVendorSummary(
              {
                id: v.id,
                name: v.name,
                categoryId: v.category_id,
                quotedMinor: v.quoted_minor,
                agreedMinor: v.agreed_minor,
                dueDate: v.due_date,
                deletedAt: v.deleted_at,
              },
              domainExpenses,
              domainPayments
            );
            const cat = lifeEventCategories.find(c => c.id === v.category_id);

            return (
              <div key={v.id} className="cyber-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '1.02rem', overflowWrap: 'anywhere' }}>{v.name}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--accent-secondary)', marginTop: 2 }}>
                      {cat ? `${cat.group_code} · ${cat.name}` : 'General Vendor'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                    <button type="button" className="icon-pill-btn" onClick={() => openEdit(v)} aria-label={`Edit ${v.name}`}><Edit3 size={14} /></button>
                    <button type="button" className="icon-pill-btn" onClick={() => setDeleteTarget(v)} aria-label={`Delete ${v.name}`}>
                      <Trash2 size={14} style={{ color: 'var(--accent-danger)' }} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  {v.contact_number && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={12} /> {v.contact_number}</span>}
                  {v.location && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><MapPin size={12} /> {v.location}</span>}
                  {v.rating && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--accent-orange)' }}><Star size={12} /> {v.rating}/5</span>}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, padding: 12, borderRadius: 12, background: 'var(--bg-secondary)' }}>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Quoted</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{formatMoney(summary.quotedMinor, cur, masked)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Agreed</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{formatMoney(summary.effectiveAgreedMinor, cur, masked)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Paid (linked)</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-mint)' }}>{formatMoney(summary.totalPaidMinor, cur, masked)}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Remaining</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: summary.remainingOutstandingMinor > 0 ? 'var(--accent-orange)' : 'var(--accent-mint)' }}>
                      {formatMoney(summary.remainingOutstandingMinor, cur, masked)}
                    </div>
                  </div>
                </div>

                {summary.quotationSavingsMinor > 0 && (
                  <div className="badge badge-green" style={{ alignSelf: 'flex-start' }}>
                    Negotiated Savings: {formatMoney(summary.quotationSavingsMinor, cur, masked)}
                  </div>
                )}
                {v.due_date && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-tertiary)' }}>Balance Due: <strong style={{ fontFamily: 'var(--font-mono)' }}>{v.due_date}</strong></div>
                )}
                {v.agreement_notes && (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.4, overflowWrap: 'anywhere' }}>{v.agreement_notes}</div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Vendor?"
        message={`Remove "${deleteTarget?.name || ''}" from this event directory? Linked expense records remain intact.`}
        confirmLabel="Remove Vendor"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {showModal && (
        <div className="modal-overlay" onClick={() => !saving && setShowModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="le-vendor-modal-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-vendor-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
                {editing ? 'Edit Vendor' : 'Add Vendor'}
              </h2>
              <button type="button" className="icon-pill-btn" onClick={() => setShowModal(false)} aria-label="Close vendor modal"><X size={16} /></button>
            </div>
            {formError && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} /> {formError}
              </div>
            )}
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-vend-name">Vendor Name *</label>
                <input id="le-vend-name" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Studio Lens Photography" required />
              </div>
              <div style={responsiveGridStyle(190, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-vend-cat">Category</label>
                  <select id="le-vend-cat" value={categoryId} onChange={e => setCategoryId(e.target.value)}>
                    <option value="">Select category</option>
                    {lifeEventCategories.map(c => <option key={c.id} value={c.id}>{c.group_code} — {c.name}</option>)}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-vend-contact">Contact Number</label>
                  <input id="le-vend-contact" value={contact} onChange={e => setContact(e.target.value)} placeholder="+91 98..." />
                </div>
              </div>
              <div style={responsiveGridStyle(190, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-vend-quoted">Quoted Amount ({cur})</label>
                  <input id="le-vend-quoted" inputMode="decimal" value={quoted} onChange={e => setQuoted(e.target.value)} placeholder="e.g. 80000" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-vend-agreed">Agreed Amount ({cur})</label>
                  <input id="le-vend-agreed" inputMode="decimal" value={agreed} onChange={e => setAgreed(e.target.value)} placeholder="e.g. 70000" />
                </div>
              </div>
              <div style={responsiveGridStyle(140, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-vend-loc">Location</label>
                  <input id="le-vend-loc" value={location} onChange={e => setLocation(e.target.value)} placeholder="City / Area" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-vend-due">Due Date</label>
                  <input id="le-vend-due" type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-vend-rating">Rating</label>
                  <select id="le-vend-rating" value={rating} onChange={e => setRating(e.target.value)}>
                    <option value="">—</option>
                    {[5, 4, 3, 2, 1].map(r => <option key={r} value={r}>{r} ★</option>)}
                  </select>
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-vend-notes">Agreement Notes</label>
                <input id="le-vend-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Package deliverables, cancellation terms..." />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowModal(false)} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editing ? 'Save Vendor' : 'Add Vendor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

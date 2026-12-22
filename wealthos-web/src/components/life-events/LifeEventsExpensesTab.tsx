import React, { useEffect, useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import {
  formatMoney,
  parseMoney,
  type LifeEvent,
  type LifeEventExpense,
  type DbEventExpenseStatus,
  type DbEventPaymentKind,
  type DbEventCategoryGroup,
} from '../../types';
import { computeExpenseSummary } from '../../lib/lifeEvents';
import { localDateIso } from '../../lib/backupRestore';
import { ConfirmDialog, minorToInputValue, responsiveGridStyle, useEscapeKey, useIsMobile } from './ConfirmDialog';
import {
  Plus,
  Search,
  Copy,
  Trash2,
  CreditCard,
  Eye,
  Edit3,
  X,
  Paperclip,
  ExternalLink,
  AlertCircle,
  Tag,
  Check,
} from 'lucide-react';

interface Props {
  event: LifeEvent;
  masked: boolean;
  autoOpenAdd?: boolean;
  onAutoOpenConsumed?: () => void;
}

const GROUP_LABELS: Record<DbEventCategoryGroup, string> = {
  VENUE: 'Venue',
  FOOD: 'Food & Catering',
  CLOTHING: 'Clothing & Jewellery',
  PHOTOGRAPHY: 'Photography & Video',
  DECORATION: 'Decoration',
  TRAVEL: 'Travel & Transport',
  CEREMONY: 'Ceremony & Gifts',
  OTHER: 'Other',
};

const STATUS_BADGE: Record<DbEventExpenseStatus, { label: string; cls: string }> = {
  PLANNED: { label: 'Planned', cls: 'badge-cyan' },
  QUOTED: { label: 'Quoted', cls: 'badge-purple' },
  ADVANCE_PAID: { label: 'Advance Paid', cls: 'badge-amber' },
  PARTIALLY_PAID: { label: 'Partially Paid', cls: 'badge-amber' },
  FULLY_PAID: { label: 'Fully Paid', cls: 'badge-green' },
  CANCELLED: { label: 'Cancelled', cls: 'badge-rose' },
  REFUNDED: { label: 'Refunded', cls: 'badge-cyan' },
};

interface CategoryBudgetInputProps {
  eventId: string;
  catName: string;
  currentValMinor: number;
  currency: string;
  onSave: (nextMinor: number) => void;
}

function CategoryBudgetInput({ eventId, catName, currentValMinor, currency, onSave }: CategoryBudgetInputProps) {
  const [val, setVal] = useState(() => minorToInputValue(currentValMinor, currency));
  const [savedTick, setSavedTick] = useState(false);

  useEffect(() => {
    setVal(minorToInputValue(currentValMinor, currency));
  }, [eventId, currentValMinor, currency]);

  const commit = () => {
    const nextMinor = Math.max(0, parseMoney(val || '0', currency));
    if (nextMinor !== currentValMinor) {
      onSave(nextMinor);
      setSavedTick(true);
      setTimeout(() => setSavedTick(false), 1400);
    } else {
      setVal(minorToInputValue(currentValMinor, currency));
    }
  };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
      {savedTick && <Check size={13} style={{ color: 'var(--accent-mint)', flexShrink: 0 }} aria-label="Saved" />}
      <input
        type="text"
        inputMode="decimal"
        value={val}
        placeholder="0"
        aria-label={`Budget for ${catName}`}
        onChange={e => setVal(e.target.value)}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="tabular-nums"
        style={{ width: 105, minHeight: 34, padding: '5px 8px', fontSize: '0.82rem', fontFamily: 'var(--font-mono)', textAlign: 'right' }}
      />
    </div>
  );
}

export function LifeEventsExpensesTab({ event, masked, autoOpenAdd = false, onAutoOpenConsumed }: Props) {
  const {
    accounts,
    lifeEventCategories,
    lifeEventCategoryBudgets,
    lifeEventVendors,
    lifeEventExpenses,
    lifeEventPayments,
    lifeEventAttachments,
    addCustomLifeEventCategory,
    upsertLifeEventCategoryBudget,
    upsertLifeEventExpense,
    duplicateLifeEventExpense,
    deleteLifeEventExpense,
    recordLifeEventPayment,
    uploadLifeEventAttachment,
    deleteLifeEventAttachment,
    getAttachmentSignedUrl,
  } = useData();

  const cur = event.currency || 'INR';
  const isMobile = useIsMobile(680);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showBudgetEditor, setShowBudgetEditor] = useState(false);

  // Add/Edit Expense Modal
  const [editingExpense, setEditingExpense] = useState<LifeEventExpense | null>(null);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expCatId, setExpCatId] = useState('');
  const [expVendorId, setExpVendorId] = useState('');
  const [expEstimated, setExpEstimated] = useState('');
  const [expAgreed, setExpAgreed] = useState('');
  const [expStatus, setExpStatus] = useState<DbEventExpenseStatus>('PLANNED');
  const [expDate, setExpDate] = useState(localDateIso());
  const [expDueDate, setExpDueDate] = useState('');
  const [expPayMethod, setExpPayMethod] = useState('UPI');
  const [expAccountId, setExpAccountId] = useState('');
  const [expInvoice, setExpInvoice] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [expError, setExpError] = useState('');
  const [expBusy, setExpBusy] = useState(false);

  // Custom Category Modal
  const [showCustomCatModal, setShowCustomCatModal] = useState(false);
  const [customGroup, setCustomGroup] = useState<DbEventCategoryGroup>('OTHER');
  const [customName, setCustomName] = useState('');
  const [customError, setCustomError] = useState('');

  // Details Drawer
  const [drawerExpenseId, setDrawerExpenseId] = useState<string | null>(null);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<LifeEventExpense | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Payment Modal
  const [paymentTargetExpense, setPaymentTargetExpense] = useState<LifeEventExpense | null>(null);
  const [payKind, setPayKind] = useState<DbEventPaymentKind>('ADVANCE');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(localDateIso());
  const [payMethod, setPayMethod] = useState('UPI');
  const [payAccountId, setPayAccountId] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payError, setPayError] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  // Attachment state
  const [attError, setAttError] = useState('');
  const [attBusy, setAttBusy] = useState(false);

  useEscapeKey(showExpenseModal && !expBusy, () => setShowExpenseModal(false));
  useEscapeKey(showCustomCatModal, () => setShowCustomCatModal(false));
  useEscapeKey(Boolean(paymentTargetExpense) && !payBusy, () => setPaymentTargetExpense(null));
  useEscapeKey(Boolean(drawerExpenseId) && !paymentTargetExpense, () => setDrawerExpenseId(null));

  const eventVendors = useMemo(
    () => lifeEventVendors.filter(v => v.event_id === event.id && !v.deleted_at),
    [lifeEventVendors, event.id]
  );

  const eventExpenses = useMemo(
    () => lifeEventExpenses.filter(e => e.event_id === event.id && !e.deleted_at),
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

  const enrichedExpenses = useMemo(() => {
    return eventExpenses
      .map(exp => {
        const summary = computeExpenseSummary(
          {
            id: exp.id,
            categoryId: exp.category_id,
            vendorId: exp.vendor_id,
            title: exp.title,
            estimatedMinor: exp.estimated_minor,
            agreedMinor: exp.agreed_minor,
            status: exp.status,
            dueDate: exp.due_date,
            isActual: exp.is_actual,
            deletedAt: exp.deleted_at,
          },
          domainPayments
        );
        const cat = lifeEventCategories.find(c => c.id === exp.category_id);
        const vendor = eventVendors.find(v => v.id === exp.vendor_id);
        return { exp, summary, cat, vendor };
      })
      .filter(({ exp, summary, cat, vendor }) => {
        if (statusFilter !== 'ALL' && summary.derivedStatus !== statusFilter) return false;
        if (categoryFilter !== 'ALL' && exp.category_id !== categoryFilter) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const hay = `${exp.title} ${cat?.name || ''} ${vendor?.name || ''} ${exp.invoice_number || ''} ${exp.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [eventExpenses, domainPayments, lifeEventCategories, eventVendors, statusFilter, categoryFilter, search]);

  const drawerItem = useMemo(
    () => (drawerExpenseId ? enrichedExpenses.find(x => x.exp.id === drawerExpenseId) || null : null),
    [drawerExpenseId, enrichedExpenses]
  );

  const paymentTargetSummary = useMemo(() => {
    if (!paymentTargetExpense) return null;
    return computeExpenseSummary(
      {
        id: paymentTargetExpense.id,
        categoryId: paymentTargetExpense.category_id,
        vendorId: paymentTargetExpense.vendor_id,
        title: paymentTargetExpense.title,
        estimatedMinor: paymentTargetExpense.estimated_minor,
        agreedMinor: paymentTargetExpense.agreed_minor,
        status: paymentTargetExpense.status,
        dueDate: paymentTargetExpense.due_date,
        isActual: paymentTargetExpense.is_actual,
        deletedAt: paymentTargetExpense.deleted_at,
      },
      domainPayments
    );
  }, [paymentTargetExpense, domainPayments]);

  const openAddExpense = () => {
    setEditingExpense(null);
    setExpTitle('');
    setExpCatId(lifeEventCategories[0]?.id || 'lec_venue_hall');
    setExpVendorId('');
    setExpEstimated('');
    setExpAgreed('');
    setExpStatus('PLANNED');
    setExpDate(localDateIso());
    setExpDueDate('');
    setExpPayMethod('UPI');
    setExpAccountId(accounts[0]?.id || '');
    setExpInvoice('');
    setExpNotes('');
    setExpError('');
    setShowExpenseModal(true);
  };

  useEffect(() => {
    if (autoOpenAdd) {
      openAddExpense();
      onAutoOpenConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOpenAdd]);

  const openEditExpense = (exp: LifeEventExpense) => {
    setEditingExpense(exp);
    setExpTitle(exp.title);
    setExpCatId(exp.category_id);
    setExpVendorId(exp.vendor_id || '');
    setExpEstimated(minorToInputValue(exp.estimated_minor, cur));
    setExpAgreed(minorToInputValue(exp.agreed_minor, cur));
    setExpStatus(exp.status);
    setExpDate(exp.expense_date || localDateIso());
    setExpDueDate(exp.due_date || '');
    setExpPayMethod(exp.payment_method || 'UPI');
    setExpAccountId(exp.payment_account_id || '');
    setExpInvoice(exp.invoice_number || '');
    setExpNotes(exp.notes || '');
    setExpError('');
    setShowExpenseModal(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpError('');
    if (!expTitle.trim()) {
      setExpError('Expense title is required.');
      return;
    }
    const rawEstMinor = parseMoney(expEstimated || '0', cur);
    const rawAgreedMinor = expAgreed.trim() ? parseMoney(expAgreed, cur) : rawEstMinor;
    if (rawEstMinor < 0 || rawAgreedMinor < 0) {
      setExpError('Amounts cannot be negative.');
      return;
    }
    if (rawEstMinor === 0 && rawAgreedMinor === 0) {
      setExpError('Enter an estimated or agreed amount greater than 0.');
      return;
    }
    setExpBusy(true);
    try {
      const nowTs = Date.now();
      await upsertLifeEventExpense({
        id: editingExpense?.id || `lexp_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
        event_id: event.id,
        category_id: expCatId || lifeEventCategories[0]?.id || 'lec_other_emergency',
        vendor_id: expVendorId || null,
        title: expTitle.trim(),
        estimated_minor: rawEstMinor,
        agreed_minor: rawAgreedMinor,
        status: expStatus,
        expense_date: expDate || null,
        due_date: expDueDate || null,
        payment_method: expPayMethod || null,
        payment_account_id: expAccountId || null,
        invoice_number: expInvoice.trim() || null,
        notes: expNotes.trim() || null,
        is_actual: editingExpense?.is_actual ?? false,
        created_at: editingExpense?.created_at ?? nowTs,
        updated_at: nowTs,
        deleted_at: null,
      });
      setShowExpenseModal(false);
    } catch (err: any) {
      setExpError(err?.message || 'Could not save expense.');
    } finally {
      setExpBusy(false);
    }
  };

  const openPaymentModal = (exp: LifeEventExpense, defaultKind: DbEventPaymentKind = 'ADVANCE') => {
    setPaymentTargetExpense(exp);
    setPayKind(defaultKind);
    setPayAmount('');
    setPayDate(localDateIso());
    setPayMethod(exp.payment_method || 'UPI');
    setPayAccountId(exp.payment_account_id || accounts[0]?.id || '');
    setPayNote('');
    setPayError('');
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTargetExpense) return;
    const minor = parseMoney(payAmount || '0', cur);
    if (minor <= 0) {
      setPayError('Enter a positive payment amount.');
      return;
    }
    if (paymentTargetSummary) {
      if (payKind === 'REFUND' && minor > paymentTargetSummary.netPaidMinor) {
        setPayError(`Refund cannot exceed net paid amount (${formatMoney(paymentTargetSummary.netPaidMinor, cur, masked)}).`);
        return;
      }
      if (payKind !== 'REFUND' && minor > paymentTargetSummary.remainingPayableMinor) {
        setPayError(`Payment exceeds remaining payable (${formatMoney(paymentTargetSummary.remainingPayableMinor, cur, masked)}). Adjust agreed amount first.`);
        return;
      }
    }
    setPayBusy(true);
    setPayError('');
    try {
      await recordLifeEventPayment({
        event,
        expense: paymentTargetExpense,
        kind: payKind,
        amountMinor: minor,
        paymentDate: payDate,
        paymentMethod: payMethod,
        accountId: payAccountId || null,
        referenceNote: payNote.trim() || null,
      });
      setPaymentTargetExpense(null);
    } catch (err: any) {
      setPayError(err?.message || 'Could not record payment.');
    } finally {
      setPayBusy(false);
    }
  };

  const handleCreateCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomError('');
    const trimmed = customName.trim();
    if (!trimmed) {
      setCustomError('Enter a category name.');
      return;
    }
    const exists = lifeEventCategories.some(
      c => c.group_code === customGroup && c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) {
      setCustomError(`"${trimmed}" already exists under ${GROUP_LABELS[customGroup]}.`);
      return;
    }
    try {
      await addCustomLifeEventCategory(customGroup, trimmed);
      setCustomName('');
      setShowCustomCatModal(false);
    } catch (err: any) {
      setCustomError(err?.message || 'Could not create category.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteLifeEventExpense(deleteTarget.id);
      if (drawerExpenseId === deleteTarget.id) setDrawerExpenseId(null);
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const handleFileUpload = async (expenseId: string, file: File) => {
    setAttError('');
    setAttBusy(true);
    try {
      await uploadLifeEventAttachment({ eventId: event.id, expenseId, file });
    } catch (err: any) {
      setAttError(err?.message || 'Attachment upload failed.');
    } finally {
      setAttBusy(false);
    }
  };

  const budgetMap = useMemo(() => {
    const m = new Map<string, number>();
    lifeEventCategoryBudgets
      .filter(b => b.event_id === event.id)
      .forEach(b => m.set(b.category_id, b.allocated_minor));
    return m;
  }, [lifeEventCategoryBudgets, event.id]);

  const groupedCategories = useMemo(() => {
    const groups = new Map<DbEventCategoryGroup, typeof lifeEventCategories>();
    (Object.keys(GROUP_LABELS) as DbEventCategoryGroup[]).forEach(g => groups.set(g, []));
    lifeEventCategories
      .filter(c => !c.archived)
      .forEach(c => {
        const list = groups.get(c.group_code) || [];
        list.push(c);
        groups.set(c.group_code, list);
      });
    return groups;
  }, [lifeEventCategories]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Action Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', flex: '1 1 280px' }}>
          <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 0 }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-tertiary)', pointerEvents: 'none' }} />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search expense, vendor, invoice..."
              style={{ paddingLeft: 34, width: '100%' }}
              aria-label="Search event expenses"
            />
          </div>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by status" style={{ flex: '0 1 150px', minWidth: 130 }}>
            <option value="ALL">All Statuses</option>
            {Object.entries(STATUS_BADGE).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} aria-label="Filter by category" style={{ flex: '0 1 190px', minWidth: 140 }}>
            <option value="ALL">All Categories</option>
            {lifeEventCategories.map(c => (
              <option key={c.id} value={c.id}>{GROUP_LABELS[c.group_code]} — {c.name}</option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowCustomCatModal(true)}>
            <Tag size={14} /> Custom Category
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowBudgetEditor(v => !v)}>
            {showBudgetEditor ? 'Hide Category Budgets' : 'Edit Category Budgets'}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={openAddExpense}>
            <Plus size={15} /> Add Expense
          </button>
        </div>
      </div>

      {/* Category Budget Editor */}
      {showBudgetEditor && (
        <div className="cyber-card" style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
            <div>
              <div style={{ fontFamily: 'var(--font-outfit)', fontWeight: 700, fontSize: '1.05rem' }}>
                Category Budget Allocation ({cur})
              </div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
                Categories are shared across your workspace (no duplicate rows created per event). Press Enter or blur to save.
              </div>
            </div>
            <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.84rem', fontWeight: 700, color: 'var(--accent-blue)' }}>
              Total Allocated: {formatMoney(Array.from(budgetMap.values()).reduce((a, b) => a + b, 0), cur, masked)} / {formatMoney(event.estimated_budget_minor, cur, masked)}
            </div>
          </div>

          <div style={responsiveGridStyle(250, 14)}>
            {Array.from(groupedCategories.entries()).map(([groupCode, cats]) => (
              <div key={groupCode} style={{ padding: 12, borderRadius: 'var(--radius-md)', background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)' }}>
                <div style={{ fontSize: '0.74rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--accent-secondary)', marginBottom: 8, letterSpacing: '0.04em' }}>
                  {GROUP_LABELS[groupCode]}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {cats.map(cat => (
                    <div key={cat.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{cat.name}</span>
                      <CategoryBudgetInput
                        eventId={event.id}
                        catName={cat.name}
                        currentValMinor={budgetMap.get(cat.id) || 0}
                        currency={cur}
                        onSave={nextMinor => upsertLifeEventCategoryBudget(event.id, cat.id, nextMinor)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Expenses Table (Desktop/Tablet) or Card List (Mobile) */}
      {enrichedExpenses.length === 0 ? (
        <div className="cyber-card" style={{ padding: '38px 20px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
          <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text-primary)', marginBottom: 6 }}>
            {eventExpenses.length === 0 ? 'No expenses recorded yet' : 'No event expenses match your filter'}
          </div>
          <div style={{ fontSize: '0.84rem', marginBottom: 16 }}>
            {eventExpenses.length === 0
              ? 'Start by adding planned estimates, vendor quotes, or already-paid advances.'
              : 'Try clearing your search or changing the status/category filter.'}
          </div>
          {eventExpenses.length === 0 ? (
            <button type="button" className="btn btn-primary btn-sm" onClick={openAddExpense}>
              <Plus size={14} /> Add First Expense
            </button>
          ) : (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setSearch(''); setStatusFilter('ALL'); setCategoryFilter('ALL'); }}>
              Clear Filters
            </button>
          )}
        </div>
      ) : isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {enrichedExpenses.map(({ exp, summary, cat, vendor }) => {
            const badge = STATUS_BADGE[summary.derivedStatus];
            return (
              <div key={exp.id} className="cyber-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem', overflowWrap: 'anywhere' }}>{exp.title}</div>
                    <div style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                      {cat ? `${GROUP_LABELS[cat.group_code]} · ${cat.name}` : exp.category_id}
                      {vendor ? ` • ${vendor.name}` : ''}
                    </div>
                  </div>
                  <span className={`badge ${badge.cls}`} style={{ flexShrink: 0 }}>{badge.label}</span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, padding: 10, borderRadius: 10, background: 'var(--bg-secondary)' }}>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-tertiary)' }}>Agreed</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', fontWeight: 700 }}>
                      {formatMoney(summary.effectiveCommitmentMinor, cur, masked)}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-tertiary)' }}>Paid</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent-mint)' }}>
                      {formatMoney(summary.netPaidMinor, cur, masked)}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-tertiary)' }}>Due</div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', fontWeight: 700, color: summary.remainingPayableMinor > 0 ? 'var(--accent-orange)' : 'var(--text-tertiary)' }}>
                      {formatMoney(summary.remainingPayableMinor, cur, masked)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.73rem', color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
                    {exp.due_date ? `Due: ${exp.due_date}` : 'No due date'}
                  </span>
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    {summary.derivedStatus !== 'CANCELLED' && summary.remainingPayableMinor > 0 && (
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        aria-label={`Record payment for ${exp.title}`}
                        onClick={() => openPaymentModal(exp, summary.netPaidMinor === 0 ? 'ADVANCE' : 'INSTALLMENT')}
                      >
                        <CreditCard size={12} /> Pay
                      </button>
                    )}
                    <button type="button" className="icon-pill-btn" style={{ height: 30, minWidth: 30 }} aria-label={`View details for ${exp.title}`} onClick={() => setDrawerExpenseId(exp.id)}>
                      <Eye size={13} />
                    </button>
                    <button type="button" className="icon-pill-btn" style={{ height: 30, minWidth: 30 }} aria-label={`Edit ${exp.title}`} onClick={() => openEditExpense(exp)}>
                      <Edit3 size={13} />
                    </button>
                    <button type="button" className="icon-pill-btn" style={{ height: 30, minWidth: 30 }} aria-label={`Duplicate ${exp.title}`} onClick={() => duplicateLifeEventExpense(exp)}>
                      <Copy size={13} />
                    </button>
                    <button type="button" className="icon-pill-btn" style={{ height: 30, minWidth: 30 }} aria-label={`Delete ${exp.title}`} onClick={() => setDeleteTarget(exp)}>
                      <Trash2 size={13} style={{ color: 'var(--accent-danger)' }} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="cyber-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', fontSize: '0.73rem', textTransform: 'uppercase', color: 'var(--text-tertiary)' }}>
                  <th style={{ padding: '12px 16px' }}>Expense</th>
                  <th style={{ padding: '12px 12px' }}>Category</th>
                  <th style={{ padding: '12px 12px' }}>Status</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Agreed / Est</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Paid (Net)</th>
                  <th style={{ padding: '12px 12px', textAlign: 'right' }}>Remaining</th>
                  <th style={{ padding: '12px 12px' }}>Due Date</th>
                  <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {enrichedExpenses.map(({ exp, summary, cat, vendor }) => {
                  const badge = STATUS_BADGE[summary.derivedStatus];
                  return (
                    <tr key={exp.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '12px 16px', maxWidth: 260 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>{exp.title}</div>
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>
                          {vendor ? `Vendor: ${vendor.name}` : 'No vendor linked'}
                          {exp.invoice_number ? ` • Inv #${exp.invoice_number}` : ''}
                        </div>
                      </td>
                      <td style={{ padding: '12px 12px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        {cat ? `${GROUP_LABELS[cat.group_code]} · ${cat.name}` : exp.category_id}
                      </td>
                      <td style={{ padding: '12px 12px' }}>
                        <span className={`badge ${badge.cls}`}>{badge.label}</span>
                      </td>
                      <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                        {formatMoney(summary.effectiveCommitmentMinor, cur, masked)}
                      </td>
                      <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', color: 'var(--accent-mint)', fontWeight: 700 }}>
                        {formatMoney(summary.netPaidMinor, cur, masked)}
                      </td>
                      <td className="tabular-nums" style={{ padding: '12px 12px', textAlign: 'right', fontFamily: 'var(--font-mono)', color: summary.remainingPayableMinor > 0 ? 'var(--accent-orange)' : 'var(--text-tertiary)', fontWeight: 700 }}>
                        {formatMoney(summary.remainingPayableMinor, cur, masked)}
                      </td>
                      <td className="tabular-nums" style={{ padding: '12px 12px', fontSize: '0.8rem', color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}>
                        {exp.due_date || '—'}
                      </td>
                      <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 4 }}>
                          {summary.derivedStatus !== 'CANCELLED' && summary.remainingPayableMinor > 0 && (
                            <button
                              type="button"
                              className="icon-pill-btn"
                              title="Record Payment / Advance"
                              aria-label={`Record payment for ${exp.title}`}
                              onClick={() => openPaymentModal(exp, summary.netPaidMinor === 0 ? 'ADVANCE' : 'INSTALLMENT')}
                            >
                              <CreditCard size={14} />
                            </button>
                          )}
                          <button type="button" className="icon-pill-btn" title="View Details & Payment History" aria-label={`View details for ${exp.title}`} onClick={() => setDrawerExpenseId(exp.id)}>
                            <Eye size={14} />
                          </button>
                          <button type="button" className="icon-pill-btn" title="Edit Expense" aria-label={`Edit ${exp.title}`} onClick={() => openEditExpense(exp)}>
                            <Edit3 size={14} />
                          </button>
                          <button type="button" className="icon-pill-btn" title="Duplicate Expense" aria-label={`Duplicate ${exp.title}`} onClick={() => duplicateLifeEventExpense(exp)}>
                            <Copy size={14} />
                          </button>
                          <button type="button" className="icon-pill-btn" title="Delete Expense" aria-label={`Delete ${exp.title}`} onClick={() => setDeleteTarget(exp)}>
                            <Trash2 size={14} style={{ color: 'var(--accent-danger)' }} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Accessible Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Event Expense?"
        message={`Delete "${deleteTarget?.title || ''}"? Any linked payment records and ledger transactions will also be reversed atomically.`}
        confirmLabel="Delete Expense"
        destructive
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Expense Details & Payment History Drawer */}
      {drawerItem && (
        <div className="modal-overlay" onClick={() => setDrawerExpenseId(null)}>
          <div
            className="modal-content"
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: 560 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="le-drawer-title"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 14 }}>
              <div style={{ minWidth: 0 }}>
                <h2 id="le-drawer-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.22rem', fontWeight: 800, margin: 0, overflowWrap: 'anywhere' }}>
                  {drawerItem.exp.title}
                </h2>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                  {drawerItem.cat ? `${GROUP_LABELS[drawerItem.cat.group_code]} • ${drawerItem.cat.name}` : ''}
                </div>
              </div>
              <button type="button" className="icon-pill-btn" onClick={() => setDrawerExpenseId(null)} aria-label="Close drawer">
                <X size={16} />
              </button>
            </div>

            <div style={{ ...responsiveGridStyle(130, 10), marginBottom: 16 }}>
              <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-secondary)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Agreed / Est</div>
                <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, marginTop: 2 }}>
                  {formatMoney(drawerItem.summary.effectiveCommitmentMinor, cur, masked)}
                </div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-secondary)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Net Paid</div>
                <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'var(--accent-mint)', marginTop: 2 }}>
                  {formatMoney(drawerItem.summary.netPaidMinor, cur, masked)}
                </div>
              </div>
              <div style={{ padding: 10, borderRadius: 10, background: 'var(--bg-secondary)' }}>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Remaining</div>
                <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'var(--accent-orange)', marginTop: 2 }}>
                  {formatMoney(drawerItem.summary.remainingPayableMinor, cur, masked)}
                </div>
              </div>
            </div>

            {drawerItem.exp.notes && (
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 14, padding: '8px 12px', borderRadius: 8, background: 'var(--bg-secondary)' }}>
                {drawerItem.exp.notes}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
              {drawerItem.summary.derivedStatus !== 'CANCELLED' && drawerItem.summary.remainingPayableMinor > 0 && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => openPaymentModal(drawerItem.exp, drawerItem.summary.netPaidMinor === 0 ? 'ADVANCE' : 'INSTALLMENT')}>
                  <CreditCard size={14} /> Add Payment
                </button>
              )}
              {drawerItem.summary.netPaidMinor > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPaymentModal(drawerItem.exp, 'REFUND')}>
                  Record Refund
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditExpense(drawerItem.exp)}>
                <Edit3 size={14} /> Edit Expense
              </button>
            </div>

            {/* Payment History */}
            <div style={{ marginBottom: 18 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 800, marginBottom: 8 }}>Payment &amp; Refund History</div>
              {lifeEventPayments.filter(p => p.expense_id === drawerItem.exp.id && !p.deleted_at).length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', padding: 12, background: 'var(--bg-secondary)', borderRadius: 10 }}>
                  No payments recorded yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {lifeEventPayments
                    .filter(p => p.expense_id === drawerItem.exp.id && !p.deleted_at)
                    .map(p => (
                      <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 10, background: 'var(--bg-secondary)', border: '1px solid var(--border-subtle)' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.82rem' }}>
                            {p.payment_kind} {p.payment_method ? `• ${p.payment_method}` : ''}
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-tertiary)' }}>
                            {p.payment_date} {p.txn_id ? '• Synced to Ledger' : '• Planning Log'}
                            {p.reference_note ? ` • ${p.reference_note}` : ''}
                          </div>
                        </div>
                        <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: p.payment_kind === 'REFUND' ? 'var(--accent-blue)' : 'var(--accent-mint)', flexShrink: 0 }}>
                          {p.payment_kind === 'REFUND' ? '+' : '-'}{formatMoney(p.amount_minor, cur, masked)}
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* Receipt Attachments */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 800 }}>Receipts &amp; Invoices (JPEG/PNG/WebP/PDF, max 10 MB)</span>
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                  <Paperclip size={13} /> {attBusy ? 'Uploading...' : 'Attach'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    style={{ display: 'none' }}
                    disabled={attBusy}
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(drawerItem.exp.id, f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {attError && (
                <div role="alert" style={{ padding: 8, marginBottom: 8, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.78rem' }}>
                  {attError}
                </div>
              )}
              {lifeEventAttachments.filter(a => a.expense_id === drawerItem.exp.id && !a.deleted_at).length === 0 ? (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', padding: 12, background: 'var(--bg-secondary)', borderRadius: 10 }}>
                  No receipts attached.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {lifeEventAttachments
                    .filter(a => a.expense_id === drawerItem.exp.id && !a.deleted_at)
                    .map(att => (
                      <div key={att.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 10, background: 'var(--bg-secondary)' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 600, overflowWrap: 'anywhere' }}>{att.file_name}</span>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          {att.storage_path && (
                            <button
                              type="button"
                              className="icon-pill-btn"
                              title="Open signed attachment"
                              aria-label={`Open ${att.file_name}`}
                              onClick={async () => {
                                const url = await getAttachmentSignedUrl(att);
                                if (url) window.open(url, '_blank', 'noopener,noreferrer');
                              }}
                            >
                              <ExternalLink size={13} />
                            </button>
                          )}
                          <button type="button" className="icon-pill-btn" title="Remove attachment" aria-label={`Remove ${att.file_name}`} onClick={() => deleteLifeEventAttachment(att)}>
                            <Trash2 size={13} style={{ color: 'var(--accent-danger)' }} />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Expense Modal */}
      {showExpenseModal && (
        <div className="modal-overlay" onClick={() => !expBusy && setShowExpenseModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="le-expense-modal-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-expense-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
                {editingExpense ? 'Edit Event Expense' : 'Add Event Expense'}
              </h2>
              <button type="button" className="icon-pill-btn" onClick={() => setShowExpenseModal(false)} aria-label="Close expense modal"><X size={16} /></button>
            </div>
            {expError && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} /> {expError}
              </div>
            )}
            <form onSubmit={handleSaveExpense} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-exp-title">Expense Title *</label>
                <input id="le-exp-title" value={expTitle} onChange={e => setExpTitle(e.target.value)} placeholder="e.g. Mandapam Hall Booking" required />
              </div>

              <div style={responsiveGridStyle(200, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-cat">Category *</label>
                  <select id="le-exp-cat" value={expCatId} onChange={e => setExpCatId(e.target.value)}>
                    {lifeEventCategories.map(c => (
                      <option key={c.id} value={c.id}>{GROUP_LABELS[c.group_code]} — {c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-vendor">Vendor (Optional)</label>
                  <select id="le-exp-vendor" value={expVendorId} onChange={e => setExpVendorId(e.target.value)}>
                    <option value="">None</option>
                    {eventVendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </div>
              </div>

              <div style={responsiveGridStyle(200, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-est">Estimated Amount ({cur})</label>
                  <input id="le-exp-est" inputMode="decimal" value={expEstimated} onChange={e => setExpEstimated(e.target.value)} placeholder="e.g. 80000" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-agreed">Agreed / Final Amount ({cur})</label>
                  <input id="le-exp-agreed" inputMode="decimal" value={expAgreed} onChange={e => setExpAgreed(e.target.value)} placeholder="Defaults to estimated" />
                </div>
              </div>

              <div style={responsiveGridStyle(200, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-status">Status</label>
                  <select id="le-exp-status" value={expStatus} onChange={e => setExpStatus(e.target.value as DbEventExpenseStatus)}>
                    <option value="PLANNED">Planned</option>
                    <option value="QUOTED">Quoted</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-due">Due Date</label>
                  <input id="le-exp-due" type="date" value={expDueDate} onChange={e => setExpDueDate(e.target.value)} />
                </div>
              </div>

              <div style={responsiveGridStyle(200, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-acct">Preferred Account</label>
                  <select id="le-exp-acct" value={expAccountId} onChange={e => setExpAccountId(e.target.value)}>
                    <option value="">Not selected</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-exp-inv">Invoice / Ref #</label>
                  <input id="le-exp-inv" value={expInvoice} onChange={e => setExpInvoice(e.target.value)} placeholder="INV-001" />
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-exp-notes">Notes</label>
                <input id="le-exp-notes" value={expNotes} onChange={e => setExpNotes(e.target.value)} placeholder="Terms, deliverables, or GST notes" />
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowExpenseModal(false)} disabled={expBusy}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={expBusy}>
                  {expBusy ? 'Saving...' : editingExpense ? 'Save Changes' : 'Create Expense'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Payment / Advance / Refund Modal */}
      {paymentTargetExpense && (
        <div className="modal-overlay" onClick={() => !payBusy && setPaymentTargetExpense(null)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="le-payment-modal-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 470 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-payment-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>
                Record {payKind === 'REFUND' ? 'Refund' : 'Expense Payment'}
              </h2>
              <button type="button" className="icon-pill-btn" onClick={() => setPaymentTargetExpense(null)} aria-label="Close payment modal"><X size={16} /></button>
            </div>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 12 }}>
              Expense: <strong>{paymentTargetExpense.title}</strong>
              {paymentTargetSummary && (
                <div style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: '0.78rem' }}>
                  <span>
                    {payKind === 'REFUND'
                      ? `Max refundable: ${formatMoney(paymentTargetSummary.netPaidMinor, cur, masked)}`
                      : `Remaining payable: ${formatMoney(paymentTargetSummary.remainingPayableMinor, cur, masked)}`}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() =>
                      setPayAmount(
                        minorToInputValue(
                          payKind === 'REFUND' ? paymentTargetSummary.netPaidMinor : paymentTargetSummary.remainingPayableMinor,
                          cur
                        )
                      )
                    }
                  >
                    Fill Full Amount
                  </button>
                </div>
              )}
            </div>
            {payError && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} /> {payError}
              </div>
            )}
            <form onSubmit={handleRecordPayment} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-pay-kind">Payment Kind</label>
                  <select id="le-pay-kind" value={payKind} onChange={e => { setPayKind(e.target.value as DbEventPaymentKind); setPayError(''); }}>
                    <option value="ADVANCE">Advance</option>
                    <option value="INSTALLMENT">Installment</option>
                    <option value="FINAL">Final Settlement</option>
                    <option value="REFUND">Refund</option>
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-pay-amt">Amount ({cur}) *</label>
                  <input id="le-pay-amt" inputMode="decimal" value={payAmount} onChange={e => setPayAmount(e.target.value)} placeholder="e.g. 20000" required />
                </div>
              </div>
              <div style={responsiveGridStyle(180, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-pay-date">Date</label>
                  <input id="le-pay-date" type="date" value={payDate} onChange={e => setPayDate(e.target.value)} required />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-pay-method">Method</label>
                  <select id="le-pay-method" value={payMethod} onChange={e => setPayMethod(e.target.value)}>
                    <option value="UPI">UPI</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CARD">Card</option>
                    <option value="CASH">Cash</option>
                  </select>
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-pay-acct">Post to WealthOS Ledger Account</label>
                <select id="le-pay-acct" value={payAccountId} onChange={e => setPayAccountId(e.target.value)}>
                  <option value="">Planning log only (do not alter account balance)</option>
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({formatMoney(a.current_balance_minor || 0, a.currency, masked)})</option>)}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-pay-note">Reference / Note</label>
                <input id="le-pay-note" value={payNote} onChange={e => setPayNote(e.target.value)} placeholder="UTR or receipt note" />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setPaymentTargetExpense(null)} disabled={payBusy}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={payBusy}>{payBusy ? 'Recording...' : 'Confirm Payment'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Custom Category Modal */}
      {showCustomCatModal && (
        <div className="modal-overlay" onClick={() => setShowCustomCatModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="le-cat-modal-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-cat-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>Add Custom Category</h2>
              <button type="button" className="icon-pill-btn" onClick={() => setShowCustomCatModal(false)} aria-label="Close category modal"><X size={16} /></button>
            </div>
            {customError && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 10, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} /> {customError}
              </div>
            )}
            <form onSubmit={handleCreateCustomCategory} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-cat-group">Category Group</label>
                <select id="le-cat-group" value={customGroup} onChange={e => setCustomGroup(e.target.value as DbEventCategoryGroup)}>
                  {(Object.keys(GROUP_LABELS) as DbEventCategoryGroup[]).map(g => (
                    <option key={g} value={g}>{GROUP_LABELS[g]}</option>
                  ))}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-cat-name">Category Name *</label>
                <input id="le-cat-name" value={customName} onChange={e => setCustomName(e.target.value)} placeholder="e.g. Mehendi Artist" required />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowCustomCatModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Category</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

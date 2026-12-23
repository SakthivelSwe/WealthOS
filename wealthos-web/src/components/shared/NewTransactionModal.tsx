import { useState, useMemo } from 'react';
import { useData } from '../../hooks/useData';
import { parseMoney, getCategoryDisplayName, formatAccountLabel, POPULAR_BANKS, type TxnType, type NeedWant } from '../../types';
import { X, Check, ArrowRightLeft, TrendingDown, TrendingUp, Plus, Building2 } from 'lucide-react';
import { format } from 'date-fns';
import { CategoryPicker } from './CategoryPicker';

interface NewTransactionModalProps {
  onClose: () => void;
}

export function NewTransactionModal({ onClose }: NewTransactionModalProps) {
  const { accounts, categories, addTransaction, addAccount, settings } = useData();
  const currency = settings?.currency || 'INR';
  const [showQuickAddBank, setShowQuickAddBank] = useState(false);

  const [type, setType] = useState<TxnType>('EXPENSE');
  const [amountStr, setAmountStr] = useState('');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id || '');
  const [categoryId, setCategoryId] = useState('');
  const [merchant, setMerchant] = useState('');
  const [description, setDescription] = useState('');
  const [needWant, setNeedWant] = useState<NeedWant | null>('NEED');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    const parsedMinor = parseMoney(amountStr, currency);
    if (!amountStr || parsedMinor <= 0) {
      setError('Please enter a valid positive amount.');
      return;
    }
    if (!accountId) {
      setError('Please select an account (or quick-add one above).');
      return;
    }

    // F-04 invariant: Transfer requires valid, distinct source and destination accounts
    if (type === 'TRANSFER') {
      if (!toAccountId) {
        setError('Please select a destination account for the transfer.');
        return;
      }
      if (accountId === toAccountId) {
        setError('Source and destination accounts must be different.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const amountMinor = parseMoney(amountStr, currency);
      if (amountMinor <= 0) {
        setError('Amount must be greater than zero.');
        setSubmitting(false);
        return;
      }
      const txnId = 'txn_' + Date.now();

      const resolvedCategoryId = type !== 'TRANSFER'
        ? (categoryId || (type === 'INCOME' ? 'cat_income_other' : 'cat_other'))
        : null;

      const journalEntries = [];
      if (type === 'EXPENSE') {
        journalEntries.push({ txn_id: txnId, account_id: accountId, category_id: null, amount_minor: -amountMinor });
        journalEntries.push({ txn_id: txnId, account_id: null, category_id: resolvedCategoryId, amount_minor: amountMinor });
      } else if (type === 'INCOME') {
        journalEntries.push({ txn_id: txnId, account_id: accountId, category_id: null, amount_minor: amountMinor });
        journalEntries.push({ txn_id: txnId, account_id: null, category_id: resolvedCategoryId, amount_minor: -amountMinor });
      } else if (type === 'TRANSFER') {
        journalEntries.push({ txn_id: txnId, account_id: accountId, category_id: null, amount_minor: -amountMinor });
        journalEntries.push({ txn_id: txnId, account_id: toAccountId, category_id: null, amount_minor: amountMinor });
      }

      await addTransaction({
        id: txnId,
        type,
        amount_minor: amountMinor,
        currency,
        local_date: date,
        local_time: format(new Date(), 'HH:mm'),
        account_id: accountId,
        to_account_id: type === 'TRANSFER' ? toAccountId : null,
        category_id: resolvedCategoryId,
        merchant: merchant.trim() || null,
        description: description.trim() || null,
        notes: null,
        payment_method: 'UPI',
        need_want: type === 'EXPENSE' ? needWant : null,
        tags: [],
        imported: false,
        source: 'WEB_MANUAL',
        created_at: Date.now(),
        updated_at: Date.now(),
        deleted_at: null,
      }, journalEntries);

      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to save transaction. Please try again.');
      setSubmitting(false);
    }
  };

  const activeTypeColor = type === 'EXPENSE'
    ? 'var(--accent-danger)'
    : type === 'INCOME'
    ? 'var(--accent-mint)'
    : 'var(--accent-blue)';

  // Keep category list memoized cleanly in case needed for validation display
  useMemo(() => categories.map(c => getCategoryDisplayName(c.id, categories)), [categories]);

  return (
    <div className="modal-overlay" onClick={() => !submitting && onClose()}>
      <div
        className="modal-content"
        role="dialog"
        aria-modal="true"
        aria-label="Add transaction"
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div>
            <h2 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.25rem', fontWeight: 800 }}>Add Transaction</h2>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>Recorded via balanced double-entry ledger</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="icon-pill-btn"
            aria-label="Close modal"
            style={{ width: 34, height: 34, minWidth: 34, padding: 0 }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Type Selector */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 18 }}>
          {[
            { id: 'EXPENSE', label: 'Expense', icon: TrendingDown, color: 'var(--accent-danger)', bg: 'var(--accent-danger-dim)' },
            { id: 'INCOME', label: 'Income', icon: TrendingUp, color: 'var(--accent-mint)', bg: 'var(--accent-mint-dim)' },
            { id: 'TRANSFER', label: 'Transfer', icon: ArrowRightLeft, color: 'var(--accent-blue)', bg: 'var(--accent-blue-dim)' },
          ].map(item => {
            const Icon = item.icon;
            const isSelected = type === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => { setType(item.id as TxnType); setError(''); }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  padding: '10px 8px',
                  borderRadius: 'var(--radius-md)',
                  background: isSelected ? item.bg : 'var(--bg-secondary)',
                  border: isSelected ? `1.5px solid ${item.color}` : '1px solid var(--border-color)',
                  color: isSelected ? item.color : 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  transition: 'all 0.16s ease',
                }}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label">Amount ({currency}) *</label>
            <input
              type="number"
              step="any"
              min="0.01"
              placeholder="0.00"
              value={amountStr}
              onChange={e => setAmountStr(e.target.value)}
              autoFocus
              required
              className="tabular-nums"
              style={{
                fontSize: '1.45rem',
                fontFamily: 'var(--font-outfit)',
                fontWeight: 800,
                color: activeTypeColor,
              }}
            />
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label className="form-label" style={{ marginBottom: 0 }}>
                {type === 'TRANSFER' ? 'From Account *' : 'Account *'}
              </label>
              <button
                type="button"
                onClick={() => setShowQuickAddBank(!showQuickAddBank)}
                className="btn btn-xs btn-ghost"
                style={{ color: 'var(--accent-primary)' }}
              >
                <Plus size={12} /> {showQuickAddBank ? 'Close' : 'Quick Add Account'}
              </button>
            </div>

            {showQuickAddBank && (
              <div
                style={{
                  padding: 12,
                  marginBottom: 10,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-color)',
                }}
              >
                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Building2 size={13} style={{ color: 'var(--accent-primary)' }} />
                  Tap to create &amp; select immediately:
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {POPULAR_BANKS.map(bank => (
                    <button
                      key={bank.id}
                      type="button"
                      onClick={async () => {
                        const newId = 'acc_' + bank.id + '_' + Date.now();
                        await addAccount({
                          id: newId,
                          name: bank.sampleName,
                          type: bank.defaultType,
                          institution: bank.name,
                          last_four: null,
                          opening_balance_minor: 0,
                          currency,
                          include_in_net_worth: true,
                          include_in_stats: true,
                          archived: false,
                          created_at: Date.now(),
                          updated_at: Date.now(),
                        });
                        setAccountId(newId);
                        setShowQuickAddBank(false);
                      }}
                      style={{
                        padding: '5px 10px',
                        borderRadius: 'var(--radius-pill)',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        border: `1px solid ${bank.color}55`,
                        background: bank.badgeBg,
                        color: bank.color,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: bank.color }} />
                      {bank.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <select value={accountId} onChange={e => setAccountId(e.target.value)} required>
              {accounts.length === 0 && <option value="">No accounts — click Quick Add Account above</option>}
              {accounts.map(acc => (
                <option key={acc.id} value={acc.id}>
                  {formatAccountLabel(acc)}
                </option>
              ))}
            </select>
          </div>

          {type === 'TRANSFER' && (
            <div className="form-group">
              <label className="form-label">Destination Account *</label>
              <select value={toAccountId} onChange={e => setToAccountId(e.target.value)} required>
                <option value="">Select destination account</option>
                {accounts.filter(a => a.id !== accountId).map(acc => (
                  <option key={acc.id} value={acc.id}>
                    {formatAccountLabel(acc)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {type !== 'TRANSFER' && (
            <div className="form-group">
              <label className="form-label">Category</label>
              <CategoryPicker
                type={type}
                value={categoryId}
                onChange={setCategoryId}
                categories={categories}
              />
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group">
              <label className="form-label">Merchant / Payee</label>
              <input placeholder="e.g. Swiggy, Metro, Salary" value={merchant} onChange={e => setMerchant(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Date *</label>
              <input type="date" value={date} onChange={e => setDate(e.target.value)} required />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Note (optional)</label>
            <input placeholder="Optional memo or details" value={description} onChange={e => setDescription(e.target.value)} />
          </div>

          {type === 'EXPENSE' && (
            <div className="form-group">
              <label className="form-label">Budget Lane</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                {[
                  { id: 'NEED', label: 'Need (Essential)', color: 'var(--accent-blue)', bg: 'var(--accent-blue-dim)' },
                  { id: 'WANT', label: 'Want (Lifestyle)', color: 'var(--accent-primary)', bg: 'var(--accent-primary-dim)' },
                  { id: 'SAVING', label: 'Saving (Invest)', color: 'var(--accent-mint)', bg: 'var(--accent-mint-dim)' },
                ].map(item => {
                  const active = needWant === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setNeedWant(item.id as NeedWant)}
                      style={{
                        padding: '8px 6px',
                        borderRadius: 'var(--radius-sm)',
                        background: active ? item.bg : 'var(--bg-secondary)',
                        border: active ? `1.5px solid ${item.color}` : '1px solid var(--border-color)',
                        color: active ? item.color : 'var(--text-secondary)',
                        fontSize: '0.78rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {error && (
            <div role="alert" style={{ color: 'var(--accent-danger)', background: 'var(--accent-danger-dim)', padding: '9px 12px', borderRadius: 'var(--radius-sm)', fontSize: '0.82rem', marginBottom: 14 }}>
              {error}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting} style={{ flex: 1 }}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting} style={{ flex: 2 }}>
              <Check size={16} /> {submitting ? 'Saving...' : 'Save Transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

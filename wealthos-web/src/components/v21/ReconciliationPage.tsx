import { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { formatMoney, getCurrencyInfo } from '../../types';
import { parseBankStatement } from '../../lib/statementParser';
import { reconcileBankStatement, type BankReconciliationResult } from '../../lib/bankReconciliation';
import { classifyTransaction } from '../../lib/classifier';
import { localDateIso } from '../../lib/backupRestore';
import { CheckCircle2, FileUp, GitCompare, AlertTriangle, Trash2 } from 'lucide-react';

export function ReconciliationPage() {
  const {
    accounts,
    transactions,
    reconciliationSessions,
    addTransaction,
    upsertReconciliationSession,
    deleteReconciliationSession,
    settings,
  } = useData();

  const activeAccounts = useMemo(() => accounts.filter(a => !a.archived), [accounts]);
  const [accountId, setAccountId] = useState<string>(() => activeAccounts[0]?.id || '');
  const selectedAccount = activeAccounts.find(a => a.id === accountId) || activeAccounts[0];
  const currency = selectedAccount?.currency || settings?.currency || 'INR';
  const masked = settings?.mask_amounts || false;

  const [csvText, setCsvText] = useState<string>('');
  const [result, setResult] = useState<BankReconciliationResult | null>(null);
  const [selectedMissing, setSelectedMissing] = useState<Set<string>>(new Set());
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const handleFileUpload = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('Statement file must be 10 MB or smaller.');
      return;
    }
    const text = await file.text();
    setCsvText(text);
    setErrorMsg('');
  };

  const handleRunReconcile = async () => {
    if (!selectedAccount) {
      setErrorMsg('Create an account first before reconciling a statement.');
      return;
    }
    if (!csvText.trim()) {
      setErrorMsg('Paste or upload CSV/TSV statement rows to reconcile.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMessage('');
    try {
      const info = getCurrencyInfo(currency);
      const parseResult = parseBankStatement(csvText, transactions, selectedAccount.id, 20000, undefined, info.minorUnit);
      if (parseResult.rows.length === 0) {
        setErrorMsg('No transaction rows could be parsed. Ensure Date, Description, and Amount columns are present.');
        setBusy(false);
        return;
      }

      const recon = reconcileBankStatement({
        accountId: selectedAccount.id,
        ledgerOpeningBalanceMinor: selectedAccount.opening_balance_minor || 0,
        existingTxns: transactions,
        parseResult,
      });

      setResult(recon);
      const defaults = new Set(recon.rows.filter(r => r.state === 'UNMATCHED').map(r => r.statementRow.id));
      setSelectedMissing(defaults);

      const dates = parseResult.rows.map((r: any) => String(r.date)).sort();
      const nowTs = Date.now();
      await upsertReconciliationSession({
        id: `recs_${nowTs}_${Math.random().toString(36).slice(2, 8)}`,
        account_id: selectedAccount.id,
        currency,
        statement_start_date: dates[0] || localDateIso(),
        statement_end_date: dates[dates.length - 1] || localDateIso(),
        opening_balance_minor: recon.statementOpeningMinor ?? selectedAccount.opening_balance_minor ?? 0,
        statement_closing_minor: recon.statementClosingMinor ?? recon.ledgerExpectedClosingMinor ?? 0,
        ledger_closing_minor: recon.ledgerExpectedClosingMinor ?? 0,
        status: recon.status,
        matched_count: recon.matchedCount,
        unmatched_count: recon.unmatchedCount,
        duplicate_count: recon.duplicateCount,
        import_batch_id: null,
        notes: recon.explanation,
        created_at: nowTs,
        updated_at: nowTs,
        deleted_at: null,
      });
      setStatusMessage(recon.explanation);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Reconciliation failed.');
    } finally {
      setBusy(false);
    }
  };

  const toggleRow = (id: string) => {
    setSelectedMissing(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmCreateMissing = async () => {
    if (!result || !selectedAccount || selectedMissing.size === 0 || busy) return;
    setBusy(true);
    setErrorMsg('');
    try {
      let created = 0;
      const nowTs = Date.now();
      for (const item of result.rows) {
        if (item.state !== 'UNMATCHED' || !selectedMissing.has(item.statementRow.id)) continue;
        const r = item.statementRow;
        const normType = r.type === 'TRANSFER' ? 'EXPENSE' : r.type;
        const cls = classifyTransaction(`${r.merchant || ''} ${r.description}`, r.amountMinor, r.paymentRail || 'NON_UPI', normType === 'INCOME');
        const categoryId = normType === 'INCOME' ? 'cat_income_other' : (cls.categoryId || 'cat_other');
        const txnId = `rec_${nowTs}_${created}_${Math.random().toString(36).slice(2, 7)}`;

        const entries =
          normType === 'INCOME'
            ? [
                { txn_id: txnId, account_id: selectedAccount.id, category_id: null, amount_minor: r.amountMinor },
                { txn_id: txnId, account_id: null, category_id: categoryId, amount_minor: -r.amountMinor },
              ]
            : [
                { txn_id: txnId, account_id: selectedAccount.id, category_id: null, amount_minor: -r.amountMinor },
                { txn_id: txnId, account_id: null, category_id: categoryId, amount_minor: r.amountMinor },
              ];

        await addTransaction(
          {
            id: txnId,
            type: normType,
            amount_minor: r.amountMinor,
            currency,
            local_date: r.date,
            local_time: '12:00',
            account_id: selectedAccount.id,
            to_account_id: null,
            category_id: categoryId,
            merchant: r.merchant || null,
            description: r.description,
            notes: 'Created from guided bank reconciliation',
            payment_method: 'BANK',
            need_want: cls.jarBucket === 'NEEDS' ? 'NEED' : 'WANT',
            tags: ['reconciled'],
            imported: true,
            source: 'BANK_RECONCILIATION',
            created_at: nowTs,
            updated_at: nowTs,
            deleted_at: null,
            rrn: r.reference || null,
            payment_rail: r.paymentRail,
            jar_bucket: cls.jarBucket,
            spend_emotion_tag: cls.emotionTag,
            is_recurring_mandate: cls.isRecurringMandate,
          } as any,
          entries
        );
        created++;
      }
      setSelectedMissing(new Set());
      setStatusMessage(`Created ${created} missing confirmed transaction(s) in ${selectedAccount.name}. Re-run reconciliation to verify.`);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Unable to create missing transactions.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div>
        <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.8rem', fontWeight: 800, margin: 0 }}>
          Bank Reconciliation Centre
        </h1>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
          Upload or paste CSV/TSV statements to match RRN, dates, amounts, and resolve discrepancies without duplicates
        </p>
      </div>

      {/* Input Card */}
      <div className="cyber-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 240, flex: '1 1 240px' }}>
            <label htmlFor="recon-account-select" className="form-label">Target Account *</label>
            <select id="recon-account-select" value={selectedAccount?.id || ''} onChange={e => setAccountId(e.target.value)}>
              {activeAccounts.map(a => (
                <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
              ))}
            </select>
          </div>

          <label className="btn btn-secondary" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <FileUp size={15} />
            <span>Upload CSV / TSV File</span>
            <input type="file" accept=".csv,.tsv,.txt" onChange={handleFileUpload} style={{ display: 'none' }} />
          </label>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label htmlFor="recon-csv-input" className="form-label">Statement CSV / TSV Content</label>
          <textarea
            id="recon-csv-input"
            rows={6}
            placeholder="Date,Description,Debit,Credit,Balance,Reference&#10;2026-12-01,Salary Credit,,50000,75000,NEFT9988"
            value={csvText}
            onChange={e => setCsvText(e.target.value)}
            style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}
          />
        </div>

        {errorMsg && (
          <div role="alert" style={{ padding: '10px 12px', background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', borderRadius: 'var(--radius-sm)', fontSize: '0.84rem' }}>
            {errorMsg}
          </div>
        )}

        {statusMessage && (
          <div style={{ padding: '10px 12px', background: 'var(--accent-mint-dim)', color: 'var(--accent-mint)', borderRadius: 'var(--radius-sm)', fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{statusMessage}</span>
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={handleRunReconcile}>
            <GitCompare size={15} /> {busy ? 'Analyzing...' : 'Run Statement Reconciliation'}
          </button>
          {result && selectedMissing.size > 0 && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleConfirmCreateMissing}>
              Confirm &amp; Create {selectedMissing.size} Missing Entry(s)
            </button>
          )}
        </div>
      </div>

      {/* Results Summary */}
      {result && (
        <>
          <div className="bento-grid">
            <div className="col-span-3">
              <div className="cyber-card">
                <div className="stat-label">Reconciliation Status</div>
                <div style={{ fontWeight: 800, fontSize: '1.05rem', marginTop: 6, color: result.status === 'FULLY_RECONCILED' ? 'var(--accent-mint)' : 'var(--accent-orange)' }}>
                  {result.status.replace(/_/g, ' ')}
                </div>
                <div className="stat-trend neutral">Matched {result.matchedCount} · Suggested {result.suggestedCount}</div>
              </div>
            </div>
            <div className="col-span-3">
              <div className="cyber-card">
                <div className="stat-label">Statement Closing</div>
                <div className="stat-value">
                  {result.statementClosingMinor != null ? formatMoney(result.statementClosingMinor, currency, masked) : '—'}
                </div>
                <div className="stat-trend neutral">From parsed statement</div>
              </div>
            </div>
            <div className="col-span-3">
              <div className="cyber-card">
                <div className="stat-label">Ledger Closing</div>
                <div className="stat-value">
                  {result.ledgerExpectedClosingMinor != null ? formatMoney(result.ledgerExpectedClosingMinor, currency, masked) : '—'}
                </div>
                <div className="stat-trend neutral">Closing variance: {result.closingDifferenceMinor != null ? formatMoney(result.closingDifferenceMinor, currency, masked) : 'N/A'}</div>
              </div>
            </div>
            <div className="col-span-3">
              <div className="cyber-card">
                <div className="stat-label">Duplicates / Missing</div>
                <div className="stat-value">{result.duplicateCount} / {result.unmatchedCount}</div>
                <div className="stat-trend neutral">Duplicate rows ignored safely</div>
              </div>
            </div>
          </div>

          <div className="cyber-card">
            <div className="cyber-title" style={{ marginBottom: 12 }}>Statement Line Items ({result.rows.length})</div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Create</th>
                    <th>Date</th>
                    <th>Description / Ref</th>
                    <th>State</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map(item => (
                    <tr key={item.statementRow.id}>
                      <td>
                        {item.state === 'UNMATCHED' ? (
                          <input
                            type="checkbox"
                            aria-label={`Select missing transaction ${item.statementRow.description}`}
                            checked={selectedMissing.has(item.statementRow.id)}
                            onChange={() => toggleRow(item.statementRow.id)}
                          />
                        ) : '—'}
                      </td>
                      <td className="tabular-nums">{item.statementRow.date}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{item.statementRow.description}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{item.matchReason}</div>
                      </td>
                      <td>
                        <span className={`badge ${item.state === 'MATCHED' ? 'badge-green' : item.state === 'DUPLICATE' ? 'badge-amber' : 'badge-cyan'}`}>
                          {item.state}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                        {formatMoney(item.statementRow.amountMinor, currency, masked)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Saved Sessions History */}
      {reconciliationSessions.length > 0 && (
        <div className="cyber-card">
          <div className="cyber-title" style={{ marginBottom: 10 }}>Past Reconciliation Sessions</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {reconciliationSessions.map(s => (
              <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: 'var(--radius-sm)' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                    {s.statement_start_date} → {s.statement_end_date} · {s.status.replace(/_/g, ' ')}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                    Matched {s.matched_count} · Unmatched {s.unmatched_count} · Duplicates {s.duplicate_count}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Delete reconciliation session"
                  className="btn btn-ghost btn-sm"
                  onClick={() => deleteReconciliationSession(s.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

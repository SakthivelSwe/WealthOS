import React, { useEffect, useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import {
  formatMoney,
  parseMoney,
  type LifeEvent,
  type LifeEventLoanOffer,
} from '../../types';
import {
  LOAN_SIMULATOR_DISCLAIMER,
  calculateLoanOffer,
  compareLoanOffers,
  type LoanOfferInput,
  type LoanRepaymentMethod,
} from '../../lib/emiSimulator';
import { simulateFundingMix, type MarriageDashboardSummary } from '../../lib/lifeEvents';
import { formatBpsPercent, parsePercentBps } from '../../lib/money';
import { localDateIso } from '../../lib/backupRestore';
import { ConfirmDialog, minorToInputValue, responsiveGridStyle, useEscapeKey } from './ConfirmDialog';
import {
  Calculator,
  Plus,
  Trash2,
  Info,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  X,
  AlertCircle,
} from 'lucide-react';

interface Props {
  event: LifeEvent;
  dashboard: MarriageDashboardSummary;
  masked: boolean;
}

export function LifeEventsLoanSimulatorTab({ event, dashboard, masked }: Props) {
  const {
    accounts,
    debts,
    financialProfile,
    settings,
    lifeEventLoanOffers,
    upsertLifeEventLoanOffer,
    deleteLifeEventLoanOffer,
    upsertLifeEventFundingScenario,
    deleteLifeEventFundingScenario,
    lifeEventFundingScenarios,
  } = useData();

  const cur = event.currency || 'INR';

  // Funding Mix Simulator inputs (loan defaults to 0 — never auto-recommended!)
  const [mixName, setMixName] = useState('Baseline Funding Plan');
  const [mixPersonal, setMixPersonal] = useState(() => minorToInputValue(dashboard.availableSavingsMinor, cur) || '0');
  const [mixMonthly, setMixMonthly] = useState(() => minorToInputValue(event.monthly_saving_capacity_minor, cur) || '0');
  const [mixMonths, setMixMonths] = useState(() => String(dashboard.countdown.remainingSavingMonths));
  const [mixContribs, setMixContribs] = useState(() => minorToInputValue(dashboard.receivedContributionsMinor, cur) || '0');
  const [mixEligibleCash, setMixEligibleCash] = useState('0');
  const [mixLoanPrincipal, setMixLoanPrincipal] = useState('0');
  const [mixOther, setMixOther] = useState('0');
  const [mixOtherLabel, setMixOtherLabel] = useState('Bonus / Maturity');
  const [scenarioStatus, setScenarioStatus] = useState<string | null>(null);

  // Sync funding mix defaults when switching between events
  useEffect(() => {
    setMixName('Baseline Funding Plan');
    setMixPersonal(minorToInputValue(dashboard.availableSavingsMinor, cur) || '0');
    setMixMonthly(minorToInputValue(event.monthly_saving_capacity_minor, cur) || '0');
    setMixMonths(String(dashboard.countdown.remainingSavingMonths));
    setMixContribs(minorToInputValue(dashboard.receivedContributionsMinor, cur) || '0');
    setMixEligibleCash('0');
    setMixLoanPrincipal('0');
    setMixOther('0');
    setMixOtherLabel('Bonus / Maturity');
    setScenarioStatus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id, cur]);

  // Budget context for loan affordability check
  const existingEmisMinor = useMemo(
    () => debts.filter(d => !d.archived).reduce((s, d) => s + d.expected_monthly_payment_minor, 0),
    [debts]
  );
  const defaultIncomeMinor = settings?.basis_income_minor || 0;
  const defaultExpensesMinor = financialProfile?.fixed_baseline_paise || 0;

  const [incomeStr, setIncomeStr] = useState(() => minorToInputValue(defaultIncomeMinor, cur) || '100000');
  const [existingEmiStr, setExistingEmiStr] = useState(() => minorToInputValue(existingEmisMinor, cur) || '0');
  const [regExpensesStr, setRegExpensesStr] = useState(() => minorToInputValue(defaultExpensesMinor, cur) || '40000');
  const [repayBudgetStr, setRepayBudgetStr] = useState('15000');

  // Add Loan Offer Modal
  const [showOfferModal, setShowOfferModal] = useState(false);
  const [offerLabel, setOfferLabel] = useState('');
  const [offerPrincipal, setOfferPrincipal] = useState('200000');
  const [offerRate, setOfferRate] = useState('11');
  const [offerTenure, setOfferTenure] = useState('24');
  const [offerProcFee, setOfferProcFee] = useState('2000');
  const [offerGstRate, setOfferGstRate] = useState('18');
  const [offerAddCharges, setOfferAddCharges] = useState('0');
  const [offerMethod, setOfferMethod] = useState<LoanRepaymentMethod>('REDUCING_BALANCE');
  const [offerFirstDate, setOfferFirstDate] = useState(localDateIso());
  const [offerError, setOfferError] = useState('');
  const [offerBusy, setOfferBusy] = useState(false);

  const [expandedScheduleId, setExpandedScheduleId] = useState<string | null>(null);
  const [deleteOfferTarget, setDeleteOfferTarget] = useState<{ id: string; label: string } | null>(null);

  useEscapeKey(showOfferModal && !offerBusy, () => setShowOfferModal(false));

  const eligibleLiquidCash = useMemo(
    () =>
      accounts
        .filter(a => !a.archived && a.currency === cur && ['BANK', 'CASH', 'UPI_WALLET', 'SAVINGS'].includes(a.type))
        .reduce((s, a) => s + Math.max(0, a.current_balance_minor || 0), 0),
    [accounts, cur]
  );

  const mixResult = useMemo(
    () =>
      simulateFundingMix({
        totalEstimatedBudgetMinor: dashboard.estimatedBudgetMinor,
        personalSavingsMinor: Math.max(0, parseMoney(mixPersonal || '0', cur)),
        monthlySavingsMinor: Math.max(0, parseMoney(mixMonthly || '0', cur)),
        savingMonths: Math.max(0, parseInt(mixMonths || '0', 10) || 0),
        confirmedContributionsMinor: Math.max(0, parseMoney(mixContribs || '0', cur)),
        eligibleCashMinor: Math.max(0, parseMoney(mixEligibleCash || '0', cur)),
        loanPrincipalMinor: Math.max(0, parseMoney(mixLoanPrincipal || '0', cur)),
        otherFundingMinor: Math.max(0, parseMoney(mixOther || '0', cur)),
      }),
    [dashboard.estimatedBudgetMinor, mixPersonal, mixMonthly, mixMonths, mixContribs, mixEligibleCash, mixLoanPrincipal, mixOther, cur]
  );

  const eventOffers = useMemo(
    () => lifeEventLoanOffers.filter(o => o.event_id === event.id && !o.deleted_at),
    [lifeEventLoanOffers, event.id]
  );

  const eventScenarios = useMemo(
    () => lifeEventFundingScenarios.filter(s => s.event_id === event.id && !s.deleted_at),
    [lifeEventFundingScenarios, event.id]
  );

  const comparison = useMemo(() => {
    const inputs: LoanOfferInput[] = eventOffers.map(o => ({
      id: o.id,
      lenderLabel: o.lender_label,
      principalMinor: o.principal_minor,
      annualRateBps: o.annual_rate_bps,
      tenureMonths: o.tenure_months,
      processingFeeMinor: o.processing_fee_minor,
      gstOnFeeBps: o.gst_on_fee_bps,
      additionalChargesMinor: o.additional_charges_minor,
      repaymentMethod: o.repayment_method,
      firstPaymentDate: o.first_payment_date || localDateIso(),
    }));
    return compareLoanOffers(inputs, {
      monthlyIncomeMinor: Math.max(0, parseMoney(incomeStr || '0', cur)),
      existingEmisMinor: Math.max(0, parseMoney(existingEmiStr || '0', cur)),
      regularMonthlyExpensesMinor: Math.max(0, parseMoney(regExpensesStr || '0', cur)),
      declaredRepaymentBudgetMinor: Math.max(0, parseMoney(repayBudgetStr || '0', cur)),
    });
  }, [eventOffers, incomeStr, existingEmiStr, regExpensesStr, repayBudgetStr, cur]);

  const handleSaveScenario = async () => {
    const nowTs = Date.now();
    const label = mixName.trim() || 'Funding Scenario';
    await upsertLifeEventFundingScenario({
      id: `lefs_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
      event_id: event.id,
      name: label,
      personal_savings_minor: Math.max(0, parseMoney(mixPersonal || '0', cur)),
      monthly_savings_minor: Math.max(0, parseMoney(mixMonthly || '0', cur)),
      saving_months: Math.max(0, parseInt(mixMonths || '0', 10) || 0),
      confirmed_contributions_minor: Math.max(0, parseMoney(mixContribs || '0', cur)),
      eligible_cash_minor: Math.max(0, parseMoney(mixEligibleCash || '0', cur)),
      loan_principal_minor: Math.max(0, parseMoney(mixLoanPrincipal || '0', cur)),
      other_funding_minor: Math.max(0, parseMoney(mixOther || '0', cur)),
      other_funding_label: mixOtherLabel.trim() || null,
      notes: null,
      is_selected: true,
      created_at: nowTs,
      updated_at: nowTs,
      deleted_at: null,
    });
    setScenarioStatus(`Saved scenario "${label}".`);
    setTimeout(() => setScenarioStatus(null), 2600);
  };

  const handleAddOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setOfferError('');
    const principalMinor = parseMoney(offerPrincipal || '0', cur);
    const tenureMonths = parseInt(offerTenure || '0', 10) || 0;
    const rateBps = offerMethod === 'ZERO_INTEREST' ? 0 : parsePercentBps(offerRate);
    const feeMinor = parseMoney(offerProcFee || '0', cur);
    const gstBps = parsePercentBps(offerGstRate || '0');
    const addMinor = parseMoney(offerAddCharges || '0', cur);

    if (principalMinor <= 0) {
      setOfferError('Principal must be greater than zero.');
      return;
    }
    if (tenureMonths <= 0 || tenureMonths > 360) {
      setOfferError('Tenure must be between 1 and 360 months.');
      return;
    }
    if (rateBps < 0 || feeMinor < 0 || gstBps < 0 || addMinor < 0) {
      setOfferError('Interest rate, fees, GST, and charges cannot be negative.');
      return;
    }

    setOfferBusy(true);
    try {
      const nowTs = Date.now();
      const row: Omit<LifeEventLoanOffer, 'user_id'> = {
        id: `lelo_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
        event_id: event.id,
        lender_label: offerLabel.trim() || `Offer (${formatBpsPercent(rateBps)} / ${tenureMonths}m)`,
        principal_minor: principalMinor,
        annual_rate_bps: rateBps,
        tenure_months: tenureMonths,
        processing_fee_minor: feeMinor,
        gst_on_fee_bps: gstBps,
        additional_charges_minor: addMinor,
        repayment_method: offerMethod,
        first_payment_date: offerFirstDate || localDateIso(),
        notes: null,
        created_at: nowTs,
        updated_at: nowTs,
        deleted_at: null,
      };
      calculateLoanOffer({
        id: row.id,
        lenderLabel: row.lender_label,
        principalMinor: row.principal_minor,
        annualRateBps: row.annual_rate_bps,
        tenureMonths: row.tenure_months,
        processingFeeMinor: row.processing_fee_minor,
        gstOnFeeBps: row.gst_on_fee_bps,
        additionalChargesMinor: row.additional_charges_minor,
        repaymentMethod: row.repayment_method,
        firstPaymentDate: row.first_payment_date || undefined,
      });
      await upsertLifeEventLoanOffer(row);
      setShowOfferModal(false);
      setOfferLabel('');
    } catch (err: any) {
      setOfferError(err?.message || 'Could not simulate loan offer.');
    } finally {
      setOfferBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Mandatory Simulator Disclaimer */}
      <div style={{ display: 'flex', gap: 10, padding: '12px 16px', borderRadius: 'var(--radius-md)', background: 'var(--accent-orange-dim)', border: '1px solid rgba(255, 184, 107, 0.35)', fontSize: '0.82rem', color: 'var(--text-primary)' }}>
        <Info size={16} style={{ color: 'var(--accent-orange)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>{LOAN_SIMULATOR_DISCLAIMER}</strong> This is an offline mathematical simulator — WealthOS never initiates loans, checks third-party credit bureaus, or recommends borrowing automatically.
        </div>
      </div>

      {/* Part 1: Multi-Source Funding Mix Planner */}
      <div className="cyber-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div>
            <h3 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, margin: 0 }}>Event Funding Mix Simulator</h3>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
              Eligible liquid cash across your {cur} accounts: {formatMoney(eligibleLiquidCash, cur, masked)}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {scenarioStatus && (
              <span role="status" style={{ fontSize: '0.78rem', color: 'var(--accent-mint)', fontWeight: 600 }}>
                {scenarioStatus}
              </span>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleSaveScenario}>
              Save Funding Scenario
            </button>
          </div>
        </div>

        <div style={{ ...responsiveGridStyle(165, 12), marginBottom: 16 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-name">Scenario Name</label>
            <input id="le-mix-name" value={mixName} onChange={e => setMixName(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-pers">Personal Savings ({cur})</label>
            <input id="le-mix-pers" inputMode="decimal" value={mixPersonal} onChange={e => setMixPersonal(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-mo">Monthly Savings ({cur})</label>
            <input id="le-mix-mo" inputMode="decimal" value={mixMonthly} onChange={e => setMixMonthly(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-mos">Saving Months</label>
            <input id="le-mix-mos" type="number" min={0} value={mixMonths} onChange={e => setMixMonths(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-con">Confirmed Contributions</label>
            <input id="le-mix-con" inputMode="decimal" value={mixContribs} onChange={e => setMixContribs(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-cash">Eligible Cash ({cur})</label>
            <input id="le-mix-cash" inputMode="decimal" value={mixEligibleCash} onChange={e => setMixEligibleCash(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-loan">Optional Loan ({cur})</label>
            <input id="le-mix-loan" inputMode="decimal" value={mixLoanPrincipal} onChange={e => setMixLoanPrincipal(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-other-lbl">Other Source Label</label>
            <input id="le-mix-other-lbl" value={mixOtherLabel} onChange={e => setMixOtherLabel(e.target.value)} placeholder="e.g. Annual Bonus" />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-mix-other">{mixOtherLabel || 'Other Source'} ({cur})</label>
            <input id="le-mix-other" inputMode="decimal" value={mixOther} onChange={e => setMixOther(e.target.value)} />
          </div>
        </div>

        <div style={{ ...responsiveGridStyle(180, 12), padding: 14, borderRadius: 12, background: 'var(--bg-secondary)' }}>
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Non-Loan Funding</div>
            <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '1.15rem', color: 'var(--accent-mint)' }}>
              {formatMoney(mixResult.nonLoanFundingMinor, cur, masked)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Gap Without Loan</div>
            <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '1.15rem', color: mixResult.uncoveredGapWithoutLoanMinor > 0 ? 'var(--accent-orange)' : 'var(--accent-mint)' }}>
              {formatMoney(mixResult.uncoveredGapWithoutLoanMinor, cur, masked)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Total With Optional Loan</div>
            <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '1.15rem' }}>
              {formatMoney(mixResult.totalFundingWithLoanMinor, cur, masked)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>Uncovered Gap (or Surplus)</div>
            <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '1.15rem', color: mixResult.uncoveredGapWithLoanMinor > 0 ? 'var(--accent-danger)' : 'var(--accent-mint)' }}>
              {mixResult.uncoveredGapWithLoanMinor > 0
                ? formatMoney(mixResult.uncoveredGapWithLoanMinor, cur, masked)
                : `+${formatMoney(mixResult.surplusMinor, cur, masked)} surplus`}
            </div>
          </div>
        </div>

        {eventScenarios.length > 0 && (
          <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {eventScenarios.map(sc => (
              <div key={sc.id} className="badge badge-purple" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 10px' }}>
                <span>{sc.name}</span>
                <button type="button" onClick={() => deleteLifeEventFundingScenario(sc.id)} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, display: 'inline-flex' }} aria-label={`Delete ${sc.name}`}>
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Part 2: Repayment Capacity & Loan Offer Comparison */}
      <div className="cyber-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div>
            <h3 style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Calculator size={18} style={{ color: 'var(--accent-orange)' }} />
              Manual Loan Offer Comparison &amp; EMI Calculator
            </h3>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>
              Compare full borrowing cost (interest + processing fee + GST + charges) and repayment budget fit.
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => { setOfferError(''); setShowOfferModal(true); }}>
            <Plus size={15} /> Add Loan Offer
          </button>
        </div>

        <div style={{ ...responsiveGridStyle(165, 12), marginBottom: 16 }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-ctx-inc">Monthly Income ({cur})</label>
            <input id="le-ctx-inc" inputMode="decimal" value={incomeStr} onChange={e => setIncomeStr(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-ctx-emi">Existing EMIs ({cur})</label>
            <input id="le-ctx-emi" inputMode="decimal" value={existingEmiStr} onChange={e => setExistingEmiStr(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-ctx-exp">Regular Monthly Expenses</label>
            <input id="le-ctx-exp" inputMode="decimal" value={regExpensesStr} onChange={e => setRegExpensesStr(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="le-ctx-rep">Declared Repayment Budget</label>
            <input id="le-ctx-rep" inputMode="decimal" value={repayBudgetStr} onChange={e => setRepayBudgetStr(e.target.value)} />
          </div>
        </div>

        {comparison.items.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', background: 'var(--bg-secondary)', borderRadius: 12, color: 'var(--text-tertiary)' }}>
            No manual loan offers added yet. Add 2 or more offers (e.g., 11% for 24m vs 13% for 36m) to compare total borrowing cost.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {comparison.items.map(item => {
              const o = item.offer;
              const isCheapest = o.id === comparison.cheapestOfferId;
              const isLowestEmi = o.id === comparison.lowestEmiOfferId;
              const scheduleOpen = expandedScheduleId === o.id;

              return (
                <div key={o.id} style={{ padding: 16, borderRadius: 14, background: 'var(--bg-secondary)', border: isCheapest ? '1px solid var(--accent-mint)' : '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '1rem', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ overflowWrap: 'anywhere' }}>{o.lenderLabel}</span>
                        {isCheapest && <span className="badge badge-green">Lowest Total Outflow</span>}
                        {isLowestEmi && <span className="badge badge-cyan">Lowest Monthly EMI</span>}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                        Principal: {formatMoney(o.principalMinor, cur, masked)} • {formatBpsPercent(o.annualRateBps)} ({o.repaymentMethod === 'ZERO_INTEREST' ? 'Zero Interest' : 'Reducing Balance'}) • {o.tenureMonths} months • First due: {o.firstPaymentDate}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setExpandedScheduleId(scheduleOpen ? null : o.id)}
                        aria-expanded={scheduleOpen}
                      >
                        {scheduleOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        Schedule ({o.schedule.length})
                      </button>
                      <button
                        type="button"
                        className="icon-pill-btn"
                        aria-label={`Delete ${o.lenderLabel}`}
                        onClick={() => setDeleteOfferTarget({ id: o.id, label: o.lenderLabel })}
                      >
                        <Trash2 size={14} style={{ color: 'var(--accent-danger)' }} />
                      </button>
                    </div>
                  </div>

                  <div style={responsiveGridStyle(145, 10)}>
                    <div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Monthly EMI (Final: {formatMoney(o.finalPaymentMinor, cur, masked)})</div>
                      <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '1.1rem', color: 'var(--accent-orange)' }}>
                        {formatMoney(o.monthlyEmiMinor, cur, masked)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Total Interest</div>
                      <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{formatMoney(o.totalInterestMinor, cur, masked)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Upfront Fees (Fee + GST + Other)</div>
                      <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{formatMoney(o.upfrontFeesMinor, cur, masked)}</div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Total Borrowing Cost</div>
                      <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent-danger)' }}>
                        {formatMoney(o.totalBorrowingCostMinor, cur, masked)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)' }}>Effective Total Outflow</div>
                      <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800 }}>{formatMoney(o.effectiveTotalOutflowMinor, cur, masked)}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border-subtle)', fontSize: '0.78rem' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: item.fitsDeclaredBudget ? 'var(--accent-mint)' : 'var(--accent-danger)' }}>
                      {item.fitsDeclaredBudget ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                      {item.fitsDeclaredBudget ? 'Fits declared repayment budget' : 'Exceeds declared repayment budget'}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: item.fitsDisposableIncome ? 'var(--accent-mint)' : 'var(--accent-danger)' }}>
                      {item.fitsDisposableIncome ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                      Post-EMI disposable: {formatMoney(item.postEmiDisposableMinor, cur, masked)} (Debt/income: {item.totalObligationRatioPctOneDecimal})
                    </span>
                    {item.extraCostVsCheapestMinor > 0 && (
                      <span style={{ color: 'var(--text-tertiary)' }}>
                        +{formatMoney(item.extraCostVsCheapestMinor, cur, masked)} higher than lowest-cost offer
                      </span>
                    )}
                  </div>

                  {scheduleOpen && (
                    <div style={{ marginTop: 12, maxHeight: 260, overflowY: 'auto', overflowX: 'auto', borderRadius: 10, border: '1px solid var(--border-subtle)' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.76rem', minWidth: 540 }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-card)', borderBottom: '1px solid var(--border-subtle)', textAlign: 'right' }}>
                            <th style={{ padding: '8px 10px', textAlign: 'left' }}>#</th>
                            <th style={{ padding: '8px 10px', textAlign: 'left' }}>Due Date</th>
                            <th style={{ padding: '8px 10px' }}>Opening</th>
                            <th style={{ padding: '8px 10px' }}>EMI</th>
                            <th style={{ padding: '8px 10px' }}>Principal</th>
                            <th style={{ padding: '8px 10px' }}>Interest</th>
                            <th style={{ padding: '8px 10px' }}>Closing</th>
                          </tr>
                        </thead>
                        <tbody>
                          {o.schedule.map(row => (
                            <tr key={row.installmentNumber} style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'right', fontFamily: 'var(--font-mono)' }}>
                              <td style={{ padding: '6px 10px', textAlign: 'left' }}>{row.installmentNumber}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'left' }}>{row.dueDate}</td>
                              <td style={{ padding: '6px 10px' }}>{formatMoney(row.openingBalanceMinor, cur, masked)}</td>
                              <td style={{ padding: '6px 10px', fontWeight: 700 }}>{formatMoney(row.emiMinor, cur, masked)}</td>
                              <td style={{ padding: '6px 10px', color: 'var(--accent-mint)' }}>{formatMoney(row.principalMinor, cur, masked)}</td>
                              <td style={{ padding: '6px 10px', color: 'var(--accent-orange)' }}>{formatMoney(row.interestMinor, cur, masked)}</td>
                              <td style={{ padding: '6px 10px' }}>{formatMoney(row.closingBalanceMinor, cur, masked)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteOfferTarget)}
        title="Remove Loan Offer?"
        message={`Remove simulated offer "${deleteOfferTarget?.label || ''}" from comparison?`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => {
          if (deleteOfferTarget) deleteLifeEventLoanOffer(deleteOfferTarget.id);
          setDeleteOfferTarget(null);
        }}
        onCancel={() => setDeleteOfferTarget(null)}
      />

      {/* Add Loan Offer Modal */}
      {showOfferModal && (
        <div className="modal-overlay" onClick={() => !offerBusy && setShowOfferModal(false)}>
          <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="le-offer-modal-title" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-offer-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.15rem', fontWeight: 800, margin: 0 }}>Add Loan Offer to Compare</h2>
              <button type="button" className="icon-pill-btn" onClick={() => setShowOfferModal(false)} aria-label="Close loan offer modal"><X size={16} /></button>
            </div>
            {offerError && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertCircle size={15} style={{ flexShrink: 0 }} /> {offerError}
              </div>
            )}
            <form onSubmit={handleAddOffer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-off-lbl">Offer Label</label>
                <input id="le-off-lbl" value={offerLabel} onChange={e => setOfferLabel(e.target.value)} placeholder="e.g. Offer A — Bank Personal Loan" />
              </div>
              <div style={responsiveGridStyle(190, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-off-prin">Principal ({cur}) *</label>
                  <input id="le-off-prin" inputMode="decimal" value={offerPrincipal} onChange={e => setOfferPrincipal(e.target.value)} required />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-off-meth">Repayment Method</label>
                  <select id="le-off-meth" value={offerMethod} onChange={e => setOfferMethod(e.target.value as LoanRepaymentMethod)}>
                    <option value="REDUCING_BALANCE">Reducing Balance</option>
                    <option value="ZERO_INTEREST">Zero-Interest (Principal ÷ Months)</option>
                  </select>
                </div>
              </div>
              <div style={responsiveGridStyle(190, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-off-rate">Annual Interest Rate (%)</label>
                  <input id="le-off-rate" inputMode="decimal" value={offerRate} onChange={e => setOfferRate(e.target.value)} disabled={offerMethod === 'ZERO_INTEREST'} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-off-ten">Tenure (Months) *</label>
                  <input id="le-off-ten" type="number" min={1} max={360} value={offerTenure} onChange={e => setOfferTenure(e.target.value)} required />
                </div>
              </div>
              <div style={responsiveGridStyle(130, 10)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-off-fee">Processing Fee ({cur})</label>
                  <input id="le-off-fee" inputMode="decimal" value={offerProcFee} onChange={e => setOfferProcFee(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-off-gst">GST on Fee (%)</label>
                  <input id="le-off-gst" inputMode="decimal" value={offerGstRate} onChange={e => setOfferGstRate(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-off-chg">Other Charges ({cur})</label>
                  <input id="le-off-chg" inputMode="decimal" value={offerAddCharges} onChange={e => setOfferAddCharges(e.target.value)} />
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-off-date">First Payment Date</label>
                <input id="le-off-date" type="date" value={offerFirstDate} onChange={e => setOfferFirstDate(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowOfferModal(false)} disabled={offerBusy}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={offerBusy}>{offerBusy ? 'Simulating...' : 'Simulate & Add Offer'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

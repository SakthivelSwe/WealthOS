import React, { useMemo, useState } from 'react';
import { useData } from '../../hooks/useData';
import { useAuth } from '../../hooks/useAuth';
import {
  CURRENCIES,
  formatMoney,
  getCurrencyInfo,
  parseMoney,
  type DbLifeEventType,
  type LifeEvent,
} from '../../types';
import { computeMarriageDashboard, computeExpenseSummary } from '../../lib/lifeEvents';
import { localDateIso } from '../../lib/backupRestore';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { ConfirmDialog, minorToInputValue, responsiveGridStyle, useEscapeKey } from './ConfirmDialog';
import { LifeEventsExpensesTab } from './LifeEventsExpensesTab';
import { LifeEventsVendorsTab } from './LifeEventsVendorsTab';
import { LifeEventsContributionsTab } from './LifeEventsContributionsTab';
import { LifeEventsSavingsTab } from './LifeEventsSavingsTab';
import { LifeEventsLoanSimulatorTab } from './LifeEventsLoanSimulatorTab';
import { LifeEventsReportsTab } from './LifeEventsReportsTab';
import {
  Heart,
  Home,
  Car,
  GraduationCap,
  Shield,
  Users,
  Plane,
  Target,
  Plus,
  Edit3,
  Archive,
  Calendar,
  MapPin,
  Sparkles,
  AlertTriangle,
  Clock,
  X,
  CheckCircle2,
  Loader2,
  Receipt,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

const EVENT_TYPES: Array<{ id: DbLifeEventType; label: string; icon: any }> = [
  { id: 'MARRIAGE', label: 'Marriage / Wedding', icon: Heart },
  { id: 'HOME_PURCHASE', label: 'Home Purchase', icon: Home },
  { id: 'VEHICLE_PURCHASE', label: 'Vehicle Purchase', icon: Car },
  { id: 'EDUCATION', label: 'Education', icon: GraduationCap },
  { id: 'EMERGENCY_FUND', label: 'Emergency Fund', icon: Shield },
  { id: 'FAMILY_FUNCTION', label: 'Family Function', icon: Users },
  { id: 'TRAVEL', label: 'Travel', icon: Plane },
  { id: 'OTHER', label: 'Other Financial Goal', icon: Target },
];

type WorkspaceTab =
  | 'dashboard'
  | 'expenses'
  | 'vendors'
  | 'contributions'
  | 'savings'
  | 'simulator'
  | 'reports';

export function LifeEventsPage() {
  const {
    accounts,
    goals,
    settings,
    lifeEvents,
    lifeEventDates,
    lifeEventCategoryBudgets,
    lifeEventExpenses,
    lifeEventPayments,
    lifeEventContributions,
    lifeEventSavingsAllocations,
    upsertLifeEvent,
    archiveLifeEvent,
    upsertLifeEventDate,
    deleteLifeEventDate,
  } = useData();
  const { isDemo } = useAuth();

  const masked = settings?.mask_amounts || false;
  const defaultCurrency = settings?.currency || 'INR';
  const todayYmd = localDateIso();

  const activeEvents = useMemo(
    () => lifeEvents.filter(e => !e.deleted_at && e.status !== 'ARCHIVED'),
    [lifeEvents]
  );

  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const activeEvent = useMemo(() => {
    if (activeEvents.length === 0) return null;
    if (selectedEventId) {
      const found = activeEvents.find(e => e.id === selectedEventId);
      if (found) return found;
    }
    return activeEvents[0];
  }, [activeEvents, selectedEventId]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [quickOpenAddExpense, setQuickOpenAddExpense] = useState(false);

  // Accessible Archive confirmation
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);

  // Toast status feedback
  const [pageStatus, setPageStatus] = useState<string | null>(null);

  // Create / Edit Plan Wizard Modal
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState<LifeEvent | null>(null);
  const [planType, setPlanType] = useState<DbLifeEventType>('MARRIAGE');
  const [planName, setPlanName] = useState('');
  const [planDate, setPlanDate] = useState('');
  const [engagementDate, setEngagementDate] = useState('');
  const [receptionDate, setReceptionDate] = useState('');
  const [customMilestoneLabel, setCustomMilestoneLabel] = useState('');
  const [customMilestoneDate, setCustomMilestoneDate] = useState('');
  const [planCity, setPlanCity] = useState('');
  const [planVenue, setPlanVenue] = useState('');
  const [planCurrency, setPlanCurrency] = useState(defaultCurrency);
  const [planBudget, setPlanBudget] = useState('');
  const [planSavings, setPlanSavings] = useState('0');
  const [planMonthlyCap, setPlanMonthlyCap] = useState('0');
  const [planFamilyExp, setPlanFamilyExp] = useState('0');
  const [planAddFunding, setPlanAddFunding] = useState('0');
  const [planLinkedAcct, setPlanLinkedAcct] = useState('');
  const [planLinkedGoal, setPlanLinkedGoal] = useState('');
  const [planNotes, setPlanNotes] = useState('');
  const [planError, setPlanError] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Optional Read-Only AI Explainer State
  const [aiExplaining, setAiExplaining] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);

  useEscapeKey(showPlanModal && !savingPlan, () => setShowPlanModal(false));

  const openCreatePlan = (presetType: DbLifeEventType = 'MARRIAGE') => {
    setEditingPlan(null);
    setPlanType(presetType);
    setPlanName(presetType === 'MARRIAGE' ? 'Wedding Financial Plan' : '');
    setPlanDate('');
    setEngagementDate('');
    setReceptionDate('');
    setCustomMilestoneLabel('');
    setCustomMilestoneDate('');
    setPlanCity('');
    setPlanVenue('');
    setPlanCurrency(defaultCurrency);
    setPlanBudget('');
    setPlanSavings('0');
    setPlanMonthlyCap('0');
    setPlanFamilyExp('0');
    setPlanAddFunding('0');
    setPlanLinkedAcct('');
    setPlanLinkedGoal('');
    setPlanNotes('');
    setPlanError('');
    setShowPlanModal(true);
  };

  const openEditPlan = (ev: LifeEvent) => {
    const dates = lifeEventDates.filter(d => d.event_id === ev.id && !d.deleted_at);
    const eng = dates.find(d => d.label.toLowerCase() === 'engagement');
    const rec = dates.find(d => d.label.toLowerCase() === 'reception');
    const evCur = ev.currency || defaultCurrency;

    setEditingPlan(ev);
    setPlanType(ev.event_type);
    setPlanName(ev.name);
    setPlanDate(ev.primary_date || '');
    setEngagementDate(eng?.event_date || '');
    setReceptionDate(rec?.event_date || '');
    setCustomMilestoneLabel('');
    setCustomMilestoneDate('');
    setPlanCity(ev.city || '');
    setPlanVenue(ev.venue || '');
    setPlanCurrency(evCur);
    setPlanBudget(minorToInputValue(ev.estimated_budget_minor, evCur) || '0');
    setPlanSavings(minorToInputValue(ev.personal_savings_minor, evCur) || '0');
    setPlanMonthlyCap(minorToInputValue(ev.monthly_saving_capacity_minor, evCur) || '0');
    setPlanFamilyExp(minorToInputValue(ev.family_contribution_expectation_minor, evCur) || '0');
    setPlanAddFunding(minorToInputValue(ev.additional_funding_req_minor, evCur) || '0');
    setPlanLinkedAcct(ev.linked_account_id || '');
    setPlanLinkedGoal(ev.linked_goal_id || '');
    setPlanNotes(ev.notes || '');
    setPlanError('');
    setShowPlanModal(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlanError('');
    if (!planName.trim()) {
      setPlanError('Plan name is required.');
      return;
    }
    if ((customMilestoneLabel.trim() && !customMilestoneDate) || (!customMilestoneLabel.trim() && customMilestoneDate)) {
      setPlanError('Enter both a label and a date for the extra milestone, or leave both empty.');
      return;
    }
    const cur = planCurrency || 'INR';
    const budgetMinor = parseMoney(planBudget || '0', cur);
    const savingsMinor = parseMoney(planSavings || '0', cur);
    const monthlyCapMinor = parseMoney(planMonthlyCap || '0', cur);
    const familyExpMinor = parseMoney(planFamilyExp || '0', cur);
    const addFundingMinor = parseMoney(planAddFunding || '0', cur);
    if (budgetMinor < 0 || savingsMinor < 0 || monthlyCapMinor < 0 || familyExpMinor < 0 || addFundingMinor < 0) {
      setPlanError('Amounts cannot be negative.');
      return;
    }

    setSavingPlan(true);
    try {
      const nowTs = Date.now();
      const id = editingPlan?.id || `le_${Math.random().toString(36).slice(2, 10)}${nowTs}`;

      await upsertLifeEvent({
        id,
        event_type: planType,
        name: planName.trim(),
        primary_date: planDate || null,
        city: planCity.trim() || null,
        venue: planVenue.trim() || null,
        currency: cur,
        estimated_budget_minor: Math.max(0, budgetMinor),
        personal_savings_minor: Math.max(0, savingsMinor),
        monthly_saving_capacity_minor: Math.max(0, monthlyCapMinor),
        family_contribution_expectation_minor: Math.max(0, familyExpMinor),
        additional_funding_req_minor: Math.max(0, addFundingMinor),
        notes: planNotes.trim() || null,
        status: editingPlan?.status || 'ACTIVE',
        linked_account_id: planLinkedAcct || null,
        linked_goal_id: planLinkedGoal || null,
        created_at: editingPlan?.created_at ?? nowTs,
        updated_at: nowTs,
        deleted_at: null,
      });

      const existingDates = lifeEventDates.filter(d => d.event_id === id && !d.deleted_at);
      const saveMilestone = async (label: string, dateVal: string, order: number) => {
        const prev = existingDates.find(d => d.label.toLowerCase() === label.toLowerCase());
        if (dateVal) {
          await upsertLifeEventDate({
            id: prev?.id || `led_${id}_${label.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
            event_id: id,
            label,
            event_date: dateVal,
            notes: null,
            sort_order: order,
            created_at: prev?.created_at ?? nowTs,
            updated_at: nowTs,
            deleted_at: null,
          });
        } else if (prev) {
          await deleteLifeEventDate(prev.id);
        }
      };

      await saveMilestone('Engagement', engagementDate, 1);
      await saveMilestone('Reception', receptionDate, 3);
      if (customMilestoneLabel.trim() && customMilestoneDate) {
        await upsertLifeEventDate({
          id: `led_${id}_${Math.random().toString(36).slice(2, 8)}`,
          event_id: id,
          label: customMilestoneLabel.trim(),
          event_date: customMilestoneDate,
          notes: null,
          sort_order: 4,
          created_at: nowTs,
          updated_at: nowTs,
          deleted_at: null,
        });
      }

      setSelectedEventId(id);
      setShowPlanModal(false);
      setAiSummary(null);
      setPageStatus(editingPlan ? `Updated plan "${planName.trim()}".` : `Created plan "${planName.trim()}".`);
    } catch (err: any) {
      setPlanError(err?.message || 'Could not save plan.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!activeEvent) return;
    setArchiving(true);
    try {
      await archiveLifeEvent(activeEvent.id);
      setPageStatus(`Archived "${activeEvent.name}". Your ledger transactions remain intact.`);
      setSelectedEventId(null);
      setAiSummary(null);
    } finally {
      setArchiving(false);
      setConfirmArchiveOpen(false);
    }
  };

  const dashboard = useMemo(() => {
    if (!activeEvent) return null;
    const catBudgets = lifeEventCategoryBudgets
      .filter(b => b.event_id === activeEvent.id)
      .map(b => ({ categoryId: b.category_id, allocatedMinor: b.allocated_minor }));
    const expenses = lifeEventExpenses
      .filter(e => e.event_id === activeEvent.id && !e.deleted_at)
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
    const payments = lifeEventPayments
      .filter(p => p.event_id === activeEvent.id && !p.deleted_at)
      .map(p => ({
        id: p.id,
        expenseId: p.expense_id,
        paymentKind: p.payment_kind,
        amountMinor: p.amount_minor,
        paymentDate: p.payment_date,
        deletedAt: p.deleted_at,
      }));
    const contribs = lifeEventContributions
      .filter(c => c.event_id === activeEvent.id && !c.deleted_at)
      .map(c => ({
        id: c.id,
        contributorName: c.contributor_name,
        expectedMinor: c.expected_minor,
        receivedMinor: c.received_minor,
        status: c.status,
        deletedAt: c.deleted_at,
      }));
    const savings = lifeEventSavingsAllocations
      .filter(s => s.event_id === activeEvent.id && !s.deleted_at)
      .map(s => ({
        id: s.id,
        month: s.month,
        plannedMinor: s.planned_minor,
        actualSavedMinor: s.actual_saved_minor,
        deletedAt: s.deleted_at,
      }));

    return computeMarriageDashboard({
      estimatedBudgetMinor: activeEvent.estimated_budget_minor,
      personalSavingsMinor: activeEvent.personal_savings_minor,
      targetDateYmd: activeEvent.primary_date,
      todayYmd,
      categoryBudgets: catBudgets,
      expenses,
      payments,
      contributions: contribs,
      savingsAllocations: savings,
    });
  }, [
    activeEvent,
    lifeEventCategoryBudgets,
    lifeEventExpenses,
    lifeEventPayments,
    lifeEventContributions,
    lifeEventSavingsAllocations,
    todayYmd,
  ]);

  const upcomingDeadlines = useMemo(() => {
    if (!activeEvent) return [];
    const domainPayments = lifeEventPayments
      .filter(p => p.event_id === activeEvent.id && !p.deleted_at)
      .map(p => ({
        id: p.id,
        expenseId: p.expense_id,
        paymentKind: p.payment_kind,
        amountMinor: p.amount_minor,
        paymentDate: p.payment_date,
        deletedAt: p.deleted_at,
      }));

    return lifeEventExpenses
      .filter(e => e.event_id === activeEvent.id && !e.deleted_at && e.due_date && e.status !== 'CANCELLED')
      .map(e => {
        const sum = computeExpenseSummary(
          {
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
          },
          domainPayments
        );
        return { expense: e, remainingMinor: sum.remainingPayableMinor };
      })
      .filter(x => x.remainingMinor > 0)
      .sort((a, b) => (a.expense.due_date || '').localeCompare(b.expense.due_date || ''))
      .slice(0, 5);
  }, [activeEvent, lifeEventExpenses, lifeEventPayments]);

  const runReadOnlyAiExplanation = async () => {
    if (!activeEvent || !dashboard) return;
    setAiExplaining(true);
    setAiSummary(null);
    const cur = activeEvent.currency || 'INR';
    const deterministicText = [
      `Deterministic Plan Summary for "${activeEvent.name}":`,
      `• Estimated Budget: ${formatMoney(dashboard.estimatedBudgetMinor, cur, false)} | Paid: ${formatMoney(dashboard.totalPaidMinor, cur, false)} (${dashboard.budgetUtilizationPct}%) | Unpaid Commitments: ${formatMoney(dashboard.outstandingVendorPayablesMinor, cur, false)}.`,
      `• Confirmed Available Funding: ${formatMoney(dashboard.confirmedFundingTotalMinor, cur, false)} (Savings ${formatMoney(dashboard.availableSavingsMinor, cur, false)} + Received Contributions ${formatMoney(dashboard.receivedContributionsMinor, cur, false)}). Expected pending contributions (${formatMoney(dashboard.expectedPendingContributionsMinor, cur, false)}) are excluded until received.`,
      dashboard.remainingFundingGapMinor > 0
        ? `• Remaining Funding Gap: ${formatMoney(dashboard.remainingFundingGapMinor, cur, false)} → Monthly savings required: ${formatMoney(dashboard.requiredMonthlySavingsMinor, cur, false)}/mo.`
        : `• Funding Status: 100% funded based on persisted savings and received contributions.`,
    ].join('\n');

    if (isDemo || !isSupabaseConfigured) {
      setAiSummary(deterministicText);
      setAiExplaining(false);
      return;
    }

    try {
      const divisor = Math.pow(10, getCurrencyInfo(cur).minorUnit);
      const { data, error } = await supabase.functions.invoke('ai-analyze', {
        body: {
          mode: 'coach',
          salaryRupees: Math.round(activeEvent.monthly_saving_capacity_minor / divisor),
          fixedBaselineRupees: Math.round(dashboard.totalCommittedMinor / divisor),
          currentLiquidBalanceRupees: Math.round(dashboard.availableSavingsMinor / divisor),
          dailySafeUpiRupees: Math.round(dashboard.requiredMonthlySavingsMinor / divisor),
          sevenDayBurnPercent: dashboard.budgetUtilizationPct,
          regretLeakTotalRupees: Math.round(dashboard.remainingFundingGapMinor / divisor),
          topLeakMerchants: upcomingDeadlines.slice(0, 3).map(u => ({
            name: u.expense.title,
            totalRupees: Math.round(u.remainingMinor / divisor),
          })),
          sevenSevenSevenStatus: dashboard.remainingFundingGapMinor > 0 ? 'AMBER' : 'GREEN',
          emergencyRunwayMonths: dashboard.countdown.remainingSavingMonths,
          equityToDebtRatio: '60:40',
          userCity: activeEvent.city || 'Chennai',
          customQuery: `Summarize savings gap and vendor payment priorities for ${activeEvent.name} without altering any numbers.`,
        },
      });
      if (error || !data?.data?.cashflowLeakDiagnosis) {
        setAiSummary(deterministicText);
      } else {
        setAiSummary(`${deterministicText}\n\nAI Coach Explanation (Read-Only Advisory):\n${data.data.cashflowLeakDiagnosis}`);
      }
    } catch {
      setAiSummary(deterministicText);
    } finally {
      setAiExplaining(false);
    }
  };

  const cur = activeEvent?.currency || defaultCurrency;
  const divisor = Math.pow(10, getCurrencyInfo(cur).minorUnit);

  const chartData = useMemo(() => {
    if (!dashboard) return [];
    return [
      { name: 'Budget', amount: dashboard.estimatedBudgetMinor / divisor },
      { name: 'Committed', amount: dashboard.totalCommittedMinor / divisor },
      { name: 'Paid', amount: dashboard.totalPaidMinor / divisor },
      { name: 'Confirmed', amount: dashboard.confirmedFundingTotalMinor / divisor },
    ];
  }, [dashboard, divisor]);

  const budgetUtilClamped = Math.min(100, Math.max(0, dashboard?.budgetUtilizationPct || 0));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontFamily: 'var(--font-outfit)', fontSize: 'clamp(1.45rem, 2.4vw, 1.85rem)', fontWeight: 800, letterSpacing: '-0.02em', margin: 0 }}>
            Life Events &amp; Marriage Planner
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)', marginTop: 4, marginBottom: 0 }}>
            Track budgets, vendor commitments, contributions, and savings gaps with double-entry ledger integrity.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {activeEvents.length > 1 && (
            <select
              value={activeEvent?.id || ''}
              onChange={e => {
                setSelectedEventId(e.target.value);
                setAiSummary(null);
              }}
              aria-label="Select life event plan"
              style={{ width: 'auto', minWidth: 190, maxWidth: 280, minHeight: 36, padding: '6px 34px 6px 12px', fontSize: '0.82rem' }}
            >
              {activeEvents.map(ev => (
                <option key={ev.id} value={ev.id}>
                  {ev.name} ({ev.event_type.replace('_', ' ')})
                </option>
              ))}
            </select>
          )}
          {activeEvent && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setActiveTab('expenses');
                  setQuickOpenAddExpense(true);
                }}
              >
                <Receipt size={14} /> Quick Expense
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEditPlan(activeEvent)}>
                <Edit3 size={14} /> Edit Plan
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmArchiveOpen(true)}
                aria-label={`Archive ${activeEvent.name}`}
              >
                <Archive size={14} /> Archive
              </button>
            </>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openCreatePlan('MARRIAGE')}>
            <Plus size={15} /> New Plan
          </button>
        </div>
      </div>

      {/* Inline Status Notification */}
      {pageStatus && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--accent-mint-dim)',
            border: '1px solid rgba(56, 217, 169, 0.35)',
            color: 'var(--text-primary)',
            fontSize: '0.83rem',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={15} style={{ color: 'var(--accent-mint)', flexShrink: 0 }} />
            {pageStatus}
          </span>
          <button type="button" className="icon-pill-btn" style={{ height: 28, minWidth: 28 }} onClick={() => setPageStatus(null)} aria-label="Dismiss message">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Empty State */}
      {!activeEvent || !dashboard ? (
        <div className="cyber-card" style={{ padding: '44px 24px', textAlign: 'center' }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              margin: '0 auto 14px auto',
              background: 'var(--accent-primary-dim)',
              color: 'var(--accent-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Heart size={28} />
          </div>
          <h2 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.35rem', fontWeight: 800, margin: '0 0 8px 0' }}>
            Create Your First Marriage or Life Event Plan
          </h2>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', maxWidth: 520, margin: '0 auto 22px auto', lineHeight: 1.55 }}>
            Separate planning estimates, vendor commitments, expected contributions, and real ledger cash movements with zero double counting.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={() => openCreatePlan('MARRIAGE')}>
              <Heart size={16} /> Create Marriage Plan
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => openCreatePlan('HOME_PURCHASE')}>
              <Home size={16} /> Plan Home / Other Milestone
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Restrained Event Header & Countdown Card */}
          <div
            className="cyber-card"
            style={{
              padding: 20,
              borderLeft: '4px solid var(--accent-primary)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
              <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="badge badge-purple">{activeEvent.event_type.replace('_', ' ')}</span>
                  <h2 style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.3rem', fontWeight: 800, margin: 0, overflowWrap: 'anywhere' }}>
                    {activeEvent.name}
                  </h2>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 8, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  {activeEvent.primary_date && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Calendar size={14} /> Target: <strong className="tabular-nums" style={{ fontFamily: 'var(--font-mono)' }}>{activeEvent.primary_date}</strong>
                    </span>
                  )}
                  {(activeEvent.city || activeEvent.venue) && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <MapPin size={14} /> {[activeEvent.venue, activeEvent.city].filter(Boolean).join(', ')}
                    </span>
                  )}
                </div>
              </div>

              <div style={{ textAlign: 'left', flexShrink: 0 }}>
                {dashboard.countdown.daysRemaining === null ? (
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
                    No target date set (optional)
                  </div>
                ) : dashboard.countdown.isPastDue ? (
                  <div>
                    <div style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, fontSize: '1.15rem', color: 'var(--accent-orange)' }}>
                      {Math.abs(dashboard.countdown.daysRemaining)} days past event date
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>0 saving months remaining</div>
                  </div>
                ) : dashboard.countdown.isToday ? (
                  <div style={{ fontFamily: 'var(--font-outfit)', fontWeight: 800, fontSize: '1.25rem', color: 'var(--accent-mint)' }}>
                    Event Day Today
                  </div>
                ) : (
                  <div>
                    <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, fontSize: '1.55rem', color: 'var(--text-primary)', lineHeight: 1.1 }}>
                      {dashboard.countdown.daysRemaining} Days
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                      {dashboard.countdown.remainingSavingMonths} saving months remaining
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Budget Utilization Bar */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: 'var(--text-secondary)', marginBottom: 6 }}>
                <span>Budget Paid Progress</span>
                <span className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                  {dashboard.budgetUtilizationPct}% ({formatMoney(dashboard.totalPaidMinor, cur, masked)} / {formatMoney(dashboard.estimatedBudgetMinor, cur, masked)})
                </span>
              </div>
              <div className="cyber-progress-track">
                <div
                  className="cyber-progress-fill"
                  style={{
                    width: `${budgetUtilClamped}%`,
                    background: dashboard.budgetUtilizationPct > 100 ? 'var(--accent-danger)' : 'var(--accent-primary)',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Sub-Navigation Tabs */}
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, WebkitOverflowScrolling: 'touch' }} role="tablist" aria-label="Life Event Planner Sections">
            {(
              [
                ['dashboard', 'Dashboard'],
                ['expenses', 'Expenses & Budgets'],
                ['vendors', 'Vendors'],
                ['contributions', 'Contributions'],
                ['savings', 'Monthly Savings'],
                ['simulator', 'Loan & Funding'],
                ['reports', 'Reports & Timeline'],
              ] as Array<[WorkspaceTab, string]>
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={activeTab === tabId}
                onClick={() => setActiveTab(tabId)}
                className={`btn btn-sm ${activeTab === tabId ? 'btn-primary' : 'btn-secondary'}`}
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                {label}
              </button>
            ))}
          </div>

          {/* TAB CONTENT */}
          {activeTab === 'dashboard' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* Clean FinTech KPI Grid — Zero Double Counting */}
              <div style={responsiveGridStyle(210, 14)}>
                <div className="cyber-card" style={{ padding: 16 }}>
                  <div className="stat-label">Estimated Total Budget</div>
                  <div className="stat-value tabular-nums">
                    {formatMoney(dashboard.estimatedBudgetMinor, cur, masked)}
                  </div>
                  <div className="stat-trend neutral">
                    Category sum: {formatMoney(dashboard.sumCategoryBudgetsMinor, cur, masked)}
                  </div>
                </div>

                <div className="cyber-card" style={{ padding: 16 }}>
                  <div className="stat-label">Amount Paid (Cash Out)</div>
                  <div className="stat-value tabular-nums" style={{ color: 'var(--accent-mint)' }}>
                    {formatMoney(dashboard.totalPaidMinor, cur, masked)}
                  </div>
                  <div className="stat-trend positive">
                    {dashboard.budgetUtilizationPct}% of budget paid
                  </div>
                </div>

                <div className="cyber-card" style={{ padding: 16 }}>
                  <div className="stat-label">Total Committed</div>
                  <div className="stat-value tabular-nums" style={{ color: 'var(--accent-blue)' }}>
                    {formatMoney(dashboard.totalCommittedMinor, cur, masked)}
                  </div>
                  <div className="stat-trend neutral">
                    Unpaid payable: {formatMoney(dashboard.outstandingVendorPayablesMinor, cur, masked)}
                  </div>
                </div>

                <div className="cyber-card" style={{ padding: 16 }}>
                  <div className="stat-label">Projected Final Spend</div>
                  <div
                    className="stat-value tabular-nums"
                    style={{ color: dashboard.projectedFinalExpenditureMinor > dashboard.estimatedBudgetMinor ? 'var(--accent-danger)' : 'var(--text-primary)' }}
                  >
                    {formatMoney(dashboard.projectedFinalExpenditureMinor, cur, masked)}
                  </div>
                  <div className={`stat-trend ${dashboard.projectedFinalExpenditureMinor > dashboard.estimatedBudgetMinor ? 'negative' : 'neutral'}`}>
                    Committed + Planned ({formatMoney(dashboard.plannedOnlyMinor, cur, masked)})
                  </div>
                </div>

                <div className="cyber-card" style={{ padding: 16 }}>
                  <div className="stat-label">Confirmed Funds Available</div>
                  <div className="stat-value tabular-nums" style={{ color: 'var(--accent-mint)' }}>
                    {formatMoney(dashboard.confirmedFundingTotalMinor, cur, masked)}
                  </div>
                  <div className="stat-trend neutral">
                    Expected (excluded): {formatMoney(dashboard.expectedPendingContributionsMinor, cur, masked)}
                  </div>
                </div>

                <div className="cyber-card" style={{ padding: 16 }}>
                  <div className="stat-label">Remaining Funding Gap</div>
                  <div
                    className="stat-value tabular-nums"
                    style={{ color: dashboard.remainingFundingGapMinor > 0 ? 'var(--accent-orange)' : 'var(--accent-mint)' }}
                  >
                    {formatMoney(dashboard.remainingFundingGapMinor, cur, masked)}
                  </div>
                  <div className="stat-trend neutral">
                    Monthly target: {formatMoney(dashboard.requiredMonthlySavingsMinor, cur, masked)}
                  </div>
                </div>
              </div>

              {/* Chart + Upcoming Deadlines */}
              <div className="split-2-col">
                <div className="cyber-card" style={{ padding: 20, minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-outfit)', fontWeight: 700, fontSize: '1.02rem', marginBottom: 14 }}>
                    Budget vs Committed vs Paid vs Confirmed Funds ({cur})
                  </div>
                  <div style={{ width: '100%', height: 240 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                        <XAxis dataKey="name" stroke="var(--text-tertiary)" fontSize={12} />
                        <YAxis stroke="var(--text-tertiary)" fontSize={12} width={58} />
                        <Tooltip
                          contentStyle={{ background: 'var(--tooltip-bg)', border: '1px solid var(--border-color)', borderRadius: 10, color: 'var(--text-primary)' }}
                        />
                        <Bar dataKey="amount" fill="var(--accent-primary)" radius={[8, 8, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="cyber-card" style={{ padding: 20, minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-outfit)', fontWeight: 700, fontSize: '1.02rem', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Clock size={17} style={{ color: 'var(--accent-orange)' }} />
                    Upcoming Payment Deadlines
                  </div>
                  {upcomingDeadlines.length === 0 ? (
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-tertiary)', paddingTop: 8, lineHeight: 1.5 }}>
                      No unpaid expenses with upcoming due dates. Add a due date when creating an expense to track reminders here.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {upcomingDeadlines.map(u => (
                        <div
                          key={u.expense.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: 'var(--bg-secondary)',
                            border: '1px solid var(--border-subtle)',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: '0.85rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {u.expense.title}
                            </div>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)', fontFamily: 'var(--font-mono)' }}>
                              Due: {u.expense.due_date}
                            </div>
                          </div>
                          <div className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'var(--accent-orange)', flexShrink: 0 }}>
                            {formatMoney(u.remainingMinor, cur, masked)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Read-Only AI Explanation */}
              <div className="cyber-card" style={{ padding: 18 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Sparkles size={16} style={{ color: 'var(--accent-secondary)', flexShrink: 0 }} />
                      Optional Plan &amp; Savings Gap Explanation (Read-Only)
                    </div>
                    <div style={{ fontSize: '0.77rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                      Totals are calculated deterministically above; AI only explains the figures and never modifies records.
                    </div>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={runReadOnlyAiExplanation} disabled={aiExplaining}>
                    {aiExplaining ? <><Loader2 size={14} className="spinner" /> Explaining...</> : 'Explain Plan Status'}
                  </button>
                </div>
                {aiSummary && (
                  <pre
                    style={{
                      marginTop: 12,
                      padding: 14,
                      borderRadius: 12,
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border-subtle)',
                      whiteSpace: 'pre-wrap',
                      fontFamily: 'var(--font-sans)',
                      fontSize: '0.82rem',
                      color: 'var(--text-secondary)',
                      lineHeight: 1.55,
                    }}
                  >
                    {aiSummary}
                  </pre>
                )}
              </div>
            </div>
          )}

          {activeTab === 'expenses' && (
            <LifeEventsExpensesTab
              event={activeEvent}
              masked={masked}
              autoOpenAdd={quickOpenAddExpense}
              onAutoOpenConsumed={() => setQuickOpenAddExpense(false)}
            />
          )}
          {activeTab === 'vendors' && <LifeEventsVendorsTab event={activeEvent} masked={masked} />}
          {activeTab === 'contributions' && <LifeEventsContributionsTab event={activeEvent} masked={masked} />}
          {activeTab === 'savings' && <LifeEventsSavingsTab event={activeEvent} dashboard={dashboard} masked={masked} />}
          {activeTab === 'simulator' && <LifeEventsLoanSimulatorTab event={activeEvent} dashboard={dashboard} masked={masked} />}
          {activeTab === 'reports' && <LifeEventsReportsTab event={activeEvent} masked={masked} />}
        </>
      )}

      {/* Accessible Archive Confirmation Dialog */}
      <ConfirmDialog
        open={confirmArchiveOpen}
        title="Archive Life Event Plan?"
        message={`Archive "${activeEvent?.name || ''}"? Planning records will be hidden from the active switcher, while all linked ledger transactions and account balances remain intact.`}
        confirmLabel="Archive Plan"
        destructive={false}
        busy={archiving}
        onConfirm={handleConfirmArchive}
        onCancel={() => setConfirmArchiveOpen(false)}
      />

      {/* Create / Edit Plan Wizard Modal */}
      {showPlanModal && (
        <div className="modal-overlay" onClick={() => !savingPlan && setShowPlanModal(false)}>
          <div
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="le-plan-modal-title"
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: 620 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h2 id="le-plan-modal-title" style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.22rem', fontWeight: 800, margin: 0 }}>
                {editingPlan ? 'Edit Life Event Plan' : 'Create Life Event / Marriage Plan'}
              </h2>
              <button type="button" className="icon-pill-btn" onClick={() => setShowPlanModal(false)} disabled={savingPlan} aria-label="Close plan modal">
                <X size={16} />
              </button>
            </div>

            {planError && (
              <div role="alert" style={{ padding: 10, borderRadius: 8, background: 'var(--accent-danger-dim)', color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
                <AlertTriangle size={15} style={{ flexShrink: 0 }} /> {planError}
              </div>
            )}

            <form onSubmit={handleSavePlan} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
              <div style={responsiveGridStyle(210, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-plan-type">Event Type</label>
                  <select id="le-plan-type" value={planType} onChange={e => setPlanType(e.target.value as DbLifeEventType)}>
                    {EVENT_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-plan-name">Plan Name *</label>
                  <input id="le-plan-name" value={planName} onChange={e => setPlanName(e.target.value)} placeholder="e.g. Karthik & Priya Wedding" required />
                </div>
              </div>

              <div style={responsiveGridStyle(160, 10)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-plan-date">{planType === 'MARRIAGE' ? 'Wedding Date (Optional)' : 'Target Date (Optional)'}</label>
                  <input id="le-plan-date" type="date" value={planDate} onChange={e => setPlanDate(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-eng-date">Engagement Date</label>
                  <input id="le-eng-date" type="date" value={engagementDate} onChange={e => setEngagementDate(e.target.value)} />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-rec-date">Reception Date</label>
                  <input id="le-rec-date" type="date" value={receptionDate} onChange={e => setReceptionDate(e.target.value)} />
                </div>
              </div>

              <div style={responsiveGridStyle(200, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-custom-label">Other Milestone Label (Optional)</label>
                  <input id="le-custom-label" value={customMilestoneLabel} onChange={e => setCustomMilestoneLabel(e.target.value)} placeholder="e.g. Sangeet / Haldi" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-custom-date">Other Milestone Date</label>
                  <input id="le-custom-date" type="date" value={customMilestoneDate} onChange={e => setCustomMilestoneDate(e.target.value)} />
                </div>
              </div>

              <div style={responsiveGridStyle(140, 10)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-city">City</label>
                  <input id="le-city" value={planCity} onChange={e => setPlanCity(e.target.value)} placeholder="e.g. Chennai" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-venue">Venue</label>
                  <input id="le-venue" value={planVenue} onChange={e => setPlanVenue(e.target.value)} placeholder="Marriage Hall / Venue" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-currency">Currency</label>
                  <select id="le-currency" value={planCurrency} onChange={e => setPlanCurrency(e.target.value)}>
                    {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </select>
                </div>
              </div>

              <div style={responsiveGridStyle(200, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-budget">Estimated Total Budget ({planCurrency})</label>
                  <input id="le-budget" inputMode="decimal" value={planBudget} onChange={e => setPlanBudget(e.target.value)} placeholder="e.g. 1000000" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-savings">Personal Savings Available ({planCurrency})</label>
                  <input id="le-savings" inputMode="decimal" value={planSavings} onChange={e => setPlanSavings(e.target.value)} placeholder="0" />
                </div>
              </div>

              <div style={responsiveGridStyle(150, 10)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-monthly-cap">Monthly Saving Capacity</label>
                  <input id="le-monthly-cap" inputMode="decimal" value={planMonthlyCap} onChange={e => setPlanMonthlyCap(e.target.value)} placeholder="0" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-family-exp">Family Expectation</label>
                  <input id="le-family-exp" inputMode="decimal" value={planFamilyExp} onChange={e => setPlanFamilyExp(e.target.value)} placeholder="0" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-add-funding">Additional Funding Req.</label>
                  <input id="le-add-funding" inputMode="decimal" value={planAddFunding} onChange={e => setPlanAddFunding(e.target.value)} placeholder="0" />
                </div>
              </div>

              <div style={responsiveGridStyle(200, 12)}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-linked-acct">Dedicated Savings Account (Optional)</label>
                  <select id="le-linked-acct" value={planLinkedAcct} onChange={e => setPlanLinkedAcct(e.target.value)}>
                    <option value="">None</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label" htmlFor="le-linked-goal">Linked Goal (Optional)</label>
                  <select id="le-linked-goal" value={planLinkedGoal} onChange={e => setPlanLinkedGoal(e.target.value)}>
                    <option value="">None</option>
                    {goals.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label" htmlFor="le-plan-notes">Notes</label>
                <input id="le-plan-notes" value={planNotes} onChange={e => setPlanNotes(e.target.value)} placeholder="Notes or checklist reminders" />
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowPlanModal(false)} disabled={savingPlan}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingPlan}>
                  {savingPlan ? <><Loader2 size={15} className="spinner" /> Saving...</> : <><CheckCircle2 size={15} /> {editingPlan ? 'Save Plan Updates' : 'Create Plan'}</>}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

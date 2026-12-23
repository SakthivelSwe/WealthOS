import type {
  Account,
  Budget,
  Category,
  ChitFund,
  Debt,
  Goal,
  JournalEntry,
  LifeEvent,
  LifeEventAttachment,
  LifeEventCategory,
  LifeEventCategoryBudget,
  LifeEventContribution,
  LifeEventDate,
  LifeEventExpense,
  LifeEventFundingScenario,
  LifeEventLoanOffer,
  LifeEventPayment,
  LifeEventSavingsAllocation,
  LifeEventVendor,
  Mandate,
  MerchantRule,
  MonthlyPlan,
  NetWorthValuation,
  ReconciliationSession,
  RecurringTransaction,
  SalaryCycle,
  SinkingFund,
  Transaction,
  UserFinancialProfile,
  UserSettings,
} from '../types';

export function localDateIso(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysBetweenLocalYmd(startYmd: string, endDate: Date = new Date()): number {
  const parts = String(startYmd || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return 0;
  const startLocal = new Date(parts[0], parts[1] - 1, parts[2]);
  const endLocal = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  return Math.floor((endLocal.getTime() - startLocal.getTime()) / (1000 * 60 * 60 * 24));
}

export function validateBalancedJournal(entries: Array<{ txn_id?: string; amount_minor: number }>): boolean {
  if (entries.length === 0) return true;
  let total = 0;
  for (const e of entries) {
    if (!Number.isSafeInteger(e.amount_minor)) return false;
    total += e.amount_minor;
  }
  return total === 0;
}

export function journalEntryCompositeKey(e: Pick<JournalEntry, 'txn_id' | 'account_id' | 'category_id'>): string {
  return `${e.txn_id}|${e.account_id ?? ''}|${e.category_id ?? ''}`;
}

export function deduplicateJournalEntries(
  existingEntries: JournalEntry[],
  incomingRaw: any[],
  userId: string
): { combined: JournalEntry[]; added: JournalEntry[]; skippedCount: number } {
  const seenKeys = new Set(existingEntries.map(journalEntryCompositeKey));
  const added: JournalEntry[] = [];

  for (const raw of incomingRaw) {
    const normalized: JournalEntry = {
      user_id: userId,
      txn_id: String(raw.txn_id ?? raw.txnId ?? ''),
      account_id: raw.account_id ?? raw.accountId ?? null,
      category_id: raw.category_id ?? raw.categoryId ?? null,
      amount_minor: Number(raw.amount_minor ?? raw.amountMinor ?? 0),
    };
    if (!normalized.txn_id) continue;
    const key = journalEntryCompositeKey(normalized);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    added.push(normalized);
  }

  return {
    combined: [...existingEntries, ...added],
    added,
    skippedCount: Math.max(0, incomingRaw.length - added.length),
  };
}

export interface NormalizedBackupCollections {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  rawEntries: any[];
  goals: Goal[];
  debts: Debt[];
  chitFunds: ChitFund[];
  recurringTxns: RecurringTransaction[];
  budgets: Budget[];
  monthlyPlans: MonthlyPlan[];
  settings: Partial<UserSettings> | null;
  salaryCycles: SalaryCycle[];
  financialProfile: Partial<UserFinancialProfile> | null;
  sinkingFunds: SinkingFund[];
  mandates: Mandate[];
  merchantRules: MerchantRule[];
  lifeEvents: LifeEvent[];
  lifeEventDates: LifeEventDate[];
  lifeEventCategories: LifeEventCategory[];
  lifeEventCategoryBudgets: LifeEventCategoryBudget[];
  lifeEventVendors: LifeEventVendor[];
  lifeEventExpenses: LifeEventExpense[];
  lifeEventPayments: LifeEventPayment[];
  lifeEventContributions: LifeEventContribution[];
  lifeEventSavingsAllocations: LifeEventSavingsAllocation[];
  lifeEventFundingScenarios: LifeEventFundingScenario[];
  lifeEventLoanOffers: LifeEventLoanOffer[];
  lifeEventAttachments: LifeEventAttachment[];
  netWorthValuations: NetWorthValuation[];
  reconciliationSessions: ReconciliationSession[];
}

export function normalizeBackupPayloadToDb(data: any, userId: string): NormalizedBackupCollections {
  const now = Date.now();
  const today = localDateIso();

  const accounts: Account[] = (data?.accounts || []).map((a: any) => ({
    id: String(a.id),
    user_id: userId,
    name: String(a.name || 'Account').slice(0, 60),
    type: a.type || 'BANK',
    institution: a.institution ?? null,
    last_four: a.last_four ?? a.lastFour ?? null,
    opening_balance_minor: Number(a.opening_balance_minor ?? a.openingBalanceMinor ?? 0),
    currency: a.currency || 'INR',
    include_in_net_worth: Boolean(a.include_in_net_worth ?? a.includeInNetWorth ?? true),
    include_in_stats: Boolean(a.include_in_stats ?? a.includeInStats ?? true),
    archived: Boolean(a.archived ?? false),
    created_at: Number(a.created_at ?? a.createdAt ?? now),
    updated_at: Number(a.updated_at ?? a.updatedAt ?? now),
    ...(a.account_role !== undefined ? { account_role: a.account_role } : {}),
    ...(a.bank_name !== undefined ? { bank_name: a.bank_name } : {}),
    ...(a.interest_rate_percent_bps !== undefined ? { interest_rate_percent_bps: a.interest_rate_percent_bps } : {}),
    ...(a.monthly_emi_paise !== undefined ? { monthly_emi_paise: a.monthly_emi_paise } : {}),
    ...(a.outstanding_paise !== undefined ? { outstanding_paise: a.outstanding_paise } : {}),
    ...(a.is_bnpl !== undefined ? { is_bnpl: a.is_bnpl } : {}),
  }));

  const categories: Category[] = (data?.categories || []).map((c: any) => ({
    id: String(c.id),
    user_id: userId,
    parent_id: c.parent_id ?? c.parentId ?? null,
    name: String(c.name || 'Category'),
    kind: c.kind || 'EXPENSE',
    need_want: c.need_want ?? c.needWant ?? null,
    icon: String(c.icon || 'default'),
    color: Number(c.color ?? 0),
    archived: Boolean(c.archived ?? false),
    sort_order: Number(c.sort_order ?? c.sortOrder ?? 0),
    ...(c.budget_limit_minor !== undefined ? { budget_limit_minor: c.budget_limit_minor } : {}),
  }));

  const transactions: Transaction[] = (data?.txns || data?.transactions || []).map((t: any) => ({
    id: String(t.id),
    user_id: userId,
    type: t.type || 'EXPENSE',
    amount_minor: Math.abs(Number(t.amount_minor ?? t.amountMinor ?? 0)),
    currency: t.currency || 'INR',
    local_date: t.local_date ?? t.localDate ?? today,
    local_time: t.local_time ?? t.localTime ?? '00:00',
    account_id: String(t.account_id ?? t.accountId ?? ''),
    to_account_id: t.to_account_id ?? t.toAccountId ?? null,
    category_id: t.category_id ?? t.categoryId ?? null,
    merchant: t.merchant ?? null,
    description: t.description ?? null,
    notes: t.notes ?? null,
    payment_method: t.payment_method ?? t.paymentMethod ?? null,
    need_want: t.need_want ?? t.needWant ?? null,
    tags: Array.isArray(t.tags) ? t.tags : [],
    imported: Boolean(t.imported ?? false),
    source: t.source || 'MANUAL',
    created_at: Number(t.created_at ?? t.createdAt ?? now),
    updated_at: Number(t.updated_at ?? t.updatedAt ?? now),
    deleted_at: t.deleted_at ?? t.deletedAt ?? null,
    ...(t.jar_bucket !== undefined ? { jar_bucket: t.jar_bucket } : {}),
    ...(t.spend_emotion_tag !== undefined ? { spend_emotion_tag: t.spend_emotion_tag } : {}),
    ...(t.payment_rail !== undefined ? { payment_rail: t.payment_rail } : {}),
    ...(t.rrn !== undefined ? { rrn: t.rrn } : {}),
    ...(t.counterparty_name !== undefined ? { counterparty_name: t.counterparty_name } : {}),
    ...(t.vpa !== undefined ? { vpa: t.vpa } : {}),
    ...(t.import_batch_id !== undefined ? { import_batch_id: t.import_batch_id } : {}),
    ...(t.user_overridden !== undefined ? { user_overridden: t.user_overridden } : {}),
    ...(t.is_recurring_mandate !== undefined ? { is_recurring_mandate: t.is_recurring_mandate } : {}),
  }));

  const rawEntries: any[] = data?.journal_entries || data?.journalEntries || [];

  const goals: Goal[] = (data?.goals || []).map((g: any) => ({
    id: String(g.id),
    user_id: userId,
    name: String(g.name || 'Goal'),
    target_amount_minor: Number(g.target_amount_minor ?? g.targetAmountMinor ?? 0),
    current_amount_minor: Number(g.current_amount_minor ?? g.currentAmountMinor ?? 0),
    planned_monthly_contribution_minor: Number(g.planned_monthly_contribution_minor ?? g.plannedMonthlyContributionMinor ?? 0),
    currency: g.currency || 'INR',
    target_date: g.target_date ?? g.targetDate ?? today,
    archived: Boolean(g.archived ?? false),
    created_at: Number(g.created_at ?? g.createdAt ?? now),
    updated_at: Number(g.updated_at ?? g.updatedAt ?? now),
  }));

  const debts: Debt[] = (data?.debts || []).map((d: any) => ({
    id: String(d.id),
    user_id: userId,
    name: String(d.name || 'Debt'),
    principal_minor: Number(d.principal_minor ?? d.principalMinor ?? 0),
    current_balance_minor: Number(d.current_balance_minor ?? d.currentBalanceMinor ?? 0),
    annual_percent: String(d.annual_percent ?? d.annualPercent ?? '0'),
    expected_monthly_payment_minor: Number(d.expected_monthly_payment_minor ?? d.expectedMonthlyPaymentMinor ?? 0),
    currency: d.currency || 'INR',
    archived: Boolean(d.archived ?? false),
    created_at: Number(d.created_at ?? d.createdAt ?? now),
    updated_at: Number(d.updated_at ?? d.updatedAt ?? now),
  }));

  const chitFunds: ChitFund[] = (data?.chits || data?.chitFunds || data?.chit_funds || []).map((c: any) => ({
    id: String(c.id),
    user_id: userId,
    name: String(c.name || 'Chit Fund'),
    total_months: Number(c.total_months ?? c.totalMonths ?? 12),
    start_month: c.start_month ?? c.startMonth ?? today.slice(0, 7),
    monthly_contribution_minor: Number(c.monthly_contribution_minor ?? c.monthlyContributionMinor ?? 0),
    currency: c.currency || 'INR',
    active: Boolean(c.active ?? true),
    created_at: Number(c.created_at ?? c.createdAt ?? now),
    updated_at: Number(c.updated_at ?? c.updatedAt ?? now),
  }));

  const recurringTxns: RecurringTransaction[] = (data?.recurring || data?.recurringTxns || []).map((r: any) => ({
    id: String(r.id),
    user_id: userId,
    type: r.type || 'EXPENSE',
    amount_minor: Number(r.amount_minor ?? r.amountMinor ?? 0),
    currency: r.currency || 'INR',
    account_id: String(r.account_id ?? r.accountId ?? ''),
    category_id: r.category_id ?? r.categoryId ?? null,
    description: r.description ?? null,
    frequency: r.frequency || 'MONTHLY',
    next_run_date: r.next_run_date ?? r.nextRunDate ?? today,
    active: Boolean(r.active ?? true),
    created_at: Number(r.created_at ?? r.createdAt ?? now),
    updated_at: Number(r.updated_at ?? r.updatedAt ?? now),
    auto_post: Boolean(r.auto_post ?? r.autoPost ?? false),
    renewal_date: r.renewal_date ?? r.renewalDate ?? null,
    reminder_days_before: Number(r.reminder_days_before ?? r.reminderDaysBefore ?? 3),
    cancellation_notes: r.cancellation_notes ?? r.cancellationNotes ?? null,
    archived: Boolean(r.archived ?? false),
    last_amount_minor: r.last_amount_minor ?? r.lastAmountMinor ?? null,
    price_history: Array.isArray(r.price_history)
      ? r.price_history
      : (typeof r.priceHistory === 'string' ? (() => { try { return JSON.parse(r.priceHistory); } catch { return []; } })() : []),
    deleted_at: r.deleted_at ?? r.deletedAt ?? null,
  }));

  const budgets: Budget[] = (data?.budgets || []).map((b: any) => ({
    id: String(b.id),
    user_id: userId,
    name: String(b.name || 'Monthly Plan'),
    period: b.period || 'MONTHLY',
    basis_income_minor: Number(b.basis_income_minor ?? b.basisIncomeMinor ?? 0),
    needs_pct: Number(b.needs_pct ?? b.needsPct ?? 50),
    wants_pct: Number(b.wants_pct ?? b.wantsPct ?? 30),
    savings_pct: Number(b.savings_pct ?? b.savingsPct ?? 20),
    currency: b.currency || 'INR',
    active: Boolean(b.active ?? true),
    created_at: Number(b.created_at ?? b.createdAt ?? now),
    updated_at: Number(b.updated_at ?? b.updatedAt ?? now),
  }));

  const monthlyPlans: MonthlyPlan[] = (data?.monthly_plans || data?.monthlyPlans || []).map((m: any) => ({
    ...m,
    user_id: userId,
  }));

  const settings = data?.settings ? { ...data.settings, user_id: userId, updated_at: now } : null;
  const salaryCycles: SalaryCycle[] = (data?.salary_cycles || data?.salaryCycles || []).map((c: any) => ({ ...c, user_id: userId }));
  const rawProfile = data?.user_financial_profiles || data?.financialProfile || null;
  const financialProfile = rawProfile ? { ...rawProfile, user_id: userId, updated_at: now } : null;
  const sinkingFunds: SinkingFund[] = (data?.sinking_funds || data?.sinkingFunds || []).map((f: any) => ({ ...f, user_id: userId }));
  const mandates: Mandate[] = (data?.mandates || []).map((m: any) => ({ ...m, user_id: userId }));
  const merchantRules: MerchantRule[] = (data?.merchant_rules || data?.merchantRules || []).map((r: any) => ({ ...r, user_id: userId }));

  const lifeEvents: LifeEvent[] = (data?.life_events || data?.lifeEvents || []).map((e: any) => ({
    id: String(e.id),
    user_id: userId,
    event_type: e.event_type ?? e.eventType ?? 'MARRIAGE',
    name: String(e.name || 'Life Event'),
    primary_date: e.primary_date ?? e.primaryDate ?? null,
    city: e.city ?? null,
    venue: e.venue ?? null,
    currency: e.currency || 'INR',
    estimated_budget_minor: Number(e.estimated_budget_minor ?? e.estimatedBudgetMinor ?? 0),
    personal_savings_minor: Number(e.personal_savings_minor ?? e.personalSavingsMinor ?? 0),
    monthly_saving_capacity_minor: Number(e.monthly_saving_capacity_minor ?? e.monthlySavingCapacityMinor ?? 0),
    family_contribution_expectation_minor: Number(e.family_contribution_expectation_minor ?? e.familyContributionExpectationMinor ?? 0),
    additional_funding_req_minor: Number(e.additional_funding_req_minor ?? e.additionalFundingReqMinor ?? 0),
    notes: e.notes ?? null,
    status: e.status || 'ACTIVE',
    linked_account_id: e.linked_account_id ?? e.linkedAccountId ?? null,
    linked_goal_id: e.linked_goal_id ?? e.linkedGoalId ?? null,
    created_at: Number(e.created_at ?? e.createdAt ?? now),
    updated_at: Number(e.updated_at ?? e.updatedAt ?? now),
    deleted_at: e.deleted_at ?? e.deletedAt ?? null,
  }));

  const lifeEventDates: LifeEventDate[] = (data?.life_event_dates || data?.lifeEventDates || []).map((d: any) => ({
    id: String(d.id),
    user_id: userId,
    event_id: String(d.event_id ?? d.eventId),
    label: String(d.label || 'Milestone'),
    event_date: String(d.event_date ?? d.eventDate ?? today),
    notes: d.notes ?? null,
    sort_order: Number(d.sort_order ?? d.sortOrder ?? 0),
    created_at: Number(d.created_at ?? d.createdAt ?? now),
    updated_at: Number(d.updated_at ?? d.updatedAt ?? now),
    deleted_at: d.deleted_at ?? d.deletedAt ?? null,
  }));

  const lifeEventCategories: LifeEventCategory[] = (data?.life_event_categories || data?.lifeEventCategories || []).map((c: any) => ({
    id: String(c.id),
    user_id: userId,
    group_code: c.group_code ?? c.groupCode ?? 'OTHER',
    name: String(c.name || 'Category'),
    is_custom: Boolean(c.is_custom ?? c.isCustom ?? false),
    sort_order: Number(c.sort_order ?? c.sortOrder ?? 0),
    archived: Boolean(c.archived ?? false),
    created_at: Number(c.created_at ?? c.createdAt ?? now),
    updated_at: Number(c.updated_at ?? c.updatedAt ?? now),
  }));

  const lifeEventCategoryBudgets: LifeEventCategoryBudget[] = (data?.life_event_category_budgets || data?.lifeEventCategoryBudgets || []).map((b: any) => ({
    id: String(b.id),
    user_id: userId,
    event_id: String(b.event_id ?? b.eventId),
    category_id: String(b.category_id ?? b.categoryId),
    allocated_minor: Number(b.allocated_minor ?? b.allocatedMinor ?? 0),
    notes: b.notes ?? null,
    created_at: Number(b.created_at ?? b.createdAt ?? now),
    updated_at: Number(b.updated_at ?? b.updatedAt ?? now),
  }));

  const lifeEventVendors: LifeEventVendor[] = (data?.life_event_vendors || data?.lifeEventVendors || []).map((v: any) => ({
    id: String(v.id),
    user_id: userId,
    event_id: String(v.event_id ?? v.eventId),
    name: String(v.name || 'Vendor'),
    category_id: v.category_id ?? v.categoryId ?? null,
    contact_number: v.contact_number ?? v.contactNumber ?? null,
    location: v.location ?? null,
    quoted_minor: Number(v.quoted_minor ?? v.quotedMinor ?? 0),
    agreed_minor: Number(v.agreed_minor ?? v.agreedMinor ?? 0),
    due_date: v.due_date ?? v.dueDate ?? null,
    agreement_notes: v.agreement_notes ?? v.agreementNotes ?? null,
    rating: v.rating ?? null,
    created_at: Number(v.created_at ?? v.createdAt ?? now),
    updated_at: Number(v.updated_at ?? v.updatedAt ?? now),
    deleted_at: v.deleted_at ?? v.deletedAt ?? null,
  }));

  const lifeEventExpenses: LifeEventExpense[] = (data?.life_event_expenses || data?.lifeEventExpenses || []).map((e: any) => ({
    id: String(e.id),
    user_id: userId,
    event_id: String(e.event_id ?? e.eventId),
    category_id: String(e.category_id ?? e.categoryId ?? 'lec_other_emergency'),
    vendor_id: e.vendor_id ?? e.vendorId ?? null,
    title: String(e.title || 'Expense'),
    estimated_minor: Number(e.estimated_minor ?? e.estimatedMinor ?? 0),
    agreed_minor: Number(e.agreed_minor ?? e.agreedMinor ?? 0),
    status: e.status || 'PLANNED',
    expense_date: e.expense_date ?? e.expenseDate ?? null,
    due_date: e.due_date ?? e.dueDate ?? null,
    payment_method: e.payment_method ?? e.paymentMethod ?? null,
    payment_account_id: e.payment_account_id ?? e.paymentAccountId ?? null,
    invoice_number: e.invoice_number ?? e.invoiceNumber ?? null,
    notes: e.notes ?? null,
    is_actual: Boolean(e.is_actual ?? e.isActual ?? false),
    created_at: Number(e.created_at ?? e.createdAt ?? now),
    updated_at: Number(e.updated_at ?? e.updatedAt ?? now),
    deleted_at: e.deleted_at ?? e.deletedAt ?? null,
  }));

  const lifeEventPayments: LifeEventPayment[] = (data?.life_event_payments || data?.lifeEventPayments || []).map((p: any) => ({
    id: String(p.id),
    user_id: userId,
    event_id: String(p.event_id ?? p.eventId),
    expense_id: String(p.expense_id ?? p.expenseId),
    txn_id: p.txn_id ?? p.txnId ?? null,
    payment_kind: p.payment_kind ?? p.paymentKind ?? 'INSTALLMENT',
    amount_minor: Number(p.amount_minor ?? p.amountMinor ?? 0),
    payment_date: String(p.payment_date ?? p.paymentDate ?? today),
    payment_method: p.payment_method ?? p.paymentMethod ?? null,
    account_id: p.account_id ?? p.accountId ?? null,
    reference_note: p.reference_note ?? p.referenceNote ?? null,
    created_at: Number(p.created_at ?? p.createdAt ?? now),
    updated_at: Number(p.updated_at ?? p.updatedAt ?? now),
    deleted_at: p.deleted_at ?? p.deletedAt ?? null,
  }));

  const lifeEventContributions: LifeEventContribution[] = (data?.life_event_contributions || data?.lifeEventContributions || []).map((c: any) => ({
    id: String(c.id),
    user_id: userId,
    event_id: String(c.event_id ?? c.eventId),
    contributor_name: String(c.contributor_name ?? c.contributorName ?? 'Contributor'),
    relationship_label: c.relationship_label ?? c.relationshipLabel ?? null,
    expected_minor: Number(c.expected_minor ?? c.expectedMinor ?? 0),
    received_minor: Number(c.received_minor ?? c.receivedMinor ?? 0),
    contribution_date: c.contribution_date ?? c.contributionDate ?? null,
    method: c.method ?? null,
    account_id: c.account_id ?? c.accountId ?? null,
    txn_id: c.txn_id ?? c.txnId ?? null,
    status: c.status || 'EXPECTED',
    notes: c.notes ?? null,
    created_at: Number(c.created_at ?? c.createdAt ?? now),
    updated_at: Number(c.updated_at ?? c.updatedAt ?? now),
    deleted_at: c.deleted_at ?? c.deletedAt ?? null,
  }));

  const lifeEventSavingsAllocations: LifeEventSavingsAllocation[] = (data?.life_event_savings_allocations || data?.lifeEventSavingsAllocations || []).map((s: any) => ({
    id: String(s.id),
    user_id: userId,
    event_id: String(s.event_id ?? s.eventId),
    month: String(s.month || today.slice(0, 7)),
    planned_minor: Number(s.planned_minor ?? s.plannedMinor ?? 0),
    actual_saved_minor: Number(s.actual_saved_minor ?? s.actualSavedMinor ?? 0),
    from_account_id: s.from_account_id ?? s.fromAccountId ?? null,
    to_account_id: s.to_account_id ?? s.toAccountId ?? null,
    goal_id: s.goal_id ?? s.goalId ?? null,
    txn_id: s.txn_id ?? s.txnId ?? null,
    allocation_date: s.allocation_date ?? s.allocationDate ?? null,
    notes: s.notes ?? null,
    created_at: Number(s.created_at ?? s.createdAt ?? now),
    updated_at: Number(s.updated_at ?? s.updatedAt ?? now),
    deleted_at: s.deleted_at ?? s.deletedAt ?? null,
  }));

  const lifeEventFundingScenarios: LifeEventFundingScenario[] = (data?.life_event_funding_scenarios || data?.lifeEventFundingScenarios || []).map((f: any) => ({
    id: String(f.id),
    user_id: userId,
    event_id: String(f.event_id ?? f.eventId),
    name: String(f.name || 'Scenario'),
    personal_savings_minor: Number(f.personal_savings_minor ?? f.personalSavingsMinor ?? 0),
    monthly_savings_minor: Number(f.monthly_savings_minor ?? f.monthlySavingsMinor ?? 0),
    saving_months: Number(f.saving_months ?? f.savingMonths ?? 0),
    confirmed_contributions_minor: Number(f.confirmed_contributions_minor ?? f.confirmedContributionsMinor ?? 0),
    eligible_cash_minor: Number(f.eligible_cash_minor ?? f.eligibleCashMinor ?? 0),
    loan_principal_minor: Number(f.loan_principal_minor ?? f.loanPrincipalMinor ?? 0),
    other_funding_minor: Number(f.other_funding_minor ?? f.otherFundingMinor ?? 0),
    other_funding_label: f.other_funding_label ?? f.otherFundingLabel ?? null,
    notes: f.notes ?? null,
    is_selected: Boolean(f.is_selected ?? f.isSelected ?? false),
    created_at: Number(f.created_at ?? f.createdAt ?? now),
    updated_at: Number(f.updated_at ?? f.updatedAt ?? now),
    deleted_at: f.deleted_at ?? f.deletedAt ?? null,
  }));

  const lifeEventLoanOffers: LifeEventLoanOffer[] = (data?.life_event_loan_offers || data?.lifeEventLoanOffers || []).map((o: any) => ({
    id: String(o.id),
    user_id: userId,
    event_id: String(o.event_id ?? o.eventId),
    lender_label: String(o.lender_label ?? o.lenderLabel ?? 'Loan Offer'),
    principal_minor: Number(o.principal_minor ?? o.principalMinor ?? 0),
    annual_rate_bps: Number(o.annual_rate_bps ?? o.annualRateBps ?? 0),
    tenure_months: Number(o.tenure_months ?? o.tenureMonths ?? 12),
    processing_fee_minor: Number(o.processing_fee_minor ?? o.processingFeeMinor ?? 0),
    gst_on_fee_bps: Number(o.gst_on_fee_bps ?? o.gstOnFeeBps ?? 0),
    additional_charges_minor: Number(o.additional_charges_minor ?? o.additionalChargesMinor ?? 0),
    repayment_method: o.repayment_method ?? o.repaymentMethod ?? 'REDUCING_BALANCE',
    first_payment_date: o.first_payment_date ?? o.firstPaymentDate ?? null,
    notes: o.notes ?? null,
    created_at: Number(o.created_at ?? o.createdAt ?? now),
    updated_at: Number(o.updated_at ?? o.updatedAt ?? now),
    deleted_at: o.deleted_at ?? o.deletedAt ?? null,
  }));

  const lifeEventAttachments: LifeEventAttachment[] = (data?.life_event_attachments || data?.lifeEventAttachments || []).map((a: any) => ({
    id: String(a.id),
    user_id: userId,
    event_id: String(a.event_id ?? a.eventId),
    expense_id: a.expense_id ?? a.expenseId ?? null,
    vendor_id: a.vendor_id ?? a.vendorId ?? null,
    file_name: String(a.file_name ?? a.fileName ?? 'attachment'),
    mime_type: String(a.mime_type ?? a.mimeType ?? 'application/pdf'),
    byte_size: Number(a.byte_size ?? a.byteSize ?? 0),
    storage_path: a.storage_path ?? a.storagePath ?? null,
    local_uri: a.local_uri ?? a.localUri ?? null,
    created_at: Number(a.created_at ?? a.createdAt ?? now),
    deleted_at: a.deleted_at ?? a.deletedAt ?? null,
  }));

  const netWorthValuations: NetWorthValuation[] = (data?.net_worth_valuations || data?.netWorthValuations || []).map((v: any) => ({
    id: String(v.id),
    user_id: userId,
    account_id: v.account_id ?? v.accountId ?? null,
    asset_label: String(v.asset_label ?? v.assetLabel ?? 'Asset'),
    asset_kind: v.asset_kind ?? v.assetKind ?? 'INVESTMENT',
    valuation_minor: Number(v.valuation_minor ?? v.valuationMinor ?? 0),
    currency: v.currency || 'INR',
    valuation_date: String(v.valuation_date ?? v.valuationDate ?? today),
    fx_rate_bps: v.fx_rate_bps ?? v.fxRateBps ?? null,
    notes: v.notes ?? null,
    created_at: Number(v.created_at ?? v.createdAt ?? now),
    updated_at: Number(v.updated_at ?? v.updatedAt ?? now),
    deleted_at: v.deleted_at ?? v.deletedAt ?? null,
  }));

  const reconciliationSessions: ReconciliationSession[] = (data?.reconciliation_sessions || data?.reconciliationSessions || []).map((s: any) => ({
    id: String(s.id),
    user_id: userId,
    account_id: String(s.account_id ?? s.accountId ?? ''),
    currency: s.currency || 'INR',
    statement_start_date: String(s.statement_start_date ?? s.statementStartDate ?? today),
    statement_end_date: String(s.statement_end_date ?? s.statementEndDate ?? today),
    opening_balance_minor: Number(s.opening_balance_minor ?? s.openingBalanceMinor ?? 0),
    statement_closing_minor: Number(s.statement_closing_minor ?? s.statementClosingMinor ?? 0),
    ledger_closing_minor: Number(s.ledger_closing_minor ?? s.ledgerClosingMinor ?? 0),
    status: s.status || 'UNRECONCILED',
    matched_count: Number(s.matched_count ?? s.matchedCount ?? 0),
    unmatched_count: Number(s.unmatched_count ?? s.unmatchedCount ?? 0),
    duplicate_count: Number(s.duplicate_count ?? s.duplicateCount ?? 0),
    import_batch_id: s.import_batch_id ?? s.importBatchId ?? null,
    notes: s.notes ?? null,
    created_at: Number(s.created_at ?? s.createdAt ?? now),
    updated_at: Number(s.updated_at ?? s.updatedAt ?? now),
    deleted_at: s.deleted_at ?? s.deletedAt ?? null,
  }));

  return {
    accounts,
    categories,
    transactions,
    rawEntries,
    goals,
    debts,
    chitFunds,
    recurringTxns,
    budgets,
    monthlyPlans,
    settings,
    salaryCycles,
    financialProfile,
    sinkingFunds,
    mandates,
    merchantRules,
    lifeEvents,
    lifeEventDates,
    lifeEventCategories,
    lifeEventCategoryBudgets,
    lifeEventVendors,
    lifeEventExpenses,
    lifeEventPayments,
    lifeEventContributions,
    lifeEventSavingsAllocations,
    lifeEventFundingScenarios,
    lifeEventLoanOffers,
    lifeEventAttachments,
    netWorthValuations,
    reconciliationSessions,
  };
}

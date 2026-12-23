import { createContext, useContext, useEffect, useState, useCallback, useMemo, type ReactNode } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useAuth } from './useAuth';
import type {
  Account,
  Transaction,
  JournalEntry,
  Goal,
  Debt,
  ChitFund,
  RecurringTransaction,
  Category,
  UserSettings,
  AppNotification,
  Budget,
  MonthlyPlan,
  SalaryCycle,
  UserFinancialProfile,
  SinkingFund,
  MerchantRule,
  Mandate,
  LifeEvent,
  LifeEventDate,
  LifeEventCategory,
  LifeEventCategoryBudget,
  LifeEventVendor,
  LifeEventExpense,
  LifeEventPayment,
  LifeEventContribution,
  LifeEventSavingsAllocation,
  LifeEventFundingScenario,
  LifeEventLoanOffer,
  LifeEventAttachment,
  DbEventPaymentKind,
  NetWorthValuation,
  ReconciliationSession,
  SyncStateSnapshot,
} from '../types';
import { DEFAULT_CATEGORIES as SEED_CATEGORIES, sanitizeCategories } from '../types';
import { computeNetWorthByCurrency, type CurrencyNetWorthBreakdown } from '../lib/netWorth';
import { getSampleSeedData } from '../lib/mockData';
import { isWithinPaydayWindow, type CycleDefinition } from '../lib/cycle';
import {
  DEFAULT_MARRIAGE_CATEGORIES,
  computeExpenseSummary,
  validateExpensePayment,
} from '../lib/lifeEvents';
import {
  daysBetweenLocalYmd,
  deduplicateJournalEntries,
  localDateIso,
  normalizeBackupPayloadToDb,
  validateBalancedJournal,
} from '../lib/backupRestore';

/** Structured result returned by importAllData — F-03 fix: never return success:true when cloud writes failed. */
export interface ImportResult {
  success: boolean;
  /** True when local import succeeded but some or all cloud writes failed. */
  partialSuccess: boolean;
  localCount: number;
  cloudSyncedCount: number;
  cloudFailedCount: number;
  errors: string[];
  entityCounts: {
    accounts: number;
    transactions: number;
    journalEntries: number;
    categories: number;
    goals: number;
    debts: number;
    chits: number;
    recurring: number;
    budgets: number;
    settings: boolean;
    salaryCycles?: number;
    financialProfile?: boolean;
    sinkingFunds?: number;
    mandates?: number;
    merchantRules?: number;
    lifeEvents?: number;
  };
}

export interface DailyUpiMeter {
  guiltFreePaise: number;
  needsAllowancePaise: number;
  totalPaise: number;
}

interface DataContextType {
  accounts: Account[];
  transactions: Transaction[];
  journalEntries: JournalEntry[];
  categories: Category[];
  goals: Goal[];
  debts: Debt[];
  chitFunds: ChitFund[];
  recurringTxns: RecurringTransaction[];
  budgets: Budget[];
  monthlyPlans: MonthlyPlan[];
  settings: UserSettings | null;
  notifications: AppNotification[];
  salaryCycles: SalaryCycle[];
  activeCycle: SalaryCycle | null;
  financialProfile: UserFinancialProfile | null;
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
  netWorthByCurrency: CurrencyNetWorthBreakdown[];
  dailyUpiMeter: DailyUpiMeter;
  isSurvivalMode: boolean;
  survivalDailyCapPaise: number | null;
  isSalaryWindowActive: boolean;
  cloudConnected: boolean;
  syncError: string | null;
  syncState: SyncStateSnapshot;
  flushOutbox: () => Promise<void>;
  clearSyncError: () => void;
  loading: boolean;
  refresh: () => Promise<void>;
  // CRUD operations
  addAccount: (account: Omit<Account, 'user_id'>) => Promise<void>;
  updateAccount: (id: string, updates: Partial<Account>) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;
  addTransaction: (txn: Omit<Transaction, 'user_id'>, entries: Omit<JournalEntry, 'user_id'>[]) => Promise<void>;
  updateTransaction: (id: string, updates: Partial<Transaction>, entries?: Omit<JournalEntry, 'user_id'>[]) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  addGoal: (goal: Omit<Goal, 'user_id'>) => Promise<void>;
  updateGoal: (id: string, updates: Partial<Goal>) => Promise<void>;
  addDebt: (debt: Omit<Debt, 'user_id'>) => Promise<void>;
  updateDebt: (id: string, updates: Partial<Debt>) => Promise<void>;
  addChitFund: (chit: Omit<ChitFund, 'user_id'>) => Promise<void>;
  addRecurring: (rec: Omit<RecurringTransaction, 'user_id'>) => Promise<void>;
  updateRecurring: (id: string, updates: Partial<RecurringTransaction>) => Promise<void>;
  deleteRecurring: (id: string) => Promise<void>;
  upsertNetWorthValuation: (valuation: Omit<NetWorthValuation, 'user_id'>) => Promise<void>;
  deleteNetWorthValuation: (id: string) => Promise<void>;
  upsertReconciliationSession: (session: Omit<ReconciliationSession, 'user_id'>) => Promise<void>;
  deleteReconciliationSession: (id: string) => Promise<void>;
  runDeterministicNotifications: () => Promise<void>;
  addBudget: (budget: Omit<Budget, 'user_id'>) => Promise<void>;
  upsertMonthlyPlan: (plan: Omit<MonthlyPlan, 'user_id'>) => Promise<void>;
  updateCategoryBudget: (categoryId: string, limitMinor: number | null) => Promise<void>;
  updateSettings: (updates: Partial<UserSettings>) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  importAllData: (data: any) => Promise<ImportResult>;
  // Phase 4 additions (§4.1 - §4.7, §5.4 - §5.5)
  addSalaryCycle: (cycle: Omit<SalaryCycle, 'user_id'>) => Promise<void>;
  updateFinancialProfile: (updates: Partial<UserFinancialProfile>) => Promise<void>;
  addSinkingFund: (fund: Omit<SinkingFund, 'user_id'>) => Promise<void>;
  updateSinkingFund: (id: string, updates: Partial<SinkingFund>) => Promise<void>;
  deleteSinkingFund: (id: string) => Promise<void>;
  addMandate: (mandate: Omit<Mandate, 'user_id'>) => Promise<void>;
  updateMandate: (id: string, updates: Partial<Mandate>) => Promise<void>;
  deleteMandate: (id: string) => Promise<void>;
  addMerchantRule: (rule: Omit<MerchantRule, 'user_id'>) => Promise<void>;
  deleteMerchantRule: (id: string) => Promise<void>;
  // Life Events & Marriage Planner CRUD
  upsertLifeEvent: (event: Omit<LifeEvent, 'user_id'>) => Promise<void>;
  archiveLifeEvent: (eventId: string) => Promise<void>;
  upsertLifeEventDate: (dateRow: Omit<LifeEventDate, 'user_id'>) => Promise<void>;
  deleteLifeEventDate: (id: string) => Promise<void>;
  addCustomLifeEventCategory: (groupCode: LifeEventCategory['group_code'], name: string) => Promise<LifeEventCategory>;
  upsertLifeEventCategoryBudget: (eventId: string, categoryId: string, allocatedMinor: number, notes?: string | null) => Promise<void>;
  upsertLifeEventVendor: (vendor: Omit<LifeEventVendor, 'user_id'>) => Promise<void>;
  deleteLifeEventVendor: (id: string) => Promise<void>;
  upsertLifeEventExpense: (expense: Omit<LifeEventExpense, 'user_id'>) => Promise<void>;
  duplicateLifeEventExpense: (expense: LifeEventExpense) => Promise<void>;
  deleteLifeEventExpense: (expenseId: string) => Promise<void>;
  recordLifeEventPayment: (params: {
    event: LifeEvent;
    expense: LifeEventExpense;
    kind: DbEventPaymentKind;
    amountMinor: number;
    paymentDate: string;
    paymentMethod?: string | null;
    accountId?: string | null;
    referenceNote?: string | null;
  }) => Promise<void>;
  upsertLifeEventContribution: (contribution: Omit<LifeEventContribution, 'user_id'>, event: LifeEvent, depositToAccountId?: string | null) => Promise<void>;
  deleteLifeEventContribution: (id: string) => Promise<void>;
  recordLifeEventSavingsAllocation: (allocation: Omit<LifeEventSavingsAllocation, 'user_id'>, event: LifeEvent) => Promise<void>;
  deleteLifeEventSavingsAllocation: (id: string) => Promise<void>;
  upsertLifeEventFundingScenario: (scenario: Omit<LifeEventFundingScenario, 'user_id'>) => Promise<void>;
  deleteLifeEventFundingScenario: (id: string) => Promise<void>;
  upsertLifeEventLoanOffer: (offer: Omit<LifeEventLoanOffer, 'user_id'>) => Promise<void>;
  deleteLifeEventLoanOffer: (id: string) => Promise<void>;
  uploadLifeEventAttachment: (params: {
    eventId: string;
    expenseId?: string | null;
    vendorId?: string | null;
    file: File;
  }) => Promise<LifeEventAttachment>;
  deleteLifeEventAttachment: (attachment: LifeEventAttachment) => Promise<void>;
  getAttachmentSignedUrl: (attachment: LifeEventAttachment) => Promise<string | null>;
}

const DataContext = createContext<DataContextType | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const { user, isDemo } = useAuth();
  const userId = user?.id || (isDemo ? 'demo_user' : 'guest_user');

  const getStorageKey = useCallback((key: string) => `wealthos_v2_${userId}_${key}`, [userId]);

  const getLocal = useCallback(<T,>(key: string, fallback: T): T => {
    try {
      const raw = localStorage.getItem(getStorageKey(key));
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }, [getStorageKey]);

  const setLocal = useCallback(<T,>(key: string, value: T) => {
    try {
      localStorage.setItem(getStorageKey(key), JSON.stringify(value));
    } catch (e) {
      console.warn('LocalStorage save failed:', e);
    }
  }, [getStorageKey]);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [chitFunds, setChitFunds] = useState<ChitFund[]>([]);
  const [recurringTxns, setRecurringTxns] = useState<RecurringTransaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [monthlyPlans, setMonthlyPlans] = useState<MonthlyPlan[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [salaryCycles, setSalaryCycles] = useState<SalaryCycle[]>([]);
  const [financialProfile, setFinancialProfile] = useState<UserFinancialProfile | null>(null);
  const [sinkingFunds, setSinkingFunds] = useState<SinkingFund[]>([]);
  const [mandates, setMandates] = useState<Mandate[]>([]);
  const [merchantRules, setMerchantRules] = useState<MerchantRule[]>([]);
  const [lifeEvents, setLifeEvents] = useState<LifeEvent[]>([]);
  const [lifeEventDates, setLifeEventDates] = useState<LifeEventDate[]>([]);
  const [lifeEventCategories, setLifeEventCategories] = useState<LifeEventCategory[]>([]);
  const [lifeEventCategoryBudgets, setLifeEventCategoryBudgets] = useState<LifeEventCategoryBudget[]>([]);
  const [lifeEventVendors, setLifeEventVendors] = useState<LifeEventVendor[]>([]);
  const [lifeEventExpenses, setLifeEventExpenses] = useState<LifeEventExpense[]>([]);
  const [lifeEventPayments, setLifeEventPayments] = useState<LifeEventPayment[]>([]);
  const [lifeEventContributions, setLifeEventContributions] = useState<LifeEventContribution[]>([]);
  const [lifeEventSavingsAllocations, setLifeEventSavingsAllocations] = useState<LifeEventSavingsAllocation[]>([]);
  const [lifeEventFundingScenarios, setLifeEventFundingScenarios] = useState<LifeEventFundingScenario[]>([]);
  const [lifeEventLoanOffers, setLifeEventLoanOffers] = useState<LifeEventLoanOffer[]>([]);
  const [lifeEventAttachments, setLifeEventAttachments] = useState<LifeEventAttachment[]>([]);
  const [netWorthValuations, setNetWorthValuations] = useState<NetWorthValuation[]>([]);
  const [reconciliationSessions, setReconciliationSessions] = useState<ReconciliationSession[]>([]);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncStateSnapshot>(() => ({
    status: typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'SYNCED',
    lastSyncedAt: null,
    pendingCount: 0,
    conflictCount: 0,
    errorMessage: null,
  }));
  const [loading, setLoading] = useState(true);
  const clearSyncError = useCallback(() => {
    setSyncError(null);
    setSyncState(prev => ({ ...prev, errorMessage: null }));
  }, []);

  const defaultFinancialProfile: UserFinancialProfile = useMemo(() => ({
    user_id: userId,
    income_schedule_type: 'VARIABLE_WINDOW',
    payday_window_start_day: 2,
    payday_window_end_day: 5,
    expected_salary_min_paise: null,
    expected_salary_max_paise: null,
    fixed_baseline_paise: null,
    baseline_method: 'ESTIMATE_55_PERCENT',
    lifestyle_creep_lock: true,
    needs_buffer_paise: 150000,
    allocation_framework: 'SIX_JAR',
    custom_bps: null,
    play_to_long_term_shift: false,
    upi_needs_allowance_paise: 0,
    emergency_target_months: 7,
    survival_threshold_paise: null,
    small_scan_threshold_paise: 20000,
    ego_check_threshold_paise: 200000,
    cooldown_hours: 48,
    currency: 'INR',
    locale: 'en-IN',
    timezone: 'Asia/Kolkata',
    language: 'en',
    updated_at: Date.now(),
  }), [userId]);

  const fetchAll = useCallback(async () => {
    if (!userId) return;
    setLoading(true);

    if (isDemo) {
      // Demo session gets simulated seed data
      const cachedAccounts = getLocal<Account[]>('accounts', []);
      if (cachedAccounts.length === 0) {
        const sample = getSampleSeedData(userId);
        const defaultCategories = SEED_CATEGORIES.map(c => ({ ...c, user_id: userId }));
        const defaultSettings: UserSettings = {
          user_id: userId,
          currency: 'INR',
          theme_mode: 'DARK',
          mask_amounts: false,
          user_name: 'Demo User',
          phone_number: '+91 98765 43210',
          basis_income_minor: 9500000,
          needs_pct: 50,
          wants_pct: 30,
          savings_pct: 20,
          daily_reminder_enabled: true,
          daily_reminder_hour: 21,
          updated_at: Date.now(),
        };

        setAccounts(sample.accounts);
        setTransactions(sample.transactions);
        setJournalEntries(sample.journalEntries);
        setGoals(sample.goals);
        setDebts(sample.debts);
        setChitFunds(sample.chitFunds);
        setRecurringTxns(sample.recurringTxns);
        setNotifications(sample.notifications);
        const sanitizedSeed = sanitizeCategories(defaultCategories);
        setCategories(sanitizedSeed);
        setSettings(defaultSettings);
        setFinancialProfile(defaultFinancialProfile);

        setLocal('accounts', sample.accounts);
        setLocal('transactions', sample.transactions);
        setLocal('journalEntries', sample.journalEntries);
        setLocal('goals', sample.goals);
        setLocal('debts', sample.debts);
        setLocal('chitFunds', sample.chitFunds);
        setLocal('recurringTxns', sample.recurringTxns);
        setLocal('notifications', sample.notifications);
        setLocal('categories', sanitizedSeed);
        setLocal('settings', defaultSettings);
        setLocal('financialProfile', defaultFinancialProfile);
      } else {
        setAccounts(cachedAccounts);
        const cachedTxns = getLocal<Transaction[]>('transactions', []);
        const normalizedTxns = cachedTxns.map(t => t.category_id === 'cat_salary' ? { ...t, category_id: 'cat_income_0' } : t);
        setTransactions(normalizedTxns);
        const cachedEntries = getLocal<JournalEntry[]>('journalEntries', []);
        const normalizedEntries = cachedEntries.map(e => e.category_id === 'cat_salary' ? { ...e, category_id: 'cat_income_0' } : e);
        setJournalEntries(normalizedEntries);
        setGoals(getLocal('goals', []));
        setDebts(getLocal('debts', []));
        setChitFunds(getLocal('chitFunds', []));
        setRecurringTxns(getLocal('recurringTxns', []));
        setBudgets(getLocal('budgets', []));
        const rawCachedCats = sanitizeCategories(getLocal<Category[]>('categories', []));
        const savedBudgets = getLocal<Record<string, number>>('category_budgets', {});
        const cachedCats = rawCachedCats.map((c: Category) => ({
          ...c,
          budget_limit_minor: savedBudgets[c.id] ?? c.budget_limit_minor ?? null,
        }));
        setCategories(cachedCats);
        setLocal('categories', cachedCats);
        setSettings(getLocal('settings', null));
        setNotifications(getLocal('notifications', []));
        setMonthlyPlans(getLocal('monthlyPlans', []));
        setSalaryCycles(getLocal('salaryCycles', []));
        setFinancialProfile(getLocal('financialProfile', defaultFinancialProfile));
        setSinkingFunds(getLocal('sinkingFunds', []));
        setMandates(getLocal('mandates', []));
        setMerchantRules(getLocal('merchantRules', []));

        const cachedLeCats = getLocal<LifeEventCategory[]>('lifeEventCategories', []);
        const seededLeCats = cachedLeCats.length > 0 ? cachedLeCats : DEFAULT_MARRIAGE_CATEGORIES.map(c => ({
          id: c.id,
          user_id: userId,
          group_code: c.groupCode,
          name: c.name,
          is_custom: false,
          sort_order: c.sortOrder,
          archived: false,
          created_at: Date.now(),
          updated_at: Date.now(),
        }));
        setLifeEventCategories(seededLeCats);
        if (cachedLeCats.length === 0) setLocal('lifeEventCategories', seededLeCats);
        setLifeEvents(getLocal('lifeEvents', []));
        setLifeEventDates(getLocal('lifeEventDates', []));
        setLifeEventCategoryBudgets(getLocal('lifeEventCategoryBudgets', []));
        setLifeEventVendors(getLocal('lifeEventVendors', []));
        setLifeEventExpenses(getLocal('lifeEventExpenses', []));
        setLifeEventPayments(getLocal('lifeEventPayments', []));
        setLifeEventContributions(getLocal('lifeEventContributions', []));
        setLifeEventSavingsAllocations(getLocal('lifeEventSavingsAllocations', []));
        setLifeEventFundingScenarios(getLocal('lifeEventFundingScenarios', []));
        setLifeEventLoanOffers(getLocal('lifeEventLoanOffers', []));
        setLifeEventAttachments(getLocal('lifeEventAttachments', []));
        setNetWorthValuations(getLocal('netWorthValuations', []));
        setReconciliationSessions(getLocal('reconciliationSessions', []));
      }
      setCloudConnected(false);
      setLoading(false);
      return;
    }

    // REAL USER PATH: load from cloud, or start completely clean starting today
    let supabaseLoaded = false;
    let loadedCatsCount = 0;
    let loadedLeCatsCount = 0;
    let hasLoadedSettings = false;
    let hasLoadedProfile = false;
    let loadedNotifsCount = 0;

    if (isSupabaseConfigured) {
      try {
        const fetchAllRows = async (buildPage: (from: number, to: number) => any) => {
          const pageSize = 1000;
          const allRows: any[] = [];
          for (let page = 0; page < 50; page++) {
            const from = page * pageSize;
            const res = await buildPage(from, from + pageSize - 1);
            if (res.error) return { data: allRows.length > 0 ? allRows : null, error: res.error };
            const batch = res.data || [];
            allRows.push(...batch);
            if (batch.length < pageSize) break;
          }
          return { data: allRows, error: null };
        };

        const [
          accts, txns, entries, cats, gls, dts, chts, recs, bdgs, sttgs, notifs,
          cycles, profile, funds, mnds, rules, plans,
          leEvents, leDates, leCats, leCatBudgets, leVendors, leExpenses, lePayments, leContribs, leSavings, leScenarios, leLoanOffers, leAttachments,
          nwVals, reconSess
        ] = await Promise.allSettled([
          supabase.from('user_accounts').select('*').eq('user_id', userId).eq('archived', false).order('name'),
          fetchAllRows((from, to) => supabase.from('user_transactions').select('*').eq('user_id', userId).is('deleted_at', null).order('local_date', { ascending: false }).range(from, to)),
          fetchAllRows((from, to) => supabase.from('user_journal_entries').select('*').eq('user_id', userId).range(from, to)),
          supabase.from('user_categories').select('*').eq('user_id', userId).eq('archived', false).order('sort_order'),
          supabase.from('user_goals').select('*').eq('user_id', userId).eq('archived', false).order('created_at', { ascending: false }),
          supabase.from('user_debts').select('*').eq('user_id', userId).eq('archived', false).order('created_at', { ascending: false }),
          supabase.from('user_chit_funds').select('*').eq('user_id', userId).eq('active', true).order('created_at', { ascending: false }),
          supabase.from('user_recurring_transactions').select('*').eq('user_id', userId).order('next_run_date'),
          supabase.from('user_budgets').select('*').eq('user_id', userId).eq('active', true),
          supabase.from('user_settings').select('*').eq('user_id', userId).single(),
          supabase.from('user_notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50),
          supabase.from('salary_cycles').select('*').eq('user_id', userId).order('cycle_start_date', { ascending: false }),
          supabase.from('user_financial_profiles').select('*').eq('user_id', userId).single(),
          supabase.from('sinking_funds').select('*').eq('user_id', userId).eq('archived', false).order('created_at', { ascending: false }),
          supabase.from('mandates').select('*').eq('user_id', userId).eq('active', true).order('next_deduction_date'),
          supabase.from('merchant_rules').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
          supabase.from('user_monthly_plans').select('*').eq('user_id', userId).order('month', { ascending: false }),
          supabase.from('life_events').select('*').eq('user_id', userId).is('deleted_at', null).order('updated_at', { ascending: false }),
          supabase.from('life_event_dates').select('*').eq('user_id', userId).is('deleted_at', null).order('sort_order'),
          supabase.from('life_event_categories').select('*').eq('user_id', userId).eq('archived', false).order('sort_order'),
          supabase.from('life_event_category_budgets').select('*').eq('user_id', userId),
          supabase.from('life_event_vendors').select('*').eq('user_id', userId).is('deleted_at', null).order('updated_at', { ascending: false }),
          supabase.from('life_event_expenses').select('*').eq('user_id', userId).is('deleted_at', null).order('updated_at', { ascending: false }),
          supabase.from('life_event_payments').select('*').eq('user_id', userId).is('deleted_at', null).order('payment_date', { ascending: false }),
          supabase.from('life_event_contributions').select('*').eq('user_id', userId).is('deleted_at', null).order('updated_at', { ascending: false }),
          supabase.from('life_event_savings_allocations').select('*').eq('user_id', userId).is('deleted_at', null).order('month'),
          supabase.from('life_event_funding_scenarios').select('*').eq('user_id', userId).is('deleted_at', null).order('updated_at', { ascending: false }),
          supabase.from('life_event_loan_offers').select('*').eq('user_id', userId).is('deleted_at', null).order('updated_at', { ascending: false }),
          supabase.from('life_event_attachments').select('*').eq('user_id', userId).is('deleted_at', null).order('created_at', { ascending: false }),
          supabase.from('user_net_worth_valuations').select('*').eq('user_id', userId).is('deleted_at', null).order('valuation_date', { ascending: false }),
          supabase.from('user_reconciliation_sessions').select('*').eq('user_id', userId).is('deleted_at', null).order('statement_end_date', { ascending: false }),
        ]);

        if (accts.status === 'fulfilled' && accts.value.data) {
          setAccounts(accts.value.data);
          setLocal('accounts', accts.value.data);
          supabaseLoaded = true;
        }
        if (txns.status === 'fulfilled' && txns.value.data) {
          const normalizedTxns = txns.value.data.map(t => t.category_id === 'cat_salary' ? { ...t, category_id: 'cat_income_0' } : t);
          setTransactions(normalizedTxns);
          setLocal('transactions', normalizedTxns);
          supabaseLoaded = true;
        }
        if (entries.status === 'fulfilled' && entries.value.data) {
          const normalizedEntries = entries.value.data.map(e => e.category_id === 'cat_salary' ? { ...e, category_id: 'cat_income_0' } : e);
          setJournalEntries(normalizedEntries);
          setLocal('journalEntries', normalizedEntries);
        }
        if (gls.status === 'fulfilled' && gls.value.data) {
          setGoals(gls.value.data);
          setLocal('goals', gls.value.data);
        }
        if (dts.status === 'fulfilled' && dts.value.data) {
          setDebts(dts.value.data);
          setLocal('debts', dts.value.data);
        }
        if (chts.status === 'fulfilled' && chts.value.data) {
          setChitFunds(chts.value.data);
          setLocal('chitFunds', chts.value.data);
        }
        if (recs.status === 'fulfilled' && recs.value.data) {
          setRecurringTxns(recs.value.data);
          setLocal('recurringTxns', recs.value.data);
        }
        if (bdgs.status === 'fulfilled' && bdgs.value.data) {
          setBudgets(bdgs.value.data);
          setLocal('budgets', bdgs.value.data);
        }
        if (sttgs.status === 'fulfilled' && sttgs.value.data) {
          setSettings(sttgs.value.data);
          setLocal('settings', sttgs.value.data);
          hasLoadedSettings = true;
        }
        if (notifs.status === 'fulfilled' && notifs.value.data) {
          setNotifications(notifs.value.data);
          setLocal('notifications', notifs.value.data);
          loadedNotifsCount = notifs.value.data.length;
        }
        if (cats.status === 'fulfilled' && cats.value.data && cats.value.data.length > 0) {
          const sanitized = sanitizeCategories(cats.value.data);
          const savedBudgets = getLocal<Record<string, number>>('category_budgets', {});
          const mergedCats = sanitized.map(c => ({
            ...c,
            budget_limit_minor: savedBudgets[c.id] ?? (c as any).budget_limit_minor ?? null,
          }));
          setCategories(mergedCats);
          setLocal('categories', mergedCats);
          loadedCatsCount = mergedCats.length;
          if (cats.value.data.some(c => c.id === 'cat_salary') && cats.value.data.some(c => c.id === 'cat_income_0')) {
            supabase.from('user_categories').delete().eq('id', 'cat_salary').eq('user_id', userId).then(() => {}, () => {});
          }
        }
        if (cycles.status === 'fulfilled' && cycles.value.data) {
          setSalaryCycles(cycles.value.data);
          setLocal('salaryCycles', cycles.value.data);
        }
        if (profile.status === 'fulfilled' && profile.value.data) {
          setFinancialProfile(profile.value.data);
          setLocal('financialProfile', profile.value.data);
          hasLoadedProfile = true;
        }
        if (funds.status === 'fulfilled' && funds.value.data) {
          setSinkingFunds(funds.value.data);
          setLocal('sinkingFunds', funds.value.data);
        }
        if (mnds.status === 'fulfilled' && mnds.value.data) {
          setMandates(mnds.value.data);
          setLocal('mandates', mnds.value.data);
        }
        if (rules.status === 'fulfilled' && rules.value.data) {
          setMerchantRules(rules.value.data);
          setLocal('merchantRules', rules.value.data);
        }
        if (plans.status === 'fulfilled' && plans.value.data) {
          setMonthlyPlans(plans.value.data);
          setLocal('monthlyPlans', plans.value.data);
        }
        if (leEvents.status === 'fulfilled' && leEvents.value.data) {
          setLifeEvents(leEvents.value.data);
          setLocal('lifeEvents', leEvents.value.data);
        }
        if (leDates.status === 'fulfilled' && leDates.value.data) {
          setLifeEventDates(leDates.value.data);
          setLocal('lifeEventDates', leDates.value.data);
        }
        if (leCats.status === 'fulfilled' && leCats.value.data && leCats.value.data.length > 0) {
          setLifeEventCategories(leCats.value.data);
          setLocal('lifeEventCategories', leCats.value.data);
          loadedLeCatsCount = leCats.value.data.length;
        }
        if (leCatBudgets.status === 'fulfilled' && leCatBudgets.value.data) {
          setLifeEventCategoryBudgets(leCatBudgets.value.data);
          setLocal('lifeEventCategoryBudgets', leCatBudgets.value.data);
        }
        if (leVendors.status === 'fulfilled' && leVendors.value.data) {
          setLifeEventVendors(leVendors.value.data);
          setLocal('lifeEventVendors', leVendors.value.data);
        }
        if (leExpenses.status === 'fulfilled' && leExpenses.value.data) {
          setLifeEventExpenses(leExpenses.value.data);
          setLocal('lifeEventExpenses', leExpenses.value.data);
        }
        if (lePayments.status === 'fulfilled' && lePayments.value.data) {
          setLifeEventPayments(lePayments.value.data);
          setLocal('lifeEventPayments', lePayments.value.data);
        }
        if (leContribs.status === 'fulfilled' && leContribs.value.data) {
          setLifeEventContributions(leContribs.value.data);
          setLocal('lifeEventContributions', leContribs.value.data);
        }
        if (leSavings.status === 'fulfilled' && leSavings.value.data) {
          setLifeEventSavingsAllocations(leSavings.value.data);
          setLocal('lifeEventSavingsAllocations', leSavings.value.data);
        }
        if (leScenarios.status === 'fulfilled' && leScenarios.value.data) {
          setLifeEventFundingScenarios(leScenarios.value.data);
          setLocal('lifeEventFundingScenarios', leScenarios.value.data);
        }
        if (leLoanOffers.status === 'fulfilled' && leLoanOffers.value.data) {
          setLifeEventLoanOffers(leLoanOffers.value.data);
          setLocal('lifeEventLoanOffers', leLoanOffers.value.data);
        }
        if (leAttachments.status === 'fulfilled' && leAttachments.value.data) {
          setLifeEventAttachments(leAttachments.value.data);
          setLocal('lifeEventAttachments', leAttachments.value.data);
        }
        if (nwVals.status === 'fulfilled' && nwVals.value.data) {
          setNetWorthValuations(nwVals.value.data);
          setLocal('netWorthValuations', nwVals.value.data);
        }
        if (reconSess.status === 'fulfilled' && reconSess.value.data) {
          setReconciliationSessions(reconSess.value.data);
          setLocal('reconciliationSessions', reconSess.value.data);
        }
        const pendingCountNow = getLocal<any[]>('outbox', []).length;
        setSyncState(prev => ({
          ...prev,
          status: !navigator.onLine ? 'OFFLINE' : (pendingCountNow > 0 ? 'PENDING' : (supabaseLoaded ? 'SYNCED' : prev.status)),
          lastSyncedAt: supabaseLoaded ? Date.now() : prev.lastSyncedAt,
          pendingCount: pendingCountNow,
        }));
      } catch (err) {
        console.warn('Supabase fetch notice, falling back to local storage:', err);
      }
    }

    setCloudConnected(supabaseLoaded);

    // Default categories & settings fallback
    const defaultCategories = SEED_CATEGORIES.map(c => ({ ...c, user_id: userId }));
    const fallbackName = user?.user_metadata?.name || (user?.email ? user.email.split('@')[0] : 'My Vault');
    const defaultSettings: UserSettings = {
      user_id: userId,
      currency: 'INR',
      theme_mode: 'DARK',
      mask_amounts: false,
      user_name: fallbackName,
      phone_number: user?.phone || '',
      basis_income_minor: 0,
      needs_pct: 50,
      wants_pct: 30,
      savings_pct: 20,
      daily_reminder_enabled: true,
      daily_reminder_hour: 21,
      updated_at: Date.now(),
    };
    const welcomeNotification: AppNotification = {
      id: `notif_welcome_${Date.now()}`,
      user_id: userId,
      title: 'Welcome to WealthOS',
      message: 'Your sovereign financial vault is ready starting today. Add your first bank account or vault to get started.',
      category: 'SYSTEM',
      action_type: null,
      payload: null,
      read: false,
      created_at: Date.now(),
    };

    if (!supabaseLoaded) {
      // Offline fallback: load from user-scoped local storage
      const cachedAccounts = getLocal<Account[]>('accounts', []);
      setAccounts(cachedAccounts);
      const rawTxns = getLocal<Transaction[]>('transactions', []);
      const normalizedTxns = rawTxns.map(t => t.category_id === 'cat_salary' ? { ...t, category_id: 'cat_income_0' } : t);
      setTransactions(normalizedTxns);
      setLocal('transactions', normalizedTxns);

      const rawEntries = getLocal<JournalEntry[]>('journalEntries', []);
      const normalizedEntries = rawEntries.map(e => e.category_id === 'cat_salary' ? { ...e, category_id: 'cat_income_0' } : e);
      setJournalEntries(normalizedEntries);
      setLocal('journalEntries', normalizedEntries);

      setGoals(getLocal('goals', []));
      setDebts(getLocal('debts', []));
      setChitFunds(getLocal('chitFunds', []));
      setRecurringTxns(getLocal('recurringTxns', []));
      setBudgets(getLocal('budgets', []));
      setMonthlyPlans(getLocal('monthlyPlans', []));
      const cachedCats = sanitizeCategories(getLocal('categories', defaultCategories));
      setCategories(cachedCats);
      setLocal('categories', cachedCats);
      setSettings(getLocal('settings', defaultSettings));
      setNotifications(getLocal('notifications', [welcomeNotification]));
      setSalaryCycles(getLocal('salaryCycles', []));
      setFinancialProfile(getLocal('financialProfile', defaultFinancialProfile));
      setSinkingFunds(getLocal('sinkingFunds', []));
      setMandates(getLocal('mandates', []));
      setMerchantRules(getLocal('merchantRules', []));
      setLifeEvents(getLocal('lifeEvents', []));
      setLifeEventDates(getLocal('lifeEventDates', []));
      const cachedLeCats = getLocal<LifeEventCategory[]>('lifeEventCategories', []);
      const defaultLeCats: LifeEventCategory[] = DEFAULT_MARRIAGE_CATEGORIES.map(c => ({
        id: c.id,
        user_id: userId,
        group_code: c.groupCode,
        name: c.name,
        is_custom: false,
        sort_order: c.sortOrder,
        archived: false,
        created_at: Date.now(),
        updated_at: Date.now(),
      }));
      const mergedLeCats = cachedLeCats.length > 0 ? cachedLeCats : defaultLeCats;
      setLifeEventCategories(mergedLeCats);
      if (cachedLeCats.length === 0) setLocal('lifeEventCategories', mergedLeCats);
      setLifeEventCategoryBudgets(getLocal('lifeEventCategoryBudgets', []));
      setLifeEventVendors(getLocal('lifeEventVendors', []));
      setLifeEventExpenses(getLocal('lifeEventExpenses', []));
      setLifeEventPayments(getLocal('lifeEventPayments', []));
      setLifeEventContributions(getLocal('lifeEventContributions', []));
      setLifeEventSavingsAllocations(getLocal('lifeEventSavingsAllocations', []));
      setLifeEventFundingScenarios(getLocal('lifeEventFundingScenarios', []));
      setLifeEventLoanOffers(getLocal('lifeEventLoanOffers', []));
      setLifeEventAttachments(getLocal('lifeEventAttachments', []));
      setNetWorthValuations(getLocal('netWorthValuations', []));
      setReconciliationSessions(getLocal('reconciliationSessions', []));
    } else {
      // Supabase is active: Ensure default categories, settings, profile and welcome notification if new
      if (loadedCatsCount === 0) {
        const seeded = sanitizeCategories(defaultCategories);
        setCategories(seeded);
        setLocal('categories', seeded);
        supabase.from('user_categories').upsert(seeded).then(() => {}, () => {});
      }
      if (loadedLeCatsCount === 0) {
        const nowTs = Date.now();
        const seededLeCats: LifeEventCategory[] = DEFAULT_MARRIAGE_CATEGORIES.map(c => ({
          id: c.id,
          user_id: userId,
          group_code: c.groupCode,
          name: c.name,
          is_custom: false,
          sort_order: c.sortOrder,
          archived: false,
          created_at: nowTs,
          updated_at: nowTs,
        }));
        setLifeEventCategories(seededLeCats);
        setLocal('lifeEventCategories', seededLeCats);
        supabase.from('life_event_categories').upsert(seededLeCats).then(() => {}, () => {});
      }
      if (!hasLoadedSettings) {
        setSettings(defaultSettings);
        setLocal('settings', defaultSettings);
        supabase.from('user_settings').upsert(defaultSettings).then(() => {}, () => {});
      }
      if (!hasLoadedProfile) {
        setFinancialProfile(defaultFinancialProfile);
        setLocal('financialProfile', defaultFinancialProfile);
        supabase.from('user_financial_profiles').upsert(defaultFinancialProfile).then(() => {}, () => {});
      }
      if (loadedNotifsCount === 0) {
        setNotifications([welcomeNotification]);
        setLocal('notifications', [welcomeNotification]);
      }
    }

    setLoading(false);
  }, [userId, isDemo, user?.id, user?.email, user?.phone, user?.user_metadata?.name, defaultFinancialProfile, getLocal, setLocal]);

  // Subscribe to real-time changes only when authenticated with Supabase
  useEffect(() => {
    if (!userId) return;
    fetchAll();

    if (isDemo || !isSupabaseConfigured || userId === 'guest_user') {
      return;
    }

    try {
      const channel = supabase.channel(`user-sync-${userId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_transactions', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_accounts', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_categories', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_goals', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_debts', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_settings', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'salary_cycles', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_financial_profiles', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sinking_funds', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'mandates', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'merchant_rules', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_monthly_plans', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_events', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_dates', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_categories', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_category_budgets', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_vendors', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_expenses', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_payments', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_contributions', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_savings_allocations', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_funding_scenarios', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_loan_offers', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'life_event_attachments', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_net_worth_valuations', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_reconciliation_sessions', filter: `user_id=eq.${userId}` }, () => fetchAll())
        .subscribe((status) => {
          console.log('[Supabase Realtime] Channel status:', status);
        });

      return () => { supabase.removeChannel(channel); };
    } catch (e) {
      console.warn('Realtime subscription not active:', e);
    }
  }, [userId, isDemo, fetchAll]);

  // Persistent offline outbox & sync status tracker
  interface OutboxItem {
    id: string;
    table: string;
    op: 'insert' | 'upsert' | 'update' | 'delete';
    payload: any;
    matchId?: string;
    label: string;
    createdAt: number;
  }

  const enqueueOutbox = useCallback((item: OutboxItem) => {
    const existing = getLocal<OutboxItem[]>('outbox', []);
    const filtered = existing.filter(x => x.id !== item.id);
    const updated = [...filtered, item];
    setLocal('outbox', updated);
    setSyncState(prev => ({
      ...prev,
      status: typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'PENDING',
      pendingCount: updated.length,
    }));
  }, [getLocal, setLocal]);

  const flushOutbox = useCallback(async () => {
    if (isDemo || !isSupabaseConfigured || !userId || userId === 'guest_user') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncState(prev => ({ ...prev, status: 'OFFLINE' }));
      return;
    }
    const queue = getLocal<OutboxItem[]>('outbox', []);
    if (queue.length === 0) return;

    const remaining: OutboxItem[] = [];
    const failedTables: string[] = [];
    let lastErr: string | null = null;

    for (const item of queue) {
      try {
        let error: any = null;
        if (item.op === 'insert') {
          ({ error } = await supabase.from(item.table).insert(item.payload));
        } else if (item.op === 'upsert') {
          ({ error } = await supabase.from(item.table).upsert(item.payload));
        } else if (item.op === 'update' && item.matchId) {
          ({ error } = await supabase.from(item.table).update(item.payload).eq('id', item.matchId).eq('user_id', userId));
        } else if (item.op === 'delete' && item.matchId) {
          ({ error } = await supabase.from(item.table).delete().eq('id', item.matchId).eq('user_id', userId));
        }
        if (error) {
          remaining.push(item);
          failedTables.push(item.table);
          lastErr = `${item.label}: ${error.message}`;
        }
      } catch (e: any) {
        remaining.push(item);
        failedTables.push(item.table);
        lastErr = `${item.label}: ${e?.message || 'network error'}`;
      }
    }

    setLocal('outbox', remaining);
    setSyncState(prev => ({
      ...prev,
      status: remaining.length === 0 ? 'SYNCED' : (typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'FAILED'),
      lastSyncedAt: remaining.length === 0 ? Date.now() : prev.lastSyncedAt,
      pendingCount: remaining.length,
      errorMessage: lastErr ? `${lastErr}${failedTables.length ? ` (${Array.from(new Set(failedTables)).join(', ')})` : ''}` : null,
    }));
    if (lastErr) setSyncError(lastErr);
    else setSyncError(null);
  }, [isDemo, userId, getLocal, setLocal]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOnline = () => {
      setSyncState(prev => ({ ...prev, status: prev.pendingCount > 0 ? 'PENDING' : 'SYNCED' }));
      flushOutbox().then(() => fetchAll(), () => {});
    };
    const onOffline = () => {
      setSyncState(prev => ({ ...prev, status: 'OFFLINE' }));
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOutbox, fetchAll]);

  const cloudWrite = useCallback(async (
    op: () => PromiseLike<{ error: any }>,
    label: string,
    outboxSpec?: Omit<OutboxItem, 'createdAt'>
  ) => {
    if (isDemo || !isSupabaseConfigured || userId === 'guest_user') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (outboxSpec) enqueueOutbox({ ...outboxSpec, createdAt: Date.now() });
      setSyncState(prev => ({ ...prev, status: 'OFFLINE', errorMessage: `${label}: offline — queued for sync` }));
      return;
    }
    try {
      const { error } = await op();
      if (error) {
        const msg = `${label}: ${error.message}`;
        setSyncError(msg);
        if (outboxSpec) enqueueOutbox({ ...outboxSpec, createdAt: Date.now() });
        setSyncState(prev => ({ ...prev, status: 'FAILED', errorMessage: msg }));
      } else {
        setSyncState(prev => ({
          ...prev,
          status: prev.pendingCount > 0 ? 'PENDING' : 'SYNCED',
          lastSyncedAt: Date.now(),
          errorMessage: null,
        }));
      }
    } catch (e: any) {
      const msg = `${label}: ${e?.message || 'network error'}`;
      setSyncError(msg);
      if (outboxSpec) enqueueOutbox({ ...outboxSpec, createdAt: Date.now() });
      setSyncState(prev => ({
        ...prev,
        status: typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'FAILED',
        errorMessage: msg,
      }));
    }
  }, [isDemo, userId, enqueueOutbox]);

  // CRUD operations
  const addAccount = useCallback(async (account: Omit<Account, 'user_id'>) => {
    const { current_balance_minor: _derivedBalance, ...dbAccountFields } = account as any;
    const newAccount: Account = { ...dbAccountFields, user_id: userId };
    setAccounts(prev => {
      const updated = [...prev, newAccount];
      setLocal('accounts', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_accounts').insert(newAccount),
      'Save account',
      { id: `acc_${newAccount.id}`, table: 'user_accounts', op: 'upsert', payload: newAccount, label: 'Save account' }
    );
  }, [userId, setLocal, cloudWrite]);

  const updateAccount = useCallback(async (id: string, updates: Partial<Account>) => {
    const { current_balance_minor: _derivedBalance, ...dbUpdates } = updates as any;
    const patch = { ...dbUpdates, updated_at: Date.now() };
    setAccounts(prev => {
      const updated = prev.map(a => a.id === id ? { ...a, ...patch } : a);
      setLocal('accounts', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_accounts').update(patch).eq('id', id).eq('user_id', userId),
      'Update account',
      { id: `acc_upd_${id}`, table: 'user_accounts', op: 'update', matchId: id, payload: patch, label: 'Update account' }
    );
  }, [userId, setLocal, cloudWrite]);

  const deleteAccount = useCallback(async (id: string) => {
    const patch = { archived: true, updated_at: Date.now() };
    setAccounts(prev => {
      const updated = prev.filter(a => a.id !== id);
      setLocal('accounts', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_accounts').update(patch).eq('id', id).eq('user_id', userId),
      'Archive account',
      { id: `acc_del_${id}`, table: 'user_accounts', op: 'update', matchId: id, payload: patch, label: 'Archive account' }
    );
  }, [userId, setLocal, cloudWrite]);

  const addTransaction = useCallback(async (txn: Omit<Transaction, 'user_id'>, entries: Omit<JournalEntry, 'user_id'>[]) => {
    const newTxn: Transaction = { ...txn, user_id: userId };
    const newEntries: JournalEntry[] = entries.map(e => {
      const { row_id: _dropRowId, ...rest } = e as any;
      return { ...rest, user_id: userId };
    });

    if (newEntries.length > 0 && !validateBalancedJournal(newEntries)) {
      throw new Error('Double-entry journal entries must balance to zero.');
    }

    setTransactions(prev => {
      const updated = [newTxn, ...prev];
      setLocal('transactions', updated);
      return updated;
    });
    if (newEntries.length > 0) {
      setJournalEntries(prev => {
        const updated = [...prev, ...newEntries];
        setLocal('journalEntries', updated);
        return updated;
      });
    }

    if (isDemo || !isSupabaseConfigured || userId === 'guest_user') return;
    await cloudWrite(async () => {
      const { error: txnErr } = await supabase.from('user_transactions').insert(newTxn);
      if (txnErr) return { error: txnErr };
      if (newEntries.length > 0) {
        const { error: jeErr } = await supabase.from('user_journal_entries').insert(newEntries);
        if (jeErr) {
          await supabase.from('user_transactions').delete().eq('id', newTxn.id).eq('user_id', userId).then(() => {}, () => {});
          return { error: jeErr };
        }
      }
      return { error: null };
    }, 'Save transaction', {
      id: `txn_${newTxn.id}`,
      table: 'user_transactions',
      op: 'upsert',
      payload: newTxn,
      label: 'Save transaction',
    });
  }, [userId, isDemo, setLocal, cloudWrite]);

  const updateTransaction = useCallback(async (id: string, updates: Partial<Transaction>, entries?: Omit<JournalEntry, 'user_id'>[]) => {
    const normalizedEntries: JournalEntry[] | undefined = entries?.map(e => {
      const { row_id: _dropRowId, ...rest } = e as any;
      return { ...rest, user_id: userId, txn_id: id };
    });
    if (normalizedEntries && normalizedEntries.length > 0 && !validateBalancedJournal(normalizedEntries)) {
      throw new Error('Double-entry journal entries must balance to zero.');
    }

    setTransactions(prev => {
      const updated = prev.map(t => t.id === id ? { ...t, ...updates, updated_at: Date.now() } : t);
      setLocal('transactions', updated);
      return updated;
    });

    if (normalizedEntries !== undefined) {
      setJournalEntries(prev => {
        const withoutOld = prev.filter(je => je.txn_id !== id);
        const updated = [...withoutOld, ...normalizedEntries];
        setLocal('journalEntries', updated);
        return updated;
      });
    }

    if (isDemo || !isSupabaseConfigured || userId === 'guest_user') return;
    await cloudWrite(async () => {
      const { error: txnErr } = await supabase.from('user_transactions').update({ ...updates, updated_at: Date.now() }).eq('id', id).eq('user_id', userId);
      if (txnErr) return { error: txnErr };
      if (normalizedEntries !== undefined) {
        const { error: rpcErr } = await supabase.rpc('replace_journal_entries', {
          p_user_id: userId,
          p_txn_id: id,
          p_entries: normalizedEntries,
        });
        if (rpcErr) {
          const { error: delErr } = await supabase.from('user_journal_entries').delete().eq('txn_id', id).eq('user_id', userId);
          if (delErr) return { error: delErr };
          if (normalizedEntries.length > 0) {
            const { error: insErr } = await supabase.from('user_journal_entries').insert(normalizedEntries);
            if (insErr) return { error: insErr };
          }
        }
      }
      return { error: null };
    }, 'Update transaction');
  }, [userId, isDemo, setLocal, cloudWrite]);

  const deleteTransaction = useCallback(async (id: string) => {
    const patch = { deleted_at: Date.now(), updated_at: Date.now() };
    setTransactions(prev => {
      const updated = prev.filter(t => t.id !== id);
      setLocal('transactions', updated);
      return updated;
    });
    setJournalEntries(prev => {
      const updated = prev.filter(je => je.txn_id !== id);
      setLocal('journalEntries', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured || userId === 'guest_user') return;
    await cloudWrite(async () => {
      const { error: txnErr } = await supabase.from('user_transactions').update(patch).eq('id', id).eq('user_id', userId);
      if (txnErr) return { error: txnErr };
      const { error: jeErr } = await supabase.from('user_journal_entries').delete().eq('txn_id', id).eq('user_id', userId);
      return { error: jeErr };
    }, 'Delete transaction', {
      id: `txn_del_${id}`,
      table: 'user_transactions',
      op: 'update',
      matchId: id,
      payload: patch,
      label: 'Delete transaction',
    });
  }, [userId, isDemo, setLocal, cloudWrite]);

  const addGoal = useCallback(async (goal: Omit<Goal, 'user_id'>) => {
    const newGoal: Goal = { ...goal, user_id: userId };
    setGoals(prev => {
      const updated = [newGoal, ...prev];
      setLocal('goals', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_goals').insert(newGoal),
      'Save goal',
      { id: `goal_${newGoal.id}`, table: 'user_goals', op: 'upsert', payload: newGoal, label: 'Save goal' }
    );
  }, [userId, setLocal, cloudWrite]);

  const updateGoal = useCallback(async (id: string, updates: Partial<Goal>) => {
    const patch = { ...updates, updated_at: Date.now() };
    setGoals(prev => {
      const updated = prev.map(g => g.id === id ? { ...g, ...patch } : g);
      setLocal('goals', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_goals').update(patch).eq('id', id).eq('user_id', userId),
      'Update goal',
      { id: `goal_upd_${id}`, table: 'user_goals', op: 'update', matchId: id, payload: patch, label: 'Update goal' }
    );
  }, [userId, setLocal, cloudWrite]);

  const addDebt = useCallback(async (debt: Omit<Debt, 'user_id'>) => {
    const newDebt: Debt = { ...debt, user_id: userId };
    setDebts(prev => {
      const updated = [newDebt, ...prev];
      setLocal('debts', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_debts').insert(newDebt),
      'Save debt',
      { id: `debt_${newDebt.id}`, table: 'user_debts', op: 'upsert', payload: newDebt, label: 'Save debt' }
    );
  }, [userId, setLocal, cloudWrite]);

  const updateDebt = useCallback(async (id: string, updates: Partial<Debt>) => {
    const patch = { ...updates, updated_at: Date.now() };
    setDebts(prev => {
      const updated = prev.map(d => d.id === id ? { ...d, ...patch } : d);
      setLocal('debts', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_debts').update(patch).eq('id', id).eq('user_id', userId),
      'Update debt',
      { id: `debt_upd_${id}`, table: 'user_debts', op: 'update', matchId: id, payload: patch, label: 'Update debt' }
    );
  }, [userId, setLocal, cloudWrite]);

  const addChitFund = useCallback(async (chit: Omit<ChitFund, 'user_id'>) => {
    const newChit: ChitFund = { ...chit, user_id: userId };
    setChitFunds(prev => {
      const updated = [newChit, ...prev];
      setLocal('chitFunds', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_chit_funds').insert(newChit),
      'Save chit fund',
      { id: `chit_${newChit.id}`, table: 'user_chit_funds', op: 'upsert', payload: newChit, label: 'Save chit fund' }
    );
  }, [userId, setLocal, cloudWrite]);

  const addRecurring = useCallback(async (rec: Omit<RecurringTransaction, 'user_id'>) => {
    const newRec: RecurringTransaction = { ...rec, user_id: userId };
    setRecurringTxns(prev => {
      const updated = [newRec, ...prev];
      setLocal('recurringTxns', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_recurring_transactions').insert(newRec),
      'Save recurring bill',
      { id: `rec_${newRec.id}`, table: 'user_recurring_transactions', op: 'upsert', payload: newRec, label: 'Save recurring bill' }
    );
  }, [userId, setLocal, cloudWrite]);

  const updateRecurring = useCallback(async (id: string, updates: Partial<RecurringTransaction>) => {
    const nowTs = Date.now();
    let updatedRow: RecurringTransaction | null = null;
    setRecurringTxns(prev => {
      const updated = prev.map(r => {
        if (r.id !== id) return r;
        let nextHistory = r.price_history || [];
        let lastAmt = r.last_amount_minor ?? null;
        if (updates.amount_minor !== undefined && updates.amount_minor !== r.amount_minor) {
          lastAmt = r.amount_minor;
          nextHistory = [...nextHistory, { date: localDateIso(), old_amount_minor: r.amount_minor, new_amount_minor: updates.amount_minor }];
        }
        updatedRow = { ...r, ...updates, last_amount_minor: lastAmt, price_history: nextHistory, updated_at: nowTs };
        return updatedRow;
      });
      setLocal('recurringTxns', updated);
      return updated;
    });
    if (updatedRow) {
      const rowToSync = updatedRow;
      await cloudWrite(
        () => supabase.from('user_recurring_transactions').upsert(rowToSync),
        'Update recurring bill',
        { id: `rec_upd_${id}`, table: 'user_recurring_transactions', op: 'upsert', payload: rowToSync, label: 'Update recurring bill' }
      );
    }
  }, [setLocal, cloudWrite]);

  const deleteRecurring = useCallback(async (id: string) => {
    const nowTs = Date.now();
    const patch = { deleted_at: nowTs, active: false, updated_at: nowTs };
    setRecurringTxns(prev => {
      const updated = prev.filter(r => r.id !== id);
      setLocal('recurringTxns', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_recurring_transactions').update(patch).eq('id', id).eq('user_id', userId),
      'Delete recurring bill',
      { id: `rec_del_${id}`, table: 'user_recurring_transactions', op: 'update', matchId: id, payload: patch, label: 'Delete recurring bill' }
    );
  }, [userId, setLocal, cloudWrite]);

  const upsertNetWorthValuation = useCallback(async (valuation: Omit<NetWorthValuation, 'user_id'>) => {
    const row: NetWorthValuation = { ...valuation, user_id: userId, updated_at: Date.now() };
    setNetWorthValuations(prev => {
      const updated = [row, ...prev.filter(v => v.id !== row.id)];
      setLocal('netWorthValuations', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_net_worth_valuations').upsert(row),
      'Save net worth valuation',
      { id: `nwv_${row.id}`, table: 'user_net_worth_valuations', op: 'upsert', payload: row, label: 'Save net worth valuation' }
    );
  }, [userId, setLocal, cloudWrite]);

  const deleteNetWorthValuation = useCallback(async (id: string) => {
    const patch = { deleted_at: Date.now(), updated_at: Date.now() };
    setNetWorthValuations(prev => {
      const updated = prev.filter(v => v.id !== id);
      setLocal('netWorthValuations', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_net_worth_valuations').update(patch).eq('id', id).eq('user_id', userId),
      'Delete net worth valuation',
      { id: `nwv_del_${id}`, table: 'user_net_worth_valuations', op: 'update', matchId: id, payload: patch, label: 'Delete net worth valuation' }
    );
  }, [userId, setLocal, cloudWrite]);

  const upsertReconciliationSession = useCallback(async (session: Omit<ReconciliationSession, 'user_id'>) => {
    const row: ReconciliationSession = { ...session, user_id: userId, updated_at: Date.now() };
    setReconciliationSessions(prev => {
      const updated = [row, ...prev.filter(s => s.id !== row.id)];
      setLocal('reconciliationSessions', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_reconciliation_sessions').upsert(row),
      'Save reconciliation session',
      { id: `recs_${row.id}`, table: 'user_reconciliation_sessions', op: 'upsert', payload: row, label: 'Save reconciliation session' }
    );
  }, [userId, setLocal, cloudWrite]);

  const deleteReconciliationSession = useCallback(async (id: string) => {
    const patch = { deleted_at: Date.now(), updated_at: Date.now() };
    setReconciliationSessions(prev => {
      const updated = prev.filter(s => s.id !== id);
      setLocal('reconciliationSessions', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_reconciliation_sessions').update(patch).eq('id', id).eq('user_id', userId),
      'Delete reconciliation session',
      { id: `recs_del_${id}`, table: 'user_reconciliation_sessions', op: 'update', matchId: id, payload: patch, label: 'Delete reconciliation session' }
    );
  }, [userId, setLocal, cloudWrite]);

  const addBudget = useCallback(async (budget: Omit<Budget, 'user_id'>) => {
    const newBudget: Budget = { ...budget, user_id: userId };
    setBudgets(prev => {
      const updated = [...prev, newBudget];
      setLocal('budgets', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('user_budgets').insert(newBudget), 'Save budget');
  }, [userId, setLocal, cloudWrite]);

  const upsertMonthlyPlan = useCallback(async (plan: Omit<MonthlyPlan, 'user_id'>) => {
    const newPlan: MonthlyPlan = { ...plan, user_id: userId };
    setMonthlyPlans(prev => {
      const filtered = prev.filter(p => p.month !== newPlan.month);
      const updated = [newPlan, ...filtered].sort((a, b) => b.month.localeCompare(a.month));
      setLocal('monthlyPlans', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('user_monthly_plans').upsert(newPlan), 'Save monthly plan');
  }, [userId, setLocal, cloudWrite]);

  const updateCategoryBudget = useCallback(async (categoryId: string, limitMinor: number | null) => {
    const savedBudgets = getLocal<Record<string, number>>('category_budgets', {});
    if (limitMinor === null || limitMinor <= 0) {
      delete savedBudgets[categoryId];
    } else {
      savedBudgets[categoryId] = limitMinor;
    }
    setLocal('category_budgets', savedBudgets);

    setCategories(prev => {
      const updated = prev.map(c => c.id === categoryId ? { ...c, budget_limit_minor: limitMinor } : c);
      setLocal('categories', updated);
      return updated;
    });

    try {
      if (userId && !isDemo && isSupabaseConfigured) {
        const { error } = await supabase.from('user_categories').update({ budget_limit_minor: limitMinor }).eq('id', categoryId).eq('user_id', userId);
        if (error) {
          console.warn('Category budget cloud update skipped (local cache updated):', error.message);
        }
      }
    } catch (e) {
      console.warn('Category budget stored in local storage:', e);
    }
  }, [userId, isDemo, getLocal, setLocal]);

  const updateSettings = useCallback(async (updates: Partial<UserSettings>) => {
    setSettings(prev => {
      const updated: UserSettings = prev ? { ...prev, ...updates, updated_at: Date.now() } : {
        user_id: userId,
        currency: 'INR',
        theme_mode: 'DARK',
        mask_amounts: false,
        user_name: 'WealthOS User',
        phone_number: user?.phone || null,
        basis_income_minor: 0,
        needs_pct: 50,
        wants_pct: 30,
        savings_pct: 20,
        daily_reminder_enabled: true,
        daily_reminder_hour: 21,
        updated_at: Date.now(),
        ...updates,
      };
      setLocal('settings', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('user_settings').upsert({ ...updates, user_id: userId, updated_at: Date.now() }),
      'Update settings'
    );
  }, [userId, user?.phone, setLocal, cloudWrite]);

  const markNotificationRead = useCallback(async (id: string) => {
    setNotifications(prev => {
      const updated = prev.map(n => n.id === id ? { ...n, read: true } : n);
      setLocal('notifications', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('user_notifications').update({ read: true }).eq('id', id).eq('user_id', userId);
      if (error) console.warn('Supabase mark notification read error:', error.message);
    } catch (e) {
      console.warn('Notification marked read locally:', e);
    }
  }, [userId, isDemo, setLocal]);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications(prev => {
      const updated = prev.map(n => ({ ...n, read: true }));
      setLocal('notifications', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('user_notifications').update({ read: true }).eq('user_id', userId).eq('read', false);
      if (error) console.warn('Supabase mark all notifications read error:', error.message);
    } catch (e) {
      console.warn('All notifications marked read locally:', e);
    }
  }, [userId, isDemo, setLocal]);

  // Phase 4 CRUD operations (§4.1 - §4.7)
  const addSalaryCycle = useCallback(async (cycle: Omit<SalaryCycle, 'user_id'>) => {
    const newCycle: SalaryCycle = { ...cycle, user_id: userId };
    setSalaryCycles(prev => {
      const filtered = prev.filter(c => c.id !== newCycle.id);
      const updated = [newCycle, ...filtered].sort((a, b) => b.cycle_start_date.localeCompare(a.cycle_start_date));
      setLocal('salaryCycles', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('salary_cycles').upsert(newCycle), 'Save salary cycle');
  }, [userId, setLocal, cloudWrite]);

  const updateFinancialProfile = useCallback(async (updates: Partial<UserFinancialProfile>) => {
    const profileRow = {
      ...(financialProfile || defaultFinancialProfile),
      ...updates,
      user_id: userId,
      updated_at: Date.now(),
    };
    setFinancialProfile(profileRow);
    setLocal('financialProfile', profileRow);
    await cloudWrite(() => supabase.from('user_financial_profiles').upsert(profileRow), 'Update financial profile');
  }, [userId, financialProfile, defaultFinancialProfile, setLocal, cloudWrite]);

  const addSinkingFund = useCallback(async (fund: Omit<SinkingFund, 'user_id'>) => {
    const newFund: SinkingFund = { ...fund, user_id: userId };
    setSinkingFunds(prev => {
      const updated = [...prev, newFund];
      setLocal('sinkingFunds', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('sinking_funds').insert(newFund), 'Save sinking fund');
  }, [userId, setLocal, cloudWrite]);

  const updateSinkingFund = useCallback(async (id: string, updates: Partial<SinkingFund>) => {
    setSinkingFunds(prev => {
      const updated = prev.map(f => f.id === id ? { ...f, ...updates, updated_at: Date.now() } : f);
      setLocal('sinkingFunds', updated);
      return updated;
    });
    await cloudWrite(
      () => supabase.from('sinking_funds').update({ ...updates, updated_at: Date.now() }).eq('id', id).eq('user_id', userId),
      'Update sinking fund'
    );
  }, [userId, setLocal, cloudWrite]);

  const deleteSinkingFund = useCallback(async (id: string) => {
    setSinkingFunds(prev => {
      const updated = prev.filter(f => f.id !== id);
      setLocal('sinkingFunds', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('sinking_funds').update({ archived: true, updated_at: Date.now() }).eq('id', id).eq('user_id', userId);
      if (error) console.warn('Supabase delete sinking_fund failed:', error.message);
    } catch (e) {
      console.warn('Sinking fund archived locally, sync pending:', e);
    }
  }, [userId, isDemo, setLocal]);

  const addMandate = useCallback(async (mandate: Omit<Mandate, 'user_id'>) => {
    const newMandate: Mandate = { ...mandate, user_id: userId };
    setMandates(prev => {
      const updated = [...prev, newMandate];
      setLocal('mandates', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('mandates').insert(newMandate);
      if (error) console.warn('Supabase insert mandate failed:', error.message);
    } catch (e) {
      console.warn('Mandate saved locally, sync pending:', e);
    }
  }, [userId, isDemo, setLocal]);

  const updateMandate = useCallback(async (id: string, updates: Partial<Mandate>) => {
    setMandates(prev => {
      const updated = prev.map(m => m.id === id ? { ...m, ...updates, updated_at: Date.now() } : m);
      setLocal('mandates', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('mandates').update({ ...updates, updated_at: Date.now() }).eq('id', id).eq('user_id', userId);
      if (error) console.warn('Supabase update mandate failed:', error.message);
    } catch (e) {
      console.warn('Mandate updated locally, sync pending:', e);
    }
  }, [userId, isDemo, setLocal]);

  const deleteMandate = useCallback(async (id: string) => {
    setMandates(prev => {
      const updated = prev.filter(m => m.id !== id);
      setLocal('mandates', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('mandates').update({ active: false, updated_at: Date.now() }).eq('id', id).eq('user_id', userId);
      if (error) console.warn('Supabase delete mandate failed:', error.message);
    } catch (e) {
      console.warn('Mandate deactivated locally, sync pending:', e);
    }
  }, [userId, isDemo, setLocal]);

  const addMerchantRule = useCallback(async (rule: Omit<MerchantRule, 'user_id'>) => {
    const newRule: MerchantRule = { ...rule, user_id: userId };
    setMerchantRules(prev => {
      const updated = [...prev, newRule];
      setLocal('merchantRules', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('merchant_rules').insert(newRule);
      if (error) console.warn('Supabase insert merchant_rule failed:', error.message);
    } catch (e) {
      console.warn('Merchant rule saved locally, sync pending:', e);
    }
  }, [userId, isDemo, setLocal]);

  const deleteMerchantRule = useCallback(async (id: string) => {
    setMerchantRules(prev => {
      const updated = prev.filter(r => r.id !== id);
      setLocal('merchantRules', updated);
      return updated;
    });
    if (isDemo || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('merchant_rules').delete().eq('id', id).eq('user_id', userId);
      if (error) {
        console.warn('Supabase delete merchant_rule failed:', error.message);
        setSyncError(`Sync warning: ${error.message}`);
      }
    } catch (e: any) {
      setSyncError(`Offline or sync pending: ${e?.message || 'network error'}`);
    }
  }, [userId, isDemo, setLocal]);

  // ===== LIFE EVENTS & MARRIAGE PLANNER CRUD =====

  const upsertLifeEvent = useCallback(async (event: Omit<LifeEvent, 'user_id'>) => {
    const row: LifeEvent = { ...event, user_id: userId, updated_at: Date.now() };
    setLifeEvents(prev => {
      const updated = [row, ...prev.filter(e => e.id !== row.id)];
      setLocal('lifeEvents', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_events').upsert(row), 'Save life event');
  }, [userId, setLocal, cloudWrite]);

  const archiveLifeEvent = useCallback(async (eventId: string) => {
    const nowTs = Date.now();
    setLifeEvents(prev => {
      const updated = prev.map(e => e.id === eventId ? { ...e, status: 'ARCHIVED' as const, updated_at: nowTs } : e);
      setLocal('lifeEvents', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_events').update({ status: 'ARCHIVED', updated_at: nowTs }).eq('id', eventId).eq('user_id', userId), 'Archive life event');
  }, [userId, setLocal, cloudWrite]);

  const upsertLifeEventDate = useCallback(async (dateRow: Omit<LifeEventDate, 'user_id'>) => {
    const row: LifeEventDate = { ...dateRow, user_id: userId, updated_at: Date.now() };
    setLifeEventDates(prev => {
      const updated = [...prev.filter(d => d.id !== row.id), row].sort((a, b) => a.sort_order - b.sort_order || a.event_date.localeCompare(b.event_date));
      setLocal('lifeEventDates', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_dates').upsert(row), 'Save event date');
  }, [userId, setLocal, cloudWrite]);

  const deleteLifeEventDate = useCallback(async (id: string) => {
    const nowTs = Date.now();
    setLifeEventDates(prev => {
      const updated = prev.filter(d => d.id !== id);
      setLocal('lifeEventDates', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_dates').update({ deleted_at: nowTs, updated_at: nowTs }).eq('id', id).eq('user_id', userId), 'Delete event date');
  }, [userId, setLocal, cloudWrite]);

  const addCustomLifeEventCategory = useCallback(async (groupCode: LifeEventCategory['group_code'], name: string): Promise<LifeEventCategory> => {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Category name cannot be empty.');
    const existing = lifeEventCategories.find(
      c => !c.archived && c.group_code === groupCode && c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) return existing;
    const nowTs = Date.now();
    const row: LifeEventCategory = {
      id: `lec_custom_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
      user_id: userId,
      group_code: groupCode,
      name: trimmed,
      is_custom: true,
      sort_order: 999,
      archived: false,
      created_at: nowTs,
      updated_at: nowTs,
    };
    setLifeEventCategories(prev => {
      const updated = [...prev, row];
      setLocal('lifeEventCategories', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_categories').upsert(row), 'Add event category');
    return row;
  }, [lifeEventCategories, userId, setLocal, cloudWrite]);

  const upsertLifeEventCategoryBudget = useCallback(async (eventId: string, categoryId: string, allocatedMinor: number, notes: string | null = null) => {
    if (!Number.isSafeInteger(allocatedMinor) || allocatedMinor < 0) {
      throw new Error('Budget allocation must be a non-negative integer.');
    }
    const nowTs = Date.now();
    const existing = lifeEventCategoryBudgets.find(b => b.event_id === eventId && b.category_id === categoryId);
    const row: LifeEventCategoryBudget = {
      id: existing?.id || `lecb_${eventId}_${categoryId}`,
      user_id: userId,
      event_id: eventId,
      category_id: categoryId,
      allocated_minor: allocatedMinor,
      notes,
      created_at: existing?.created_at || nowTs,
      updated_at: nowTs,
    };
    setLifeEventCategoryBudgets(prev => {
      const updated = [...prev.filter(b => !(b.event_id === eventId && b.category_id === categoryId)), row];
      setLocal('lifeEventCategoryBudgets', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_category_budgets').upsert(row), 'Save category budget');
  }, [lifeEventCategoryBudgets, userId, setLocal, cloudWrite]);

  const upsertLifeEventVendor = useCallback(async (vendor: Omit<LifeEventVendor, 'user_id'>) => {
    const row: LifeEventVendor = { ...vendor, user_id: userId, updated_at: Date.now() };
    setLifeEventVendors(prev => {
      const updated = [row, ...prev.filter(v => v.id !== row.id)];
      setLocal('lifeEventVendors', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_vendors').upsert(row), 'Save vendor');
  }, [userId, setLocal, cloudWrite]);

  const deleteLifeEventVendor = useCallback(async (id: string) => {
    const nowTs = Date.now();
    setLifeEventVendors(prev => {
      const updated = prev.filter(v => v.id !== id);
      setLocal('lifeEventVendors', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_vendors').update({ deleted_at: nowTs, updated_at: nowTs }).eq('id', id).eq('user_id', userId), 'Delete vendor');
  }, [userId, setLocal, cloudWrite]);

  const upsertLifeEventExpense = useCallback(async (expense: Omit<LifeEventExpense, 'user_id'>) => {
    const row: LifeEventExpense = { ...expense, user_id: userId, updated_at: Date.now() };
    setLifeEventExpenses(prev => {
      const updated = [row, ...prev.filter(e => e.id !== row.id)];
      setLocal('lifeEventExpenses', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_expenses').upsert(row), 'Save event expense');
  }, [userId, setLocal, cloudWrite]);

  const duplicateLifeEventExpense = useCallback(async (expense: LifeEventExpense) => {
    const nowTs = Date.now();
    const copy: LifeEventExpense = {
      ...expense,
      id: `lexp_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
      title: `${expense.title} (Copy)`,
      status: 'PLANNED',
      is_actual: false,
      created_at: nowTs,
      updated_at: nowTs,
      deleted_at: null,
    };
    await upsertLifeEventExpense(copy);
  }, [upsertLifeEventExpense]);

  const deleteLifeEventExpense = useCallback(async (expenseId: string) => {
    const nowTs = Date.now();
    const linkedPayments = lifeEventPayments.filter(p => p.expense_id === expenseId && !p.deleted_at);
    for (const p of linkedPayments) {
      if (p.txn_id) {
        await deleteTransaction(p.txn_id);
      }
    }
    setLifeEventPayments(prev => {
      const updated = prev.filter(p => p.expense_id !== expenseId);
      setLocal('lifeEventPayments', updated);
      return updated;
    });
    setLifeEventExpenses(prev => {
      const updated = prev.filter(e => e.id !== expenseId);
      setLocal('lifeEventExpenses', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_payments').update({ deleted_at: nowTs, updated_at: nowTs }).eq('expense_id', expenseId).eq('user_id', userId), 'Delete expense payments');
    await cloudWrite(() => supabase.from('life_event_expenses').update({ deleted_at: nowTs, updated_at: nowTs }).eq('id', expenseId).eq('user_id', userId), 'Delete event expense');
  }, [lifeEventPayments, deleteTransaction, userId, setLocal, cloudWrite]);

  const recordLifeEventPayment = useCallback(async (params: {
    event: LifeEvent;
    expense: LifeEventExpense;
    kind: DbEventPaymentKind;
    amountMinor: number;
    paymentDate: string;
    paymentMethod?: string | null;
    accountId?: string | null;
    referenceNote?: string | null;
  }) => {
    const { event, expense, kind, amountMinor, paymentDate, paymentMethod, accountId, referenceNote } = params;
    const domainExp = {
      id: expense.id,
      categoryId: expense.category_id,
      vendorId: expense.vendor_id,
      title: expense.title,
      estimatedMinor: expense.estimated_minor,
      agreedMinor: expense.agreed_minor,
      status: expense.status,
      dueDate: expense.due_date,
      isActual: expense.is_actual,
      deletedAt: expense.deleted_at,
    };
    const existingPays = lifeEventPayments
      .filter(p => p.expense_id === expense.id && !p.deleted_at)
      .map(p => ({
        id: p.id,
        expenseId: p.expense_id,
        paymentKind: p.payment_kind,
        amountMinor: p.amount_minor,
        paymentDate: p.payment_date,
        deletedAt: p.deleted_at,
      }));

    const check = validateExpensePayment(domainExp, existingPays, kind, amountMinor);
    if (!check.valid) {
      throw new Error(check.error || 'Invalid payment');
    }

    const nowTs = Date.now();
    let linkedTxnId: string | null = null;

    if (accountId) {
      const acct = accounts.find(a => a.id === accountId);
      if (acct) {
        if (acct.currency && event.currency && acct.currency.toUpperCase() !== event.currency.toUpperCase()) {
          throw new Error(`Currency mismatch: account '${acct.name}' is ${acct.currency}, event '${event.name}' is ${event.currency}`);
        }
        const txnId = `txn_le_${Math.random().toString(36).slice(2, 10)}${nowTs}`;
        const txnType = kind === 'REFUND' ? 'INCOME' : 'EXPENSE';
        const fallbackCat = txnType === 'INCOME' ? 'cat_income_other' : 'cat_other';
        const entries = txnType === 'INCOME'
          ? [
              { txn_id: txnId, account_id: acct.id, category_id: null, amount_minor: amountMinor },
              { txn_id: txnId, account_id: null, category_id: fallbackCat, amount_minor: -amountMinor },
            ]
          : [
              { txn_id: txnId, account_id: null, category_id: fallbackCat, amount_minor: amountMinor },
              { txn_id: txnId, account_id: acct.id, category_id: null, amount_minor: -amountMinor },
            ];
        await addTransaction(
          {
            id: txnId,
            type: txnType,
            amount_minor: amountMinor,
            currency: acct.currency || event.currency,
            local_date: paymentDate,
            local_time: '12:00',
            account_id: acct.id,
            to_account_id: null,
            category_id: fallbackCat,
            merchant: expense.title,
            description: `${event.name}: ${expense.title} (${kind})`,
            notes: referenceNote || null,
            payment_method: paymentMethod || 'UPI',
            need_want: 'SAVING',
            tags: ['life-event', event.event_type.toLowerCase()],
            imported: false,
            source: 'LIFE_EVENT',
            created_at: nowTs,
            updated_at: nowTs,
            deleted_at: null,
          },
          entries
        );
        linkedTxnId = txnId;
      }
    }

    const paymentRow: LifeEventPayment = {
      id: `lepay_${Math.random().toString(36).slice(2, 10)}${nowTs}`,
      user_id: userId,
      event_id: event.id,
      expense_id: expense.id,
      txn_id: linkedTxnId,
      payment_kind: kind,
      amount_minor: amountMinor,
      payment_date: paymentDate,
      payment_method: paymentMethod || null,
      account_id: accountId || null,
      reference_note: referenceNote || null,
      created_at: nowTs,
      updated_at: nowTs,
      deleted_at: null,
    };

    const nextSummary = computeExpenseSummary(domainExp, [
      ...existingPays,
      {
        id: paymentRow.id,
        expenseId: paymentRow.expense_id,
        paymentKind: paymentRow.payment_kind,
        amountMinor: paymentRow.amount_minor,
        paymentDate: paymentRow.payment_date,
        deletedAt: null,
      },
    ]);

    const updatedExpense: LifeEventExpense = {
      ...expense,
      status: nextSummary.derivedStatus,
      is_actual: nextSummary.netPaidMinor > 0,
      payment_account_id: accountId || expense.payment_account_id,
      payment_method: paymentMethod || expense.payment_method,
      updated_at: nowTs,
    };

    setLifeEventPayments(prev => {
      const updated = [paymentRow, ...prev];
      setLocal('lifeEventPayments', updated);
      return updated;
    });
    setLifeEventExpenses(prev => {
      const updated = [updatedExpense, ...prev.filter(e => e.id !== updatedExpense.id)];
      setLocal('lifeEventExpenses', updated);
      return updated;
    });

    await cloudWrite(() => supabase.from('life_event_payments').upsert(paymentRow), 'Save payment');
    await cloudWrite(() => supabase.from('life_event_expenses').upsert(updatedExpense), 'Update expense status');
  }, [lifeEventPayments, accounts, addTransaction, userId, setLocal, cloudWrite]);

  const upsertLifeEventContribution = useCallback(async (
    contribution: Omit<LifeEventContribution, 'user_id'>,
    event: LifeEvent,
    depositToAccountId?: string | null
  ) => {
    const nowTs = Date.now();
    const prevContrib = lifeEventContributions.find(c => c.id === contribution.id && !c.deleted_at);
    let txnId = contribution.txn_id;

    if (prevContrib && prevContrib.txn_id && prevContrib.received_minor !== contribution.received_minor) {
      await deleteTransaction(prevContrib.txn_id);
      txnId = null;
    }

    const targetAccountId = depositToAccountId ?? contribution.account_id;
    if (targetAccountId && contribution.received_minor > 0 && !txnId) {
      const acct = accounts.find(a => a.id === targetAccountId);
      if (acct) {
        if (acct.currency && event.currency && acct.currency.toUpperCase() !== event.currency.toUpperCase()) {
          throw new Error(`Currency mismatch: account '${acct.name}' is ${acct.currency}, event '${event.name}' is ${event.currency}`);
        }
        const newTxnId = `txn_lec_${Math.random().toString(36).slice(2, 10)}${nowTs}`;
        await addTransaction(
          {
            id: newTxnId,
            type: 'INCOME',
            amount_minor: contribution.received_minor,
            currency: acct.currency || event.currency,
            local_date: contribution.contribution_date || localDateIso(),
            local_time: '12:00',
            account_id: acct.id,
            to_account_id: null,
            category_id: 'cat_income_other',
            merchant: contribution.contributor_name,
            description: `${event.name} Contribution: ${contribution.contributor_name}`,
            notes: contribution.notes || null,
            payment_method: contribution.method || 'BANK_TRANSFER',
            need_want: null,
            tags: ['life-event', 'contribution'],
            imported: false,
            source: 'LIFE_EVENT',
            created_at: nowTs,
            updated_at: nowTs,
            deleted_at: null,
          },
          [
            { txn_id: newTxnId, account_id: acct.id, category_id: null, amount_minor: contribution.received_minor },
            { txn_id: newTxnId, account_id: null, category_id: 'cat_income_other', amount_minor: -contribution.received_minor },
          ]
        );
        txnId = newTxnId;
      }
    }

    const row: LifeEventContribution = {
      ...contribution,
      user_id: userId,
      account_id: targetAccountId ?? null,
      txn_id: txnId ?? null,
      updated_at: nowTs,
    };
    setLifeEventContributions(prev => {
      const updated = [row, ...prev.filter(c => c.id !== row.id)];
      setLocal('lifeEventContributions', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_contributions').upsert(row), 'Save contribution');
  }, [accounts, addTransaction, deleteTransaction, lifeEventContributions, userId, setLocal, cloudWrite]);

  const deleteLifeEventContribution = useCallback(async (id: string) => {
    const nowTs = Date.now();
    const existing = lifeEventContributions.find(c => c.id === id);
    if (existing?.txn_id) {
      await deleteTransaction(existing.txn_id);
    }
    setLifeEventContributions(prev => {
      const updated = prev.filter(c => c.id !== id);
      setLocal('lifeEventContributions', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_contributions').update({ deleted_at: nowTs, updated_at: nowTs }).eq('id', id).eq('user_id', userId), 'Delete contribution');
  }, [lifeEventContributions, deleteTransaction, userId, setLocal, cloudWrite]);

  const recordLifeEventSavingsAllocation = useCallback(async (
    allocation: Omit<LifeEventSavingsAllocation, 'user_id'>,
    event: LifeEvent
  ) => {
    const nowTs = Date.now();
    let txnId = allocation.txn_id;

    if (
      allocation.actual_saved_minor > 0 &&
      allocation.from_account_id &&
      allocation.to_account_id &&
      allocation.from_account_id !== allocation.to_account_id &&
      !txnId
    ) {
      const src = accounts.find(a => a.id === allocation.from_account_id);
      const dst = accounts.find(a => a.id === allocation.to_account_id);
      if (src && dst) {
        if (src.currency !== dst.currency || src.currency !== event.currency) {
          throw new Error(`Currency mismatch: transfer accounts (${src.currency}/${dst.currency}) must match event (${event.currency})`);
        }
        const newTxnId = `txn_les_${Math.random().toString(36).slice(2, 10)}${nowTs}`;
        await addTransaction(
          {
            id: newTxnId,
            type: 'TRANSFER',
            amount_minor: allocation.actual_saved_minor,
            currency: src.currency,
            local_date: allocation.allocation_date || localDateIso(),
            local_time: '12:00',
            account_id: src.id,
            to_account_id: dst.id,
            category_id: null,
            merchant: event.name,
            description: `${event.name} Savings Transfer (${allocation.month})`,
            notes: allocation.notes || null,
            payment_method: 'TRANSFER',
            need_want: 'SAVING',
            tags: ['life-event', 'savings-transfer'],
            imported: false,
            source: 'LIFE_EVENT',
            created_at: nowTs,
            updated_at: nowTs,
            deleted_at: null,
          },
          [
            { txn_id: newTxnId, account_id: dst.id, category_id: null, amount_minor: allocation.actual_saved_minor },
            { txn_id: newTxnId, account_id: src.id, category_id: null, amount_minor: -allocation.actual_saved_minor },
          ]
        );
        txnId = newTxnId;
      }
    }

    if (allocation.goal_id && allocation.actual_saved_minor > 0 && !allocation.txn_id) {
      const targetGoal = goals.find(g => g.id === allocation.goal_id);
      if (targetGoal) {
        await updateGoal(targetGoal.id, {
          current_amount_minor: targetGoal.current_amount_minor + allocation.actual_saved_minor,
        });
      }
    }

    const row: LifeEventSavingsAllocation = {
      ...allocation,
      user_id: userId,
      txn_id: txnId ?? null,
      updated_at: nowTs,
    };
    setLifeEventSavingsAllocations(prev => {
      const updated = [...prev.filter(s => s.id !== row.id), row].sort((a, b) => a.month.localeCompare(b.month));
      setLocal('lifeEventSavingsAllocations', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_savings_allocations').upsert(row), 'Save savings allocation');
  }, [accounts, addTransaction, goals, updateGoal, userId, setLocal, cloudWrite]);

  const deleteLifeEventSavingsAllocation = useCallback(async (id: string) => {
    const nowTs = Date.now();
    const existing = lifeEventSavingsAllocations.find(s => s.id === id);
    if (existing?.txn_id) {
      await deleteTransaction(existing.txn_id);
    }
    if (existing?.goal_id && existing.actual_saved_minor > 0) {
      const targetGoal = goals.find(g => g.id === existing.goal_id);
      if (targetGoal) {
        await updateGoal(targetGoal.id, {
          current_amount_minor: Math.max(0, targetGoal.current_amount_minor - existing.actual_saved_minor),
        });
      }
    }
    setLifeEventSavingsAllocations(prev => {
      const updated = prev.filter(s => s.id !== id);
      setLocal('lifeEventSavingsAllocations', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_savings_allocations').update({ deleted_at: nowTs, updated_at: nowTs }).eq('id', id).eq('user_id', userId), 'Delete savings allocation');
  }, [lifeEventSavingsAllocations, goals, updateGoal, deleteTransaction, userId, setLocal, cloudWrite]);

  const upsertLifeEventFundingScenario = useCallback(async (scenario: Omit<LifeEventFundingScenario, 'user_id'>) => {
    const row: LifeEventFundingScenario = { ...scenario, user_id: userId, updated_at: Date.now() };
    setLifeEventFundingScenarios(prev => {
      const updated = [row, ...prev.filter(s => s.id !== row.id)];
      setLocal('lifeEventFundingScenarios', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_funding_scenarios').upsert(row), 'Save funding scenario');
  }, [userId, setLocal, cloudWrite]);

  const deleteLifeEventFundingScenario = useCallback(async (id: string) => {
    const nowTs = Date.now();
    setLifeEventFundingScenarios(prev => {
      const updated = prev.filter(s => s.id !== id);
      setLocal('lifeEventFundingScenarios', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_funding_scenarios').update({ deleted_at: nowTs, updated_at: nowTs }).eq('id', id).eq('user_id', userId), 'Delete funding scenario');
  }, [userId, setLocal, cloudWrite]);

  const upsertLifeEventLoanOffer = useCallback(async (offer: Omit<LifeEventLoanOffer, 'user_id'>) => {
    const row: LifeEventLoanOffer = { ...offer, user_id: userId, updated_at: Date.now() };
    setLifeEventLoanOffers(prev => {
      const updated = [row, ...prev.filter(o => o.id !== row.id)];
      setLocal('lifeEventLoanOffers', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_loan_offers').upsert(row), 'Save loan offer');
  }, [userId, setLocal, cloudWrite]);

  const deleteLifeEventLoanOffer = useCallback(async (id: string) => {
    const nowTs = Date.now();
    setLifeEventLoanOffers(prev => {
      const updated = prev.filter(o => o.id !== id);
      setLocal('lifeEventLoanOffers', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_loan_offers').update({ deleted_at: nowTs, updated_at: nowTs }).eq('id', id).eq('user_id', userId), 'Delete loan offer');
  }, [userId, setLocal, cloudWrite]);

  const uploadLifeEventAttachment = useCallback(async (params: {
    eventId: string;
    expenseId?: string | null;
    vendorId?: string | null;
    file: File;
  }): Promise<LifeEventAttachment> => {
    const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
    const MAX_BYTES = 10 * 1024 * 1024;
    if (!ALLOWED_MIME.has(params.file.type)) {
      throw new Error('Unsupported file type. Only JPEG, PNG, WebP, and PDF files are allowed.');
    }
    if (params.file.size <= 0 || params.file.size > MAX_BYTES) {
      throw new Error('Attachment must be between 1 byte and 10 MB.');
    }

    // Validate actual binary magic bytes to prevent spoofed MIME headers
    const head = new Uint8Array(await params.file.slice(0, 12).arrayBuffer());
    const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    const isPng = head.length >= 4 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    const isWebp = head.length >= 12 &&
      head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
    const isPdf = head.length >= 4 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46;
    const magicMatches =
      (params.file.type === 'image/jpeg' && isJpeg) ||
      (params.file.type === 'image/png' && isPng) ||
      (params.file.type === 'image/webp' && isWebp) ||
      (params.file.type === 'application/pdf' && isPdf);
    if (!magicMatches) {
      throw new Error('File content does not match its declared JPEG, PNG, WebP, or PDF signature.');
    }

    const nowTs = Date.now();
    const id = `leatt_${Math.random().toString(36).slice(2, 10)}${nowTs}`;
    const safeName = params.file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'receipt';
    let storagePath: string | null = null;

    if (!isDemo && isSupabaseConfigured) {
      const path = `${userId}/${params.eventId}/${id}_${safeName}`;
      const { error } = await supabase.storage.from('event-attachments').upload(path, params.file, {
        contentType: params.file.type,
        upsert: false,
      });
      if (error) {
        throw new Error(`Attachment upload failed: ${error.message}`);
      }
      storagePath = path;
    }

    const row: LifeEventAttachment = {
      id,
      user_id: userId,
      event_id: params.eventId,
      expense_id: params.expenseId ?? null,
      vendor_id: params.vendorId ?? null,
      file_name: safeName,
      mime_type: params.file.type,
      byte_size: params.file.size,
      storage_path: storagePath,
      local_uri: null,
      created_at: nowTs,
      deleted_at: null,
    };

    setLifeEventAttachments(prev => {
      const updated = [row, ...prev];
      setLocal('lifeEventAttachments', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_attachments').upsert(row), 'Save attachment metadata');
    return row;
  }, [isDemo, userId, setLocal, cloudWrite]);

  const deleteLifeEventAttachment = useCallback(async (attachment: LifeEventAttachment) => {
    const nowTs = Date.now();
    if (!isDemo && isSupabaseConfigured && attachment.storage_path) {
      await supabase.storage.from('event-attachments').remove([attachment.storage_path]).catch(() => {});
    }
    setLifeEventAttachments(prev => {
      const updated = prev.filter(a => a.id !== attachment.id);
      setLocal('lifeEventAttachments', updated);
      return updated;
    });
    await cloudWrite(() => supabase.from('life_event_attachments').update({ deleted_at: nowTs }).eq('id', attachment.id).eq('user_id', userId), 'Delete attachment');
  }, [isDemo, userId, setLocal, cloudWrite]);

  const getAttachmentSignedUrl = useCallback(async (attachment: LifeEventAttachment): Promise<string | null> => {
    if (isDemo || !isSupabaseConfigured || !attachment.storage_path) return null;
    const { data, error } = await supabase.storage.from('event-attachments').createSignedUrl(attachment.storage_path, 120);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }, [isDemo]);

  // Reactive state computations (§5.3 - §5.5)
  const activeCycle = useMemo(() => {
    if (salaryCycles.length === 0) return null;
    return [...salaryCycles].sort((a, b) => b.cycle_start_date.localeCompare(a.cycle_start_date))[0] || null;
  }, [salaryCycles]);

  const dailyUpiMeter = useMemo((): DailyUpiMeter => {
    const guiltFreePaise = activeCycle ? (activeCycle.daily_safe_upi_paise || 0) : 0;
    const upiNeeds = financialProfile?.upi_needs_allowance_paise || 0;
    const daysInCycle = activeCycle?.days_in_cycle || 30;
    const needsAllowancePaise = (activeCycle && daysInCycle > 0)
      ? Math.floor(upiNeeds / daysInCycle)
      : 0;
    return {
      guiltFreePaise,
      needsAllowancePaise,
      totalPaise: guiltFreePaise + needsAllowancePaise,
    };
  }, [activeCycle, financialProfile]);

  // Compute live account balances for liquid and survival spendable calculation
  const computedAccounts = useMemo(() => {
    const deletedTxnIds = new Set(transactions.filter(t => t.deleted_at).map(t => t.id));
    return accounts.map(acc => {
      const journalSum = journalEntries
        .filter(je => je.account_id === acc.id && !deletedTxnIds.has(je.txn_id))
        .reduce((sum, je) => sum + je.amount_minor, 0);
      return { ...acc, current_balance_minor: acc.opening_balance_minor + journalSum };
    });
  }, [accounts, journalEntries, transactions]);

  const liquidBalance = useMemo(() => {
    const liquidTypes = ['BANK', 'CASH', 'UPI_WALLET', 'SAVINGS'];
    return computedAccounts
      .filter(a => liquidTypes.includes(a.type))
      .reduce((sum, a) => sum + (a.current_balance_minor || 0), 0);
  }, [computedAccounts]);

  const effectiveSpendable = useMemo(() => {
    const vaultAndUpiBalance = computedAccounts
      .filter(a => a.account_role === 'DAILY_UPI_SPEND' || a.account_role === 'INCOME_VAULT')
      .reduce((sum, a) => sum + Math.max(0, a.current_balance_minor || 0), 0);
    return vaultAndUpiBalance > 0 ? vaultAndUpiBalance : liquidBalance;
  }, [computedAccounts, liquidBalance]);

  const survivalThreshold = useMemo(() => {
    if (financialProfile?.survival_threshold_paise != null) {
      return financialProfile.survival_threshold_paise;
    }
    const baseline = financialProfile?.fixed_baseline_paise;
    return Math.min(200000, baseline ? Math.floor(baseline / 10) : 200000);
  }, [financialProfile]);

  const isSurvivalMode = useMemo(() => {
    return effectiveSpendable > 0 && effectiveSpendable <= survivalThreshold;
  }, [effectiveSpendable, survivalThreshold]);

  const survivalDailyCapPaise = useMemo(() => {
    if (!isSurvivalMode) return null;
    let daysUntilNextPayday = 30;
    if (activeCycle && activeCycle.days_in_cycle > 0) {
      try {
        const diffDays = daysBetweenLocalYmd(activeCycle.cycle_start_date);
        daysUntilNextPayday = Math.max(1, activeCycle.days_in_cycle - diffDays);
      } catch {
        daysUntilNextPayday = 30;
      }
    }
    return Math.floor(effectiveSpendable / daysUntilNextPayday);
  }, [isSurvivalMode, effectiveSpendable, activeCycle]);

  const isSalaryWindowActive = useMemo(() => {
    const cycleDef: CycleDefinition = {
      scheduleType: financialProfile?.income_schedule_type || 'VARIABLE_WINDOW',
      paydayWindowStartDay: financialProfile?.payday_window_start_day ?? 2,
      paydayWindowEndDay: financialProfile?.payday_window_end_day ?? 5,
    };
    return isWithinPaydayWindow(new Date(), cycleDef);
  }, [financialProfile]);

  const netWorthByCurrency = useMemo(() => {
    return computeNetWorthByCurrency(
      computedAccounts.map(a => ({
        id: a.id,
        name: a.name,
        type: a.type,
        currency: a.currency,
        balanceMinor: a.current_balance_minor || 0,
        includeInNetWorth: a.include_in_net_worth,
        archived: a.archived,
      })),
      debts.map(d => ({
        id: d.id,
        name: d.name,
        currency: d.currency,
        currentBalanceMinor: d.current_balance_minor,
        archived: d.archived,
      })),
      netWorthValuations.map(v => ({
        id: v.id,
        accountId: v.account_id,
        assetLabel: v.asset_label,
        assetKind: v.asset_kind,
        valuationMinor: v.valuation_minor,
        currency: v.currency,
        valuationDate: v.valuation_date,
        deletedAt: v.deleted_at,
      }))
    );
  }, [computedAccounts, debts, netWorthValuations]);

  const runDeterministicNotifications = useCallback(async () => {
    const todayStr = localDateIso();
    const todayDate = new Date(`${todayStr}T00:00:00`);
    const existingIds = new Set(notifications.map(n => n.id));
    const additions: AppNotification[] = [];

    const addIfAbsent = (id: string, title: string, message: string, category: string, actionType: string | null = null) => {
      if (existingIds.has(id)) return;
      existingIds.add(id);
      additions.push({
        id,
        user_id: userId,
        title,
        message,
        category,
        action_type: actionType,
        payload: null,
        read: false,
        created_at: Date.now(),
      });
    };

    // 1. Recurring bills & subscription renewals approaching
    for (const r of recurringTxns.filter(x => x.active && !x.archived && !x.deleted_at)) {
      const dueDate = new Date(`${r.next_run_date}T00:00:00`);
      const daysUntilDue = Math.round((dueDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));
      if (daysUntilDue >= 0 && daysUntilDue <= 3) {
        addIfAbsent(
          `notif_det_bill_${r.id}_${r.next_run_date}`,
          'Upcoming Bill Due',
          `${r.description || 'Recurring Bill'} is due on ${r.next_run_date}.`,
          'BILL',
          '/subscriptions'
        );
      }
      if (r.renewal_date) {
        const rDate = new Date(`${r.renewal_date}T00:00:00`);
        const remDays = r.reminder_days_before ?? 3;
        const daysUntilRenew = Math.round((rDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysUntilRenew >= 0 && daysUntilRenew <= remDays) {
          addIfAbsent(
            `notif_det_renew_${r.id}_${r.renewal_date}`,
            'Subscription Renewal Notice',
            `${r.description || 'Subscription'} renews on ${r.renewal_date}.`,
            'BILL',
            '/subscriptions'
          );
        }
      }
    }

    // 2. Life Events payment deadlines within 3 days
    for (const exp of lifeEventExpenses.filter(e => !e.deleted_at && !['CANCELLED', 'FULLY_PAID', 'REFUNDED'].includes(e.status) && e.due_date)) {
      const d = new Date(`${exp.due_date}T00:00:00`);
      const diff = Math.round((d.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24));
      if (diff >= 0 && diff <= 3) {
        addIfAbsent(
          `notif_det_le_${exp.id}_${exp.due_date}`,
          'Life Event Payment Due',
          `${exp.title} is scheduled due on ${exp.due_date}.`,
          'BILL',
          '/life-events'
        );
      }
    }

    // 3. Negative liquid balance alert
    const activeCur = settings?.currency || 'INR';
    const liquidInCur = computedAccounts
      .filter(a => !a.archived && a.currency === activeCur && ['BANK', 'CASH', 'UPI_WALLET', 'SAVINGS'].includes(a.type))
      .reduce((s, a) => s + (a.current_balance_minor || 0), 0);
    if (liquidInCur < 0) {
      addIfAbsent(
        `notif_det_neg_${activeCur}_${todayStr}`,
        'Negative Liquid Balance Alert',
        `Combined liquid ${activeCur} accounts are below zero.`,
        'BUDGET',
        '/accounts'
      );
    }

    if (additions.length === 0) return;
    setNotifications(prev => {
      const updated = [...additions, ...prev].slice(0, 60);
      setLocal('notifications', updated);
      return updated;
    });
    if (!isDemo && isSupabaseConfigured && userId !== 'guest_user') {
      await cloudWrite(() => supabase.from('user_notifications').upsert(additions), 'Save notifications');
    }
  }, [notifications, recurringTxns, lifeEventExpenses, settings?.currency, computedAccounts, userId, isDemo, setLocal, cloudWrite]);

  const importAllData = useCallback(async (data: any): Promise<ImportResult> => {
    const errors: string[] = [];
    let cloudSyncedCount = 0;
    let cloudFailedCount = 0;

    // Take complete snapshot before mutating state so any failure rolls back atomically
    const snapshot = {
      accounts,
      transactions,
      journalEntries,
      categories,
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

    const rollbackAll = () => {
      setAccounts(snapshot.accounts); setLocal('accounts', snapshot.accounts);
      setTransactions(snapshot.transactions); setLocal('transactions', snapshot.transactions);
      setJournalEntries(snapshot.journalEntries); setLocal('journalEntries', snapshot.journalEntries);
      setCategories(snapshot.categories); setLocal('categories', snapshot.categories);
      setGoals(snapshot.goals); setLocal('goals', snapshot.goals);
      setDebts(snapshot.debts); setLocal('debts', snapshot.debts);
      setChitFunds(snapshot.chitFunds); setLocal('chitFunds', snapshot.chitFunds);
      setRecurringTxns(snapshot.recurringTxns); setLocal('recurringTxns', snapshot.recurringTxns);
      setBudgets(snapshot.budgets); setLocal('budgets', snapshot.budgets);
      setMonthlyPlans(snapshot.monthlyPlans); setLocal('monthlyPlans', snapshot.monthlyPlans);
      if (snapshot.settings) { setSettings(snapshot.settings); setLocal('settings', snapshot.settings); }
      setSalaryCycles(snapshot.salaryCycles); setLocal('salaryCycles', snapshot.salaryCycles);
      if (snapshot.financialProfile) { setFinancialProfile(snapshot.financialProfile); setLocal('financialProfile', snapshot.financialProfile); }
      setSinkingFunds(snapshot.sinkingFunds); setLocal('sinkingFunds', snapshot.sinkingFunds);
      setMandates(snapshot.mandates); setLocal('mandates', snapshot.mandates);
      setMerchantRules(snapshot.merchantRules); setLocal('merchantRules', snapshot.merchantRules);
      setLifeEvents(snapshot.lifeEvents); setLocal('lifeEvents', snapshot.lifeEvents);
      setLifeEventDates(snapshot.lifeEventDates); setLocal('lifeEventDates', snapshot.lifeEventDates);
      setLifeEventCategories(snapshot.lifeEventCategories); setLocal('lifeEventCategories', snapshot.lifeEventCategories);
      setLifeEventCategoryBudgets(snapshot.lifeEventCategoryBudgets); setLocal('lifeEventCategoryBudgets', snapshot.lifeEventCategoryBudgets);
      setLifeEventVendors(snapshot.lifeEventVendors); setLocal('lifeEventVendors', snapshot.lifeEventVendors);
      setLifeEventExpenses(snapshot.lifeEventExpenses); setLocal('lifeEventExpenses', snapshot.lifeEventExpenses);
      setLifeEventPayments(snapshot.lifeEventPayments); setLocal('lifeEventPayments', snapshot.lifeEventPayments);
      setLifeEventContributions(snapshot.lifeEventContributions); setLocal('lifeEventContributions', snapshot.lifeEventContributions);
      setLifeEventSavingsAllocations(snapshot.lifeEventSavingsAllocations); setLocal('lifeEventSavingsAllocations', snapshot.lifeEventSavingsAllocations);
      setLifeEventFundingScenarios(snapshot.lifeEventFundingScenarios); setLocal('lifeEventFundingScenarios', snapshot.lifeEventFundingScenarios);
      setLifeEventLoanOffers(snapshot.lifeEventLoanOffers); setLocal('lifeEventLoanOffers', snapshot.lifeEventLoanOffers);
      setLifeEventAttachments(snapshot.lifeEventAttachments); setLocal('lifeEventAttachments', snapshot.lifeEventAttachments);
      setNetWorthValuations(snapshot.netWorthValuations); setLocal('netWorthValuations', snapshot.netWorthValuations);
      setReconciliationSessions(snapshot.reconciliationSessions); setLocal('reconciliationSessions', snapshot.reconciliationSessions);
    };

    try {
      // ---- Normalize camelCase / snake_case cross-platform backup fields ----
      const normalized = normalizeBackupPayloadToDb(data, userId);
      const {
        accounts: incomingAccounts,
        transactions: incomingTxns,
        rawEntries,
        categories: incomingCategories,
        goals: incomingGoals,
        debts: incomingDebts,
        chitFunds: incomingChits,
        recurringTxns: incomingRecs,
        budgets: incomingBudgets,
        monthlyPlans: incomingMonthlyPlans,
        settings: incomingSettings,
        salaryCycles: incomingCycles,
        financialProfile: incomingProfile,
        sinkingFunds: incomingFunds,
        mandates: incomingMandates,
        merchantRules: incomingRules,
        lifeEvents: incomingLifeEvents,
        lifeEventDates: incomingLifeEventDates,
        lifeEventCategories: incomingLifeEventCategories,
        lifeEventCategoryBudgets: incomingLifeEventCategoryBudgets,
        lifeEventVendors: incomingLifeEventVendors,
        lifeEventExpenses: incomingLifeEventExpenses,
        lifeEventPayments: incomingLifeEventPayments,
        lifeEventContributions: incomingLifeEventContributions,
        lifeEventSavingsAllocations: incomingLifeEventSavingsAllocations,
        lifeEventFundingScenarios: incomingLifeEventFundingScenarios,
        lifeEventLoanOffers: incomingLifeEventLoanOffers,
        lifeEventAttachments: incomingLifeEventAttachments,
        netWorthValuations: incomingNwValuations,
        reconciliationSessions: incomingReconSessions,
      } = normalized;

      // Validate per-transaction journal entry balance before mutating state
      const { added: candidateEntries, skippedCount } = deduplicateJournalEntries(
        journalEntries,
        rawEntries,
        userId
      );
      const entriesByTxn = new Map<string, JournalEntry[]>();
      for (const je of candidateEntries) {
        const list = entriesByTxn.get(je.txn_id) || [];
        list.push(je);
        entriesByTxn.set(je.txn_id, list);
      }
      const validBalancedEntries: JournalEntry[] = [];
      for (const [tId, legs] of entriesByTxn.entries()) {
        if (validateBalancedJournal(legs)) {
          validBalancedEntries.push(...legs);
        } else {
          errors.push(`Skipped unbalanced journal legs for transaction ${tId}`);
        }
      }
      const dedupedEntries = validBalancedEntries;
      if (dedupedEntries.length > 0) {
        const nextCombined = [...journalEntries, ...dedupedEntries];
        setJournalEntries(nextCombined);
        setLocal('journalEntries', nextCombined);
      }

      if (skippedCount > 0) {
        console.info(`[Import] Skipped ${skippedCount} duplicate journal entries.`);
      }

      // ---- Local state merges (deduplicate by id for all entities with stable IDs) ----
      if (incomingAccounts.length > 0) {
        setAccounts(prev => {
          const map = new Map(prev.map(a => [a.id, a]));
          incomingAccounts.forEach(a => map.set(a.id, { ...a, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('accounts', combined);
          return combined;
        });
      }

      if (incomingTxns.length > 0) {
        setTransactions(prev => {
          const map = new Map(prev.map(t => [t.id, t]));
          incomingTxns.forEach(t => map.set(t.id, { ...t, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('transactions', combined);
          return combined;
        });
      }

      if (incomingCategories.length > 0) {
        setCategories(prev => {
          const map = new Map(prev.map(c => [c.id, c]));
          incomingCategories.forEach(c => map.set(c.id, { ...c, user_id: userId }));
          const combined = sanitizeCategories(Array.from(map.values()));
          setLocal('categories', combined);
          return combined;
        });
      }

      if (incomingGoals.length > 0) {
        setGoals(prev => {
          const map = new Map(prev.map(g => [g.id, g]));
          incomingGoals.forEach(g => map.set(g.id, { ...g, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('goals', combined);
          return combined;
        });
      }

      if (incomingDebts.length > 0) {
        setDebts(prev => {
          const map = new Map(prev.map(d => [d.id, d]));
          incomingDebts.forEach(d => map.set(d.id, { ...d, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('debts', combined);
          return combined;
        });
      }

      if (incomingChits.length > 0) {
        setChitFunds(prev => {
          const map = new Map(prev.map(c => [c.id, c]));
          incomingChits.forEach(c => map.set(c.id, { ...c, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('chitFunds', combined);
          return combined;
        });
      }

      if (incomingRecs.length > 0) {
        setRecurringTxns(prev => {
          const map = new Map(prev.map(r => [r.id, r]));
          incomingRecs.forEach(r => map.set(r.id, { ...r, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('recurringTxns', combined);
          return combined;
        });
      }

      if (incomingBudgets.length > 0) {
        setBudgets(prev => {
          const map = new Map(prev.map(b => [b.id, b]));
          incomingBudgets.forEach(b => map.set(b.id, { ...b, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('budgets', combined);
          return combined;
        });
      }

      if (incomingMonthlyPlans.length > 0) {
        setMonthlyPlans(prev => {
          const map = new Map(prev.map(p => [p.month, p]));
          incomingMonthlyPlans.forEach(p => map.set(p.month, { ...p, user_id: userId }));
          const combined = Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
          setLocal('monthlyPlans', combined);
          return combined;
        });
      }

      if (incomingCycles.length > 0) {
        setSalaryCycles(prev => {
          const map = new Map(prev.map(c => [c.id, c]));
          incomingCycles.forEach(c => map.set(c.id, { ...c, user_id: userId }));
          const combined = Array.from(map.values()).sort((a, b) => b.cycle_start_date.localeCompare(a.cycle_start_date));
          setLocal('salaryCycles', combined);
          return combined;
        });
      }

      if (incomingProfile) {
        const mergedProfile: UserFinancialProfile = {
          ...defaultFinancialProfile,
          ...incomingProfile,
          user_id: userId,
          updated_at: Date.now(),
        };
        setFinancialProfile(mergedProfile);
        setLocal('financialProfile', mergedProfile);
      }

      if (incomingFunds.length > 0) {
        setSinkingFunds(prev => {
          const map = new Map(prev.map(f => [f.id, f]));
          incomingFunds.forEach(f => map.set(f.id, { ...f, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('sinkingFunds', combined);
          return combined;
        });
      }

      if (incomingMandates.length > 0) {
        setMandates(prev => {
          const map = new Map(prev.map(m => [m.id, m]));
          incomingMandates.forEach(m => map.set(m.id, { ...m, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('mandates', combined);
          return combined;
        });
      }

      if (incomingRules.length > 0) {
        setMerchantRules(prev => {
          const map = new Map(prev.map(r => [r.id, r]));
          incomingRules.forEach(r => map.set(r.id, { ...r, user_id: userId }));
          const combined = Array.from(map.values());
          setLocal('merchantRules', combined);
          return combined;
        });
      }

      const mergeById = <T extends { id: string }>(
        setter: React.Dispatch<React.SetStateAction<T[]>>,
        key: string,
        incoming: T[]
      ) => {
        if (incoming.length === 0) return;
        setter(prev => {
          const map = new Map(prev.map(item => [item.id, item]));
          incoming.forEach(item => map.set(item.id, item));
          const combined = Array.from(map.values());
          setLocal(key, combined);
          return combined;
        });
      };

      mergeById(setLifeEvents, 'lifeEvents', incomingLifeEvents);
      mergeById(setLifeEventDates, 'lifeEventDates', incomingLifeEventDates);
      mergeById(setLifeEventCategories, 'lifeEventCategories', incomingLifeEventCategories);
      mergeById(setLifeEventCategoryBudgets, 'lifeEventCategoryBudgets', incomingLifeEventCategoryBudgets);
      mergeById(setLifeEventVendors, 'lifeEventVendors', incomingLifeEventVendors);
      mergeById(setLifeEventExpenses, 'lifeEventExpenses', incomingLifeEventExpenses);
      mergeById(setLifeEventPayments, 'lifeEventPayments', incomingLifeEventPayments);
      mergeById(setLifeEventContributions, 'lifeEventContributions', incomingLifeEventContributions);
      mergeById(setLifeEventSavingsAllocations, 'lifeEventSavingsAllocations', incomingLifeEventSavingsAllocations);
      mergeById(setLifeEventFundingScenarios, 'lifeEventFundingScenarios', incomingLifeEventFundingScenarios);
      mergeById(setLifeEventLoanOffers, 'lifeEventLoanOffers', incomingLifeEventLoanOffers);
      mergeById(setLifeEventAttachments, 'lifeEventAttachments', incomingLifeEventAttachments);
      mergeById(setNetWorthValuations, 'netWorthValuations', incomingNwValuations);
      mergeById(setReconciliationSessions, 'reconciliationSessions', incomingReconSessions);

      if (incomingSettings) {
        setSettings(prev => {
          const baseSettings: UserSettings = prev || {
            user_id: userId,
            currency: 'INR',
            theme_mode: 'DARK',
            mask_amounts: false,
            user_name: '',
            phone_number: '',
            basis_income_minor: 0,
            needs_pct: 50,
            wants_pct: 30,
            savings_pct: 20,
            daily_reminder_enabled: true,
            daily_reminder_hour: 21,
            updated_at: Date.now(),
          };
          const combined: UserSettings = {
            ...baseSettings,
            ...incomingSettings,
            user_id: userId,
            updated_at: Date.now(),
          };
          setLocal('settings', combined);
          return combined;
        });
      }

      const localCount = incomingAccounts.length + incomingTxns.length + dedupedEntries.length +
        incomingGoals.length + incomingDebts.length + incomingChits.length +
        incomingRecs.length + incomingBudgets.length + incomingMonthlyPlans.length + incomingCategories.length +
        incomingCycles.length + incomingFunds.length + incomingMandates.length + incomingRules.length +
        incomingLifeEvents.length + incomingLifeEventDates.length + incomingLifeEventCategories.length +
        incomingLifeEventCategoryBudgets.length + incomingLifeEventVendors.length + incomingLifeEventExpenses.length +
        incomingLifeEventPayments.length + incomingLifeEventContributions.length + incomingLifeEventSavingsAllocations.length +
        incomingLifeEventFundingScenarios.length + incomingLifeEventLoanOffers.length + incomingLifeEventAttachments.length +
        incomingNwValuations.length + incomingReconSessions.length +
        (incomingProfile ? 1 : 0) + (incomingSettings ? 1 : 0);

      if (isDemo || !isSupabaseConfigured) {
        return {
          success: localCount > 0,
          partialSuccess: false,
          localCount,
          cloudSyncedCount: 0,
          cloudFailedCount: 0,
          errors: [],
          entityCounts: {
            accounts: incomingAccounts.length,
            transactions: incomingTxns.length,
            journalEntries: dedupedEntries.length,
            categories: incomingCategories.length,
            goals: incomingGoals.length,
            debts: incomingDebts.length,
            chits: incomingChits.length,
            recurring: incomingRecs.length,
            budgets: incomingBudgets.length,
            settings: Boolean(incomingSettings),
            salaryCycles: incomingCycles.length,
            financialProfile: incomingProfile ? true : undefined,
            sinkingFunds: incomingFunds.length,
            mandates: incomingMandates.length,
            merchantRules: incomingRules.length,
            lifeEvents: incomingLifeEvents.length,
          },
        };
      }

      // ---- Cloud upsert: track failures per entity ----
      const tryUpsert = async (table: string, rows: any[], label: string) => {
        if (rows.length === 0) return;
        try {
          const { error } = await supabase.from(table).upsert(rows);
          if (error) {
            errors.push(`${label}: ${error.message}`);
            cloudFailedCount += rows.length;
          } else {
            cloudSyncedCount += rows.length;
          }
        } catch (e: any) {
          errors.push(`${label} (network): ${e?.message || 'unknown'}`);
          cloudFailedCount += rows.length;
        }
      };

      await tryUpsert('user_accounts', incomingAccounts.map(a => ({ ...a, user_id: userId })), 'accounts');
      await tryUpsert('user_transactions', incomingTxns.map(t => ({ ...t, user_id: userId })), 'transactions');
      await tryUpsert('user_categories', incomingCategories.map(c => ({ ...c, user_id: userId })), 'categories');
      await tryUpsert('user_goals', incomingGoals.map(g => ({ ...g, user_id: userId })), 'goals');
      await tryUpsert('user_debts', incomingDebts.map(d => ({ ...d, user_id: userId })), 'debts');
      await tryUpsert('user_chit_funds', incomingChits.map(c => ({ ...c, user_id: userId })), 'chitFunds');
      await tryUpsert('user_recurring_transactions', incomingRecs.map(r => ({ ...r, user_id: userId })), 'recurring');
      await tryUpsert('user_budgets', incomingBudgets.map(b => ({ ...b, user_id: userId })), 'budgets');
      await tryUpsert('user_monthly_plans', incomingMonthlyPlans.map(p => ({ ...p, user_id: userId })), 'monthlyPlans');
      await tryUpsert('salary_cycles', incomingCycles.map(c => ({ ...c, user_id: userId })), 'salaryCycles');
      await tryUpsert('sinking_funds', incomingFunds.map(f => ({ ...f, user_id: userId })), 'sinkingFunds');
      await tryUpsert('mandates', incomingMandates.map(m => ({ ...m, user_id: userId })), 'mandates');
      await tryUpsert('merchant_rules', incomingRules.map(r => ({ ...r, user_id: userId })), 'merchantRules');
      await tryUpsert('life_events', incomingLifeEvents, 'lifeEvents');
      await tryUpsert('life_event_dates', incomingLifeEventDates, 'lifeEventDates');
      await tryUpsert('life_event_categories', incomingLifeEventCategories, 'lifeEventCategories');
      await tryUpsert('life_event_category_budgets', incomingLifeEventCategoryBudgets, 'lifeEventCategoryBudgets');
      await tryUpsert('life_event_vendors', incomingLifeEventVendors, 'lifeEventVendors');
      await tryUpsert('life_event_expenses', incomingLifeEventExpenses, 'lifeEventExpenses');
      await tryUpsert('life_event_payments', incomingLifeEventPayments, 'lifeEventPayments');
      await tryUpsert('life_event_contributions', incomingLifeEventContributions, 'lifeEventContributions');
      await tryUpsert('life_event_savings_allocations', incomingLifeEventSavingsAllocations, 'lifeEventSavingsAllocations');
      await tryUpsert('life_event_funding_scenarios', incomingLifeEventFundingScenarios, 'lifeEventFundingScenarios');
      await tryUpsert('life_event_loan_offers', incomingLifeEventLoanOffers, 'lifeEventLoanOffers');
      await tryUpsert('life_event_attachments', incomingLifeEventAttachments, 'lifeEventAttachments');
      await tryUpsert('user_net_worth_valuations', incomingNwValuations, 'netWorthValuations');
      await tryUpsert('user_reconciliation_sessions', incomingReconSessions, 'reconciliationSessions');

      if (incomingProfile) {
        await tryUpsert('user_financial_profiles', [{ ...incomingProfile, user_id: userId, updated_at: Date.now() }], 'financialProfile');
      }

      // Journal entries: INSERT only the deduplicated new entries
      if (dedupedEntries.length > 0) {
        try {
          const { error } = await supabase.from('user_journal_entries').insert(dedupedEntries);
          if (error) {
            errors.push(`journalEntries: ${error.message}`);
            cloudFailedCount += dedupedEntries.length;
          } else {
            cloudSyncedCount += dedupedEntries.length;
          }
        } catch (e: any) {
          errors.push(`journalEntries (network): ${e?.message || 'unknown'}`);
          cloudFailedCount += dedupedEntries.length;
        }
      }

      // Settings: upsert
      let settingsSynced = false;
      if (incomingSettings) {
        try {
          const settingsRow = { ...incomingSettings, user_id: userId, updated_at: Date.now() };
          const { error } = await supabase.from('user_settings').upsert(settingsRow);
          if (error) {
            errors.push(`settings: ${error.message}`);
          } else {
            settingsSynced = true;
            cloudSyncedCount++;
          }
        } catch (e: any) {
          errors.push(`settings (network): ${e?.message || 'unknown'}`);
        }
      }

      const hasCloudFailures = errors.length > 0;

      return {
        success: localCount > 0 && !hasCloudFailures,
        partialSuccess: localCount > 0 && hasCloudFailures,
        localCount,
        cloudSyncedCount,
        cloudFailedCount,
        errors,
        entityCounts: {
          accounts: incomingAccounts.length,
          transactions: incomingTxns.length,
          journalEntries: dedupedEntries.length,
          categories: incomingCategories.length,
          goals: incomingGoals.length,
          debts: incomingDebts.length,
          chits: incomingChits.length,
          recurring: incomingRecs.length,
          budgets: incomingBudgets.length,
          settings: settingsSynced,
          salaryCycles: incomingCycles.length,
          financialProfile: incomingProfile ? !errors.some(e => e.startsWith('financialProfile')) : undefined,
          sinkingFunds: incomingFunds.length,
          mandates: incomingMandates.length,
          merchantRules: incomingRules.length,
          lifeEvents: incomingLifeEvents.length,
        },
      };
    } catch (e: any) {
      console.error('[WealthOS] Import failed unexpectedly, rolling back local state:', e);
      rollbackAll();
      return {
        success: false,
        partialSuccess: false,
        localCount: 0,
        cloudSyncedCount: 0,
        cloudFailedCount: 0,
        errors: [e?.message || 'Unexpected import error (local state restored)'],
        entityCounts: {
          accounts: 0, transactions: 0, journalEntries: 0, categories: 0,
          goals: 0, debts: 0, chits: 0, recurring: 0, budgets: 0, settings: false,
        },
      };
    }
  }, [
    userId, isDemo, setLocal, journalEntries, accounts, transactions, categories, goals, debts,
    chitFunds, recurringTxns, budgets, monthlyPlans, settings, salaryCycles, financialProfile,
    sinkingFunds, mandates, merchantRules, lifeEvents, lifeEventDates, lifeEventCategories,
    lifeEventCategoryBudgets, lifeEventVendors, lifeEventExpenses, lifeEventPayments,
    lifeEventContributions, lifeEventSavingsAllocations, lifeEventFundingScenarios,
    lifeEventLoanOffers, lifeEventAttachments, netWorthValuations, reconciliationSessions
  ]);

  return (
    <DataContext.Provider value={{
      accounts: computedAccounts,
      transactions,
      journalEntries,
      categories,
      goals,
      debts,
      chitFunds,
      recurringTxns,
      budgets,
      monthlyPlans,
      settings,
      notifications,
      salaryCycles,
      activeCycle,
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
      netWorthByCurrency,
      dailyUpiMeter,
      isSurvivalMode,
      survivalDailyCapPaise,
      isSalaryWindowActive,
      cloudConnected,
      syncError,
      syncState,
      flushOutbox,
      clearSyncError,
      loading,
      refresh: fetchAll,
      addAccount,
      updateAccount,
      deleteAccount,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      addGoal,
      updateGoal,
      addDebt,
      updateDebt,
      addChitFund,
      addRecurring,
      updateRecurring,
      deleteRecurring,
      upsertNetWorthValuation,
      deleteNetWorthValuation,
      upsertReconciliationSession,
      deleteReconciliationSession,
      runDeterministicNotifications,
      addBudget,
      upsertMonthlyPlan,
      updateCategoryBudget,
      updateSettings,
      markNotificationRead,
      markAllNotificationsRead,
      importAllData,
      addSalaryCycle,
      updateFinancialProfile,
      addSinkingFund,
      updateSinkingFund,
      deleteSinkingFund,
      addMandate,
      updateMandate,
      deleteMandate,
      addMerchantRule,
      deleteMerchantRule,
      upsertLifeEvent,
      archiveLifeEvent,
      upsertLifeEventDate,
      deleteLifeEventDate,
      addCustomLifeEventCategory,
      upsertLifeEventCategoryBudget,
      upsertLifeEventVendor,
      deleteLifeEventVendor,
      upsertLifeEventExpense,
      duplicateLifeEventExpense,
      deleteLifeEventExpense,
      recordLifeEventPayment,
      upsertLifeEventContribution,
      deleteLifeEventContribution,
      recordLifeEventSavingsAllocation,
      deleteLifeEventSavingsAllocation,
      upsertLifeEventFundingScenario,
      deleteLifeEventFundingScenario,
      upsertLifeEventLoanOffer,
      deleteLifeEventLoanOffer,
      uploadLifeEventAttachment,
      deleteLifeEventAttachment,
      getAttachmentSignedUrl,
    }}>
      {children}
    </DataContext.Provider>
  );
}

export function useData() {
  const context = useContext(DataContext);
  if (!context) throw new Error('useData must be used within DataProvider');
  return context;
}

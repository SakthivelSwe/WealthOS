import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEncryptedBackupEnvelope, decryptBackupEnvelope } from '../src/lib/backupCrypto.js';
import { normalizeBackupPayloadToDb } from '../src/lib/backupRestore.js';
import { calculateLoanOffer, compareLoanOffers } from '../src/lib/emiSimulator.js';
import { computeMarriageDashboard, computeVendorSummary, computeExpenseSummary } from '../src/lib/lifeEvents.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Phase 3 Parity: Supabase Life Events migration has RLS, non-destructive DDL, and storage rules', () => {
  const migPath = path.resolve(__dirname, '../../supabase/migrations/20261222000001_life_events_marriage_planner.sql');
  assert.ok(fs.existsSync(migPath), 'Migration 20261222000001_life_events_marriage_planner.sql must exist');
  const sql = fs.readFileSync(migPath, 'utf8');

  // Must not drop any existing tables
  assert.ok(!/\bDROP\s+TABLE\b/i.test(sql), 'Migration must not drop existing tables');
  assert.ok(!/\bTRUNCATE\b/i.test(sql), 'Migration must not truncate existing data');

  const requiredTables = [
    'life_events',
    'life_event_dates',
    'life_event_categories',
    'life_event_category_budgets',
    'life_event_vendors',
    'life_event_expenses',
    'life_event_payments',
    'life_event_contributions',
    'life_event_savings_allocations',
    'life_event_funding_scenarios',
    'life_event_loan_offers',
    'life_event_attachments',
  ];

  for (const tbl of requiredTables) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`), `Creates ${tbl}`);
    assert.ok(sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`), `Enables RLS on ${tbl}`);
    assert.ok(sql.includes(`(SELECT auth.uid()) = user_id`), `Uses auth.uid() policy on ${tbl}`);
  }

  assert.ok(sql.includes("'event-attachments'"), 'Configures private event-attachments storage bucket');
  assert.ok(sql.includes('delete_my_user_data()'), 'Updates delete_my_user_data() RPC');
});

test('Phase 3 Parity: Android Room v6 exported schema includes all 12 Life Events tables', () => {
  const schema6Path = path.resolve(__dirname, '../../app/schemas/app.privatemoney.data.local.AppDatabase/6.json');
  assert.ok(fs.existsSync(schema6Path), 'Room schema 6.json must be exported');
  const schema6 = JSON.parse(fs.readFileSync(schema6Path, 'utf8'));
  assert.equal(schema6.database.version, 6);

  const tables = new Set(schema6.database.entities.map(e => e.tableName));
  for (const tbl of [
    'account', 'category', 'txn', 'journal_entry', 'goal', 'debt', 'chit_fund', 'recurring_txn', 'app_notification', 'salary_cycles',
    'life_event', 'life_event_date', 'life_event_category', 'life_event_category_budget', 'life_event_vendor',
    'life_event_expense', 'life_event_payment', 'life_event_contribution', 'life_event_savings_allocation',
    'life_event_funding_scenario', 'life_event_loan_offer', 'life_event_attachment',
  ]) {
    assert.ok(tables.has(tbl), `Room v6 schema must contain table ${tbl}`);
  }
});

test('Phase 7 Backup Interop: .wosenc preserves Life Events data & remains backward compatible with v1 backups', async () => {
  const payload = {
    accounts: [{ id: 'acc_1', name: 'Bank', type: 'BANK', openingBalanceMinor: 100000, currency: 'INR' }],
    txns: [],
    journal_entries: [],
    life_events: [
      {
        id: 'le_1',
        eventType: 'MARRIAGE',
        name: 'Wedding Plan',
        primaryDate: '2027-06-22',
        estimatedBudgetMinor: 100000000,
        personalSavingsMinor: 20000000,
      },
    ],
    life_event_vendors: [
      { id: 'lev_1', eventId: 'le_1', name: 'Studio Lens', quotedMinor: 8000000, agreedMinor: 7000000 },
    ],
    life_event_expenses: [
      { id: 'lexp_1', eventId: 'le_1', categoryId: 'lec_photo_photography', vendorId: 'lev_1', title: 'Photo', estimatedMinor: 8000000, agreedMinor: 7000000, status: 'ADVANCE_PAID' },
    ],
    life_event_payments: [
      { id: 'lep_1', eventId: 'le_1', expenseId: 'lexp_1', paymentKind: 'ADVANCE', amountMinor: 2000000, paymentDate: '2026-12-22' },
    ],
  };

  const envelope = await createEncryptedBackupEnvelope(payload, 'strong-vault-passphrase');
  const { payload: decrypted } = await decryptBackupEnvelope(envelope, 'strong-vault-passphrase');
  const normalized = normalizeBackupPayloadToDb(decrypted, 'user_123');

  assert.equal(normalized.lifeEvents.length, 1);
  assert.equal(normalized.lifeEvents[0].name, 'Wedding Plan');
  assert.equal(normalized.lifeEvents[0].estimated_budget_minor, 100000000);
  assert.equal(normalized.lifeEventVendors.length, 1);
  assert.equal(normalized.lifeEventExpenses.length, 1);
  assert.equal(normalized.lifeEventPayments.length, 1);

  // V1 legacy backup without life_events keys must restore cleanly with empty arrays
  const legacyNormalized = normalizeBackupPayloadToDb({ accounts: [], txns: [] }, 'user_123');
  assert.deepEqual(legacyNormalized.lifeEvents, []);
  assert.deepEqual(legacyNormalized.lifeEventLoanOffers, []);
});

test('Phase 2 & 6 Zero-Float Guard: no parseFloat in financial libs or Life Events UI', () => {
  const files = [
    '../src/lib/money.ts',
    '../src/lib/emiSimulator.ts',
    '../src/lib/lifeEvents.ts',
    '../src/components/plans/EmiSimulatorTab.tsx',
    '../src/components/life-events/LifeEventsPage.tsx',
    '../src/components/life-events/LifeEventsLoanSimulatorTab.tsx',
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.resolve(__dirname, rel), 'utf8');
    assert.ok(!/\bparseFloat\b/.test(src), `${rel} must not use parseFloat`);
  }
});

test('Phase 6: Extended EMI schedule & multi-offer vector parity check', () => {
  const ext = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../shared-test-vectors/emi_extended.json'), 'utf8')
  );
  const cmp = compareLoanOffers(ext.offers, ext.budgetContext);
  assert.equal(cmp.items.length, 3);
  for (const item of cmp.items) {
    assert.equal(item.offer.schedule.length, item.offer.tenureMonths);
    assert.equal(item.offer.schedule[item.offer.schedule.length - 1].closingBalanceMinor, 0);
  }
  const sim = calculateLoanOffer(ext.offers[0]);
  assert.equal(sim.effectiveTotalOutflowMinor, sim.totalRepaymentMinor + sim.upfrontFeesMinor);
});

test('Phase 4: End-to-end Wedding Dashboard + Vendor + Expense reconciliation', () => {
  const expenses = [
    { id: 'e1', categoryId: 'lec_photo_photography', vendorId: 'v1', title: 'Photo', estimatedMinor: 8000000, agreedMinor: 7000000, status: 'ADVANCE_PAID' },
  ];
  const payments = [
    { id: 'p1', expenseId: 'e1', paymentKind: 'ADVANCE', amountMinor: 2000000, paymentDate: '2026-12-22' },
  ];
  const expSum = computeExpenseSummary(expenses[0], payments);
  assert.equal(expSum.netPaidMinor, 2000000);
  assert.equal(expSum.remainingPayableMinor, 5000000);

  const vendSum = computeVendorSummary({ id: 'v1', name: 'Studio', quotedMinor: 8000000, agreedMinor: 7000000 }, expenses, payments);
  assert.equal(vendSum.quotationSavingsMinor, 1000000);
  assert.equal(vendSum.remainingOutstandingMinor, 5000000);

  const dash = computeMarriageDashboard({
    estimatedBudgetMinor: 100000000,
    personalSavingsMinor: 15000000,
    targetDateYmd: '2027-06-22',
    todayYmd: '2026-12-22',
    categoryBudgets: [{ categoryId: 'lec_photo_photography', allocatedMinor: 7500000 }],
    expenses,
    payments,
    contributions: [],
    savingsAllocations: [],
  });
  assert.equal(dash.totalPaidMinor, 2000000);
  assert.equal(dash.outstandingVendorPayablesMinor, 5000000);
  assert.equal(dash.remainingFundingGapMinor, 85000000);
});

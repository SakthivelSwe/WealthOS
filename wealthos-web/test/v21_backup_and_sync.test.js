import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createEncryptedBackupEnvelope,
  decryptBackupEnvelope,
  parseBackupMetadata,
  normalizePayloadForExport,
} from '../src/lib/backupCrypto.ts';
import {
  deduplicateJournalEntries,
  normalizeBackupPayloadToDb,
  validateBalancedJournal,
} from '../src/lib/backupRestore.ts';

describe('V2.1 Cross-Platform Backup, Compatibility & Sync Integrity', () => {
  test('Full V2.1 payload round-trips all V2.1 & Life Events entities cleanly', async () => {
    const pin = 'WealthOSV21#Pass!';
    const payload = {
      accounts: [
        {
          id: 'acc_hdfc',
          name: 'HDFC Salary',
          type: 'BANK',
          opening_balance_minor: 5000000,
          currency: 'INR',
          include_in_net_worth: true,
          include_in_stats: true,
          archived: false,
          account_role: 'INCOME_VAULT',
          created_at: 1734900000000,
          updated_at: 1734900000000,
        },
      ],
      categories: [],
      txns: [
        {
          id: 'txn_1',
          type: 'EXPENSE',
          amount_minor: 150000,
          currency: 'INR',
          local_date: '2026-12-20',
          local_time: '14:00',
          account_id: 'acc_hdfc',
          category_id: 'cat_food',
          rrn: '635241889900',
          payment_rail: 'UPI_P2M',
          jar_bucket: 'NEEDS',
          created_at: 1734900000000,
          updated_at: 1734900000000,
        },
      ],
      journal_entries: [
        { txn_id: 'txn_1', account_id: 'acc_hdfc', category_id: null, amount_minor: -150000 },
        { txn_id: 'txn_1', account_id: null, category_id: 'cat_food', amount_minor: 150000 },
      ],
      goals: [],
      debts: [],
      chits: [],
      recurring: [
        {
          id: 'rec_1',
          type: 'EXPENSE',
          amount_minor: 79900,
          currency: 'INR',
          account_id: 'acc_hdfc',
          description: 'Fiber Broadband',
          frequency: 'MONTHLY',
          next_run_date: '2027-01-05',
          renewal_date: '2027-06-01',
          reminder_days_before: 5,
          cancellation_notes: 'Cancel 48h prior',
          archived: false,
          price_history: [{ date: '2026-11-01', old_amount_minor: 69900, new_amount_minor: 79900 }],
          created_at: 1734900000000,
          updated_at: 1734900000000,
        },
      ],
      budgets: [],
      monthly_plans: [{ id: 'mp_2026_12', month: '2026-12', currency: 'INR', confirmed_income_minor: 8000000 }],
      salary_cycles: [{ id: 'sc_1', cycle_start_date: '2026-12-01', salary_paise: 8000000, baseline_paise: 4000000, framework: 'SIX_JAR', days_in_cycle: 31 }],
      sinking_funds: [{ id: 'sf_1', name: 'Annual Insurance', target_paise: 2400000, current_paise: 800000, monthly_allocation_paise: 200000 }],
      net_worth_valuations: [
        {
          id: 'nwv_1',
          account_id: null,
          asset_label: 'Index Fund',
          asset_kind: 'INVESTMENT',
          valuation_minor: 25000000,
          currency: 'INR',
          valuation_date: '2026-12-22',
          created_at: 1734900000000,
          updated_at: 1734900000000,
          deleted_at: null,
        },
      ],
      reconciliation_sessions: [
        {
          id: 'recs_1',
          account_id: 'acc_hdfc',
          currency: 'INR',
          statement_start_date: '2026-12-01',
          statement_end_date: '2026-12-22',
          opening_balance_minor: 5000000,
          statement_closing_minor: 4850000,
          ledger_closing_minor: 4850000,
          status: 'FULLY_RECONCILED',
          matched_count: 1,
          unmatched_count: 0,
          duplicate_count: 0,
          created_at: 1734900000000,
          updated_at: 1734900000000,
          deleted_at: null,
        },
      ],
      life_events: [{ id: 'le_1', event_type: 'MARRIAGE', name: 'Wedding Plan', currency: 'INR', estimated_budget_minor: 100000000 }],
      settings: { currency: 'INR', basis_income_minor: 8000000 },
    };

    const envelope = await createEncryptedBackupEnvelope(payload, pin);
    const { metadata, payload: dec } = await decryptBackupEnvelope(envelope, pin);

    assert.equal(metadata.netWorthValuationCount, 1);
    assert.equal(metadata.reconciliationSessionCount, 1);
    assert.equal(metadata.lifeEventCount, 1);
    assert.equal(metadata.salaryCycleCount, 1);

    const dbNorm = normalizeBackupPayloadToDb(dec, 'user_v21');
    assert.equal(dbNorm.netWorthValuations.length, 1);
    assert.equal(dbNorm.netWorthValuations[0].asset_label, 'Index Fund');
    assert.equal(dbNorm.reconciliationSessions.length, 1);
    assert.equal(dbNorm.reconciliationSessions[0].status, 'FULLY_RECONCILED');
    assert.equal(dbNorm.recurringTxns[0].price_history.length, 1);
    assert.equal(dbNorm.recurringTxns[0].renewal_date, '2027-06-01');
    assert.equal(dbNorm.lifeEvents[0].name, 'Wedding Plan');
  });

  test('Wrong passphrase and tampered checksum are rejected cleanly', async () => {
    const env = await createEncryptedBackupEnvelope(
      { accounts: [], categories: [], txns: [], goals: [], debts: [], chits: [], recurring: [] },
      'RightPass123'
    );
    await assert.rejects(() => decryptBackupEnvelope(env, 'WrongPass123'), /Incorrect passphrase|Decryption failed/i);

    const tampered = new Uint8Array(env);
    tampered[tampered.length - 5] ^= 0xff;
    await assert.rejects(() => decryptBackupEnvelope(tampered, 'RightPass123'), /Decryption failed/i);
  });

  test('Version header parser accepts v1 & v2 envelopes and rejects version 99 or invalid magic', () => {
    const badMagic = new Uint8Array(64);
    assert.throws(() => parseBackupMetadata(badMagic), /Magic header mismatch/i);

    const fakeV2 = new Uint8Array(64);
    fakeV2.set([0x57, 0x4f, 0x53, 0x42], 0);
    const dv = new DataView(fakeV2.buffer);
    dv.setInt32(4, 2, false);
    dv.setInt32(8, 2, false);
    fakeV2.set([0x7b, 0x7d], 12); // "{}"
    assert.equal(parseBackupMetadata(fakeV2).metadata !== null, true);

    dv.setInt32(4, 99, false);
    assert.throws(() => parseBackupMetadata(fakeV2), /Unsupported backup format version/i);
  });

  test('Unbalanced journal legs are rejected before ledger ingestion', () => {
    assert.equal(validateBalancedJournal([
      { txn_id: 't1', amount_minor: -5000 },
      { txn_id: 't1', amount_minor: 5000 },
    ]), true);
    assert.equal(validateBalancedJournal([
      { txn_id: 't2', amount_minor: -5000 },
      { txn_id: 't2', amount_minor: 4999 },
    ]), false);
    const { added, skippedCount } = deduplicateJournalEntries(
      [{ user_id: 'u1', txn_id: 't1', account_id: 'a1', category_id: null, amount_minor: -5000 }],
      [
        { txn_id: 't1', account_id: 'a1', category_id: null, amount_minor: -5000 },
        { txn_id: 't1', account_id: null, category_id: 'cat_food', amount_minor: 5000 },
      ],
      'u1'
    );
    assert.equal(added.length, 1);
    assert.equal(skippedCount, 1);
  });

  test('Legacy minimal v1 payload normalizes cleanly without V2.1 arrays', () => {
    const legacy = {
      accounts: [{ id: 'a1', name: 'Cash', type: 'CASH', openingBalanceMinor: 10000 }],
      txns: [],
      goals: [],
      debts: [],
    };
    const exported = normalizePayloadForExport(legacy);
    assert.equal(exported.accounts.length, 1);
    const norm = normalizeBackupPayloadToDb(exported, 'u_legacy');
    assert.deepEqual(norm.netWorthValuations, []);
    assert.deepEqual(norm.reconciliationSessions, []);
  });
});

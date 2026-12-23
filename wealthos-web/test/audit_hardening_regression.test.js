import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseMoney as parseLibMoney } from '../src/lib/money.ts';
import { parseMoney as parseTypesMoney } from '../src/types/index.ts';
import { parseBackupMetadata } from '../src/lib/backupCrypto.ts';
import {
  daysBetweenLocalYmd,
  deduplicateJournalEntries,
  localDateIso,
  normalizeBackupPayloadToDb,
  validateBalancedJournal,
} from '../src/lib/backupRestore.ts';
import {
  clearRuntimeSupabaseConfig,
  clearStaleSupabaseSessions,
  resilientFetch,
  setRuntimeSupabaseConfig,
} from '../src/lib/supabase.ts';

function makeEnumerableWindow(initialStorage = {}) {
  const backing = { ...initialStorage };
  const storage = new Proxy(backing, {
    get(target, prop) {
      if (prop === 'getItem') return (k) => (Object.prototype.hasOwnProperty.call(target, k) ? target[k] : null);
      if (prop === 'setItem') return (k, v) => { target[k] = String(v); };
      if (prop === 'removeItem') return (k) => { delete target[k]; };
      if (prop === 'clear') return () => { for (const k of Object.keys(target)) delete target[k]; };
      return target[prop];
    },
  });
  return { localStorage: storage };
}

test('Audit regression: parseMoney ignores prefix dots in Rs./INR/USD', () => {
  assert.equal(parseLibMoney('Rs. 1,500.00', 2), 150000);
  assert.equal(parseLibMoney('Rs.1,23,456.78', 2), 12345678);
  assert.equal(parseLibMoney('USD 42.10', 2), 4210);
  assert.equal(parseLibMoney('-Rs. 500.25', 2), -50025);

  assert.equal(parseTypesMoney('Rs. 1,500.00', 'INR'), 150000);
  assert.equal(parseTypesMoney('Rs.1,23,456.78', 'INR'), 12345678);
  assert.equal(parseTypesMoney('USD 42.10', 'USD'), 4210);
  assert.equal(parseTypesMoney('-Rs. 500.25', 'INR'), -50025);
});

test('Audit regression: Android camelCase backup normalizes to snake_case and strips derived fields', () => {
  const androidExport = {
    accounts: [{
      id: 'acc_1',
      name: 'HDFC Vault',
      type: 'BANK',
      lastFour: '1234',
      openingBalanceMinor: 500000,
      current_balance_minor: 999999, // derived field must be stripped before Supabase upsert
      includeInNetWorth: true,
      includeInStats: true,
      archived: false,
      createdAt: 1729000000000,
      updatedAt: 1729000000000,
    }],
    txns: [{
      id: 'txn_1',
      type: 'EXPENSE',
      amountMinor: 25000,
      localDate: '2026-10-15',
      localTime: '09:30',
      accountId: 'acc_1',
      categoryId: 'cat_food',
      createdAt: 1729000000000,
      updatedAt: 1729000000000,
    }],
    journal_entries: [
      { row_id: 99, txnId: 'txn_1', accountId: 'acc_1', categoryId: null, amountMinor: -25000 },
      { row_id: 100, txnId: 'txn_1', accountId: null, categoryId: 'cat_food', amountMinor: 25000 },
      // Intra-batch duplicate must be deduplicated cleanly
      { row_id: 101, txnId: 'txn_1', accountId: 'acc_1', categoryId: null, amountMinor: -25000 },
    ],
  };

  const normalized = normalizeBackupPayloadToDb(androidExport, 'user-uuid-1');
  assert.equal(normalized.accounts[0].last_four, '1234');
  assert.equal(normalized.accounts[0].opening_balance_minor, 500000);
  assert.equal('current_balance_minor' in normalized.accounts[0], false);
  assert.equal(normalized.transactions[0].amount_minor, 25000);
  assert.equal(normalized.transactions[0].local_date, '2026-10-15');
  assert.equal(normalized.transactions[0].account_id, 'acc_1');

  const dedup = deduplicateJournalEntries([], normalized.rawEntries, 'user-uuid-1');
  assert.equal(dedup.added.length, 2);
  assert.equal(dedup.skippedCount, 1);
  assert.equal('row_id' in dedup.added[0], false);
  assert.equal(validateBalancedJournal(dedup.added), true);
});

test('Audit regression: validateBalancedJournal rejects unbalanced or fractional legs', () => {
  assert.equal(validateBalancedJournal([
    { amount_minor: -1000 },
    { amount_minor: 1000 },
  ]), true);
  assert.equal(validateBalancedJournal([
    { amount_minor: -1000 },
    { amount_minor: 900 },
  ]), false);
  assert.equal(validateBalancedJournal([
    { amount_minor: -10.5 },
    { amount_minor: 10.5 },
  ]), false);
});

test('Audit regression: localDateIso & daysBetweenLocalYmd avoid UTC date shift', () => {
  const sampleDate = new Date(2026, 9, 15, 0, 15, 0); // Oct 15 00:15 local
  assert.equal(localDateIso(sampleDate), '2026-10-15');
  assert.equal(daysBetweenLocalYmd('2026-10-01', sampleDate), 14);
});

test('Audit regression: parseBackupMetadata enforces bounds before slicing', () => {
  // Craft 60-byte WOSB v1 header with metadataLen = 2000 (exceeds envelope length)
  const buf = new Uint8Array(60);
  buf.set([0x57, 0x4f, 0x53, 0x42], 0);
  const view = new DataView(buf.buffer);
  view.setInt32(4, 1, false);
  view.setInt32(8, 2000, false);
  assert.throws(() => parseBackupMetadata(buf), /Truncated backup envelope/);
});

test('Audit regression: clearRuntimeSupabaseConfig clears stale auth tokens', () => {
  const prevWindow = globalThis.window;
  const mockWin = makeEnumerableWindow();
  globalThis.window = mockWin;
  try {
    setRuntimeSupabaseConfig('https://custom.supabase.co', 'anon-key');
    mockWin.localStorage.setItem('sb-custom-auth-token', '{"access_token":"t","refresh_token":"r"}');
    clearRuntimeSupabaseConfig();
    assert.equal(mockWin.localStorage.getItem('sb-custom-auth-token'), null);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('Audit regression: offline refresh failure preserves stored refresh token when navigator.onLine is false', async () => {
  const prevWindow = globalThis.window;
  const prevFetch = globalThis.fetch;
  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const mockWin = makeEnumerableWindow({
    'sb-zahzagnindkkttdpmqii-auth-token': JSON.stringify({
      access_token: 'old',
      refresh_token: 'valid-offline-refresh',
      expires_at: 1000,
    }),
  });
  globalThis.window = mockWin;
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  try {
    clearStaleSupabaseSessions();
    assert.notEqual(mockWin.localStorage.getItem('sb-zahzagnindkkttdpmqii-auth-token'), null);
    await assert.rejects(
      resilientFetch('https://zahzagnindkkttdpmqii.supabase.co/auth/v1/token?grant_type=refresh_token', { method: 'POST' }),
      /Failed to fetch/
    );
    assert.notEqual(mockWin.localStorage.getItem('sb-zahzagnindkkttdpmqii-auth-token'), null);
  } finally {
    globalThis.window = prevWindow;
    globalThis.fetch = prevFetch;
    if (navDesc) {
      Object.defineProperty(globalThis, 'navigator', navDesc);
    }
  }
});

test('Audit regression: Security hardening artifacts (CORS, headers, delete-account, Edge sanitization)', () => {
  const headersFile = readFileSync(resolve('public/_headers'), 'utf-8');
  assert.match(headersFile, /Content-Security-Policy:/);
  assert.doesNotMatch(headersFile, /script-src[^;]*'unsafe-inline'/);
  assert.match(headersFile, /Strict-Transport-Security:/);
  assert.match(headersFile, /X-Frame-Options:\s*DENY/);
  assert.match(headersFile, /X-Content-Type-Options:\s*nosniff/);

  const guardTs = readFileSync(resolve('../supabase/functions/_shared/guard.ts'), 'utf-8');
  assert.match(guardTs, /resolveCorsOrigin/);
  assert.doesNotMatch(guardTs, /"Access-Control-Allow-Origin": "\*"/);
  assert.match(guardTs, /Number\.isInteger\(parsed\)/);

  assert.match(guardTs, /auth\.getUser/);

  const deleteFn = readFileSync(resolve('../supabase/functions/delete-account/index.ts'), 'utf-8');
  assert.match(deleteFn, /requireUser\(req\)/);
  assert.match(deleteFn, /delete_my_user_data/);
  assert.match(deleteFn, /auth\.admin\.deleteUser/);

  const migrationSql = readFileSync(resolve('../supabase/migrations/20261210000001_security_integrity_hardening.sql'), 'utf-8');
  assert.match(migrationSql, /p_user_id IS DISTINCT FROM v_uid/);
  assert.match(migrationSql, /p_limit IS NULL OR p_limit < 0/);
  assert.match(migrationSql, /auto_post/);
  assert.doesNotMatch(migrationSql, /public\.profiles[^\n;]*\bid\b/i);

  const lifeEventsSql = readFileSync(resolve('../supabase/migrations/20261222000001_life_events_marriage_planner.sql'), 'utf-8');
  assert.doesNotMatch(lifeEventsSql, /public\.profiles[^\n;]*\bid\b/i);

  const completeSql = readFileSync(resolve('../supabase/COMPLETE_SETUP.sql'), 'utf-8');
  assert.doesNotMatch(completeSql, /public\.profiles[^\n;]*\bid\b/i);
  assert.doesNotMatch(completeSql, /^alter\s+publication\b/im);
  assert.match(completeSql, /delete\s+from\s+public\.profiles\s+where\s+user_id\s*=\s*v_uid/i);
  assert.match(completeSql, /"profiles_update_own"[\s\S]*?\(select auth\.uid\(\)\)\s*=\s*user_id/i);
  assert.doesNotMatch(deleteFn, /from\("profiles"\)\.delete\(\)\.eq\("id"/);
});

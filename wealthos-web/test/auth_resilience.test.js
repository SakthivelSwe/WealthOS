import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearStaleSupabaseSessions,
  resilientFetch,
  getRuntimeSupabaseConfig,
  setRuntimeSupabaseConfig,
  clearRuntimeSupabaseConfig,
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

test('clearStaleSupabaseSessions purges expired and corrupt sb-*-auth-token keys only', () => {
  const prevWindow = globalThis.window;
  const nowSec = Math.floor(Date.now() / 1000);
  const mockWin = makeEnumerableWindow({
    'sb-zahzagnindkkttdpmqii-auth-token': JSON.stringify({
      access_token: 'expired-access',
      refresh_token: 'h6wmtaywwwmx',
      expires_at: 1000,
    }),
    'sb-corrupt-auth-token': '{bad json',
    'sb-valid-auth-token': JSON.stringify({
      access_token: 'fresh-access',
      refresh_token: 'fresh-refresh',
      expires_at: nowSec + 3600,
    }),
    'wealthos_demo_v2': 'true',
  });

  globalThis.window = mockWin;
  try {
    clearStaleSupabaseSessions();
    assert.equal(mockWin.localStorage.getItem('sb-zahzagnindkkttdpmqii-auth-token'), null);
    assert.equal(mockWin.localStorage.getItem('sb-corrupt-auth-token'), null);
    assert.notEqual(mockWin.localStorage.getItem('sb-valid-auth-token'), null);
    assert.equal(mockWin.localStorage.getItem('wealthos_demo_v2'), 'true');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('resilientFetch converts network failure on refresh_token into HTTP 400 invalid_grant and clears stale session', async () => {
  const prevFetch = globalThis.fetch;
  const prevWindow = globalThis.window;
  const mockWin = makeEnumerableWindow({
    'sb-zahzagnindkkttdpmqii-auth-token': JSON.stringify({
      access_token: 'old',
      refresh_token: 'h6wmtaywwwmx',
      expires_at: 1000,
    }),
  });

  globalThis.window = mockWin;
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  try {
    const res = await resilientFetch('https://zahzagnindkkttdpmqii.supabase.co/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: 'h6wmtaywwwmx' }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'invalid_grant');
    assert.equal(mockWin.localStorage.getItem('sb-zahzagnindkkttdpmqii-auth-token'), null);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.window = prevWindow;
  }
});

test('resilientFetch converts HTTP 503 on refresh_token into HTTP 400 invalid_grant to halt retry storm', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('Service Unavailable', { status: 503 });

  try {
    const res = await resilientFetch('https://example.supabase.co/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'invalid_grant');
    assert.match(body.error_description, /503/);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('resilientFetch propagates network errors for non-refresh requests', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  try {
    await assert.rejects(
      resilientFetch('https://example.supabase.co/auth/v1/token?grant_type=password', { method: 'POST' }),
      /Failed to fetch/
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('runtime Supabase config validates HTTPS URL, clears stale tokens, and resets cleanly', () => {
  const prevWindow = globalThis.window;
  const mockWin = makeEnumerableWindow({
    'sb-old-auth-token': '{"access_token":"abc"}',
  });
  globalThis.window = mockWin;

  try {
    assert.throws(() => setRuntimeSupabaseConfig('http://insecure.supabase.co', 'key123'), /https:\/\//);
    assert.throws(() => setRuntimeSupabaseConfig('not-a-url', 'key123'), /valid Supabase URL/);
    assert.throws(() => setRuntimeSupabaseConfig('https://abc.supabase.co', ''), /anon public key/);

    const saved = setRuntimeSupabaseConfig('https://abc.supabase.co/some/path/', 'anon-key-123');
    assert.equal(saved.url, 'https://abc.supabase.co');
    assert.equal(saved.anonKey, 'anon-key-123');
    assert.equal(mockWin.localStorage.getItem('sb-old-auth-token'), null);

    const readBack = getRuntimeSupabaseConfig();
    assert.deepEqual(readBack, { url: 'https://abc.supabase.co', anonKey: 'anon-key-123' });

    clearRuntimeSupabaseConfig();
    assert.equal(getRuntimeSupabaseConfig(), null);
  } finally {
    globalThis.window = prevWindow;
  }
});

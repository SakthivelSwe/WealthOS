/// <reference types="vite/client" />
import { createClient } from '@supabase/supabase-js';

const env = import.meta.env;
const SUPABASE_URL = env?.VITE_SUPABASE_URL || 'https://zahzagnindkkttdpmqii.supabase.co';
const SUPABASE_ANON_KEY = env?.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_ANON_KEY) {
  if (env?.PROD) {
    // In production we cannot silently proceed with a fake key — all writes would
    // appear to succeed locally but never reach Supabase, causing invisible data loss.
    throw new Error(
      '[WealthOS] FATAL: VITE_SUPABASE_ANON_KEY environment variable is required in production. ' +
      'Set it in your Cloudflare Pages / deployment environment variables.'
    );
  } else {
    console.warn(
      '[WealthOS] VITE_SUPABASE_ANON_KEY is not configured. ' +
      'Cloud sync and authentication will not work. Set it in wealthos-web/.env.local.'
    );
  }
}

const AUTH_TIMEOUT_MS = 6000;
const DATA_TIMEOUT_MS = 15000;

/**
 * Removes any stale or malformed Supabase auth session tokens from localStorage
 * when refresh fails or the stored session is irrecoverably expired.
 */
export function clearStaleSupabaseSessions(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keys = Object.keys(window.localStorage).filter(
      k => k.startsWith('sb-') && k.endsWith('-auth-token')
    );
    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        const expiresAtMs = (parsed?.expires_at ?? 0) * 1000;
        if (!parsed?.access_token || !parsed?.refresh_token || expiresAtMs <= Date.now()) {
          window.localStorage.removeItem(key);
        }
      } catch {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Checks whether localStorage holds an expired Supabase session whose refresh
 * failed or is stale, and purges it before GoTrueClient enters a retry storm.
 */
function createSyntheticRefreshErrorResponse(message: string): Response {
  return new Response(
    JSON.stringify({
      error: 'invalid_grant',
      error_description: message,
    }),
    {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}

/**
 * Resilient fetch wrapper that prevents @supabase/auth-js from entering an
 * exponential-backoff retry storm on `/auth/v1/token?grant_type=refresh_token`
 * when the Supabase host is unreachable, paused, or returns 5xx/429.
 */
export async function resilientFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const isAuthReq = url.includes('/auth/v1/');
  const isRefreshReq = url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token');
  const timeoutMs = isAuthReq ? AUTH_TIMEOUT_MS : DATA_TIMEOUT_MS;

  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    if (isRefreshReq && (response.status >= 500 || response.status === 429)) {
      // Returning 400 stops GoTrueClient's 30-second exponential retry loop and
      // clears expired sessions cleanly instead of looping endlessly on /login.
      return createSyntheticRefreshErrorResponse(
        `Auth token refresh rejected upstream (HTTP ${response.status}).`
      );
    }
    return response;
  } catch (err: any) {
    if (isRefreshReq) {
      clearStaleSupabaseSessions();
      return createSyntheticRefreshErrorResponse(
        err?.name === 'AbortError'
          ? 'Authentication server timed out during session refresh.'
          : 'Authentication server unreachable during session refresh.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY || 'unconfigured-dev-anon-key', {
  global: {
    fetch: resilientFetch,
  },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

export const SUPABASE_URL_VALUE = SUPABASE_URL;

/** True only when we have a real non-empty anon key configured. */
export const isSupabaseConfigured = Boolean(SUPABASE_ANON_KEY);

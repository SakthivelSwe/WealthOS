import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { supabase, clearStaleSupabaseSessions, isSupabaseConfigured, SUPABASE_HOST_LABEL } from '../lib/supabase';
import type { Session, User } from '@supabase/supabase-js';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
  isDemo: boolean;
  isDemoFallback: boolean;
  isPasswordRecovery: boolean;
  signInWithOtp: (target: string, isEmail?: boolean) => Promise<{ error: Error | null; isDemoFallback?: boolean }>;
  verifyOtp: (target: string, token: string, isEmail?: boolean) => Promise<{ error: Error | null }>;
  signInWithPassword: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUpWithPassword: (email: string, password: string) => Promise<{ error: Error | null; user?: User | null; hasSession?: boolean }>;
  sendPasswordReset: (email: string) => Promise<{ error: Error | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: Error | null }>;
  cancelRecovery: () => void;
  loginAsDemo: () => void;
  signOut: () => Promise<void>;
  deleteAllUserData: () => Promise<{ error: Error | null }>;
}

const AuthContext = createContext<AuthContextType | null>(null);

const DEMO_SESSION_KEY = 'wealthos_demo_session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [demoPendingPhone, setDemoPendingPhone] = useState<string | null>(null);
  const [isDemoFallback, setIsDemoFallback] = useState(false);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() =>
    typeof window !== 'undefined' &&
    (window.location.hash.includes('type=recovery') || window.location.search.includes('type=recovery'))
  );

  const isDemo = Boolean(
    session?.user?.id === '00000000-0000-4000-8000-000000000001' ||
    (typeof window !== 'undefined' && localStorage.getItem(DEMO_SESSION_KEY) && !session?.user?.email)
  );

  useEffect(() => {
    let mounted = true;

    const hasAuthCallback =
      typeof window !== 'undefined' &&
      /access_token=|code=|type=recovery|type=signup|type=magiclink|error_description=/.test(window.location.href);

    if (hasAuthCallback) {
      localStorage.removeItem(DEMO_SESSION_KEY);
    }

    // 1. Check local demo session first (unless returning from a Supabase email/magic/recovery link)
    const savedDemo = !hasAuthCallback ? localStorage.getItem(DEMO_SESSION_KEY) : null;
    if (savedDemo) {
      try {
        const parsed = JSON.parse(savedDemo);
        setSession({
          access_token: 'demo-access-token',
          token_type: 'bearer',
          expires_in: 31536000,
          refresh_token: 'demo-refresh-token',
          user: parsed,
        } as unknown as Session);
        setLoading(false);
        return;
      } catch (_) {
        localStorage.removeItem(DEMO_SESSION_KEY);
      }
    }

    // 2. If Supabase key is missing in local dev, unblock UI immediately instead of hanging
    if (!isSupabaseConfigured) {
      clearStaleSupabaseSessions();
      setLoading(false);
      return;
    }

    // 3. Check Supabase session with a hard timeout so /login never hangs on "INITIALIZING NEURAL VAULT..."
    const INIT_TIMEOUT_MS = 4000;
    const timeoutId = setTimeout(() => {
      if (mounted) {
        clearStaleSupabaseSessions();
        setLoading(false);
      }
    }, INIT_TIMEOUT_MS);

    try {
      supabase.auth.getSession().then(({ data: { session }, error }) => {
        if (!mounted) return;
        clearTimeout(timeoutId);
        if (error) {
          clearStaleSupabaseSessions();
          setSession(null);
        } else if (session) {
          if (session.user?.email) {
            localStorage.removeItem(DEMO_SESSION_KEY);
          }
          setSession(session);
        }
        setLoading(false);
      }).catch(() => {
        if (!mounted) return;
        clearTimeout(timeoutId);
        clearStaleSupabaseSessions();
        setLoading(false);
      });

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!mounted) return;
        if (_event === 'PASSWORD_RECOVERY') {
          setIsPasswordRecovery(true);
        }
        if (session) {
          if (session.user?.email) {
            localStorage.removeItem(DEMO_SESSION_KEY);
          }
          setSession(session);
        } else if (_event === 'SIGNED_OUT') {
          setIsPasswordRecovery(false);
          setSession(null);
        }
      });

      return () => {
        mounted = false;
        clearTimeout(timeoutId);
        subscription.unsubscribe();
      };
    } catch {
      clearTimeout(timeoutId);
      setLoading(false);
      return () => {
        mounted = false;
      };
    }
  }, []);

  const signInWithOtp = useCallback(async (target: string, isEmail: boolean = false) => {
    // Dev/demo fallback is STRICTLY restricted to localhost — never activates in production.
    const isLocalDev = typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    try {
      const payload: any = isEmail
        ? {
            email: target,
            options: {
              emailRedirectTo: typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://wealthos-dw9.pages.dev/',
            },
          }
        : { phone: target };
      const { error } = await supabase.auth.signInWithOtp(payload);
      if (error) {
        const isApiKeyError = error.message?.toLowerCase().includes('api key') ||
          error.message?.toLowerCase().includes('invalid');

        // Email dev fallback: localhost only, never in production
        if (isEmail && isApiKeyError && isLocalDev) {
          console.warn('[WealthOS] Localhost dev: Supabase key not configured — enabling localhost email simulation.');
          setDemoPendingPhone(target);
          setIsDemoFallback(true);
          return { error: null, isDemoFallback: true };
        }

        if (isEmail && isApiKeyError && !isLocalDev) {
          // Production: surface the real error — do not silently fall back
          return { error: new Error('Authentication service configuration error. Please contact support.') };
        }

        if (!isEmail && isLocalDev) {
          // SMS dev fallback: localhost only
          const isProviderError = error.message?.toLowerCase().includes('sms') ||
            error.message?.toLowerCase().includes('provider') ||
            error.message?.toLowerCase().includes('not enabled') ||
            error.message?.toLowerCase().includes('phone') ||
            error.status === 422;
          if (isProviderError) {
            console.warn('[WealthOS] Localhost dev: SMS provider not configured — using dev OTP fallback (123456).');
            setDemoPendingPhone(target);
            setIsDemoFallback(true);
            return { error: null, isDemoFallback: true };
          }
        }
        return { error: new Error(error.message) };
      }
      setIsDemoFallback(false);
      return { error: null, isDemoFallback: false };
    } catch (err: any) {
      // Network error SMS fallback: localhost only
      if (!isEmail && isLocalDev) {
        console.warn('[WealthOS] Localhost dev: Network error sending OTP — using dev fallback.');
        setDemoPendingPhone(target);
        setIsDemoFallback(true);
        return { error: null, isDemoFallback: true };
      }
      return { error: new Error(err.message || 'Failed to send OTP. Please check your connection and try again.') };
    }
  }, []);

  const verifyOtp = useCallback(async (target: string, token: string, isEmail: boolean = false) => {
    // 1. Try Supabase real OTP first (production path for both phone and email)
    if (!isDemoFallback || isEmail) {
      try {
        const payload: any = isEmail
          ? { email: target, token, type: 'email' }
          : { phone: target, token, type: 'sms' };
        let { data, error } = await supabase.auth.verifyOtp(payload);
        if (error && isEmail) {
          const fallback = await supabase.auth.verifyOtp({ email: target, token, type: 'magiclink' });
          if (!fallback.error && fallback.data?.session) {
            data = fallback.data;
            error = null;
          }
        }
        if (!error && data?.session) {
          localStorage.removeItem(DEMO_SESSION_KEY);
          setSession(data.session);
          setDemoPendingPhone(null);
          return { error: null };
        }
        if (error && !isDemoFallback) {
          return { error: new Error(error.message || 'Invalid verification code. Please check and try again.') };
        }
      } catch (err: any) {
        if (!isDemoFallback) {
          return { error: new Error('Network error verifying OTP. Please try again.') };
        }
      }
    }

    // 2. Local dev fallback ONLY (never active in production builds or for email accounts)
    if (import.meta.env.DEV && !isSupabaseConfigured && isDemoFallback && demoPendingPhone === target && !isEmail) {
      if (token !== '123456') {
        return { error: new Error('Dev OTP is 123456 (SMS provider not configured in Supabase)') };
      }
      const rawDigits = target.replace(/\D/g, '').slice(-12).padStart(12, '0');
      const demoUuid = `00000000-0000-4000-8000-${rawDigits}`;

      const demoUser: User = {
        id: demoUuid,
        app_metadata: { provider: 'phone' },
        user_metadata: { phone: target },
        aud: 'authenticated',
        created_at: new Date().toISOString(),
        phone: target,
      } as unknown as User;

      const mockSession = {
        access_token: 'demo-access-token',
        token_type: 'bearer',
        expires_in: 31536000,
        refresh_token: 'demo-refresh-token',
        user: demoUser,
      } as unknown as Session;

      localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(demoUser));
      setSession(mockSession);
      setDemoPendingPhone(null);
      setIsDemoFallback(false);
      return { error: null };
    }

    return { error: new Error('Unable to verify OTP. Please request a new code.') };
  }, [isDemoFallback, demoPendingPhone]);

  const formatAuthError = useCallback((rawMessage?: string, errorName?: string, fallback = 'Authentication failed. Please try again.') => {
    const lower = (rawMessage || '').toLowerCase();
    if (errorName === 'AbortError' || lower.includes('abort') || lower.includes('cancel')) {
      return `The request to ${SUPABASE_HOST_LABEL} timed out or was canceled. Check your internet connection and try again.`;
    }
    if (lower.includes('failed to fetch') || lower.includes('network')) {
      return `Unable to reach cloud auth server (${SUPABASE_HOST_LABEL}). The Supabase project may be paused or deleted — restore it in your Supabase Dashboard, configure another Supabase project below, or explore via Instant Demo Mode.`;
    }
    if (lower.includes('invalid login credentials')) {
      return 'Invalid email or password. If you haven’t created an account yet, switch to Sign Up. If you already registered, check your inbox for the verification link or click "Forgot / Reset Password?".';
    }
    if (lower.includes('email not confirmed')) {
      return 'Your email address is not verified yet. Please click the confirmation link sent to your inbox, then sign in.';
    }
    if (lower.includes('user already registered')) {
      return 'An account with this email already exists. Switch to Sign In or click "Forgot / Reset Password?".';
    }
    return rawMessage || fallback;
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    try {
      const cleanEmail = email.trim();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return { error: new Error('Please enter a valid email address.') };
      }
      if (!password) {
        return { error: new Error('Please enter your password.') };
      }
      if (!isSupabaseConfigured) {
        return { error: new Error('Cloud authentication is not configured in this environment. Configure a Supabase project below or use Instant Demo Mode.') };
      }
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        return { error: new Error(formatAuthError(error.message, error.name)) };
      }
      if (data?.session) {
        localStorage.removeItem(DEMO_SESSION_KEY);
        setSession(data.session);
        setIsDemoFallback(false);
      }
      return { error: null };
    } catch (err: any) {
      return { error: new Error(formatAuthError(err?.message, err?.name, 'Failed to sign in. Please try again.')) };
    }
  }, [formatAuthError]);

  const signUpWithPassword = useCallback(async (email: string, password: string) => {
    try {
      const cleanEmail = email.trim();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return { error: new Error('Please enter a valid email address.') };
      }
      if (!password || password.length < 6) {
        return { error: new Error('Password must be at least 6 characters.') };
      }
      if (!isSupabaseConfigured) {
        return { error: new Error('Cloud authentication is not configured in this environment. Configure a Supabase project below or use Instant Demo Mode.') };
      }
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
      });
      if (error) {
        return { error: new Error(formatAuthError(error.message, error.name)) };
      }
      // Supabase returns empty identities[] when mailer_autoconfirm is off and email already exists
      if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          error: new Error(
            'An account with this email already exists. Switch to Sign In, check your inbox for the verification link, or click "Forgot / Reset Password?".'
          ),
        };
      }
      if (data?.session) {
        localStorage.removeItem(DEMO_SESSION_KEY);
        setSession(data.session);
        setIsDemoFallback(false);
      }
      return { error: null, user: data?.user ?? null, hasSession: Boolean(data?.session) };
    } catch (err: any) {
      return { error: new Error(formatAuthError(err?.message, err?.name, 'Failed to create account. Please try again.')) };
    }
  }, [formatAuthError]);

  const sendPasswordReset = useCallback(async (email: string) => {
    try {
      const cleanEmail = email.trim();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return { error: new Error('Please enter your email address first.') };
      }
      if (!isSupabaseConfigured) {
        return { error: new Error('Cloud authentication is not configured in this environment. Configure a Supabase project below or use Instant Demo Mode.') };
      }
      const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/login` : undefined;
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, { redirectTo });
      if (error) {
        return { error: new Error(formatAuthError(error.message, error.name)) };
      }
      return { error: null };
    } catch (err: any) {
      return { error: new Error(formatAuthError(err?.message, err?.name, 'Failed to send password reset email.')) };
    }
  }, [formatAuthError]);

  const clearUrlRecoveryParam = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash.includes('type=recovery') || window.location.search.includes('type=recovery')) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const cancelRecovery = useCallback(() => {
    setIsPasswordRecovery(false);
    clearUrlRecoveryParam();
  }, [clearUrlRecoveryParam]);

  const updatePassword = useCallback(async (newPassword: string) => {
    try {
      if (!isSupabaseConfigured) {
        return { error: new Error('Cloud authentication is not configured in this environment.') };
      }
      if (!newPassword || newPassword.length < 6) {
        return { error: new Error('Password must be at least 6 characters.') };
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        return { error: new Error(formatAuthError(error.message, error.name)) };
      }
      setIsPasswordRecovery(false);
      clearUrlRecoveryParam();
      return { error: null };
    } catch (err: any) {
      return { error: new Error(formatAuthError(err?.message, err?.name, 'Failed to update password.')) };
    }
  }, [formatAuthError, clearUrlRecoveryParam]);

  const loginAsDemo = useCallback(() => {
    const demoUser: User = {
      id: '00000000-0000-4000-8000-000000000001',
      app_metadata: { provider: 'phone' },
      user_metadata: { phone: '+919876543210', name: 'Demo User' },
      aud: 'authenticated',
      created_at: new Date().toISOString(),
      phone: '+919876543210',
    } as unknown as User;

    localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(demoUser));
    setSession({
      access_token: 'demo-token',
      token_type: 'bearer',
      expires_in: 31536000,
      refresh_token: 'demo-refresh',
      user: demoUser,
    } as unknown as Session);
  }, []);

  const clearUserLocalCaches = useCallback((targetUserId?: string) => {
    try {
      localStorage.removeItem(DEMO_SESSION_KEY);
      const prefixes = targetUserId
        ? [`wealthos_v2_${targetUserId}_`, `wealthos_cooldown_wishlist_${targetUserId}`, `wealthos_upi_lite_per_txn_${targetUserId}`, `wealthos_upi_lite_balance_cap_${targetUserId}`, `wealthos_last_nightly_checkin_${targetUserId}`]
        : ['wealthos_v2_'];
      const legacySensitiveKeys = new Set([
        'wealthos_cooldown_wishlist',
        'wealthos_upi_lite_per_txn',
        'wealthos_upi_lite_balance_cap',
        'wealthos_last_nightly_checkin',
      ]);
      Object.keys(localStorage)
        .filter(k => legacySensitiveKeys.has(k) || prefixes.some(p => k.startsWith(p)))
        .forEach(k => localStorage.removeItem(k));
    } catch (_) {}
  }, []);

  const signOut = useCallback(async () => {
    const uid = session?.user?.id;
    try {
      await supabase.auth.signOut();
    } catch (_) {}
    clearUserLocalCaches(uid);
    setSession(null);
    setIsDemoFallback(false);
    setIsPasswordRecovery(false);
    clearUrlRecoveryParam();
  }, [session?.user?.id, clearUserLocalCaches, clearUrlRecoveryParam]);

  const deleteAllUserData = useCallback(async () => {
    if (!session?.user?.id) return { error: new Error('Not authenticated') };
    const userId = session.user.id;
    const isDemoUser = session.user.id.startsWith('00000000-0000-') || session.user.id.startsWith('usr_');

    if (!isDemoUser && isSupabaseConfigured) {
      // 1. Prefer server-side delete-account Edge Function which removes Storage objects,
      // PostgreSQL tables, AND auth.users permanently.
      let fnHandledDeletion = false;
      try {
        const { data: fnData, error: fnErr } = await supabase.functions.invoke('delete-account', {
          body: { confirm: 'DELETE_MY_ACCOUNT' },
        });
        if (!fnErr && fnData?.deleted) {
          fnHandledDeletion = true;
        } else if (fnErr) {
          const msg = (fnErr.message || '').toLowerCase();
          const status = (fnErr as any)?.context?.status;
          const isNotDeployed = status === 404 || msg.includes('404') || msg.includes('not found');
          if (!isNotDeployed) {
            return {
              error: new Error(`Account deletion failed: ${fnErr.message}. Local data preserved for recovery.`),
            };
          }
        }
      } catch (e: any) {
        const msg = (e?.message || '').toLowerCase();
        if (!msg.includes('404') && !msg.includes('not found')) {
          return {
            error: new Error(`Account deletion could not reach server: ${e?.message || 'network error'}. Local data preserved.`),
          };
        }
      }

      if (!fnHandledDeletion) {
        // Fallback when delete-account Edge Function is not yet deployed on older environments
        const failedTables: string[] = [];
        const tables = [
          'user_reconciliation_sessions',
          'user_net_worth_valuations',
          'life_event_attachments',
          'life_event_loan_offers',
          'life_event_funding_scenarios',
          'life_event_savings_allocations',
          'life_event_contributions',
          'life_event_payments',
          'life_event_expenses',
          'life_event_vendors',
          'life_event_category_budgets',
          'life_event_categories',
          'life_event_dates',
          'life_events',
          'mandates',
          'merchant_rules',
          'sinking_funds',
          'salary_cycles',
          'user_financial_profiles',
          'user_monthly_plans',
          'user_notifications',
          'user_journal_entries',
          'user_transactions',
          'user_budgets',
          'user_recurring_transactions',
          'user_chit_funds',
          'user_debts',
          'user_goals',
          'user_accounts',
          'user_categories',
          'user_settings',
          'backup_objects',
          'sync_metadata',
          'ai_usage',
          'profiles',
        ];

        for (const table of tables) {
          try {
            const { error } = await supabase.from(table).delete().eq('user_id', userId);
            if (error) {
              const isMissing =
                error.code === 'PGRST205' ||
                error.code === '42P01' ||
                error.message?.toLowerCase().includes('schema cache') ||
                error.message?.toLowerCase().includes('could not find the table') ||
                error.message?.toLowerCase().includes('does not exist');
              if (!isMissing) {
                console.error(`Failed to delete from ${table}:`, error.message);
                failedTables.push(`${table} (${error.message})`);
              }
            }
          } catch (e: any) {
            const msg = e?.message?.toLowerCase() || '';
            if (!msg.includes('schema cache') && !msg.includes('does not exist')) {
              failedTables.push(`${table} (${e?.message || 'network error'})`);
            }
          }
        }

        for (const bucketName of ['backups', 'event-attachments']) {
          try {
            const stack: string[] = [userId];
            while (stack.length > 0) {
              const prefix = stack.pop()!;
              let offset = 0;
              while (true) {
                const { data: files, error: listErr } = await supabase.storage.from(bucketName).list(prefix, { limit: 1000, offset });
                if (listErr) {
                  const isBucketNotFound = listErr.message?.toLowerCase().includes('bucket not found') || (listErr as any).statusCode === 404;
                  if (!isBucketNotFound) {
                    failedTables.push(`storage/${bucketName}/list (${listErr.message})`);
                  }
                  break;
                }
                if (!files || files.length === 0) break;
                const filePaths: string[] = [];
                for (const f of files) {
                  const fullPath = `${prefix}/${f.name}`;
                  if (f.id === null) stack.push(fullPath);
                  else filePaths.push(fullPath);
                }
                if (filePaths.length > 0) {
                  const { error: storageErr } = await supabase.storage.from(bucketName).remove(filePaths);
                  if (storageErr) {
                    failedTables.push(`storage/${bucketName}/remove (${storageErr.message})`);
                    break;
                  }
                }
                if (files.length < 1000) break;
                offset += files.length;
              }
            }
          } catch (storageErr: any) {
            failedTables.push(`storage/${bucketName} (${storageErr?.message || 'unexpected error'})`);
          }
        }

        if (failedTables.length > 0) {
          return {
            error: new Error(`Cloud deletion could not complete for: ${failedTables.join(', ')}. Local data preserved for recovery. Please retry.`),
          };
        }
      }
    }

    // Cloud records safely deleted (or demo user): now clear user-scoped local storage and sign out
    try {
      await supabase.auth.signOut();
    } catch (_) {}

    const keysToRemove = Object.keys(localStorage).filter(k => k.startsWith('wealthos') && k !== 'wealthos_theme');
    keysToRemove.forEach(k => localStorage.removeItem(k));
    setSession(null);
    setIsDemoFallback(false);
    setIsPasswordRecovery(false);
    clearUrlRecoveryParam();
    return { error: null };
  }, [session, clearUrlRecoveryParam]);

  return (
    <AuthContext.Provider value={{
      session,
      user: session?.user ?? null,
      loading,
      isDemo,
      isDemoFallback,
      isPasswordRecovery,
      signInWithOtp,
      verifyOtp,
      signInWithPassword,
      signUpWithPassword,
      sendPasswordReset,
      updatePassword,
      cancelRecovery,
      loginAsDemo,
      signOut,
      deleteAllUserData,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}

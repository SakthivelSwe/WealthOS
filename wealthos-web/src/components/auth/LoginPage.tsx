import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import {
  SUPABASE_URL_VALUE,
  SUPABASE_HOST_LABEL,
  hasCustomSupabaseConfig,
  setRuntimeSupabaseConfig,
  clearRuntimeSupabaseConfig,
} from '../../lib/supabase';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
  KeyRound,
  CheckCircle2,
  UserPlus,
  Server,
  ShieldCheck,
} from 'lucide-react';

export function LoginPage() {
  const {
    isPasswordRecovery,
    signInWithPassword,
    signUpWithPassword,
    sendPasswordReset,
    updatePassword,
    cancelRecovery,
    loginAsDemo,
  } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmSignUpPassword, setConfirmSignUpPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [customUrl, setCustomUrl] = useState(SUPABASE_URL_VALUE);
  const [customAnonKey, setCustomAnonKey] = useState('');
  const [serverConfigError, setServerConfigError] = useState('');

  const handleSaveServerConfig = () => {
    setServerConfigError('');
    try {
      setRuntimeSupabaseConfig(customUrl, customAnonKey);
      window.location.reload();
    } catch (err: any) {
      setServerConfigError(err?.message || 'Invalid Supabase configuration.');
    }
  };

  const handleResetServerConfig = () => {
    clearRuntimeSupabaseConfig();
    window.location.reload();
  };

  const switchMode = (signUp: boolean) => {
    setIsSignUp(signUp);
    setError('');
    setInfoMsg('');
    setConfirmSignUpPassword('');
  };

  const handlePasswordAuth = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address');
      return;
    }
    if (!password) {
      setError('Please enter your password');
      return;
    }
    if (isSignUp) {
      if (password.length < 6) {
        setError('Password must be at least 6 characters');
        return;
      }
      if (password !== confirmSignUpPassword) {
        setError('Passwords do not match');
        return;
      }
    }

    setLoading(true);
    if (isSignUp) {
      const result = await signUpWithPassword(cleanEmail, password);
      setLoading(false);
      if (result.error) {
        setError(result.error.message);
      } else if (result.hasSession) {
        setInfoMsg('Account created successfully! Welcome to WealthOS.');
      } else {
        setInfoMsg(
          `Account created! Please check ${cleanEmail} for the verification link (including spam), then sign in.`
        );
        setIsSignUp(false);
        setConfirmSignUpPassword('');
      }
    } else {
      const result = await signInWithPassword(cleanEmail, password);
      setLoading(false);
      if (result.error) {
        setError(result.error.message);
      }
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setInfoMsg('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter your email address above first, then click "Forgot Password?".');
      return;
    }
    setLoading(true);
    const result = await sendPasswordReset(cleanEmail);
    setLoading(false);
    if (result.error) {
      setError(result.error.message);
    } else {
      setInfoMsg(
        `Password reset link sent to ${cleanEmail}. Open that link in your email to set a new password.`
      );
    }
  };

  const handleCompleteRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    const result = await updatePassword(newPassword);
    setLoading(false);
    if (result.error) {
      setError(result.error.message);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        position: 'relative',
        zIndex: 10,
      }}
    >
      <div
        className="animate-pop"
        style={{
          width: '100%',
          maxWidth: 460,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-xl)',
          padding: '36px 32px',
          boxShadow: 'var(--shadow-lg)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Brand Header */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: 'linear-gradient(135deg, var(--accent-primary) 0%, var(--accent-secondary) 100%)',
              margin: '0 auto 14px auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 22px var(--accent-primary-dim)',
              color: '#FFFFFF',
              fontFamily: 'var(--font-outfit)',
              fontSize: '1.75rem',
              fontWeight: 800,
            }}
          >
            W
          </div>

          <h1
            style={{
              fontFamily: 'var(--font-outfit)',
              fontSize: '1.75rem',
              fontWeight: 800,
              letterSpacing: '-0.025em',
              color: 'var(--text-primary)',
            }}
          >
            WealthOS
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 4 }}>
            Private Personal Finance &amp; Encrypted Vault
          </p>
        </div>

        {isPasswordRecovery ? (
          <form onSubmit={handleCompleteRecovery}>
            <div style={{ marginBottom: 16, textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Set a new password for your WealthOS cloud account
            </div>
            <div className="form-group">
              <label htmlFor="recovery-password" className="form-label">New Password</label>
              <input
                id="recovery-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Min 6 characters"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                autoFocus
                style={{ fontFamily: 'var(--font-mono)' }}
              />
            </div>
            <div className="form-group">
              <label htmlFor="recovery-confirm" className="form-label">Confirm Password</label>
              <input
                id="recovery-confirm"
                type={showPassword ? 'text' : 'password'}
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                style={{ fontFamily: 'var(--font-mono)' }}
              />
            </div>
            {error && (
              <div role="alert" style={{ color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 14, textAlign: 'center', background: 'var(--accent-danger-dim)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
                {error}
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-lg" disabled={loading} style={{ width: '100%' }}>
              {loading ? <Loader2 size={18} className="spinner" /> : <><KeyRound size={16} /> Save Password &amp; Sign In</>}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={loading}
              onClick={cancelRecovery}
              style={{ width: '100%', marginTop: 8 }}
            >
              Cancel &amp; Return to Sign In
            </button>
          </form>
        ) : (
          <form onSubmit={handlePasswordAuth}>
            {/* Sign In / Sign Up Switcher */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
                padding: 4,
                background: 'var(--bg-secondary)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-color)',
                marginBottom: 18,
              }}
            >
              <button
                type="button"
                onClick={() => switchMode(false)}
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  background: !isSignUp ? 'var(--accent-primary)' : 'transparent',
                  color: !isSignUp ? '#FFFFFF' : 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  transition: 'all 0.15s ease',
                }}
              >
                <KeyRound size={14} /> Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode(true)}
                style={{
                  padding: '8px 10px',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  background: isSignUp ? 'var(--accent-primary)' : 'transparent',
                  color: isSignUp ? '#FFFFFF' : 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  transition: 'all 0.15s ease',
                }}
              >
                <UserPlus size={14} /> Sign Up
              </button>
            </div>

            <div className="form-group">
              <label htmlFor="login-email" className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Mail size={14} style={{ color: 'var(--accent-primary)' }} /> Email Address
              </label>
              <input
                id="login-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={e => setEmail(e.target.value)}
                autoFocus
              />
            </div>

            <div className="form-group">
              <label htmlFor="login-password" className="form-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Lock size={14} style={{ color: 'var(--accent-primary)' }} /> Password
                </span>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-tertiary)',
                    cursor: 'pointer',
                    fontSize: '0.76rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {showPassword ? <><EyeOff size={12} /> Hide</> : <><Eye size={12} /> Show</>}
                </button>
              </label>
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                placeholder={isSignUp ? 'Create password (min 6 chars)' : 'Enter your password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>

            {isSignUp && (
              <div className="form-group">
                <label htmlFor="login-confirm" className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Lock size={14} style={{ color: 'var(--accent-primary)' }} /> Confirm Password
                </label>
                <input
                  id="login-confirm"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Re-enter password"
                  value={confirmSignUpPassword}
                  onChange={e => setConfirmSignUpPassword(e.target.value)}
                />
              </div>
            )}

            {error && (
              <div role="alert" style={{ color: 'var(--accent-danger)', fontSize: '0.82rem', marginBottom: 14, textAlign: 'center', background: 'var(--accent-danger-dim)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
                {error}
              </div>
            )}

            {infoMsg && (
              <div style={{ color: 'var(--accent-mint)', fontSize: '0.82rem', marginBottom: 14, textAlign: 'center', background: 'var(--accent-mint-dim)', padding: '8px 12px', borderRadius: 'var(--radius-sm)' }}>
                {infoMsg}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              disabled={loading}
              style={{ width: '100%', marginBottom: 12 }}
            >
              {loading ? (
                <Loader2 size={18} className="spinner" />
              ) : isSignUp ? (
                <><UserPlus size={16} /> Create Account</>
              ) : (
                <><KeyRound size={16} /> Sign In</>
              )}
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => switchMode(!isSignUp)}
                style={{ background: 'none', border: 'none', color: 'var(--accent-primary)', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', padding: 0 }}
              >
                {isSignUp ? 'Already have an account? Sign In' : 'Need an account? Sign Up'}
              </button>
              {!isSignUp && (
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  disabled={loading}
                  style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.8rem', cursor: 'pointer', padding: 0 }}
                >
                  Forgot Password?
                </button>
              )}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '10px 12px',
                background: 'var(--accent-mint-dim)',
                borderRadius: 'var(--radius-md)',
                marginBottom: 18,
              }}
            >
              <ShieldCheck size={16} style={{ color: 'var(--accent-mint)', flexShrink: 0 }} />
              <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                <strong style={{ color: 'var(--text-primary)' }}>Private by Design</strong>: Row-level isolation in cloud and AES-GCM encrypted portable backups.
              </span>
            </div>

            <div style={{ position: 'relative', margin: '14px 0', textAlign: 'center' }}>
              <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'var(--border-color)' }} />
              <span style={{ position: 'relative', background: 'var(--bg-card)', padding: '0 12px', fontSize: '0.72rem', color: 'var(--text-tertiary)', letterSpacing: '0.06em', fontWeight: 600 }}>
                OR EXPLORE INSTANTLY
              </span>
            </div>

            <button
              type="button"
              className="btn btn-secondary btn-lg"
              onClick={loginAsDemo}
              style={{ width: '100%', marginBottom: 14 }}
            >
              <Sparkles size={16} style={{ color: 'var(--accent-primary)' }} /> Launch Instant Demo Mode
            </button>
          </form>
        )}

        {/* Cloud Server Endpoint Override */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, marginTop: 4 }}>
          <button
            type="button"
            onClick={() => { setShowServerConfig(!showServerConfig); setServerConfigError(''); }}
            style={{
              width: '100%',
              background: 'none',
              border: 'none',
              color: 'var(--text-tertiary)',
              fontSize: '0.75rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Server size={13} />
            <span>
              Cloud Host: <strong style={{ color: 'var(--text-secondary)' }}>{SUPABASE_HOST_LABEL}</strong>
              {hasCustomSupabaseConfig ? ' (Custom)' : ''} · {showServerConfig ? 'Hide' : 'Configure'}
            </span>
          </button>

          {showServerConfig && (
            <div style={{ marginTop: 12, padding: 12, background: 'var(--bg-secondary)', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)' }}>
              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label" style={{ fontSize: '0.72rem' }}>Supabase Project URL</label>
                <input
                  type="url"
                  placeholder="https://your-project.supabase.co"
                  value={customUrl}
                  onChange={e => setCustomUrl(e.target.value)}
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label" style={{ fontSize: '0.72rem' }}>Supabase Anon Public Key</label>
                <input
                  type="password"
                  placeholder="eyJhbGciOi..."
                  value={customAnonKey}
                  onChange={e => setCustomAnonKey(e.target.value)}
                  style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}
                />
              </div>
              {serverConfigError && (
                <div style={{ color: 'var(--accent-danger)', fontSize: '0.75rem', marginBottom: 8 }}>
                  {serverConfigError}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveServerConfig} style={{ flex: 1 }}>
                  Save &amp; Reconnect
                </button>
                {hasCustomSupabaseConfig && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={handleResetServerConfig}>
                    Reset Default
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

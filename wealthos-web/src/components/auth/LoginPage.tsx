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
  Mail, Lock, Eye, EyeOff, Loader2, Sparkles, KeyRound,
  CheckCircle2, UserPlus, Server, ShieldCheck
} from 'lucide-react';

export function LoginPage() {
  const {
    isPasswordRecovery,
    signInWithPassword,
    signUpWithPassword,
    signInWithOtp,
    verifyOtp,
    sendPasswordReset,
    updatePassword,
    loginAsDemo,
  } = useAuth();
  const [authTab, setAuthTab] = useState<'password' | 'otp'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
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
    if (isSignUp && password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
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
        setInfoMsg('Account created! Check your email inbox to confirm, or sign in via the Email OTP tab.');
      }
    } else {
      const result = await signInWithPassword(cleanEmail, password);
      setLoading(false);
      if (result.error) {
        setError(result.error.message);
      }
    }
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address');
      return;
    }

    setLoading(true);
    const result = await signInWithOtp(cleanEmail, true);
    setLoading(false);
    if (result.error) {
      setError(result.error.message);
    } else {
      setOtpSent(true);
      setInfoMsg(`Verification code & magic link sent to ${cleanEmail}. Check your inbox (and spam folder).`);
    }
  };

  const handleVerifyOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    const cleanCode = otpCode.trim();
    if (cleanCode.length < 6) {
      setError('Please enter the 6-digit verification code from your email.');
      return;
    }

    setLoading(true);
    const result = await verifyOtp(cleanEmail, cleanCode, true);
    setLoading(false);
    if (result.error) {
      setError(result.error.message);
    }
  };

  const handleForgotPassword = async () => {
    setError('');
    setInfoMsg('');
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter your email address above first, then click "Forgot / Set Password?".');
      return;
    }
    setLoading(true);
    const result = await sendPasswordReset(cleanEmail);
    setLoading(false);
    if (result.error) {
      setError(result.error.message);
    } else {
      setInfoMsg(`Password setup/reset link sent to ${cleanEmail}. Click the link in your email to set a new password.`);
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
      {/* 3D Glass Portal Card */}
      <div
        className="animate-pop"
        style={{
          width: '100%',
          maxWidth: 460,
          background: 'var(--bg-secondary, #131922)',
          backdropFilter: 'blur(36px) saturate(180%)',
          WebkitBackdropFilter: 'blur(36px) saturate(180%)',
          border: '1px solid var(--border-default, rgba(255, 255, 255, 0.12))',
          borderRadius: 'var(--radius-xl)',
          padding: '40px 32px',
          boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.8), 0 0 0 1px var(--border-subtle)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {/* Ambient Top Light Beam */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: '20%',
            right: '20%',
            height: 2,
            background: 'linear-gradient(90deg, transparent, var(--accent-forest, #10b981), transparent)',
            boxShadow: '0 0 8px rgba(16, 185, 129, 0.3)',
          }}
        />

        {/* Brand Orb & Heading */}
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: 18,
              background: 'linear-gradient(135deg, var(--accent-forest, #10b981) 0%, #059669 100%)',
              margin: '0 auto 16px auto',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 16px rgba(16, 185, 129, 0.25)',
              position: 'relative',
            }}
          >
            <span style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.8rem', fontWeight: 900, color: 'white' }}>
              W
            </span>
          </div>

          <h1
            style={{
              fontFamily: 'var(--font-outfit)',
              fontSize: '1.75rem',
              fontWeight: 800,
              letterSpacing: '-0.02em',
              background: 'linear-gradient(135deg, #ffffff 40%, #e2e8f0 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}
          >
            WealthOS
          </h1>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)', marginTop: 4 }}>
            Private Money Manager • Cloud Ledger & Android Sync
          </p>
        </div>

        {isPasswordRecovery ? (
          <form onSubmit={handleCompleteRecovery}>
            <div style={{ marginBottom: 16, textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              Set a new password for your WealthOS cloud account
            </div>
            <div className="form-group" style={{ marginBottom: 14 }}>
              <label className="form-label">New Password</label>
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Min 6 characters"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                autoFocus
                style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '0.95rem' }}
              />
            </div>
            <div className="form-group" style={{ marginBottom: 18 }}>
              <label className="form-label">Confirm Password</label>
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '0.95rem' }}
              />
            </div>
            {error && (
              <div style={{ color: 'var(--semantic-expense, #f43f5e)', fontSize: '0.82rem', marginBottom: 14, textAlign: 'center', background: 'rgba(244, 63, 94, 0.1)', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(244, 63, 94, 0.3)' }}>
                {error}
              </div>
            )}
            <button type="submit" className="btn btn-primary btn-lg" disabled={loading} style={{ width: '100%', marginBottom: 12 }}>
              {loading ? <Loader2 size={18} className="spinner" /> : <><KeyRound size={16} /> Save Password &amp; Continue</>}
            </button>
          </form>
        ) : (
        <form onSubmit={authTab === 'password' ? handlePasswordAuth : otpSent ? handleVerifyOtp : handleSendOtp}>
          {/* Auth Method Tabs (Password vs Email OTP parity with Android) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              padding: 4,
              background: 'rgba(255,255,255,0.04)',
              borderRadius: 10,
              border: '1px solid var(--border-subtle)',
              marginBottom: 18,
            }}
          >
            <button
              type="button"
              onClick={() => { setAuthTab('password'); setError(''); setInfoMsg(''); }}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                fontWeight: 700,
                background: authTab === 'password' ? 'rgba(16, 185, 129, 0.18)' : 'transparent',
                color: authTab === 'password' ? '#fff' : 'var(--text-tertiary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <KeyRound size={14} /> Password
            </button>
            <button
              type="button"
              onClick={() => { setAuthTab('otp'); setError(''); setInfoMsg(''); }}
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                border: 'none',
                cursor: 'pointer',
                fontSize: '0.8rem',
                fontWeight: 700,
                background: authTab === 'otp' ? 'rgba(16, 185, 129, 0.18)' : 'transparent',
                color: authTab === 'otp' ? '#fff' : 'var(--text-tertiary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <ShieldCheck size={14} /> Email OTP
            </button>
          </div>

          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Mail size={14} style={{ color: 'var(--accent-forest, #10b981)' }} /> Email Address
            </label>
            <input
              type="email"
              placeholder="your.email@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoFocus
              disabled={authTab === 'otp' && otpSent}
              style={{
                width: '100%',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.95rem',
              }}
            />
          </div>

          {authTab === 'password' ? (
            <div className="form-group" style={{ marginBottom: 20 }}>
              <label className="form-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Lock size={14} style={{ color: 'var(--accent-forest, #10b981)' }} /> Password
                </span>
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-tertiary)',
                    cursor: 'pointer',
                    fontSize: '0.75rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {showPassword ? <><EyeOff size={12} /> Hide</> : <><Eye size={12} /> Show</>}
                </button>
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder={isSignUp ? 'Choose a password (min 6 chars)' : 'Enter your password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                style={{
                  width: '100%',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.95rem',
                }}
              />
            </div>
          ) : otpSent ? (
            <div className="form-group" style={{ marginBottom: 20 }}>
              <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={14} style={{ color: 'var(--accent-forest, #10b981)' }} /> 6-Digit Email Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                placeholder="Enter 6-digit code from email"
                value={otpCode}
                onChange={e => setOtpCode(e.target.value)}
                autoFocus
                style={{
                  width: '100%',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '1.05rem',
                  letterSpacing: '0.15em',
                }}
              />
            </div>
          ) : null}

          {error && (
            <div style={{ color: 'var(--semantic-expense, #f43f5e)', fontSize: '0.82rem', marginBottom: 14, textAlign: 'center', background: 'rgba(244, 63, 94, 0.1)', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(244, 63, 94, 0.3)' }}>
              {error}
            </div>
          )}

          {infoMsg && (
            <div style={{ color: 'var(--semantic-income, #10b981)', fontSize: '0.82rem', marginBottom: 14, textAlign: 'center', background: 'rgba(16, 185, 129, 0.1)', padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(16, 185, 129, 0.3)' }}>
              {infoMsg}
            </div>
          )}

          {authTab === 'password' ? (
            <>
              <button
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={loading}
                style={{ width: '100%', marginBottom: 12 }}
              >
                {loading ? (
                  <Loader2 size={18} className="spinner" />
                ) : isSignUp ? (
                  <><UserPlus size={16} /> Create Account &amp; Sign In</>
                ) : (
                  <><KeyRound size={16} /> Sign In with Password</>
                )}
              </button>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => { setIsSignUp(!isSignUp); setError(''); setInfoMsg(''); }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-forest, #10b981)',
                    fontSize: '0.78rem',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Create one"}
                </button>
                {!isSignUp && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={loading}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-secondary)',
                      fontSize: '0.78rem',
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    Forgot / Set Password?
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <button
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={loading}
                style={{ width: '100%', marginBottom: 12 }}
              >
                {loading ? (
                  <Loader2 size={18} className="spinner" />
                ) : otpSent ? (
                  <><ShieldCheck size={16} /> Verify Code &amp; Sign In</>
                ) : (
                  <><Mail size={16} /> Send Email OTP / Magic Link</>
                )}
              </button>

              {otpSent && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 18 }}>
                  <button
                    type="button"
                    onClick={() => handleSendOtp()}
                    disabled={loading}
                    style={{ background: 'none', border: 'none', color: 'var(--accent-forest, #10b981)', fontSize: '0.78rem', cursor: 'pointer', padding: 0 }}
                  >
                    Resend code
                  </button>
                  <button
                    type="button"
                    onClick={() => { setOtpSent(false); setOtpCode(''); setError(''); setInfoMsg(''); }}
                    style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: '0.78rem', cursor: 'pointer', padding: 0 }}
                  >
                    Change email
                  </button>
                </div>
              )}
            </>
          )}

          {/* Seamless Android Hint */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 12px',
              background: 'rgba(16, 185, 129, 0.06)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(16, 185, 129, 0.2)',
              marginBottom: 20,
            }}
          >
            <CheckCircle2 size={16} style={{ color: 'var(--accent-forest, #10b981)', flexShrink: 0 }} />
            <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              <strong>Perfect Android Sync</strong>: Signed up on Android? Use the <strong>Email OTP</strong> tab with the same email (or set a password via Forgot / Set Password) to sync!
            </span>
          </div>

          <div style={{ position: 'relative', margin: '16px 0', textAlign: 'center' }}>
            <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'var(--border-subtle)' }} />
            <span style={{ position: 'relative', background: 'var(--bg-secondary, #131922)', padding: '0 12px', fontSize: '0.72rem', color: 'var(--text-tertiary)', letterSpacing: '0.08em' }}>
              OR EXPLORE INSTANTLY
            </span>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-lg"
            onClick={loginAsDemo}
            style={{ width: '100%', marginBottom: 16, borderColor: 'var(--border-default)', color: '#f1f5f9' }}
          >
            <Sparkles size={16} style={{ color: 'var(--accent-forest, #10b981)' }} /> Launch Instant Demo Mode
          </button>
        </form>
        )}

        {/* Cloud Server Endpoint Diagnostics & Optional Override */}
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
            <div style={{ marginTop: 12, padding: 12, background: 'rgba(255,255,255,0.03)', borderRadius: 10, border: '1px solid var(--border-subtle)' }}>
              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label" style={{ fontSize: '0.72rem' }}>Supabase Project URL</label>
                <input
                  type="url"
                  placeholder="https://your-project.supabase.co"
                  value={customUrl}
                  onChange={e => setCustomUrl(e.target.value)}
                  style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}
                />
              </div>
              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label" style={{ fontSize: '0.72rem' }}>Supabase Anon Public Key</label>
                <input
                  type="password"
                  placeholder="eyJhbGciOi..."
                  value={customAnonKey}
                  onChange={e => setCustomAnonKey(e.target.value)}
                  style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}
                />
              </div>
              {serverConfigError && (
                <div style={{ color: 'var(--semantic-expense, #f43f5e)', fontSize: '0.75rem', marginBottom: 8 }}>
                  {serverConfigError}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={handleSaveServerConfig}
                  style={{ flex: 1 }}
                >
                  Save &amp; Reconnect
                </button>
                {hasCustomSupabaseConfig && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleResetServerConfig}
                  >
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

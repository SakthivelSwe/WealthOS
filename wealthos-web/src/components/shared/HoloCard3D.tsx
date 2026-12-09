import { useState } from 'react';
import { formatMoney } from '../../types';
import { Wifi, Eye, EyeOff, RotateCw, ShieldCheck, ArrowUpRight } from 'lucide-react';

interface HoloCard3DProps {
  netWorth: number;
  liquidBalance: number;
  userName: string;
  currency: string;
  masked: boolean;
  onToggleMask: () => void;
  accountCount?: number;
}

export function HoloCard3D({
  netWorth,
  liquidBalance,
  userName,
  currency,
  masked,
  onToggleMask,
  accountCount,
}: HoloCard3DProps) {
  const [isFlipped, setIsFlipped] = useState(false);

  return (
    <div
      style={{
        perspective: '1200px',
        width: '100%',
        height: '100%',
        minHeight: 244,
      }}
    >
      <div
        onClick={() => setIsFlipped(f => !f)}
        role="button"
        tabIndex={0}
        aria-label="WealthOS Net Worth Vault Card. Press Enter or click to flip for security details."
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setIsFlipped(f => !f);
          }
        }}
        style={{
          width: '100%',
          height: 244,
          position: 'relative',
          transformStyle: 'preserve-3d',
          transform: `rotateY(${isFlipped ? 180 : 0}deg)`,
          transition: 'transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
          cursor: 'pointer',
        }}
      >
        {/* FRONT FACE */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'var(--radius-xl)',
            background: 'linear-gradient(135deg, #251B4D 0%, #1B2138 52%, #151A2A 100%)',
            border: '1px solid rgba(167, 139, 250, 0.28)',
            boxShadow: '0 18px 38px -12px rgba(16, 19, 29, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
            padding: '22px 24px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            backfaceVisibility: 'hidden',
            overflow: 'hidden',
          }}
        >
          {/* Subtle ambient radial accent */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: -60,
              right: -40,
              width: 220,
              height: 220,
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(121, 87, 232, 0.34) 0%, transparent 70%)',
              pointerEvents: 'none',
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              bottom: -70,
              left: -30,
              width: 200,
              height: 200,
              borderRadius: '50%',
              background: 'radial-gradient(circle, rgba(56, 217, 169, 0.16) 0%, transparent 70%)',
              pointerEvents: 'none',
            }}
          />

          {/* Top Row */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'relative', zIndex: 2 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: 'linear-gradient(135deg, #7957E8 0%, #A78BFA 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#FFFFFF',
                  fontFamily: 'var(--font-outfit)',
                  fontWeight: 800,
                  fontSize: '1rem',
                }}
              >
                W
              </div>
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 700, letterSpacing: '0.06em', color: '#F8FAFC', textTransform: 'uppercase' }}>
                  WealthOS <span style={{ color: '#A78BFA', fontWeight: 600 }}>Vault</span>
                </div>
                <div style={{ fontSize: '0.68rem', color: '#A1AABD' }}>
                  {accountCount !== undefined ? `${accountCount} active accounts` : 'Private Multi-Account Ledger'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleMask();
                }}
                aria-label={masked ? 'Show financial amounts' : 'Mask financial amounts'}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  borderRadius: 'var(--radius-pill)',
                  padding: '5px 10px',
                  color: '#F8FAFC',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: '0.72rem',
                  fontWeight: 600,
                }}
              >
                {masked ? <EyeOff size={12} /> : <Eye size={12} />}
                {masked ? 'Show' : 'Hide'}
              </button>
              <Wifi size={18} style={{ color: 'rgba(248, 250, 252, 0.55)', transform: 'rotate(90deg)' }} />
            </div>
          </div>

          {/* Middle: Net Worth */}
          <div style={{ position: 'relative', zIndex: 2 }}>
            <div style={{ fontSize: '0.7rem', letterSpacing: '0.09em', color: '#A1AABD', textTransform: 'uppercase', fontWeight: 600 }}>
              Total Net Worth
            </div>
            <div
              className="tabular-nums"
              style={{
                fontSize: 'clamp(1.65rem, 2.6vw, 2.1rem)',
                fontWeight: 800,
                fontFamily: 'var(--font-outfit)',
                letterSpacing: '-0.025em',
                color: '#FFFFFF',
                marginTop: 4,
              }}
            >
              {formatMoney(netWorth, currency, masked)}
            </div>
          </div>

          {/* Bottom Row */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', position: 'relative', zIndex: 2 }}>
            <div>
              <div style={{ fontSize: '0.64rem', color: '#A1AABD', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Vault Holder
              </div>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#F8FAFC', marginTop: 2 }}>
                {userName}
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.64rem', color: '#A1AABD', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                Available Liquid Balance
              </div>
              <div
                className="tabular-nums"
                style={{
                  fontSize: '0.96rem',
                  fontWeight: 700,
                  color: '#38D9A9',
                  fontFamily: 'var(--font-mono)',
                  marginTop: 2,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                {formatMoney(liquidBalance, currency, masked)}
                <ArrowUpRight size={14} />
              </div>
            </div>
          </div>

          <div
            style={{
              position: 'absolute',
              bottom: 7,
              left: '50%',
              transform: 'translateX(-50%)',
              fontSize: '0.62rem',
              color: 'rgba(161, 170, 189, 0.65)',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              pointerEvents: 'none',
            }}
          >
            <RotateCw size={9} /> Flip for security details
          </div>
        </div>

        {/* BACK FACE */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'var(--radius-xl)',
            background: 'linear-gradient(135deg, #171C29 0%, #10131D 100%)',
            border: '1px solid rgba(167, 139, 250, 0.25)',
            boxShadow: '0 18px 38px -12px rgba(16, 19, 29, 0.6)',
            transform: 'rotateY(180deg)',
            backfaceVisibility: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: '22px 24px',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.08em', color: '#A78BFA', textTransform: 'uppercase' }}>
              Security &amp; Ledger Integrity
            </span>
            <RotateCw size={14} style={{ color: '#A1AABD' }} />
          </div>

          <div
            style={{
              padding: '14px 16px',
              borderRadius: 'var(--radius-md)',
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
              <span style={{ color: '#A1AABD' }}>Arithmetic Engine</span>
              <span style={{ color: '#F8FAFC', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>Integer Paise (Zero-Float)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
              <span style={{ color: '#A1AABD' }}>Accounting Model</span>
              <span style={{ color: '#F8FAFC', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>Double-Entry Journal</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
              <span style={{ color: '#A1AABD' }}>Vault Encryption</span>
              <span style={{ color: '#38D9A9', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>AES-GCM + PBKDF2</span>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#38D9A9', fontSize: '0.75rem', fontWeight: 600 }}>
              <ShieldCheck size={15} /> Row-Level Security Active
            </div>
            <span style={{ color: '#727D91', fontSize: '0.7rem' }}>Click to flip front</span>
          </div>
        </div>
      </div>
    </div>
  );
}

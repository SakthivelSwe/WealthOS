import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { getCurrencyInfo } from '../../types';

/**
 * Shared pure-integer converter from minor units (e.g. paise) to an editable decimal string
 * without floating-point rounding or scientific notation.
 */
export function minorToInputValue(minor: number, currency: string): string {
  const safeMinor = Math.trunc(minor || 0);
  if (safeMinor === 0) return '';
  const unit = getCurrencyInfo(currency || 'INR').minorUnit;
  const neg = safeMinor < 0;
  const abs = Math.abs(safeMinor);
  if (unit === 0) return `${neg ? '-' : ''}${abs}`;
  const scale = 10 ** unit;
  const whole = Math.floor(abs / scale);
  const frac = String(abs % scale).padStart(unit, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/**
 * Registers an Escape key listener while `active` is true to close dialogs/drawers cleanly.
 */
export function useEscapeKey(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onEscape();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [active, onEscape]);
}

/**
 * Lightweight viewport hook to switch wide data tables to crisp card layouts on small phones.
 */
export function useIsMobile(maxWidthPx = 680): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(`(max-width: ${maxWidthPx}px)`).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(`(max-width: ${maxWidthPx}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, [maxWidthPx]);

  return isMobile;
}

export const responsiveGridStyle = (minColPx = 180, gap = 12): React.CSSProperties => ({
  display: 'grid',
  gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${minColPx}px), 1fr))`,
  gap,
});

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Accessible in-app confirmation dialog (replaces native window.confirm() per DESIGN_SYSTEM.md).
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = true,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEscapeKey(open && !busy, onCancel);

  if (!open) return null;

  return (
    <div className="modal-overlay" onClick={() => !busy && onCancel()}>
      <div
        className="modal-content"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="le-confirm-title"
        aria-describedby="le-confirm-desc"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: 430 }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: destructive ? 'var(--accent-danger-dim)' : 'var(--accent-primary-dim)',
                color: destructive ? 'var(--accent-danger)' : 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AlertTriangle size={18} />
            </div>
            <h2
              id="le-confirm-title"
              style={{ fontFamily: 'var(--font-outfit)', fontSize: '1.1rem', fontWeight: 800, margin: 0 }}
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            className="icon-pill-btn"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close confirmation dialog"
          >
            <X size={16} />
          </button>
        </div>

        <p
          id="le-confirm-desc"
          style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.5, margin: '0 0 20px 0' }}
        >
          {message}
        </p>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${destructive ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Canvas3DBackground() {
  return (
    <div
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 0,
        background:
          'radial-gradient(ellipse 70% 45% at 15% 0%, var(--accent-primary-dim), transparent 65%), radial-gradient(ellipse 55% 40% at 88% 12%, var(--accent-blue-dim), transparent 65%)',
      }}
    />
  );
}

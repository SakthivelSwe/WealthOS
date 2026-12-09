import { type ReactNode, type CSSProperties } from 'react';

interface Tilt3DCardProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  glare?: boolean;
  maxTilt?: number;
  scale?: number;
  onClick?: () => void;
}

/**
 * Clean FinTech Card wrapper (replaces heavy 3D tilt jitter for legibility
 * and precision while preserving existing prop API across screens).
 */
export function Tilt3DCard({
  children,
  className = '',
  style = {},
  onClick,
}: Tilt3DCardProps) {
  return (
    <div
      className={`fintech-card-wrap ${className}`}
      onClick={onClick}
      style={{
        position: 'relative',
        height: '100%',
        cursor: onClick ? 'pointer' : 'default',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

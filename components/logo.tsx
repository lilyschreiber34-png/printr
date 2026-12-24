// The Printr mark: a nozzle laying down layers, on a tile that runs from iris
// to violet, the two ends of the accent gradient.
import { useId, type CSSProperties } from 'react';

export function LogoMark({ size = 32, className, style }: { size?: number; className?: string; style?: CSSProperties }) {
  // Each copy of the mark on a page needs a gradient it can call its own.
  const id = `printr-mark-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className} style={style}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6366f1" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="58" height="58" rx="17" fill={`url(#${id})`} />
      <path d="M25 12h14l-7 10.5z" fill="#ffffff" />
      <rect x="17" y="27" width="30" height="7" rx="3.5" fill="#ffffff" opacity="0.45" />
      <rect x="17" y="37" width="30" height="7" rx="3.5" fill="#ffffff" opacity="0.7" />
      <rect x="17" y="47" width="30" height="7" rx="3.5" fill="#ffffff" />
    </svg>
  );
}

export function Wordmark({ className = '', onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <span className={`font-display font-bold tracking-tight ${className}`} style={{ fontSize: '1.3rem', lineHeight: 1 }}>
      <span className={onDark ? 'text-paper' : 'text-ink'}>Printr</span>
      <span className="text-iris">.</span>
    </span>
  );
}

export function Logo({ size = 32, withWordmark = true, href = '/', onDark = false, className = '' }: { size?: number; withWordmark?: boolean; href?: string; onDark?: boolean; className?: string }) {
  return (
    <a href={href} className={`inline-flex items-center gap-2.5 no-underline ${className}`} aria-label="Printr home">
      <LogoMark size={size} />
      {withWordmark && <Wordmark onDark={onDark} />}
    </a>
  );
}

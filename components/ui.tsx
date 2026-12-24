// Small building blocks used on every page. No client-side state here, so
// they work in server components too.
import Link from 'next/link';
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';

// --- Button -----------------------------------------------------------------

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-on-brand hover:bg-brand-hover shadow-brand',
  dark: 'bg-carbon text-paper hover:bg-carbon-deep',
  secondary: 'bg-surface text-ink border border-line-strong hover:border-ink-soft',
  ghost: 'text-ink-soft hover:bg-bg-soft hover:text-ink',
  danger: 'bg-danger-soft text-danger border border-danger/25 hover:bg-danger hover:text-white',
};

const SIZES: Record<Size, string> = {
  sm: 'h-10 px-3.5 text-sm',
  md: 'h-12 px-5 text-[0.95rem]',
  lg: 'h-14 px-7 text-lg',
};

const BASE =
  'items-center justify-center gap-2 rounded-full font-bold whitespace-nowrap transition select-none cursor-pointer disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] no-underline';

type ButtonProps = {
  variant?: Variant;
  size?: Size;
  href?: string;
  loading?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style'> &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'className' | 'style' | 'href'>;

export function Button({ variant = 'primary', size = 'md', href, loading, className = '', style, children, ...rest }: ButtonProps) {
  // A caller that decides when the button shows ("hidden sm:inline-flex") must win.
  const classes = `${/\bhidden\b/.test(className) ? '' : 'inline-flex'} ${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
  const inner = (
    <>
      {loading && <Spinner />}
      {children}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={classes} style={style} {...(rest as AnchorHTMLAttributes<HTMLAnchorElement>)}>
        {inner}
      </Link>
    );
  }
  return (
    <button type="button" className={classes} style={style} disabled={loading || rest.disabled} {...(rest as ButtonHTMLAttributes<HTMLButtonElement>)}>
      {inner}
    </button>
  );
}

// --- Surfaces -----------------------------------------------------------------

export function Card({ className = '', children, style }: { className?: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <div className={`card ${className}`} style={style}>
      {children}
    </div>
  );
}

export function Badge({ children, tone = 'neutral', className = '', dot = false }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'cool' | 'ok' | 'warn' | 'danger' | 'dark'; className?: string; dot?: boolean }) {
  const tones = {
    neutral: 'bg-bg-soft text-ink-soft border-line',
    brand: 'bg-brand-soft text-brand border-brand/20',
    cool: 'bg-cool-soft text-cool border-cool/20',
    ok: 'bg-ok-soft text-ok border-ok/20',
    warn: 'bg-warn-soft text-warn border-warn/20',
    danger: 'bg-danger-soft text-danger border-danger/20',
    dark: 'bg-carbon text-paper border-carbon',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold tracking-wide ${tones[tone]} ${className}`}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

// --- Forms ----------------------------------------------------------------------

export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-bold text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-sm font-semibold text-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs leading-relaxed text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export function Alert({ tone = 'info', children, className = '', title }: { tone?: 'info' | 'success' | 'warning' | 'danger'; children: ReactNode; className?: string; title?: string }) {
  const tones = {
    info: 'border-cool/25 bg-cool-soft text-ink',
    success: 'border-ok/25 bg-ok-soft text-ink',
    warning: 'border-warn/30 bg-warn-soft text-ink',
    danger: 'border-danger/25 bg-danger-soft text-ink',
  };
  const icons = { info: 'i', success: '✓', warning: '!', danger: '!' };
  return (
    <div className={`flex gap-3 rounded-xl border px-4 py-3 text-sm font-medium leading-relaxed ${tones[tone]} ${className}`} role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}>
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-extrabold" style={{ background: 'color-mix(in srgb, currentColor 22%, transparent)' }} aria-hidden="true">
        {icons[tone]}
      </span>
      <div className="min-w-0">
        {title && <p className="font-extrabold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

export function Progress({ value, className = '', label, tall = false, color = 'brand' }: { value: number; className?: string; label?: string; tall?: boolean; color?: 'brand' | 'cool' | 'ok' }) {
  const clamped = Math.max(0, Math.min(100, value));
  const fills = { brand: 'bg-gradient-to-r from-iris-deep to-violet', cool: 'bg-cool', ok: 'bg-ok' };
  return (
    <div className={`${tall ? 'h-3.5' : 'h-2.5'} w-full overflow-hidden rounded-full bg-bg-soft ring-1 ring-line ${className}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)} aria-label={label}>
      <div className={`h-full rounded-full transition-[width] duration-500 ${fills[color]}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} aria-hidden="true" />;
}

// --- Layout ------------------------------------------------------------------------

export function PageWidth({ children, className = '', wide = false }: { children: ReactNode; className?: string; wide?: boolean }) {
  return <div className={`mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8 ${wide ? 'max-w-[1440px]' : ''} ${className}`}>{children}</div>;
}

export function SectionTitle({ kicker, title, children, align = 'center' }: { kicker?: string; title: ReactNode; children?: ReactNode; align?: 'center' | 'left' }) {
  return (
    <div className={`space-y-3 ${align === 'center' ? 'text-center' : 'text-left'}`}>
      {kicker && <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-brand">{kicker}</p>}
      <h2 className="text-3xl font-extrabold text-ink sm:text-4xl">{title}</h2>
      {/* Plain text gets a paragraph; anything richer (lists, grids) is rendered as given. */}
      {typeof children === 'string' ? <p className={`max-w-2xl text-base text-ink-soft sm:text-lg ${align === 'center' ? 'mx-auto' : ''}`}>{children}</p> : children}
    </div>
  );
}

export function Money({ cents, className = '', muted = false }: { cents: number; className?: string; muted?: boolean }) {
  return (
    <span className={`tabular ${muted ? 'text-muted' : ''} ${className}`}>{new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100)}</span>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-soft text-2xl text-brand">{icon}</div>}
      <h3 className="text-xl font-extrabold text-ink">{title}</h3>
      {children && <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Avatar({ name, size = 36, tone = 'brand' }: { name: string; size?: number; tone?: 'brand' | 'dark' | 'cool' }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials = (parts.slice(0, 2).map((p) => p[0]).join('') || '?').toUpperCase();
  const tones = { brand: 'from-iris-deep to-violet text-white', dark: 'from-carbon to-[#1e2a4a] text-paper', cool: 'from-[#0369a1] to-[#0ea5e9] text-white' };
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-extrabold ${tones[tone]}`} style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">
      {initials}
    </span>
  );
}

/** A labelled value, the way measurements and prices are shown. */
export function Stat({ label, value, hint, className = '' }: { label: string; value: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <div className={`card px-4 py-3 ${className}`}>
      <p className="text-xs font-bold uppercase tracking-wider text-muted">{label}</p>
      <p className="tabular mt-0.5 text-2xl font-extrabold leading-tight text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

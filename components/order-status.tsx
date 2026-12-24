// How far along an order is. No state, so it works on the server or in the browser.
import { STATUS_FLOW, STATUS_LABEL, type OrderStatus } from '@/lib/order-flow';
import { Badge } from './ui';

type Tone = 'neutral' | 'brand' | 'cool' | 'ok' | 'warn' | 'danger' | 'dark';

const TONES: Record<OrderStatus, Tone> = {
  submitted: 'cool',
  designing: 'brand',
  awaiting_approval: 'warn',
  queued: 'cool',
  printing: 'brand',
  quality_check: 'brand',
  shipped: 'ok',
  delivered: 'ok',
  cancelled: 'danger',
};

/** The road an order travels, leaving out the design steps a shop order never needs. */
export function stepsFor(kind: 'product' | 'custom'): OrderStatus[] {
  return STATUS_FLOW.filter((step) => kind === 'custom' || !['designing', 'awaiting_approval'].includes(step));
}

export function StatusBadge({ status, dot = true, className = '' }: { status: OrderStatus; dot?: boolean; className?: string }) {
  return (
    <Badge tone={TONES[status] ?? 'neutral'} dot={dot} className={className}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

/**
 * The steps as a line of bars. The line under it names where the order is,
 * so it reads as well on a phone, where eight labels would not fit.
 */
export function StatusSteps({ status, kind }: { status: OrderStatus; kind: 'product' | 'custom' }) {
  const steps = stepsFor(kind);
  const at = steps.indexOf(status);
  return (
    <div>
      <ol className="flex items-center gap-1.5" aria-label="Progress">
        {steps.map((step, index) => {
          const cancelled = status === 'cancelled';
          const state = cancelled ? 'off' : index < at ? 'done' : index === at ? 'now' : 'todo';
          const fill =
            state === 'done' ? 'var(--ok)' : state === 'now' ? 'var(--brand)' : state === 'todo' ? 'color-mix(in srgb, var(--ink) 14%, transparent)' : 'color-mix(in srgb, var(--danger) 24%, transparent)';
          return (
            <li key={step} className="h-2.5 flex-1 rounded-full" style={{ background: fill }} aria-current={state === 'now' ? 'step' : undefined} title={STATUS_LABEL[step]}>
              <span className="sr-only">{STATUS_LABEL[step]}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-sm font-bold text-ink">
        {STATUS_LABEL[status]}
        {at >= 0 && (
          <span className="font-semibold text-muted">
            {' '}
            · step {at + 1} of {steps.length}
          </span>
        )}
      </p>
    </div>
  );
}

'use client';

// The forms on the settings page: name, email preferences, password, and the
// devices signed in. Each saves on its own and says what happened.
import { Laptop, LogOut, MonitorSmartphone } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Alert, Button, Field } from '@/components/ui';
import { ApiError, api, formatDate } from '@/lib/client';

interface Device {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  current: boolean;
}

/** Saves one form and keeps the server's answer. */
function useSave(path: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ problem?: { message: string; field?: string }; saved?: boolean }>({});

  async function save(body: unknown): Promise<boolean> {
    setBusy(true);
    setState({});
    try {
      await api(path, { body });
      setState({ saved: true });
      // The page is drawn again on the server, with what changed.
      router.refresh();
      return true;
    } catch (caught) {
      const field = caught instanceof ApiError ? caught.field : undefined;
      setState({ problem: { message: caught instanceof Error ? caught.message : 'Something went wrong. Try again.', field } });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, setBusy, state, save };
}

function Saved({ show, children }: { show: boolean; children: ReactNode }) {
  return show ? (
    <p className="text-sm font-bold text-ok" role="status">
      {children}
    </p>
  ) : null;
}

function Problem({ message }: { message?: string }) {
  return message ? <Alert tone="danger">{message}</Alert> : null;
}

export function ProfileForm({ name, initial }: { name: string; initial: string }) {
  const [value, setValue] = useState(name);
  const { busy, state, save } = useSave('/api/account/profile');
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save({ name: value });
      }}
    >
      <Field label="Your name" htmlFor="set-name" error={state.problem?.field === 'name' ? state.problem.message : null} hint="Shown on your orders and next to your messages.">
        <input id="set-name" className="field" autoComplete="name" maxLength={60} value={value} onChange={(event) => setValue(event.target.value)} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={busy} disabled={value.trim() === initial.trim()}>
          Save name
        </Button>
        <Saved show={!!state.saved}>Saved.</Saved>
      </div>
      <Problem message={state.problem?.field ? undefined : state.problem?.message} />
    </form>
  );
}

export function EmailForm({ email, verified, notifications }: { email: string; verified: boolean; notifications: boolean }) {
  const { busy, setBusy, state, save } = useSave('/api/account/email');
  const [resend, setResend] = useState('');
  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-ink-soft">
        <span className="font-bold text-ink">{email}</span>
        {verified ? <span className="ml-2 rounded-full bg-ok-soft px-2 py-0.5 text-xs font-bold text-ok">Confirmed</span> : null}
      </p>
      {!verified && (
        <div className="rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm leading-relaxed text-ink">
          The address is not confirmed yet, so emails may not arrive.
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await api<{ sent: boolean; reason?: string }>('/api/auth/resend', { body: {} });
                  setResend(result.sent ? 'Sent. Check the inbox, and the spam folder.' : result.reason ?? 'It was sent a moment ago.');
                } catch (caught) {
                  setResend(caught instanceof Error ? caught.message : 'It could not be sent.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Send the confirmation email again
            </Button>
            {resend && (
              <span className="text-sm font-semibold" role="status">
                {resend}
              </span>
            )}
          </div>
        </div>
      )}
      <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3 text-sm leading-relaxed text-ink">
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-brand" checked={notifications} disabled={busy} onChange={(event) => void save({ notifications: event.target.checked })} />
        <span>
          <span className="font-extrabold">Email me about my orders</span>
          <span className="block text-muted">Status changes, the design and price being ready, shipping, and new messages. Everything is always on this site as well.</span>
        </span>
      </label>
      <Saved show={!!state.saved}>{notifications ? 'You will get emails.' : 'Emails are off.'}</Saved>
      <Problem message={state.problem?.message} />
    </div>
  );
}

export function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [mismatch, setMismatch] = useState(false);
  const { busy, state, save } = useSave('/api/account/password');
  const field = (name: string) => (state.problem?.field === name ? state.problem.message : null);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        // Checked here so the two boxes can be compared before anything is sent.
        setMismatch(next !== again);
        if (next !== again) return;
        void save({ current, next });
      }}
    >
      <Field label="Current password" htmlFor="set-current" error={field('current')}>
        <input id="set-current" className="field" type="password" autoComplete="current-password" required maxLength={128} value={current} onChange={(event) => setCurrent(event.target.value)} />
      </Field>
      <Field label="New password" htmlFor="set-next" error={field('next')} hint="At least 8 characters. A short sentence is easy to remember and hard to guess.">
        <input id="set-next" className="field" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={next} onChange={(event) => setNext(event.target.value)} />
      </Field>
      <Field label="Once more" htmlFor="set-again" error={field('again') ?? (mismatch ? 'The two passwords do not match.' : null)}>
        <input id="set-again" className="field" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={again} onChange={(event) => setAgain(event.target.value)} />
      </Field>
      <p className="text-sm leading-relaxed text-muted">Every other device is signed out when the password changes.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={busy} disabled={!current || next.length < 8}>
          Change password
        </Button>
        <Saved show={!!state.saved}>Password changed.</Saved>
      </div>
      <Problem message={state.problem?.field ? undefined : state.problem?.message} />
    </form>
  );
}

export function DevicesForm({ initial }: { initial: Device[] }) {
  const { busy, state, save } = useSave('/api/account/sessions');
  const [devices, setDevices] = useState(initial);
  const icon = (name: string) => (/iphone|android/i.test(name) ? <MonitorSmartphone className="h-5 w-5" /> : <Laptop className="h-5 w-5" />);

  async function signOut(id: string) {
    const device = devices.find((d) => d.id === id);
    if (!(await save({ id }))) return;
    // Signing out this very device ends the session: back to the start. A whole new page, not a
    // move inside the shop, because the header and the tabs still belong to the signed-in shop.
    if (device?.current) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- on purpose: only a full load leaves every signed-in part behind
      window.location.assign('/');
      return;
    }
    setDevices((current) => current.filter((d) => d.id !== id));
  }

  return (
    <div className="space-y-4">
      <ul className="divide-y divide-line">
        {devices.map((device) => (
          <li key={device.id} className="flex flex-wrap items-center gap-3 py-3">
            <span className="text-ink-soft" aria-hidden="true">
              {icon(device.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-ink">
                {device.name}
                {device.current && <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand">This device</span>}
              </p>
              <p className="text-xs text-muted">
                Signed in {formatDate(device.createdAt)}
                {device.lastSeenAt && !device.current ? ` · last seen ${formatDate(device.lastSeenAt)}` : ''}
              </p>
            </div>
            <Button variant="ghost" size="sm" loading={busy} onClick={() => void signOut(device.id)} aria-label={`Sign out ${device.name}`}>
              <LogOut className="h-4 w-4" />
              Sign out
            </Button>
          </li>
        ))}
      </ul>
      {devices.length > 1 && (
        <Button variant="secondary" size="sm" loading={busy} onClick={() => void save({ everywhere: true }).then((ok) => ok && setDevices((current) => current.filter((d) => d.current)))}>
          Sign out every other device
        </Button>
      )}
      <Saved show={!!state.saved}>Done.</Saved>
      <Problem message={state.problem?.message} />
    </div>
  );
}

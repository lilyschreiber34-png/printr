'use client';

// The forms behind the sign-in pages: signing in, joining, the forgotten
// password, setting a new one, and the second factor.
import { Eye, EyeOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { ApiError, api } from '@/lib/client';
import { Alert, Button, Field } from '@/components/ui';

export type AuthMode = 'login' | 'signup' | 'forgot' | 'reset' | 'mfa';

const COPY: Record<AuthMode, { title: string; text: string; button: string }> = {
  login: { title: 'Welcome back', text: 'Sign in to follow your orders and talk to the maker.', button: 'Log in' },
  signup: { title: 'Create your account', text: 'One account for orders, quotes and the chat with your maker.', button: 'Create account' },
  forgot: { title: 'Forgot your password', text: 'Enter your email and we will send a link to set a new one.', button: 'Send the link' },
  reset: { title: 'Set a new password', text: 'At least 8 characters. Every other device will be signed out.', button: 'Save the password' },
  mfa: { title: 'Two-step check', text: 'Enter the 6-digit code from your authenticator app.', button: 'Sign in' },
};

export function AuthForm({ mode, next = '', token = '', email = '' }: { mode: AuthMode; next?: string; token?: string; email?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [done, setDone] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const copy = COPY[mode];

  async function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    const value = (key: string) => String(data.get(key) ?? '');
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        const result = await api<{ next: string; mfa?: boolean }>('/api/auth/login', { body: { email: value('email'), password: value('password'), next } });
        // The code page keeps the wanted page in its address, so it is not lost on the way.
        router.push(result.mfa ? `/mfa${next ? `?next=${encodeURIComponent(next)}` : ''}` : result.next || '/');
        router.refresh();
      } else if (mode === 'signup') {
        const result = await api<{ next: string }>('/api/auth/signup', { body: { name: value('name'), email: value('email'), password: value('password'), next } });
        router.push(result.next || '/');
        router.refresh();
      } else if (mode === 'forgot') {
        await api('/api/auth/forgot', { body: { email: value('email') } });
        setDone(true);
      } else if (mode === 'reset') {
        if (value('password') !== value('again')) throw new ApiError('The two passwords do not match.', 400, 'again');
        await api('/api/auth/reset', { body: { token, password: value('password') } });
        setDone(true);
      } else {
        await api<{ backup?: boolean }>('/api/auth/mfa', { body: { code: value('code') } });
        router.push(next || '/orders');
        router.refresh();
      }
    } catch (caught) {
      setError({ message: caught instanceof Error ? caught.message : 'Something went wrong. Try again.', field: caught instanceof ApiError ? caught.field : undefined });
    } finally {
      setBusy(false);
    }
  }

  const problem = (field: string) => (error?.field === field ? error.message : null);

  /** Leaves the half-finished sign-in and goes back to the first step. */
  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    router.push('/login');
    router.refresh();
  }

  if (done && mode === 'forgot') {
    return (
      <Alert tone="success" title="If that address has an account, the link is on its way">
        It expires in an hour. Check the spam folder too.{' '}
        <Link href="/login" className="font-bold text-brand underline">
          Back to signing in
        </Link>
      </Alert>
    );
  }
  if (done && mode === 'reset') {
    return (
      <Alert tone="success" title="Password saved">
        <Link href="/login" className="font-bold text-brand underline">
          Log in
        </Link>{' '}
        with the new password.
      </Alert>
    );
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      {mode === 'signup' && (
        <Field label="Your name" htmlFor="auth-name" error={problem('name')}>
          <input id="auth-name" name="name" className="field" autoComplete="name" required maxLength={60} />
        </Field>
      )}
      {(mode === 'login' || mode === 'signup' || mode === 'forgot') && (
        <Field label="Email" htmlFor="auth-email" error={problem('email')}>
          <input id="auth-email" name="email" type="email" className="field" autoComplete="email" inputMode="email" required defaultValue={email} />
        </Field>
      )}
      {(mode === 'login' || mode === 'signup' || mode === 'reset') && (
        <Field
          label={mode === 'reset' ? 'New password' : 'Password'}
          htmlFor="auth-password"
          error={problem('password')}
          hint={mode === 'signup' ? 'At least 8 characters. A short sentence is easy to remember and hard to guess.' : undefined}
        >
          <div className="relative">
            <input id="auth-password" name="password" type={showPassword ? 'text' : 'password'} className="field pr-12" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'login' ? undefined : 8} maxLength={128} />
            <button type="button" onClick={() => setShowPassword((s) => !s)} className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-muted hover:text-ink" aria-label={showPassword ? 'Hide the password' : 'Show the password'}>
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </Field>
      )}
      {mode === 'reset' && <Field label="Once more" htmlFor="auth-again" error={problem('again')}>
        <input id="auth-again" name="again" type={showPassword ? 'text' : 'password'} className="field" autoComplete="new-password" required minLength={8} maxLength={128} />
      </Field>}
      {mode === 'mfa' && (
        <Field label="Code" htmlFor="auth-code" error={problem('code')} hint="Lost the app? Any of the backup codes you wrote down works once, in place of the code.">
          <input id="auth-code" name="code" className="field text-center text-2xl font-extrabold tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" required minLength={6} maxLength={24} autoFocus />
        </Field>
      )}

      {error && !error.field && <Alert tone="danger">{error.message}</Alert>}

      <Button type="submit" size="lg" className="w-full" loading={busy}>
        {copy.button}
      </Button>

      {mode === 'login' && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link href="/signup" className="tap font-bold text-brand no-underline hover:underline">
            Create an account
          </Link>
          <Link href="/forgot-password" className="tap font-bold text-ink-soft no-underline hover:text-brand">
            Forgot password?
          </Link>
        </div>
      )}
      {mode === 'signup' && (
        <p className="text-center text-xs leading-relaxed text-muted">
          By creating an account you agree to the{' '}
          <Link href="/terms" className="text-brand underline">
            Terms
          </Link>{' '}
          and{' '}
          <Link href="/privacy" className="text-brand underline">
            Privacy policy
          </Link>
          .{' '}
          <Link href="/login" className="tap font-bold text-ink-soft no-underline hover:text-brand">
            Already have one? Log in
          </Link>
        </p>
      )}
      {mode === 'reset' && (
        <Link href="/forgot-password" className="tap w-full justify-center text-center text-sm font-bold text-brand no-underline hover:underline">
          Ask for a new link
        </Link>
      )}
      {mode === 'forgot' && (
        <Link href="/login" className="tap w-full justify-center text-center text-sm font-bold text-brand no-underline hover:underline">
          Back to signing in
        </Link>
      )}
      {mode === 'mfa' && (
        <button type="button" onClick={() => void signOut()} className="block w-full cursor-pointer text-center text-sm font-bold text-ink-soft hover:text-brand">
          Not you? Sign out
        </button>
      )}
    </form>
  );
}

/** The frame every sign-in page sits in. */
export function AuthShell({ mode, children }: { mode: AuthMode; children: ReactNode }) {
  const promise = mode === 'login' || mode === 'signup';
  return (
    <div className="glow min-h-[calc(100dvh-8rem)] py-10 sm:py-16">
      <div className="mx-auto w-full max-w-md px-4">
        <div className="card p-6 sm:p-8">
          <h1 className="text-3xl font-extrabold tracking-tight text-ink">{COPY[mode].title}</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{COPY[mode].text}</p>
          <div className="mt-6">{children}</div>
        </div>
        {promise && <p className="mt-4 text-center text-xs text-muted">Nothing is printed and nothing is charged until you approve the design and the price.</p>}
      </div>
    </div>
  );
}

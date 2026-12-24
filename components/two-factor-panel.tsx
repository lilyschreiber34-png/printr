'use client';

// The maker's second factor: an authenticator app. Set up once, with backup
// codes to write down; turning it off needs the password again.
import { Check, Download, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Field } from '@/components/ui';
import { ApiError, api } from '@/lib/client';

export function TwoFactorPanel({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [stage, setStage] = useState<'off' | 'show' | 'codes' | 'disable'>(enabled ? 'off' : 'show');
  const [secret, setSecret] = useState('');
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [backup, setBackup] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: string } | null>(null);

  async function begin() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api<{ secret: string; uri: string }>('/api/auth/two-factor', { body: { step: 'setup' } });
      setSecret(result.secret);
      // Drawn here, on this device: the secret never leaves the maker's browser to make the picture.
      const QRCode = (await import('qrcode')).default;
      setQr(await QRCode.toDataURL(result.uri, { margin: 1, width: 220, color: { dark: '#1b1d22', light: '#fffdf9' } }));
      setStage('show');
    } catch (caught) {
      setProblem({ message: caught instanceof Error ? caught.message : 'The set-up could not be started.' });
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await api<{ backupCodes: string[] }>('/api/auth/two-factor', { body: { step: 'confirm', code } });
      setBackup(result.backupCodes);
      setStage('codes');
    } catch (caught) {
      setProblem({ message: caught instanceof Error ? caught.message : 'That code did not work.', field: caught instanceof ApiError ? caught.field : undefined });
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setProblem(null);
    try {
      await api('/api/auth/two-factor', { body: { step: 'disable', password } });
      setPassword('');
      setStage('show');
      setQr('');
      setSecret('');
      router.refresh();
    } catch (caught) {
      setProblem({ message: caught instanceof Error ? caught.message : 'It could not be turned off.', field: caught instanceof ApiError ? caught.field : undefined });
    } finally {
      setBusy(false);
    }
  }

  if (stage === 'codes') {
    return (
      <div className="card space-y-4 p-5 sm:p-6">
        <p className="text-sm font-extrabold uppercase tracking-wider text-ok">Write these down now</p>
        <p className="text-sm leading-relaxed text-ink-soft">
          Each of these codes lets you in once if the phone with the authenticator app is lost. They are shown this one time only. Keep them with your passwords, on paper or in a password manager.
        </p>
        <ul className="grid gap-2 font-mono text-sm font-bold sm:grid-cols-2">
          {backup.map((one) => (
            <li key={one} className="tabular rounded-xl bg-surface-2 px-3 py-2 text-ink">
              {one}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              const text = `Printr maker backup codes\n\n${backup.join('\n')}\n\nEach works once, in place of the code from the authenticator app.\n`;
              const link = document.createElement('a');
              link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
              link.download = 'printr-backup-codes.txt';
              link.click();
              URL.revokeObjectURL(link.href);
            }}
          >
            <Download className="h-5 w-5" />
            Download as a text file
          </Button>
          <Button
            onClick={() => {
              setBackup([]);
              setStage('off');
              router.refresh();
            }}
          >
            <Check className="h-5 w-5" />
            I have kept them
          </Button>
        </div>
      </div>
    );
  }

  if (stage === 'show' && !qr) {
    return (
      <div className="card space-y-4 p-5 sm:p-6">
        <p className="text-sm leading-relaxed text-ink-soft">Signing in will ask for a six-digit code from an authenticator app on your phone (Google Authenticator, Authy, 1Password, or any other), after the password. That way a stolen password is not enough to reach the printers or the orders.</p>
        {problem && <Alert tone="danger">{problem.message}</Alert>}
        <Button loading={busy} onClick={() => void begin()}>
          <ShieldCheck className="h-5 w-5" />
          Set up two-factor login
        </Button>
      </div>
    );
  }

  if (stage === 'show') {
    return (
      <div className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-ink">1. Add the account to your authenticator app</h2>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code to scan with an authenticator app" width={180} height={180} className="h-44 w-44 shrink-0 rounded-xl bg-white p-1" />
          <div className="text-sm leading-relaxed text-ink-soft">
            <p>Scan the code with the app, or type the key in by hand:</p>
            <p className="mt-2 select-all break-all rounded-xl bg-surface-2 px-3 py-2 font-mono text-base font-bold text-ink">{secret}</p>
          </div>
        </div>
        <h2 className="text-lg font-extrabold text-ink">2. Enter the six-digit code the app shows</h2>
        <Field label="Code" htmlFor="twofactor-code" error={problem?.field === 'code' ? problem.message : null}>
          <input id="twofactor-code" className="field text-center text-2xl font-extrabold tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={24} value={code} onChange={(event) => setCode(event.target.value)} />
        </Field>
        {problem && problem.field !== 'code' && <Alert tone="danger">{problem.message}</Alert>}
        <Button loading={busy} disabled={code.trim().length < 6} onClick={() => void confirm()}>
          Confirm and finish
        </Button>
      </div>
    );
  }

  return (
    <div className="card space-y-4 p-5 sm:p-6">
      <p className="flex items-center gap-2 text-sm font-extrabold text-ok">
        <ShieldCheck className="h-5 w-5" /> Two-factor login is on.
      </p>
      <p className="text-sm leading-relaxed text-ink-soft">Every sign-in asks for a code from your authenticator app after the password. Keep the backup codes you wrote down somewhere safe.</p>
      {stage === 'disable' ? (
        <div className="space-y-3">
          <Field label="Your password" htmlFor="twofactor-password" error={problem?.field === 'password' ? problem.message : null} hint="Turning it off needs the password again, so a screen left open is not enough.">
            <input id="twofactor-password" type="password" className="field" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          {problem && problem.field !== 'password' && <Alert tone="danger">{problem.message}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" loading={busy} disabled={!password} onClick={() => void turnOff()}>
              Turn it off
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setStage('off');
                setPassword('');
                setProblem(null);
              }}
            >
              Leave it on
            </Button>
          </div>
        </div>
      ) : (
        <Button variant="secondary" onClick={() => setStage('disable')}>
          Turn it off
        </Button>
      )}
    </div>
  );
}

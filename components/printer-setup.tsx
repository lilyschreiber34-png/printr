'use client';

// Printers and the bridge connections that speak for them, for the maker.
//
// The shop never reaches a printer. A small program, the bridge, runs on a
// computer in the workshop and connects out to the shop with a token made
// here. This page makes those tokens, lists the printers with the ids the
// bridge settings need, and writes a settings file ready to copy.
import { Check, Copy, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CopyBox } from '@/components/copy-box';
import { Alert, Badge, Button, Field } from '@/components/ui';
import { ApiError, api, timeAgo } from '@/lib/client';
import { MATERIALS, MATERIAL_ORDER } from '@/lib/materials';
import type { BridgeToken, Printer, PrinterKind } from '@/lib/printers';
import { PRINTER_KIND_LABEL, PRINTER_STATE_LABEL, PRINTER_STATE_TONE } from '@/lib/printing-shared';

interface Setup {
  printers: Printer[];
  bridges: BridgeToken[];
}

const KINDS: PrinterKind[] = ['octoprint', 'moonraker', 'prusalink', 'simulator'];

const HELP: Record<PrinterKind, string> = {
  octoprint: 'OctoPrint on a Raspberry Pi or a computer next to the printer. Its web address and the application key from its connection settings.',
  moonraker: 'A printer run by Klipper, with Moonraker speaking for it (Mainsail or Fluidd). Its web address.',
  prusalink: 'A Prusa printer on the network, spoken to by PrusaLink. Its address and the name and password set on the printer.',
  simulator: 'No printer at all: the bridge pretends, so the whole dashboard can be tried safely.',
};

/** The settings file for the bridge, filled in as far as this page knows. */
function settingsFile(appUrl: string, secret: string | null, printers: Printer[]) {
  return JSON.stringify(
    {
      server: appUrl,
      token: secret ?? 'PASTE THE BRIDGE TOKEN HERE',
      printers: printers.map((printer) => ({
        id: printer.id,
        name: printer.name,
        kind: printer.kind,
        ...(printer.kind === 'prusalink' ? { url: 'http://192.168.1.50', username: 'maker', password: 'the password set on the printer' } : printer.kind === 'simulator' ? { simulate: { minutes: 3 } } : { url: 'http://192.168.1.50', key: 'the application key', camera: 'http://192.168.1.50/webcam/?action=snapshot' }),
      })),
      slicer: {
        command: 'C:/Program Files/PrusaSlicer/prusa-slicer-console.exe',
        family: 'prusaslicer',
        profileFile: 'C:/Users/you/Documents/My profiles/0.40mm standard.ini',
      },
    },
    null,
    2,
  );
}

export function PrinterSetup({ initial, appUrl }: { initial: Setup; appUrl: string }) {
  const [printers, setPrinters] = useState(initial.printers);
  const [bridges, setBridges] = useState(initial.bridges);
  const [secret, setSecret] = useState<string | null>(null);
  const [secretFor, setSecretFor] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [addingBridge, setAddingBridge] = useState(false);
  const [bridgeName, setBridgeName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [showWithdrawn, setShowWithdrawn] = useState(false);

  async function run(key: string, work: () => Promise<string | void>) {
    setBusy(key);
    setProblem(null);
    setNote(null);
    try {
      const said = await work();
      if (said) setNote(said);
    } catch (caught) {
      setProblem(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : 'That did not work. Try again.');
    } finally {
      setBusy(null);
    }
  }

  const liveBridges = bridges.filter((b) => !b.revokedAt);
  const withdrawn = bridges.length - liveBridges.length;

  return (
    <div className="space-y-10">
      {problem && (
        <Alert tone="danger">
          <span className="font-bold">Not done.</span> {problem}
        </Alert>
      )}
      {note && <Alert tone="success">{note}</Alert>}

      {/* --- The bridge connections ---------------------------------------------------------------------------- */}
      <section aria-labelledby="bridges-title">
        <h2 id="bridges-title" className="text-2xl font-extrabold text-ink">
          The bridge program
        </h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-ink-soft">
          The shop never reaches your printers. The bridge is a small program that runs on a computer in the workshop, next to them. It connects out to the shop with a token made here, reads each
          printer, and carries out what you ask from the dashboard. No printer needs to be reachable from the internet, and none ever is.
        </p>

        <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="card space-y-3 p-5">
            <h3 className="text-lg font-extrabold text-ink">Connections</h3>
            <p className="text-xs leading-relaxed text-muted">One for each computer that runs the bridge. A token is shown once, when it is made: the shop keeps only a hash of it.</p>
            <ul className="divide-y divide-line">
              {bridges
                .filter((bridge) => showWithdrawn || !bridge.revokedAt)
                .map((bridge) => (
                  <li key={bridge.id} className={`flex flex-wrap items-center gap-2 py-3 ${bridge.revokedAt ? 'opacity-60' : ''}`}>
                    <div className="min-w-0 flex-1">
                      <p className="font-extrabold text-ink">{bridge.name}</p>
                      <p className="text-xs text-muted">{bridge.revokedAt ? 'Withdrawn' : bridge.lastUsedAt ? `Last used ${timeAgo(bridge.lastUsedAt)}` : 'Never used yet'} · {bridge.printers} printer{bridge.printers === 1 ? '' : 's'}</p>
                    </div>
                    {!bridge.revokedAt && (
                      <Button size="sm" variant="ghost" disabled={busy === `revoke-${bridge.id}`} onClick={() => run(`revoke-${bridge.id}`, async () => setBridges((await api<{ bridges: BridgeToken[] }>(`/api/admin/bridges/${bridge.id}`, { method: 'DELETE' })).bridges))}>
                        <Trash2 className="h-4 w-4" /> Withdraw
                      </Button>
                    )}
                  </li>
                ))}
              {bridges.length === 0 && <li className="py-3 text-sm text-ink-soft">None yet.</li>}
            </ul>
            {/* Withdrawn connections are history: counted, and shown only when asked for. */}
            {withdrawn > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setShowWithdrawn((on) => !on)}>
                {showWithdrawn ? 'Hide withdrawn connections' : `${withdrawn} withdrawn connection${withdrawn === 1 ? '' : 's'}`}
              </Button>
            )}

            {secret && (
              <div className="space-y-2 rounded-2xl bg-ok-soft/50 p-4">
                <p className="text-sm font-extrabold text-ink">The token for “{secretFor}”. Copy it now: it is not shown again.</p>
                <CopyBox text={secret} />
              </div>
            )}

            {!addingBridge ? (
              <Button variant="secondary" onClick={() => setAddingBridge(true)}>
                <Plus className="h-4 w-4" /> New connection
              </Button>
            ) : (
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = bridgeName.trim();
                  if (!name) return;
                  void run('make-bridge', async () => {
                    const made = await api<{ secret: string; bridge: BridgeToken }>('/api/admin/bridges', { body: { name } });
                    setBridges((now) => [...now, made.bridge]);
                    setSecret(made.secret);
                    setSecretFor(name);
                    setAddingBridge(false);
                    setBridgeName('');
                  });
                }}
              >
                <Field label="Name this connection" hint="The computer it runs on, such as “Workshop PC”.">
                  <input className="field" value={bridgeName} onChange={(event) => setBridgeName(event.target.value)} maxLength={60} required autoFocus />
                </Field>
                <div className="flex gap-2">
                  <Button type="submit" loading={busy === 'make-bridge'}>
                    Make the token
                  </Button>
                  <Button variant="ghost" onClick={() => setAddingBridge(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>

          <div className="card space-y-3 p-5">
            <h3 className="text-lg font-extrabold text-ink">Set up the computer</h3>
            <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-ink-soft">
              <li>Copy the project&rsquo;s <code className="rounded bg-bg-soft px-1">bridge</code> folder to that computer. It needs Node 20 or newer and nothing else.</li>
              <li>
                Save the text below as <code className="rounded bg-bg-soft px-1">bridge/printr-bridge.local.json</code>, and fill in each printer&rsquo;s address and key. The ids are the ones from your printers below.
              </li>
              <li>
                Start it with <code className="rounded bg-bg-soft px-1">node bridge/printr-bridge.mjs</code> and leave it running. Within a few seconds the printers show as answering on the{' '}
                <Link href="/admin/prints" className="text-brand no-underline hover:underline">
                  dashboard
                </Link>
                .
              </li>
            </ol>
            <CopyBox text={settingsFile(appUrl, secret, printers)} />
            <p className="text-xs leading-relaxed text-muted">
              To slice on that computer, point <code className="rounded bg-bg-soft px-1">slicer.command</code> at PrusaSlicer or OrcaSlicer and <code className="rounded bg-bg-soft px-1">profileFile</code> at a profile you saved from it. Without a slicer, name a G-code file already on the printer when you approve a job.
            </p>
          </div>
        </div>
      </section>

      {/* --- The printers ----------------------------------------------------------------------------------------- */}
      <section aria-labelledby="printers-title">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="printers-title" className="text-2xl font-extrabold text-ink">
              Printers
            </h2>
            <p className="mt-1 text-sm text-ink-soft">What each one is, and which connection may speak for it.</p>
          </div>
          <Button variant="secondary" onClick={() => setAdding(true)} disabled={adding}>
            <Plus className="h-4 w-4" /> Add a printer
          </Button>
        </div>

        {adding && (
          <PrinterForm
            title="A new printer"
            bridges={liveBridges}
            busy={busy === 'add-printer'}
            onCancel={() => setAdding(false)}
            onSave={(input) =>
              run('add-printer', async () => {
                const made = await api<{ printer: Printer }>('/api/admin/printers', { body: input });
                setPrinters((now) => [...now, made.printer]);
                setAdding(false);
                return `“${made.printer.name}” is added. Its id, for the bridge settings, is on its card.`;
              })
            }
          />
        )}

        {printers.length === 0 && !adding && <p className="mt-4 rounded-2xl border border-dashed border-line-strong p-6 text-center text-sm text-ink-soft">No printers yet. Add the first one.</p>}

        <ul className="mt-4 grid gap-4 lg:grid-cols-2">
          {printers.map((printer) =>
            editing === printer.id ? (
              <li key={printer.id}>
                <PrinterForm
                  title={`Change “${printer.name}”`}
                  printer={printer}
                  bridges={liveBridges}
                  busy={busy === 'save-printer'}
                  onCancel={() => setEditing(null)}
                  onSave={(input) =>
                    run('save-printer', async () => {
                      const saved = await api<{ printer: Printer }>(`/api/admin/printers/${printer.id}`, { body: input, method: 'PATCH' });
                      setPrinters((now) => now.map((p) => (p.id === printer.id ? saved.printer : p)));
                      setEditing(null);
                    })
                  }
                />
              </li>
            ) : (
              <li key={printer.id} className="card space-y-3 p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="mr-auto text-lg font-extrabold text-ink">{printer.name}</h3>
                  <Badge tone={PRINTER_STATE_TONE[printer.state]} dot>
                    {PRINTER_STATE_LABEL[printer.state]}
                  </Badge>
                </div>
                <p className="text-sm leading-relaxed text-ink-soft">
                  {printer.model ? `${printer.model} · ` : ''}
                  {PRINTER_KIND_LABEL[printer.kind]}
                  <br />
                  Bed {printer.bedMm.x} × {printer.bedMm.y} × {printer.bedMm.z} mm · {printer.nozzleMm} mm nozzle
                  <br />
                  {printer.materials.length ? printer.materials.map((m) => MATERIALS[m as keyof typeof MATERIALS]?.label ?? m).join(', ') : 'Any material'}
                  {' · '}
                  {printer.bridgeId ? `Only the connection “${bridges.find((b) => b.id === printer.bridgeId)?.name ?? 'withdrawn'}” speaks for it` : 'Any connection may speak for it'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-lg bg-bg-soft px-2 py-1 font-mono text-xs text-ink">{printer.id}</code>
                  <CopyButton text={printer.id} label="Copy id" />
                  <Button size="sm" variant="secondary" onClick={() => setEditing(printer.id)} disabled={busy !== null}>
                    Change
                  </Button>
                  {removing === printer.id ? (
                    <>
                      <Button
                        size="sm"
                        variant="danger"
                        loading={busy === 'remove-printer'}
                        onClick={() =>
                          run('remove-printer', async () => {
                            await api(`/api/admin/printers/${printer.id}`, { method: 'DELETE' });
                            setPrinters((now) => now.filter((p) => p.id !== printer.id));
                            setRemoving(null);
                            return `“${printer.name}” is removed.`;
                          })
                        }
                      >
                        Yes, remove it
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(null)}>
                        Keep it
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRemoving(printer.id)} disabled={busy !== null}>
                      Remove
                    </Button>
                  )}
                </div>
              </li>
            ),
          )}
        </ul>
      </section>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="tap inline-flex items-center gap-1.5 rounded-lg px-2 text-xs font-bold text-brand hover:bg-brand-soft"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

// --- The form for one printer -------------------------------------------------------------------------------

interface PrinterFields {
  name: string;
  kind: PrinterKind;
  model: string | null;
  bedMm: { x: number; y: number; z: number };
  nozzleMm: number;
  materials: string[];
  bridgeId: string | null;
}

function PrinterForm({ title, printer, bridges, busy, onCancel, onSave }: { title: string; printer?: Printer; bridges: BridgeToken[]; busy: boolean; onCancel: () => void; onSave: (input: PrinterFields) => Promise<void> }) {
  // A fixed id rather than React's: this form is the only one of its kind on the page, and React's numbering of a sole-child component has been seen to differ between the server and the browser.
  const id = `printer-form-${printer?.id ?? 'new'}`;
  const [name, setName] = useState(printer?.name ?? '');
  const [kind, setKind] = useState<PrinterKind>(printer?.kind ?? 'octoprint');
  const [model, setModel] = useState(printer?.model ?? '');
  const [bed, setBed] = useState({ x: String(printer?.bedMm.x ?? 220), y: String(printer?.bedMm.y ?? 220), z: String(printer?.bedMm.z ?? 250) });
  const [nozzle, setNozzle] = useState(String(printer?.nozzleMm ?? 0.4));
  const [materials, setMaterials] = useState<string[]>(printer?.materials ?? ['pla']);
  const [bridgeId, setBridgeId] = useState(printer?.bridgeId ?? '');

  const submit = () =>
    onSave({
      name: name.trim(),
      kind,
      model: model.trim() || null,
      bedMm: { x: Number(bed.x), y: Number(bed.y), z: Number(bed.z) },
      nozzleMm: Number(nozzle),
      materials,
      bridgeId: bridgeId || null,
    });

  return (
    <form
      className="card space-y-4 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <h3 className="text-lg font-extrabold text-ink">{title}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor={`${id}-name`}>
          <input id={`${id}-name`} className="field" value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required />
        </Field>
        <Field label="Model" hint="Optional, such as “Prusa MK4S”." htmlFor={`${id}-model`}>
          <input id={`${id}-model`} className="field" value={model} onChange={(event) => setModel(event.target.value)} maxLength={80} />
        </Field>
      </div>
      <Field label="What software runs it" hint={HELP[kind]} htmlFor={`${id}-kind`}>
        <select id={`${id}-kind`} className="field" value={kind} onChange={(event) => setKind(event.target.value as PrinterKind)}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {PRINTER_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </Field>
      <fieldset className="grid gap-4 sm:grid-cols-4">
        <legend className="mb-2 text-sm font-bold text-ink">Print bed, in millimetres</legend>
        <Field label="Across (X)" htmlFor={`${id}-x`}>
          <input id={`${id}-x`} className="field" inputMode="decimal" value={bed.x} onChange={(event) => setBed({ ...bed, x: event.target.value })} required />
        </Field>
        <Field label="Deep (Y)" htmlFor={`${id}-y`}>
          <input id={`${id}-y`} className="field" inputMode="decimal" value={bed.y} onChange={(event) => setBed({ ...bed, y: event.target.value })} required />
        </Field>
        <Field label="Tall (Z)" htmlFor={`${id}-z`}>
          <input id={`${id}-z`} className="field" inputMode="decimal" value={bed.z} onChange={(event) => setBed({ ...bed, z: event.target.value })} required />
        </Field>
        <Field label="Nozzle size" htmlFor={`${id}-nozzle`}>
          <input id={`${id}-nozzle`} className="field" inputMode="decimal" value={nozzle} onChange={(event) => setNozzle(event.target.value)} required />
        </Field>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-bold text-ink">Materials it is set up to print</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {MATERIAL_ORDER.map((m) => {
            const on = materials.includes(m);
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                onClick={() => setMaterials((now) => (on ? now.filter((x) => x !== m) : [...now, m]))}
                className={`tap rounded-full border px-3 text-sm font-bold ${on ? 'border-brand bg-brand-soft text-brand' : 'border-line-strong text-ink-soft hover:border-ink-soft'}`}
              >
                {MATERIALS[m].label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <Field label="Which connection speaks for it" hint="Leave open to let any of them. A printer by its own computer is safest tied to that one." htmlFor={`${id}-bridge`}>
        <select id={`${id}-bridge`} className="field" value={bridgeId} onChange={(event) => setBridgeId(event.target.value)}>
          <option value="">Any connection</option>
          {bridges.map((bridge) => (
            <option key={bridge.id} value={bridge.id}>
              {bridge.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>
          Save
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}


// Only on this computer: everything needed to try the print dashboard without
// a printer, on one page. A pretend printer and a fresh bridge token are made
// here, and the one command that starts the bridge is ready to copy. Not part
// of a live shop.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CopyBox } from '@/components/copy-box';
import { Button, PageWidth } from '@/components/ui';
import { getUser, isMaker } from '@/lib/auth';
import { env } from '@/env';
import { addPrinter, createBridgeToken, listBridgeTokens, listPrinters, revokeBridgeToken, updatePrinter } from '@/lib/printers';

export const metadata: Metadata = { title: 'Trying the printers', robots: { index: false, follow: false } };

const BRIDGE_NAME = 'Pretend printer bridge';

export default async function PrintingSetupPage() {
  const user = await getUser();
  if (env.isProd || !user || !isMaker(user)) notFound();

  // The shop keeps only a hash of each token, so its words are shown once, when it is made. Every
  // visit makes a new one for the pretend printer and withdraws the last, so this page always has a token that works.
  for (const bridge of (await listBridgeTokens()).filter((b) => b.name === BRIDGE_NAME && !b.revokedAt)) await revokeBridgeToken(bridge.id);
  const made = await createBridgeToken(BRIDGE_NAME);
  const details = { name: 'Pretend printer', kind: 'simulator' as const, model: 'Simulated, no hardware', bedMm: { x: 220, y: 220, z: 250 }, nozzleMm: 0.4, materials: ['pla', 'petg'] };
  const existing = (await listPrinters()).find((p) => p.kind === 'simulator');
  const printer = existing ? await updatePrinter(existing.id, { ...details, name: existing.name }, made.token.id) : await addPrinter(details, made.token.id);
  if (!printer) notFound();

  const command = `npm run bridge -- --simulate --server ${env.appUrl} --token ${made.secret} --printer ${printer.id}`;
  const troubled = `npm run bridge -- --simulate --server ${env.appUrl} --token ${made.secret} --printer ${printer.id} --fault hot`;

  return (
    <PageWidth className="py-8 sm:py-12">
      <p className="text-sm font-extrabold uppercase tracking-wider text-muted">Only on this computer</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Trying the printers without a printer</h1>
      <p className="mt-2 max-w-2xl leading-relaxed text-ink-soft">
        The shop never talks to a printer itself. A small program, the bridge, runs on the maker&rsquo;s computer and does. For trying things out it can pretend to be a printer: one that heats, prints each job in
        about three minutes and sends pictures as it goes.
      </p>

      <ol className="mt-8 max-w-3xl space-y-6">
        <li className="card p-5">
          <h2 className="text-lg font-extrabold text-ink">
            <span className="mr-2 text-brand">1.</span>Start the pretend printer
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">In a terminal, at the project folder. Leave it running while you try things.</p>
          <div className="mt-3">
            <CopyBox text={command} />
          </div>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            To see an alert fire, start it with a fault instead: the nozzle runs too hot a third of the way into a print.
          </p>
          <div className="mt-2">
            <CopyBox text={troubled} />
          </div>
        </li>
        <li className="card p-5">
          <h2 className="text-lg font-extrabold text-ink">
            <span className="mr-2 text-brand">2.</span>Queue something to print
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">
            As a buyer, order something from the shop and pay for it (no card is needed here). Then open the order as the maker and send it to {printer.name}.
          </p>
          <Button href="/shop" variant="secondary" className="mt-3">
            Go to the shop
          </Button>
        </li>
        <li className="card p-5">
          <h2 className="text-lg font-extrabold text-ink">
            <span className="mr-2 text-brand">3.</span>Watch it on the dashboard
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">Approve the job, confirm the bed is clear, and the bridge starts it. Pause it, cancel it, or stop the printer. The buyer sees the progress and the timelapse on their order.</p>
          <Button href="/admin/prints" className="mt-3">
            Open the print dashboard
          </Button>
        </li>
      </ol>
    </PageWidth>
  );
}

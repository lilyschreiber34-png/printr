#!/usr/bin/env node
// The Printr bridge: the one program that talks to the shop's printers.
//
// It runs on a computer in the maker's workshop, next to the printers, and it
// connects OUT to the shop. The shop never connects in, and no printer is ever
// reachable from the internet. Every few seconds it reads each printer, tells
// the shop what it saw, takes back anything the maker has asked for (a start, a
// pause, a stop), carries that out on the printer, and says how it went. It
// also sends camera pictures: the newest one for the dashboard, and a kept
// one every so often for the buyer's timelapse.
//
//   node bridge/printr-bridge.mjs                         with bridge/printr-bridge.local.json
//   node bridge/printr-bridge.mjs --config my-printers.json
//   node bridge/printr-bridge.mjs --simulate --server http://localhost:3002 --token printr_bridge_... --printer prt_xxxxxxxx
//
// Needs Node 20 or newer and nothing else. See README.md for the settings file.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { driverFor } from './drivers.mjs';
import { simulated } from './simulate.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MOST_PICTURE_BYTES = 4 * 1024 * 1024;

// --- Settings --------------------------------------------------------------------------------

const { values: flags } = parseArgs({
  options: {
    config: { type: 'string' },
    server: { type: 'string' },
    token: { type: 'string' },
    simulate: { type: 'boolean', default: false },
    printer: { type: 'string' },
    minutes: { type: 'string' },
    fault: { type: 'string' },
    'allow-http': { type: 'boolean', default: false },
    once: { type: 'boolean', default: false },
    quiet: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (flags.help) {
  console.log(`
The Printr bridge: the one program that talks to the shop's printers. It runs on a
computer next to the printers and connects out to the shop; nothing connects in.

  node bridge/printr-bridge.mjs                          with bridge/printr-bridge.local.json
  node bridge/printr-bridge.mjs --config my-printers.json
  node bridge/printr-bridge.mjs --simulate --server https://your-shop.vercel.app --token printr_bridge_... --printer prt_xxxxxxxx

  --server URL       where the shop is (or "server" in the settings file)
  --token TOKEN      the shop's bridge token (or "token" in the settings file)
  --config FILE      a settings file other than the usual one
  --simulate         pretend to be a printer, to try the dashboard without one
  --printer ID       with --simulate: which pretend printer
  --minutes N        with --simulate: how long each print takes (about 3)
  --fault hot|fail   with --simulate: go wrong part way, to see an alert
  --once             report once and stop
  --quiet            say only when something is wrong
  --allow-http       allow an unencrypted shop address, on purpose
  --help             this

Needs Node 20 or newer and nothing else. README.md describes the settings file.
`);
  process.exit(0);
}

const fail = (message) => {
  console.error(`\n${message}\n`);
  process.exit(1);
};

/** The settings file: the one named, or the usual one beside this program. */
function readConfig() {
  const file = flags.config ?? path.join(HERE, 'printr-bridge.local.json');
  if (existsSync(file)) {
    try {
      return { ...JSON.parse(readFileSync(file, 'utf8')), __file: file };
    } catch (error) {
      fail(`The settings file ${file} is not readable: ${error.message}`);
    }
  }
  if (flags.config) fail(`There is no settings file at ${flags.config}.`);
  return { __file: null };
}

const config = readConfig();
const server = (flags.server ?? process.env.PRINTR_SERVER ?? config.server ?? '').replace(/\/+$/, '');
const token = flags.token ?? process.env.PRINTR_TOKEN ?? config.token ?? '';
if (!server) fail('Say where the shop is: --server https://your-shop.example, or "server" in the settings file.');
if (!token) fail('Say which bridge this is: --token printr_bridge_..., or "token" in the settings file.');

// The token, and everything the cameras send, should not travel in the open. A
// shop on this same computer, or on the home network, is the only exception.
const local = (address) => {
  const host = new URL(address).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
};
if (new URL(server).protocol !== 'https:' && !(local(server) || flags['allow-http'])) {
  fail(`${server} is not encrypted. The bridge token and the camera pictures would cross the network for anyone to read. Use an https address (a vercel.app address already is), or add --allow-http if you are sure.`);
}

const say = (line) => console.log(`${new Date().toLocaleTimeString('en-GB')}  ${line}`);
const quiet = flags.quiet;
const talk = (line) => !quiet && say(line);

// --- The printers this bridge looks after ----------------------------------------------------------------

let printers;
if (flags.simulate) {
  // One pretend printer. Without --printer, the first simulated printer the shop holds for this token is used.
  printers = [{ id: flags.printer ?? null, kind: 'simulator', name: 'pretend printer', simulate: { minutes: Number(flags.minutes) || 3, fault: flags.fault || null } }];
} else {
  const listed = Array.isArray(config.printers) ? config.printers : [];
  if (listed.length === 0) fail('The settings file lists no printers. See README.md for what each one looks like.');
  printers = listed.map((printer, index) => {
    if (!printer.id || !printer.kind || (!printer.url && printer.kind !== 'simulator')) fail(`Printer number ${index + 1} in the settings file needs an id, a kind and a url.`);
    return printer;
  });
}

/** Where files are worked on: the model of a job, and its sliced G-code until the printer has it. */
const workdir = path.resolve(config.workdir ?? path.join(HERE, 'work'));
mkdirSync(workdir, { recursive: true });
/** Which job was last started on which printer, so a bridge that restarts mid-print still knows what is on the bed. */
const memoryFile = path.join(workdir, 'printing.json');
let memory = {};
try {
  memory = JSON.parse(readFileSync(memoryFile, 'utf8'));
} catch {
  memory = {};
}
const remember = () => writeFileSync(memoryFile, JSON.stringify(memory, null, 2));

for (const printer of printers) {
  if (printer.kind === 'simulator') {
    printer.driver = simulated({ ...(printer.simulate ?? {}), clock: () => Date.now() });
  } else {
    // A camera to send pictures from. OctoPrint and Moonraker usually show one at /webcam; PrusaLink has none.
    printer.camera = printer.camera === undefined ? (['octoprint', 'moonraker'].includes(printer.kind) ? `${printer.url.replace(/\/+$/, '')}/webcam/?action=snapshot` : null) : printer.camera || null;
    printer.driver = driverFor(printer);
  }
  printer.last = null;
  printer.snapshotAt = 0;
  printer.frameAt = 0;
  printer.silent = false;
  printer.cancelled = false;
  printer.jobId = memory[printer.id]?.jobId ?? null;
  printer.pendingEvent = null;
}

// --- Talking to the shop --------------------------------------------------------------------------------

class ShopError extends Error {}

async function shop(route, { method = 'GET', body, headers = {}, timeout = 20_000, bytes = false } = {}) {
  let response;
  try {
    response = await fetch(server + route, { method, headers: { authorization: `Bearer ${token}`, ...headers }, body, signal: AbortSignal.timeout(timeout) });
  } catch (error) {
    throw new ShopError(`could not reach the shop (${error?.cause?.code ?? error?.name ?? 'error'})`);
  }
  if (response.status === 401) {
    throw new ShopError('the shop does not accept this bridge token. Make a new one on the printers page.');
  }
  if (!response.ok) throw new ShopError(`the shop answered ${response.status} ${(await response.text().catch(() => '')).slice(0, 200)}`);
  // A file comes back as its bytes; everything else is read as JSON or text.
  if (bytes) return Buffer.from(await response.arrayBuffer());
  return response.headers.get('content-type')?.includes('json') ? response.json() : response.text();
}

// --- Carrying out what the maker asked -----------------------------------------------------------------------

/** Slices a model on this computer, if a slicer is set up in the settings. */
function slice(modelPath, gcodePath, payload) {
  const slicer = config.slicer;
  if (!slicer?.command) {
    throw new Error('This job has no G-code file on the printer, and no slicer is set up on this computer (see "slicer" in the bridge settings).');
  }
  const settings = payload.settings ?? {};
  // The settings every slicer has, in the words of each slicer's own command line.
  const flagsFor = {
    prusaslicer: [
      '--layer-height', settings.layerHeight,
      '--first-layer-height', settings.firstLayerHeight,
      '--fill-density', settings.infillPct === undefined ? undefined : `${settings.infillPct}%`,
      '--perimeters', settings.walls,
      '--top-solid-layers', settings.topLayers,
      '--bottom-solid-layers', settings.bottomLayers,
      '--nozzle-temperature', settings.nozzleTempC,
      '--bed-temperature', settings.bedTempC,
      '--support-material', settings.supports ? '' : undefined,
      '--brim-width', settings.brim ? 5 : undefined,
    ],
    orcaslicer: [
      '--layer-height', settings.layerHeight,
      '--first-layer-height', settings.firstLayerHeight,
      '--fill-density', settings.infillPct === undefined ? undefined : `${settings.infillPct}%`,
      '--wall-loops', settings.walls,
      '--top-solid-layers', settings.topLayers,
      '--bottom-solid-layers', settings.bottomLayers,
      '--nozzle-temperature', settings.nozzleTempC,
      '--bed-temperature', settings.bedTempC,
      '--support', settings.supports ? '1' : '0',
      '--brim-type', settings.brim ? 'outer_only' : 'no_brim',
    ],
  };
  const family = flagsFor[slicer.family ?? 'prusaslicer'] ?? [];
  const overrides = [];
  for (let i = 0; i < family.length; i += 2) {
    const flag = family[i];
    const value = family[i + 1];
    if (value === undefined) continue;
    overrides.push(flag);
    if (value !== '') overrides.push(String(value));
  }
  const template = Array.isArray(slicer.args) && slicer.args.length ? slicer.args : ['--slice', '{model}', '--export-gcode', '--output', '{gcode}', '{profile}', '{overrides}'];
  const profile = payload.profileFile || slicer.profileFile;
  const args = template.flatMap((part) => {
    if (part === '{model}') return [modelPath];
    if (part === '{gcode}') return [gcodePath];
    if (part === '{profile}') return profile ? ['--load', profile] : [];
    if (part === '{overrides}') return overrides;
    return [part];
  });
  return new Promise((resolve, reject) => {
    const child = spawn(slicer.command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let said = '';
    const keep = (chunk) => {
      said = (said + chunk.toString()).slice(-4000);
    };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => child.kill(), (slicer.timeoutMinutes ?? 30) * 60_000);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(new Error(`The slicer could not be started: ${error.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const last = said.trim().split('\n').at(-1) ?? '';
      if (code === 0 && existsSync(gcodePath)) resolve();
      else reject(new Error(`The slicer stopped with code ${code}${last ? `: ${last.slice(0, 200)}` : '.'}`));
    });
  });
}

/** Fetches a camera picture. Returns null when there is no camera or it says nothing. */
async function picture(printer) {
  if (!printer.camera) return null;
  const headers = {};
  if (printer.cameraUser || printer.cameraPassword) headers.authorization = `Basic ${Buffer.from(`${printer.cameraUser ?? ''}:${printer.cameraPassword ?? ''}`).toString('base64')}`;
  try {
    const response = await fetch(printer.camera, { headers, signal: AbortSignal.timeout(6000) });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length > 100 && bytes.length <= MOST_PICTURE_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

/** What one command asks for, done on the printer. */
async function carryOut(printer, command) {
  const driver = printer.driver;
  const payload = command.payload ?? {};
  switch (command.type) {
    case 'start': {
      const name = payload.gcodeName || `printr-${String(payload.jobId ?? 'job').slice(0, 8)}.gcode`;
      if (payload.gcode) {
        await driver.startNamed(payload.gcode);
      } else {
        if (!payload.model?.url) throw new Error('The job names no G-code file on the printer and has no model to slice.');
        const model = await shop(payload.model.url, { bytes: true, timeout: 120_000 });
        if (model.length < 84) throw new Error('The model file from the shop is empty.');
        const modelPath = path.join(workdir, `${payload.jobId}.stl`);
        const gcodePath = path.join(workdir, `${payload.jobId}.gcode`);
        rmSync(gcodePath, { force: true });
        try {
          if (printer.kind === 'simulator') {
            // The pretend printer needs no slicer: the model is fetched to be sure it is there, and "printed" as it is.
            await driver.startPrint(Buffer.from(`; pretend print of ${payload.model.name ?? 'the model'}\n`), name);
          } else {
            writeFileSync(modelPath, model);
            await slice(modelPath, gcodePath, payload);
            await driver.startPrint(readFileSync(gcodePath), name);
          }
        } finally {
          rmSync(modelPath, { force: true });
          rmSync(gcodePath, { force: true });
        }
      }
      printer.jobId = payload.jobId ?? null;
      printer.cancelled = false;
      memory[printer.id] = { jobId: printer.jobId, name, at: new Date().toISOString() };
      remember();
      return;
    }
    case 'pause':
      await driver.pause();
      return;
    case 'resume':
      await driver.resume();
      return;
    case 'cancel':
      await driver.cancel();
      printer.cancelled = true;
      return;
    case 'emergency':
      await driver.emergency();
      printer.cancelled = true;
      return;
    default:
      throw new Error(`The shop asked for something the bridge does not know: "${command.type}".`);
  }
}

/** What changed since the last look, as news the shop understands. */
function news(printer, seen) {
  const before = printer.last;
  if (!before) return null;
  const was = before.state;
  const now = seen.state;
  if (now === 'error' && was !== 'error') return { type: 'failed', error: seen.detail.error || seen.detail.message || 'The printer stopped with an error.' };
  if (now === 'printing' && was !== 'printing' && was !== 'paused') return { type: 'started' };
  if ((was === 'printing' || was === 'paused') && now === 'idle') {
    // How a print ended: the printer says, when it can; otherwise by how far it had got.
    if (printer.cancelled || seen.result === 'cancelled' || (seen.result !== 'complete' && (before.detail.progress ?? 0) < 99)) return { type: 'cancelled' };
    return { type: 'finished' };
  }
  return null;
}

// --- One round of looking, telling and doing -----------------------------------------------------------------

const warned = new Set();
const once = (key, line) => {
  if (warned.has(key)) return;
  warned.add(key);
  say(`${key}: ${line}`);
};
const recovered = (key) => warned.delete(key);

async function round(hello = false) {
  const items = [];
  for (const printer of printers) {
    try {
      const seen = await printer.driver.status();
      recovered(printer.id);
      const event = printer.pendingEvent ?? news(printer, seen);
      printer.pendingEvent = null;
      if (event?.type === 'finished' || event?.type === 'cancelled' || event?.type === 'failed') {
        if (memory[printer.id]) delete memory[printer.id];
        remember();
      }
      items.push({ printer: printer.id, state: seen.state, detail: seen.detail, event, jobId: printer.jobId });
      printer.seen = seen;
    } catch (error) {
      printer.seen = null;
      once(printer.id, `${printer.name ?? printer.id}: ${error.message} The shop will show it as offline until it answers.`);
      continue;
    }
  }

  // Tell the shop, and take back what the maker wants.
  let answer;
  try {
    answer = await shop('/api/bridge/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hello, printers: items }) });
    recovered('shop');
  } catch (error) {
    if (error instanceof ShopError) once('shop', `The shop ${error.message}.`);
    else throw error;
    return;
  }
  if (hello) {
    const served = new Set((answer.served ?? []).map((p) => p.id));
    // In simulate mode with no printer named, take the first pretend printer the shop holds for this token.
    if (flags.simulate && !printers[0].id) {
      const first = (answer.served ?? []).find((p) => p.kind === 'simulator');
      if (!first) fail('The shop holds no simulated printer for this token. Add one on the printers page (or the local setup page) first.');
      printers[0].id = first.id;
      printers[0].name = first.name;
      served.add(first.id);
    }
    for (const printer of printers) if (!served.has(printer.id)) once(`unknown-${printer.id}`, `The shop does not know a printer with the id "${printer.id}" for this bridge. Check the id on the printers page.`);
    // The shop believes a job is on each printer it names. A bridge restarted mid-print did not see
    // how that print ended, so it says now, from what the printer shows: finished, cancelled or failed.
    for (const held of answer.served ?? []) {
      const printer = printers.find((p) => p.id === held.id);
      if (!printer?.seen || !held.jobId) continue;
      printer.jobId = held.jobId;
      const shown = printer.seen;
      if (shown.result && shown.state !== 'printing' && shown.state !== 'paused') {
        printer.pendingEvent = { type: shown.result === 'complete' ? 'finished' : shown.result === 'cancelled' ? 'cancelled' : 'failed', error: shown.detail.error || undefined };
      }
    }
  }
  for (const id of answer.unknown ?? []) once(`unknown-${id}`, `The shop does not know a printer with the id "${id}" for this bridge. Check the id on the printers page.`);

  // Do what was asked, and say how it went.
  for (const command of answer.commands ?? []) {
    const printer = printers.find((p) => p.id === command.printerId);
    const label = `${printer?.name ?? command.printerId}: `;
    if (!printer) {
      await shop('/api/bridge/command', commandFailed(command.id, 'This bridge no longer looks after that printer.')).catch(() => {});
      continue;
    }
    try {
      await carryOut(printer, command);
      say(`${label}${DONE[command.type] ?? command.type}.`);
      await shop('/api/bridge/command', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: command.id, ok: true }) });
    } catch (error) {
      say(`${label}${command.type} did not work: ${error.message}`);
      await shop('/api/bridge/command', commandFailed(command.id, error.message)).catch(() => {});
    }
  }

  // Pictures: the newest for the dashboard, and one every so often for the timelapse.
  for (const printer of printers) {
    if (!printer.id || !printer.seen) continue;
    const every = answer.snapshots?.[printer.id] ?? null;
    const now = Date.now();
    const dueSnapshot = every && now - printer.snapshotAt >= every * 1000;
    const everyFrame = answer.timelapse?.[printer.id] ?? null;
    const dueFrame = everyFrame && printer.jobId && now - printer.frameAt >= everyFrame * 1000;
    if (!dueSnapshot && !dueFrame) continue;
    const shot = printer.kind === 'simulator' ? printer.driver.frame() : await picture(printer);
    if (!shot) continue;
    if (dueSnapshot) {
      await shop(`/api/bridge/snapshot?printer=${encodeURIComponent(printer.id)}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: shot }).catch((error) => talk(`${printer.name}: the camera picture was not taken: ${error.message}`));
      printer.snapshotAt = now;
    }
    if (dueFrame) {
      await shop(`/api/bridge/frame?job=${encodeURIComponent(printer.jobId)}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: shot }).catch((error) => talk(`${printer.name}: the timelapse picture was not kept: ${error.message}`));
      printer.frameAt = now;
    }
  }

  // Keep what each printer looked like, for next time round.
  for (const printer of printers) printer.last = printer.seen;
  const busy = printers.some((p) => ['printing', 'paused'].includes(p.seen?.state));
  return busy ? 3000 : 10_000;
}

const DONE = { start: 'print started', pause: 'paused', resume: 'resumed', cancel: 'cancelled', emergency: 'emergency stop sent' };
const commandFailed = (id, error) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ok: false, error }) });

// --- Running -------------------------------------------------------------------------------------------

let stopping = false;
process.on('SIGINT', () => {
  stopping = true;
});
process.on('SIGTERM', () => {
  stopping = true;
});

say(`Printr bridge, talking to ${server}${flags.simulate ? ' with a pretend printer' : ` for ${printers.length} printer${printers.length === 1 ? '' : 's'}`}.`);
let wait = 0;
let first = true;
while (!stopping) {
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  try {
    wait = await round(first);
    first = false;
  } catch (error) {
    once('crash', `Something went wrong that should not have: ${error.stack ?? error}. Trying again in ten seconds.`);
    wait = 10_000;
  }
  if (flags.once) break;
}
say('Stopped.');
process.exit(0);

// Talking to the three kinds of printer software the bridge supports. Each one
// is behind the same small face, so the bridge loop does not care which is
// which. Everything here stays on the maker's own network; only bridge.mjs
// ever talks to the shop.
//
// Written against each program's documented API (OctoPrint REST, Moonraker
// API, PrusaLink). Try yours once with a spare print before trusting it.
import { createHash, randomBytes } from 'node:crypto';

const JSON_TYPE = { 'content-type': 'application/json' };

/** One HTTP call to a printer. Throws a plain sentence when it goes wrong. */
async function call(url, { method = 'GET', headers = {}, body } = {}) {
  let response;
  try {
    response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    const code = error?.cause?.code ?? error?.name ?? 'error';
    throw new Error(`No answer from the printer (${code}).`);
  }
  if (!response.ok) throw new Error(`The printer answered ${response.status} ${(await response.text().catch(() => '')).slice(0, 160)}.`);
  return response.headers.get('content-type')?.includes('json') ? response.json() : response.text();
}

/** A form with a file in it, for the programs that take an upload that way. */
function multipart(field, name, bytes, fields = {}) {
  const boundary = `----printr${randomBytes(8).toString('hex')}`;
  const parts = [];
  for (const [key, value] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));
  parts.push(Buffer.concat([Buffer.from(`--${boundary}\r\ncontent-disposition: form-data; name="${field}"; filename="${name}"\r\ncontent-type: application/octet-stream\r\n\r\n`), Buffer.from(bytes), Buffer.from('\r\n')]));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

const round = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value) * 10) / 10 : undefined);
const whole = (value) => (Number.isFinite(Number(value)) ? Math.round(Number(value)) : undefined);
const clip = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.min(100, Number(value))) : undefined);

// --- OctoPrint -------------------------------------------------------------------------

export function octoprint(url, key) {
  const base = url.replace(/\/+$/, '');
  const api = (path, options = {}) => call(base + path, { ...options, headers: { 'x-api-key': key, ...(options.headers ?? {}) } });
  const job = (body) => api('/api/job', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(body) });
  return {
    kind: 'octoprint',
    async status() {
      const [printer, progress] = await Promise.all([api('/api/printer'), api('/api/job')]);
      const flags = printer.state?.flags ?? {};
      const tool = printer.temperature?.tool0 ?? printer.temperature?.tool ?? {};
      const bed = printer.temperature?.bed ?? {};
      const state = flags.error ? 'error' : flags.printing ? 'printing' : flags.paused ? 'paused' : flags.operational || flags.ready ? 'idle' : 'busy';
      return {
        state,
        detail: {
          nozzleC: round(tool.actual),
          nozzleTargetC: round(tool.target),
          bedC: round(bed.actual),
          bedTargetC: round(bed.target),
          chamberC: round(printer.temperature?.chamber?.actual),
          progress: clip(progress.progress?.completion),
          etaSeconds: whole(progress.progress?.printTimeLeft),
          elapsedSeconds: whole(progress.progress?.printTime),
          file: progress.job?.file?.display ?? progress.job?.file?.name ?? null,
          message: printer.state?.text ?? null,
        },
        result: null,
      };
    },
    async startPrint(gcode, name) {
      const form = multipart('file', name, gcode, { select: 'true', print: 'true' });
      await api('/api/files/local', { method: 'POST', ...form });
    },
    async startNamed(name) {
      await api(`/api/files/local/${encodeURIComponent(name)}`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ command: 'select', print: true }) });
    },
    async pause() {
      await job({ command: 'pause', action: 'pause' });
    },
    async resume() {
      await job({ command: 'pause', action: 'resume' });
    },
    async cancel() {
      await job({ command: 'cancel' });
    },
    // OctoPrint has no stop button of its own; M112 stops everything on Marlin and on Klipper.
    async emergency() {
      await api('/api/printer/command', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ commands: ['M112'] }) });
    },
  };
}

// --- Moonraker (Klipper) -----------------------------------------------------------------

export function moonraker(url, key) {
  const base = url.replace(/\/+$/, '');
  const auth = key ? { 'x-api-key': key } : {};
  const get = async (path) => (await call(base + path, { headers: auth })).result ?? {};
  const post = (path, body) => call(base + path, { method: 'POST', headers: { ...auth, ...JSON_TYPE }, body: JSON.stringify(body) });
  const states = { printing: 'printing', paused: 'paused', standby: 'idle', complete: 'idle', cancelled: 'idle', canceled: 'idle', error: 'error' };
  return {
    kind: 'moonraker',
    async status() {
      const [server, printing, heaters] = await Promise.all([
        get('/server/info'),
        get('/printer_objects/query?print_stats&display_status'),
        get('/printer_objects/query?extruder&heater_bed').catch(() => ({})),
      ]);
      const stats = printing.print_stats ?? {};
      const shown = printing.display_status ?? {};
      const nozzle = heaters.extruder ?? {};
      const bed = heaters.heater_bed ?? {};
      const elapsed = Number(stats.print_duration);
      const progress = clip(Number(shown.progress) * 100);
      return {
        state: server.klippy_state && server.klippy_state !== 'ready' ? 'error' : (states[stats.state] ?? 'idle'),
        detail: {
          nozzleC: round(nozzle.temperature),
          nozzleTargetC: round(nozzle.target),
          bedC: round(bed.temperature),
          bedTargetC: round(bed.target),
          progress,
          elapsedSeconds: whole(elapsed),
          // Klipper does not say how long is left; the time taken so far says.
          etaSeconds: progress > 1 ? whole((elapsed / progress) * (100 - progress)) : undefined,
          file: stats.filename ?? null,
          message: stats.state === 'error' ? (stats.message ?? 'Klipper reports an error.') : server.klippy_state && server.klippy_state !== 'ready' ? `Klipper is ${server.klippy_state}.` : null,
        },
        result: stats.state === 'complete' || stats.state === 'cancelled' || stats.state === 'canceled' || stats.state === 'error' ? (stats.state === 'canceled' ? 'cancelled' : stats.state) : null,
      };
    },
    async startPrint(gcode, name) {
      const form = multipart('file', name, gcode, { root: 'gcodes', print: 'true' });
      await call(base + '/server/files/upload', { method: 'POST', headers: { ...auth, ...form.headers }, body: form.body });
    },
    async startNamed(name) {
      await post('/printer/print/start', { filename: name });
    },
    async pause() {
      await post('/printer/print/pause', {});
    },
    async resume() {
      await post('/printer/print/resume', {});
    },
    async cancel() {
      await post('/printer/print/cancel', {});
    },
    async emergency() {
      await post('/printer/emergency_stop', {});
    },
  };
}

// --- PrusaLink -------------------------------------------------------------------------------
// PrusaLink asks for a digest sign-in, which needs a little arithmetic rather than a header.

const md5 = (text) => createHash('md5').update(text).digest('hex');

function readChallenge(header) {
  const out = {};
  for (const [, key, quoted, bare] of header.matchAll(/(\w+)=(?:"([^"]*)"|([^",]*))/g)) out[key.toLowerCase()] = quoted ?? bare;
  return out;
}

export function prusalink(url, username, password) {
  const base = url.replace(/\/+$/, '');
  let challenge = null;
  const used = new Map();

  function authorization(method, path) {
    const c = challenge;
    const count = (used.get(c.nonce) ?? 0) + 1;
    used.set(c.nonce, count);
    const nc = String(count).padStart(8, '0');
    const cnonce = randomBytes(8).toString('hex');
    const qop = c.qop?.includes('auth') ? 'auth' : null;
    const ha1 = md5(`${username}:${c.realm}:${password}`);
    const ha2 = md5(`${method.toUpperCase()}:${path}`);
    const response = qop ? md5(`${ha1}:${c.nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : md5(`${ha1}:${c.nonce}:${ha2}`);
    const fields = [`username="${username}"`, `realm="${c.realm}"`, `nonce="${c.nonce}"`, `uri="${path}"`, `response="${response}"`, `algorithm=${c.algorithm ?? 'MD5'}`];
    if (c.opaque) fields.push(`opaque="${c.opaque}"`);
    if (qop) fields.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
    return `Digest ${fields.join(', ')}`;
  }

  async function go(path, { method = 'GET', body, headers = {} } = {}) {
    const send = (auth) => fetch(base + path, { method, body, headers: { ...headers, ...(auth ? { authorization: auth } : {}) }, signal: AbortSignal.timeout(10_000) });
    let response;
    try {
      response = await send(challenge ? authorization(method, path) : null);
      if (response.status === 401) {
        const header = response.headers.get('www-authenticate') ?? '';
        if (!/^digest/i.test(header)) throw new Error('The printer asks for a kind of sign-in the bridge does not speak.');
        challenge = readChallenge(header);
        response = await send(authorization(method, path));
      }
    } catch (error) {
      if (error?.message?.startsWith('The printer asks')) throw error;
      throw new Error(`No answer from the printer (${error?.cause?.code ?? error?.name ?? 'error'}).`);
    }
    if (!response.ok) throw new Error(`The printer answered ${response.status} ${(await response.text().catch(() => '')).slice(0, 160)}.`);
    return response.headers.get('content-type')?.includes('json') ? response.json() : response.text();
  }

  const states = { PRINTING: 'printing', PAUSED: 'paused', FINISHED: 'idle', READY: 'idle', IDLE: 'idle', BUSY: 'busy', ERROR: 'error', ATTENTION: 'error' };
  return {
    kind: 'prusalink',
    async status() {
      const [printer, progress] = await Promise.all([go('/api/printer'), go('/api/job')]);
      const done = typeof progress.progress === 'number' && progress.progress >= 0.999;
      return {
        state: states[String(printer.state ?? '').toUpperCase()] ?? 'idle',
        detail: {
          nozzleC: round(printer.temp_nozzle),
          nozzleTargetC: round(printer.target_nozzle),
          bedC: round(printer.temp_bed),
          bedTargetC: round(printer.target_bed),
          progress: clip(Number(progress.progress) * 100),
          etaSeconds: whole(progress.remaining_time ?? (Number(progress.time_estimating) - Number(progress.time_printing) || undefined)),
          elapsedSeconds: whole(progress.time_printing),
          file: progress.job?.file?.display_name ?? progress.job?.file?.name ?? null,
          message: null,
        },
        result: done ? 'complete' : null,
      };
    },
    async startPrint(gcode, name) {
      // The file goes up first, over any older one of the same name, then the print is started.
      await go(`/api/files/${encodeURIComponent(name)}?overwrite=true`, { method: 'PUT', body: gcode, headers: { 'content-type': 'application/octet-stream', 'print-after-upload': 'false' } });
      await go('/api/job', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ command: 'start' }) });
    },
    async startNamed(name) {
      // Asks for that file to be printed; a PrusaLink that does not know this call is asked to start instead.
      await go(`/api/files/${encodeURIComponent(name)}?print=true`, { method: 'POST' }).catch(() => go('/api/job', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ command: 'start' }) }));
    },
    async pause() {
      await go('/api/job', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ command: 'pause' }) });
    },
    async resume() {
      await go('/api/job', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ command: 'resume' }) });
    },
    async cancel() {
      await go('/api/job', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ command: 'cancel' }) });
    },
    // No stop button in PrusaLink's API: the print is cancelled and the heaters are turned off.
    async emergency() {
      await go('/api/job', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ command: 'cancel' }) }).catch(() => {});
      await go('/api/printer?targetNozzle=0&targetBed=0', { method: 'POST' });
    },
  };
}

/** The driver for a printer as it is described in the bridge settings. */
export function driverFor(printer) {
  if (printer.kind === 'octoprint') return octoprint(printer.url, printer.key ?? printer.apiKey ?? '');
  if (printer.kind === 'moonraker') return moonraker(printer.url, printer.key ?? printer.apiKey ?? '');
  if (printer.kind === 'prusalink') return prusalink(printer.url, printer.username ?? 'maker', printer.password ?? '');
  throw new Error(`The bridge does not know how to talk to a printer of kind "${printer.kind}".`);
}

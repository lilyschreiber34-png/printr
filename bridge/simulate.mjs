// A pretend printer, so the whole print dashboard can be tried without
// hardware: the bridge program runs it in place of printer software. It heats,
// prints for a few minutes, and finishes. It can also be told to go wrong, to
// see the alerts: "hot" overshoots the nozzle, "fail" stops part way.
//
// It has the same face as the real drivers in drivers.mjs.
import { canvas, rgb } from './png.mjs';

export function simulated({ minutes = 3, fault = null, colour = '#ff7a45', clock = () => Date.now() } = {}) {
  const heatingMs = 8000;
  const printingMs = Math.max(1 / 6, minutes) * 60_000;
  // idle -> printing -> paused -> done | error
  let mode = 'idle';
  let began = 0;
  let pausedAt = 0;
  let pausedFor = 0;
  let outcome = null;
  let name = null;

  /** How far through the print, 0 to 1. */
  function progressAt(t) {
    if (mode === 'idle' || mode === 'error') return 0;
    if (t - began < heatingMs) return 0;
    const held = pausedFor + (mode === 'paused' ? t - pausedAt : 0);
    return Math.min(1, Math.max(0, (t - began - heatingMs - held) / printingMs));
  }

  /** Closes the print as it stands when it has run out of road. */
  function settle(t) {
    if (mode === 'printing' && progressAt(t) >= 1) {
      mode = 'done';
      outcome = 'complete';
    }
    if (mode === 'printing' && fault === 'fail' && progressAt(t) > 0.6) {
      mode = 'error';
      outcome = 'error';
    }
  }

  const driver = {
    kind: 'simulator',
    /** The file being printed, as a real printer would name it. */
    get file() {
      return mode === 'idle' ? null : name;
    },
    /** What became of the last print once it is over: "complete", "cancelled" or "error". */
    get result() {
      return outcome;
    },
    async status() {
      const t = clock();
      settle(t);
      const cold = { nozzleC: 23, nozzleTargetC: 0, bedC: 23, bedTargetC: 0 };
      if (mode === 'idle') return { state: 'idle', detail: cold };
      if (mode === 'error') return { state: 'error', detail: { ...cold, error: 'Simulated fault: the filament ran out.' }, result: 'error' };
      if (mode === 'done') return { state: 'idle', detail: { nozzleC: 48, nozzleTargetC: 0, bedC: 31, bedTargetC: 0, file: name, progress: outcome === 'complete' ? 100 : undefined }, result: outcome };
      const p = progressAt(t);
      if (mode === 'paused') return { state: 'paused', detail: { nozzleC: 170, nozzleTargetC: 215, bedC: 60, bedTargetC: 60, progress: p * 100, elapsedSeconds: Math.round((t - began) / 1000), file: name } };
      const heating = t - began < heatingMs;
      const k = heating ? (t - began) / heatingMs : 1;
      // The fault that shows the "too hot" alert: a spell of overshoot a third of the way in.
      const overshoot = fault === 'hot' && p > 0.3 && p < 0.4 ? 70 : 0;
      return {
        state: 'printing',
        detail: {
          nozzleC: Math.round(23 + 192 * k + overshoot),
          nozzleTargetC: 215,
          bedC: Math.round(23 + 37 * k),
          bedTargetC: 60,
          progress: p * 100,
          etaSeconds: Math.round(((1 - p) * printingMs) / 1000),
          elapsedSeconds: Math.round((t - began - pausedFor) / 1000),
          layer: Math.round(p * 120),
          totalLayers: 120,
          file: name,
        },
      };
    },
    async startPrint(_gcode, fileName) {
      mode = 'printing';
      began = clock();
      pausedAt = 0;
      pausedFor = 0;
      outcome = null;
      name = fileName;
    },
    async startNamed(fileName) {
      await this.startPrint(null, fileName);
    },
    async pause() {
      if (mode !== 'printing' || clock() - began < heatingMs) throw new Error('Nothing is printing.');
      mode = 'paused';
      pausedAt = clock();
    },
    async resume() {
      if (mode !== 'paused') throw new Error('The print is not paused.');
      pausedFor += clock() - pausedAt;
      mode = 'printing';
    },
    async cancel() {
      if (mode === 'idle' || mode === 'done') throw new Error('There is nothing to cancel.');
      mode = 'done';
      outcome = 'cancelled';
    },
    async emergency() {
      if (mode !== 'idle' && mode !== 'done') {
        mode = 'done';
        outcome = 'cancelled';
      }
    },
    /** A picture of the pretend print: an object growing on the bed. */
    frame() {
      const shot = canvas(320, 240, [24, 26, 32, 255]);
      const p = progressAt(clock());
      const plastic = rgb(colour);
      // The bed, seen from the front.
      shot.rect(20, 200, 300, 214, [70, 74, 84, 255]);
      // The object, as tall as the print is far along, with a lit strip along its left side.
      const top = 200 - 150 * p;
      shot.rect(110, top, 210, 199, plastic);
      shot.rect(110, top, 124, 199, plastic.map((c, i) => (i < 3 ? Math.min(255, c + 40) : c)));
      // The nozzle above it.
      shot.rect(150, top - 26, 170, top - 4, [150, 154, 164, 255]);
      // The progress, as a bar along the bottom.
      shot.rect(20, 224, 300, 230, [50, 54, 64, 255]);
      shot.rect(20, 224, 20 + 280 * p, 230, [120, 220, 140, 255]);
      return shot.png();
    },
  };
  return driver;
}

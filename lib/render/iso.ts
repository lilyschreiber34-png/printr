// Pictures of a model drawn on the server: the outline of each layer of the
// print, stacked and tilted. A page can then show a real product as a picture
// without sending a 3D library to the phone.
import { bounds, type Mesh } from '@/lib/cad/mesh';

type Pt = [number, number];
type Rgb = [number, number, number];

// --- Slicing -------------------------------------------------------------------

const LEVELS = new WeakMap<object, number[]>();

/** The heights at which the model has corners, in units of 0.0001 mm, lowest first. */
function levelsOf(positions: Float32Array): number[] {
  const cached = LEVELS.get(positions);
  if (cached) return cached;
  const set = new Set<number>();
  for (let i = 2; i < positions.length; i += 3) set.add(Math.round(positions[i]! * 1e4));
  const list = [...set].sort((a, b) => a - b);
  LEVELS.set(positions, list);
  return list;
}

/**
 * A plane that passes exactly through corners leaves the outline in pieces,
 * so it is moved a hair (0.0003 mm, less than any real feature).
 */
function offCorners(levels: number[], z: number): number {
  const zi = z * 1e4;
  let lo = 0;
  let hi = levels.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (levels[mid]! < zi) lo = mid + 1;
    else hi = mid;
  }
  const gap = Math.min(lo > 0 ? zi - levels[lo - 1]! : Infinity, lo < levels.length ? levels[lo]! - zi : Infinity);
  return gap > 1 ? z : z + 3e-4;
}

/**
 * The outlines where the horizontal plane at height z cuts the solid, as
 * closed loops of [x, y] in millimetres. A hollow section gives the outside
 * loop and the loop of the hole inside it.
 */
export function sliceLoops(mesh: Mesh, height: number): Pt[][] {
  const p = mesh.positions;
  const idx = mesh.indices;
  const z = offCorners(levelsOf(p), height);

  // Where the plane meets each triangle edge, joined up into loops. A point two
  // triangles share is kept once: each works it out to a slightly different float.
  const points: Pt[] = [];
  const grid = new Map<string, number[]>();
  const CELL = 0.05;
  const pointIndex = (x: number, y: number): number => {
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cell = grid.get(`${cx + dx},${cy + dy}`);
        if (!cell) continue;
        for (const i of cell) {
          const q = points[i]!;
          if (Math.abs(q[0] - x) < 1e-5 && Math.abs(q[1] - y) < 1e-5) return i;
        }
      }
    }
    const i = points.length;
    points.push([x, y]);
    const key = `${cx},${cy}`;
    (grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
    return i;
  };

  const segments: [number, number][] = [];
  const touching: number[][] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3;
    const b = idx[t + 1]! * 3;
    const c = idx[t + 2]! * 3;
    const cut: number[] = [];
    const edge = (i: number, j: number) => {
      const zi = p[i + 2]!;
      const zj = p[j + 2]!;
      if ((zi < z && zj > z) || (zi > z && zj < z)) {
        const f = (z - zi) / (zj - zi);
        cut.push(pointIndex(p[i]! + (p[j]! - p[i]!) * f, p[i + 1]! + (p[j + 1]! - p[i + 1]!) * f));
      }
    };
    edge(a, b);
    edge(b, c);
    edge(c, a);
    if (cut.length !== 2 || cut[0] === cut[1]) continue;
    const s = segments.length;
    segments.push([cut[0]!, cut[1]!]);
    (touching[cut[0]!] ??= []).push(s);
    (touching[cut[1]!] ??= []).push(s);
  }

  const used = new Uint8Array(segments.length);
  const loops: Pt[][] = [];
  for (let start = 0; start < segments.length; start++) {
    if (used[start]) continue;
    used[start] = 1;
    const walk: number[] = [segments[start]![0]];
    let at = segments[start]![1];
    for (let guard = 0; guard <= segments.length; guard++) {
      walk.push(at);
      let next = -1;
      for (const s of touching[at] ?? []) {
        if (!used[s]) {
          next = s;
          break;
        }
      }
      if (next < 0) break;
      used[next] = 1;
      const [u, v] = segments[next]!;
      at = u === at ? v : u;
    }
    // A closed loop ends where it started; that repeated corner is dropped.
    if (walk[walk.length - 1] === walk[0]) walk.pop();
    if (walk.length >= 3) loops.push(walk.map((i) => points[i]!));
  }
  return loops;
}

// --- Drawing -------------------------------------------------------------------

export interface IsoOptions {
  /** How many layers to draw. More looks smoother and makes a bigger picture. */
  layers?: number;
  /** Width of the picture in pixels; the height is this times `aspect`. */
  width?: number;
  aspect?: number;
  /** The plastic, as a hex colour. */
  color?: string;
  /** How high the eye is, in degrees above the edge of the print bed. */
  tilt?: number;
  /** How far the object is turned before drawing, in degrees. */
  turn?: number;
  /** Makes the object build up from the bed, layer by layer, when it appears. */
  animate?: boolean;
  /** A dark patch under the object. */
  shadow?: boolean;
  /** Tells the gradients apart when several pictures share a page. */
  id?: string;
}

export interface IsoPicture {
  /** What goes inside an <svg>. */
  markup: string;
  viewBox: string;
}

let pictureCount = 0;

/** Parses #rgb or #rrggbb; anything else falls back to the shop's orange. */
function parseColor(value: string | undefined): Rgb {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value?.trim() ?? '');
  if (!m) return [232, 84, 30];
  const h = m[1]!;
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** The colour moved toward black (amount below 0) or white (amount above 0). */
function shade(rgb: Rgb, amount: number): string {
  const mix = amount < 0 ? 0 : 255;
  const t = Math.abs(amount);
  const channel = (c: number) => Math.round(c + (mix - c) * t);
  return `rgb(${channel(rgb[0]!)},${channel(rgb[1]!)},${channel(rgb[2]!)})`;
}

function area2(loop: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x0, y0] = loop[i]!;
    const [x1, y1] = loop[(i + 1) % loop.length]!;
    sum += x0 * y1 - x1 * y0;
  }
  return sum;
}

function inside(loop: Pt[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i]!;
    const [xj, yj] = loop[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Keeps every n-th corner so a round outline stays round without carrying a hundred of them. */
function thin(loop: Pt[], most: number): Pt[] {
  if (loop.length <= most) return loop;
  const step = Math.ceil(loop.length / most);
  const out: Pt[] = [];
  for (let i = 0; i < loop.length; i += step) out.push(loop[i]!);
  return out;
}

/**
 * The loops as one path, written as shortly as a picture allows: whole pixels,
 * each corner as its step from the one before. A page shows dozens of these.
 */
function pathOf(loops: Pt[][]): string {
  let d = '';
  let here: Pt = [0, 0];
  let first = true;
  for (const loop of loops) {
    // Corners that round to the same pixel as their neighbour carry nothing.
    const clean: Pt[] = [];
    for (const [x, y] of loop) {
      const q: Pt = [Math.round(x), Math.round(y)];
      const last = clean[clean.length - 1];
      if (!last || last[0] !== q[0] || last[1] !== q[1]) clean.push(q);
    }
    const tail = clean[clean.length - 1];
    if (clean.length > 1 && tail![0] === clean[0]![0] && tail![1] === clean[0]![1]) clean.pop();
    if (clean.length < 3) continue;
    const [sx, sy] = clean[0]!;
    d += (first ? 'M' : 'm') + (first ? `${sx} ${sy}` : step(sx - here[0], sy - here[1])) + 'l';
    for (let i = 1; i < clean.length; i++) d += step(clean[i]![0] - clean[i - 1]![0], clean[i]![1] - clean[i - 1]![1]);
    d += 'z';
    here = [sx, sy];
    first = false;
  }
  return d;
}

/** Two numbers with only the spaces a reader of the path cannot do without. */
function step(dx: number, dy: number): string {
  return (dx < 0 ? '' : ' ') + dx + (dy < 0 ? '' : ' ') + dy;
}

/** How long the build-up takes, in milliseconds. The style sheet holds the keyframes. */
const BUILD_MS = 1500;

/**
 * The model as seen from above and to one side, drawn as the outlines of its
 * layers from the bed up. Returns the inside of an <svg> and the box it fits.
 */
export function layerStackSvg(mesh: Mesh, options: IsoOptions = {}): IsoPicture {
  const width = options.width ?? 420;
  const height = width * (options.aspect ?? 1.05);
  const tilt = ((options.tilt ?? 34) * Math.PI) / 180;
  const turn = ((options.turn ?? 30) * Math.PI) / 180;
  const base = parseColor(options.color);
  const id = options.id ?? `pic${++pictureCount}`;
  const fine = width >= 300;
  const pad = width * 0.07;

  const b = bounds(mesh);
  const tall = b.max[2] - b.min[2];
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  const cosR = Math.cos(turn);
  const sinR = Math.sin(turn);

  // Layers closer together on the screen than a pixel are hidden by the ones above, so a flat
  // model seen from above is drawn with few. The size on screen is only known later, so this
  // goes by the largest the model could be: its whole footprint on the diagonal.
  const reach = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1]);
  const shown = Math.min((height - 2 * pad) / (reach * sinT + tall * cosT), (width - 2 * pad) / reach) * tall * cosT;
  const layerCount = Math.min(200, Math.max(4, Math.round(options.layers ?? 44)), Math.max(4, Math.ceil(shown) + 2));

  // Each layer is cut through its middle; the last cut is just under the top face.
  const cuts: { lift: number; loops: Pt[][] }[] = [];
  for (let k = 0; k < layerCount; k++) {
    const z = k === layerCount - 1 ? b.max[2] - Math.min(0.01, tall / layerCount / 4) : b.min[2] + ((k + 0.5) / layerCount) * tall;
    cuts.push({ lift: (z - b.min[2]) * cosT, loops: sliceLoops(mesh, z) });
  }

  // Lay each cut on the screen: turn it about the middle, then tip the bed back.
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const cut of cuts) {
    cut.loops = cut.loops.map((loop) =>
      thin(loop, fine ? 44 : 22).map(([x, y]) => {
        const px = x - b.min[0];
        const py = y - b.min[1];
        const u = px * cosR - py * sinR;
        const v = (px * sinR + py * cosR) * sinT;
        if (u < minU) minU = u;
        if (u > maxU) maxU = u;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
        return [u, v] as Pt;
      }),
    );
  }
  if (!Number.isFinite(minU)) return { markup: '', viewBox: `0 0 ${width} ${height}` };

  // The top of the model sits higher on the screen than its foot by its height at this tilt,
  // and the screen's y grows downward, so each layer moves up by its lift.
  const rise = tall * cosT;
  const spanU = Math.max(1e-6, maxU - minU);
  const spanV = Math.max(1e-6, maxV - minV) + rise;
  const scale = Math.min((width - 2 * pad) / spanU, (height - 2 * pad) / spanV);
  const left = (width - spanU * scale) / 2;
  const top = pad + ((height - 2 * pad) - spanV * scale) / 2;

  const layers: { d: string; level: number; loops: Pt[][] }[] = [];
  cuts.forEach((cut, level) => {
    const loops: Pt[][] = [];
    for (const loop of cut.loops) {
      // All one way round, so that nothing depends on which side each loop came from.
      if (area2(loop) < 0) loop.reverse();
      loops.push(loop.map(([u, v]) => [left + (u - minU) * scale, top + (v - minV + rise - cut.lift) * scale] as Pt));
    }
    if (loops.length > 0) layers.push({ d: pathOf(loops), level, loops });
  });
  if (layers.length === 0) return { markup: '', viewBox: `0 0 ${width} ${height}` };

  // The top face: a loop inside another is the opening of a cup or a bore, drawn as a dark inside.
  const crown = layers[layers.length - 1]!.loops;
  const face: Pt[][] = [];
  const openings: Pt[][] = [];
  for (const loop of crown) {
    const [x, y] = loop[0]!;
    const insideAnother = crown.some((other) => other !== loop && area2(other) > area2(loop) && inside(other, x, y));
    (insideAnother ? openings : face).push(loop);
  }

  const line = shade(base, -0.26);
  // The one fill of every layer: the plastic, lit from the front left and shaded toward both sides.
  const litStops: [number, number][] = [
    [0, -0.3],
    [0.2, -0.05],
    [0.5, 0.12],
    [0.66, 0.03],
    [1, -0.27],
  ];
  const shadow = options.shadow !== false;
  const blur = fine ? 5 : 2.5;

  // With the build-up, each layer appears in turn from the bed, waiting its turn by the
  // delay in --d. The keyframes and the classes are in globals.css.
  const build = !!options.animate;
  const wait = (ms: number): string => (build ? ` style="--d:${Math.round(ms)}ms"` : '');

  const markup =
    `<defs>` +
    `<linearGradient id="${id}-light" gradientUnits="userSpaceOnUse" x1="${left.toFixed(1)}" y1="0" x2="${(left + spanU * scale).toFixed(1)}" y2="0">` +
    litStops.map(([at, amount]) => `<stop offset="${at}" stop-color="${shade(base, amount)}"/>`).join('') +
    `</linearGradient>` +
    `<linearGradient id="${id}-inside" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${shade(base, -0.38)}"/><stop offset="1" stop-color="${shade(base, -0.72)}"/></linearGradient>` +
    (shadow ? `<filter id="${id}-blur" x="-20%" y="-60%" width="140%" height="260%"><feGaussianBlur stdDeviation="${blur}"/></filter>` : '') +
    `</defs>` +
    (shadow ? `<path d="${layers[0]!.d}" transform="translate(0 ${fine ? 5 : 2})" fill="#000" filter="url(#${id}-blur)"${build ? ' class="print-shadow"' : ''}/>` : '') +
    `<g fill="url(#${id}-light)" stroke="${line}" stroke-width="${fine ? 0.8 : 0.5}" stroke-linejoin="round"${build ? ' class="print-build"' : ''}>` +
    layers.map((layer) => `<path d="${layer.d}"${wait((layer.level / layerCount) * BUILD_MS)}/>`).join('') +
    `</g>` +
    (face.length > 0 ? `<path d="${pathOf(face)}" fill="${shade(base, 0.1)}"${build ? ` class="print-finish" style="--d:${BUILD_MS + 100}ms"` : ''}/>` : '') +
    (openings.length > 0 ? `<path d="${pathOf(openings)}" fill="url(#${id}-inside)"${build ? ` class="print-finish" style="--d:${BUILD_MS + 100}ms"` : ''}/>` : '');

  return { markup, viewBox: `0 0 ${width} ${height.toFixed(1)}` };
}

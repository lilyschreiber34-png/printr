// Turning a photo of a flat part into the outline of it: the step between
// "here is a picture of the broken clip" and a first model to work from.
//
// It runs in the browser, on a copy of the picture about a thousand pixels
// across, and sends nothing anywhere. It assumes little: the part is the
// largest thing in the picture that looks different from the picture's edges,
// lying flat and photographed from above on a plain background, with some of
// the background showing all round it. What it finds is a starting point,
// shown over the photo so it can be judged at a glance; the maker fixes it
// from there.

/** A point on the small copy of the picture, x across and y down. */
type Pt = [number, number];

/** The outline is stored at this many units across, whatever its real size. */
export const UNITS = 1000;
const MOST_POINTS = 320;

// --- Reading the picture ---------------------------------------------------------------------------------------

/** The colour of the picture's edges, taken to be the background: the middle value of each channel. */
export function backgroundOf(width: number, height: number, rgba: ArrayLike<number>): [number, number, number] {
  const ring = Math.max(2, Math.round(Math.min(width, height) * 0.04));
  const red = new Uint32Array(256);
  const green = new Uint32Array(256);
  const blue = new Uint32Array(256);
  let total = 0;
  const take = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    red[rgba[i]!]++;
    green[rgba[i + 1]!]++;
    blue[rgba[i + 2]!]++;
    total++;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < ring || y < ring || x >= width - ring || y >= height - ring) take(x, y);
    }
  }
  const middle = (histogram: Uint32Array): number => {
    let seen = 0;
    const half = total / 2;
    for (let value = 0; value < 256; value++) {
      seen += histogram[value]!;
      if (seen >= half) return value;
    }
    return 128;
  };
  return [middle(red), middle(green), middle(blue)];
}

/**
 * How far each pixel's colour is from the background's. Two things are added
 * at right angles: how much the balance of red, green and blue has moved from
 * the background's, and how far the pixel is in brightness. Brightness counts
 * for less, because a shadow is the background with the light taken out: the
 * same balance, only darker, and not the part.
 */
export function differenceFrom(width: number, height: number, rgba: ArrayLike<number>, background: [number, number, number]): Float32Array {
  const out = new Float32Array(width * height);
  const base = background[0] + background[1] + background[2] || 1;
  // The background's own balance: each channel's share of the three added together.
  const sr = background[0] / base;
  const sg = background[1] / base;
  const sb = background[2] / base;
  // A dark pixel's balance is anyone's guess (a count or two moves it), so it is leaned toward the background's.
  const LEAN = 60;
  // A balance that has moved by a tenth counts as much as a pixel that has darkened by 80 in each channel.
  const BALANCE = 800;
  // How much a change in brightness alone counts.
  const BRIGHTNESS = 0.4;
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;
    const sum = r + g + b;
    // How far each channel is from the share of this pixel the background's balance would give it.
    const br = (r - sr * sum) / (sum + LEAN);
    const bg = (g - sg * sum) / (sum + LEAN);
    const bb = (b - sb * sum) / (sum + LEAN);
    const dr = r - background[0];
    const dg = g - background[1];
    const db = b - background[2];
    out[p] = Math.hypot(Math.sqrt(br * br + bg * bg + bb * bb) * BALANCE, Math.sqrt(dr * dr + dg * dg + db * db) * BRIGHTNESS);
  }
  return out;
}

/**
 * The distance that best splits the picture into "like the background" and
 * "not like it" (Otsu's method). Null when there is no such split: a blank
 * picture, or one with nothing standing out.
 */
export function splitOf(distances: Float32Array): number | null {
  const BIN = 3;
  const bins = new Uint32Array(Math.ceil(442 / BIN));
  for (let i = 0; i < distances.length; i++) bins[Math.min(bins.length - 1, distances[i]! / BIN | 0)]!++;
  const total = distances.length;
  let behind = 0;
  let behindSum = 0;
  let allSum = 0;
  for (let b = 0; b < bins.length; b++) allSum += (b * BIN + BIN / 2) * bins[b]!;
  const between = new Float64Array(bins.length);
  let bestVar = 0;
  for (let b = 0; b < bins.length; b++) {
    behind += bins[b]!;
    behindSum += (b * BIN + BIN / 2) * bins[b]!;
    const ahead = total - behind;
    if (behind === 0 || ahead === 0) continue;
    const meanBehind = behindSum / behind;
    const meanAhead = (allSum - behindSum) / ahead;
    between[b] = behind * ahead * (meanBehind - meanAhead) ** 2;
    if (between[b]! > bestVar) bestVar = between[b]!;
  }
  // Where several distances split equally well (a part and a background of flat colour), the middle of them is taken,
  // so that moving the threshold up or down from here still means something.
  let first = -1;
  let last = -1;
  for (let b = 0; b < bins.length; b++) {
    if (between[b]! >= bestVar * 0.998) {
      if (first < 0) first = b;
      last = b;
    }
  }
  if (first < 0) return null;
  const best = ((first + last) / 2) * BIN + BIN / 2;
  const share = distances.filter((d) => d > best).length / total;
  // A part fills some of the picture, not a sliver of it and not the whole of it edge to edge.
  if (share < 0.01 || share > 0.95) return null;
  return best;
}

// --- The shape of the part -------------------------------------------------------------------------------------

/**
 * The part as a mask: one byte per pixel, 1 where the part is. Only the
 * largest connected patch is kept, stray pixels are cleared, and pinholes
 * too small to be real are closed. Corners are left as they are.
 */
export function maskFrom(distances: Float32Array, width: number, height: number, threshold: number): Uint8Array {
  const n = width * height;
  const raw = new Uint8Array(n);
  for (let i = 0; i < n; i++) raw[i] = distances[i]! > threshold ? 1 : 0;

  // A pixel of the part with fewer than three neighbours of the part is a stray speck; a pixel of the background
  // with seven or more is a notch one pixel wide. A corner has three, and stays.
  const smooth = new Uint8Array(n);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let on = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && raw[ny * width + nx]) on++;
        }
      }
      smooth[y * width + x] = raw[y * width + x] ? (on >= 3 ? 1 : 0) : on >= 7 ? 1 : 0;
    }
  }

  // Label the patches, joined at their corners too, and keep the largest.
  const labels = new Int32Array(n);
  const sizes: number[] = [0];
  const stack = new Int32Array(n);
  for (let start = 0; start < n; start++) {
    if (!smooth[start] || labels[start]) continue;
    const label = sizes.length;
    let count = 0;
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    while (top > 0) {
      const here = stack[--top]!;
      count++;
      const x = here % width;
      const y = (here / width) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (smooth[ni] && !labels[ni]) {
            labels[ni] = label;
            stack[top++] = ni;
          }
        }
      }
    }
    sizes.push(count);
  }
  let largest = 0;
  for (let label = 1; label < sizes.length; label++) if (sizes[label]! > sizes[largest]!) largest = label;

  const mask = new Uint8Array(n);
  for (let i = 0; i < n; i++) mask[i] = labels[i] === largest ? 1 : 0;

  // Close pinholes: patches of background inside the part too small to be a hole, about four pixels across.
  // A screw hole in a large bracket is a much smaller share of the part than a speck of dirt is, so the least size
  // is not a share of the part.
  const leastHole = Math.max(12, sizes[largest]! * 0.0004);
  const seen = new Uint8Array(n);
  for (let start = 0; start < n; start++) {
    if (mask[start] || seen[start]) continue;
    const patch: number[] = [];
    let edge = false;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const here = stack[--top]!;
      patch.push(here);
      const x = here % width;
      const y = (here / width) | 0;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
      for (const ni of [x > 0 ? here - 1 : -1, x < width - 1 ? here + 1 : -1, y > 0 ? here - width : -1, y < height - 1 ? here + width : -1]) {
        if (ni >= 0 && !mask[ni] && !seen[ni]) {
          seen[ni] = 1;
          stack[top++] = ni;
        }
      }
    }
    if (!edge && patch.length < leastHole) for (const i of patch) mask[i] = 1;
  }
  return mask;
}

const areaOf = (loop: Pt[]): number => {
  let sum = 0;
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i]!;
    const [bx, by] = loop[(i + 1) % loop.length]!;
    sum += ax * by - bx * ay;
  }
  return sum / 2;
};

/** Ramer-Douglas-Peucker on an open line: which points to keep. */
function thin(points: Pt[], epsilon: number): Pt[] {
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    if (last - first < 2) continue;
    const [ax, ay] = points[first]!;
    const [bx, by] = points[last]!;
    const lengthSq = (bx - ax) ** 2 + (by - ay) ** 2;
    let far = -1;
    let farthest = epsilon * epsilon;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = points[i]!;
      const t = lengthSq ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / lengthSq)) : 0;
      const distance = (px - (ax + t * (bx - ax))) ** 2 + (py - (ay + t * (by - ay))) ** 2;
      if (distance > farthest) {
        farthest = distance;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([first, far], [far, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** A closed loop with its straight runs joined up and its small wiggles smoothed out. */
function simplify(loop: Pt[], epsilon: number): Pt[] {
  const corners: Pt[] = [];
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[(i + loop.length - 1) % loop.length]!;
    const [bx, by] = loop[i]!;
    const [cx, cy] = loop[(i + 1) % loop.length]!;
    if ((bx - ax) * (cy - by) !== (by - ay) * (cx - bx)) corners.push(loop[i]!);
  }
  if (corners.length < 3) return [];
  // Split the ring at the point farthest from the first, thin each half, and join them again.
  const [ox, oy] = corners[0]!;
  let split = 0;
  let farthest = -1;
  for (let i = 1; i < corners.length; i++) {
    const distance = (corners[i]![0] - ox) ** 2 + (corners[i]![1] - oy) ** 2;
    if (distance > farthest) {
      farthest = distance;
      split = i;
    }
  }
  const first = thin(corners.slice(0, split + 1), epsilon);
  const second = thin(corners.slice(split).concat([corners[0]!]), epsilon);
  return first.slice(0, -1).concat(second.slice(0, -1));
}

/** The distance from one corner of a loop's box to the opposite one. */
function reach(points: Pt[]): number {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return Math.hypot(maxX - minX, maxY - minY);
}

/**
 * Every boundary of the mask as a closed loop of points, following the edges
 * of the pixels. The outside of the part comes out one way round and its
 * holes the other, which is how they are told apart.
 */
export function loopsOf(mask: Uint8Array, width: number, height: number, epsilon: number): Pt[][] {
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < width && y < height ? mask[y * width + x] : 0);
  // Directed edges along the sides of pixels that face the background, the part on the right-hand side.
  const from: number[] = [];
  const to: number[] = [];
  const outgoing = new Map<number, number[]>();
  const vertex = (x: number, y: number) => y * (width + 1) + x;
  const add = (ax: number, ay: number, bx: number, by: number) => {
    const a = vertex(ax, ay);
    const b = vertex(bx, by);
    const index = from.length;
    from.push(a);
    to.push(b);
    let list = outgoing.get(a);
    if (!list) outgoing.set(a, (list = []));
    list.push(index);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      if (!at(x, y - 1)) add(x, y, x + 1, y);
      if (!at(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!at(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!at(x - 1, y)) add(x, y + 1, x, y);
    }
  }

  const used = new Uint8Array(from.length);
  const coordinate = (key: number): Pt => [key % (width + 1), (key / (width + 1)) | 0];
  const loops: Pt[][] = [];
  for (let start = 0; start < from.length; start++) {
    if (used[start]) continue;
    const points: Pt[] = [];
    const begin = from[start]!;
    let current = start;
    let dx = 0;
    let dy = 0;
    for (let guard = 0; guard <= from.length; guard++) {
      used[current] = 1;
      points.push(coordinate(from[current]!));
      dx = to[current]! % (width + 1) - from[current]! % (width + 1);
      dy = ((to[current]! / (width + 1)) | 0) - ((from[current]! / (width + 1)) | 0);
      const end = to[current]!;
      if (end === begin) break;
      // Where two parts of the outline touch at a corner, the turn to the right keeps them apart.
      let next = -1;
      let best = -Infinity;
      for (const candidate of outgoing.get(end) ?? []) {
        if (used[candidate]) continue;
        const cdx = to[candidate]! % (width + 1) - from[candidate]! % (width + 1);
        const cdy = ((to[candidate]! / (width + 1)) | 0) - ((from[candidate]! / (width + 1)) | 0);
        const turn = dx * cdy - dy * cdx;
        if (turn > best) {
          best = turn;
          next = candidate;
        }
      }
      if (next < 0) break;
      current = next;
    }
    // A small loop (a hole) is drawn more closely than a long outline: what it has to show is small too.
    const loop = simplify(points, Math.min(epsilon, Math.max(0.55, reach(points) * 0.02)));
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

export interface Trace {
  /** The outline first (the largest loop), then its holes, on the small copy of the picture. */
  loops: Pt[][];
  /** Every boundary found, including any too small to be a hole. */
  loopsAll: Pt[][];
  /** The share of the picture taken to be the part. */
  coverage: number;
}

/** What the tracer made of a picture: an outline, or nothing, and whether the part ran off the edge of it. */
export interface Found {
  trace: Trace | null;
  /** Something was found but it reaches the edge of the picture, so where the part ends cannot be seen. */
  offEdge: boolean;
}

/**
 * The part in a picture: its outline and its holes, or nothing when none can
 * be found. A part that reaches the edge of the picture gives no outline:
 * however well it shows, where it ends is not in the picture.
 */
export function tracePhoto(width: number, height: number, rgba: ArrayLike<number>, bias = 1): Found {
  const distances = differenceFrom(width, height, rgba, backgroundOf(width, height, rgba));
  const split = splitOf(distances);
  if (split === null) return { trace: null, offEdge: false };
  const mask = maskFrom(distances, width, height, Math.max(10, Math.min(320, split * bias)));
  let on = 0;
  for (let i = 0; i < mask.length; i++) on += mask[i]!;
  if (on < 60) return { trace: null, offEdge: false };
  // About a pixel and a half, whatever the size of the copy: enough to lose the stair-steps of a slanted edge, not a small
  // step on the edge.
  const found = loopsOf(mask, width, height, Math.max(1.2, Math.max(width, height) * 0.0015));
  if (found.length === 0) return { trace: null, offEdge: false };
  let outline = found[0]!;
  let largest = 0;
  for (const loop of found) {
    const size = Math.abs(areaOf(loop));
    if (size > largest) {
      largest = size;
      outline = loop;
    }
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of outline) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  if (minX <= 0 || minY <= 0 || maxX >= width || maxY >= height) return { trace: null, offEdge: true };
  const way = Math.sign(areaOf(outline));
  // A hole is anything that runs the other way round inside the outline, of about five pixels across or more.
  const holes = found
    .filter((loop) => loop !== outline && Math.sign(areaOf(loop)) !== way && Math.abs(areaOf(loop)) >= Math.max(20, largest * 0.0004))
    .sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)))
    .slice(0, 12);
  return { trace: { loops: [outline, ...holes], loopsAll: found, coverage: on / mask.length }, offEdge: false };
}

/** The outline and holes of the part in a picture, or null when there is none that can be used. */
export function tracePixels(width: number, height: number, rgba: ArrayLike<number>, bias = 1): Trace | null {
  return tracePhoto(width, height, rgba, bias).trace;
}

// --- The outline as a value the shop can keep ----------------------------------------------------------------

/** The loops as a compact text: `x,y` pairs, a loop a line, loops apart with `|`. */
export function writeOutline(loops: Pt[][]): string {
  return loops.map((loop) => loop.map(([x, y]) => `${x},${y}`).join(' ')).join('|');
}

/** The loops as a compact text: the outline first, then its holes, across 1000 units, the right way up. */
export function outlineText(loops: Pt[][]): string | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of loops[0] ?? []) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (!(maxX > minX && maxY > minY)) return null;
  const k = UNITS / (maxX - minX);
  const mapped = loops.map((loop) => {
    const out: Pt[] = [];
    for (const [x, y] of loop) {
      const point: Pt = [Math.round((x - minX) * k), Math.round((maxY - y) * k)];
      const last = out.at(-1);
      if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
    }
    if (out.length > 1 && out[0]![0] === out.at(-1)![0] && out[0]![1] === out.at(-1)![1]) out.pop();
    return out;
  });
  let total = 0;
  const kept = mapped.filter((loop) => {
    if (loop.length < 3) return false;
    total += loop.length;
    return total <= MOST_POINTS;
  });
  if (kept.length === 0 || kept[0]!.length < 3) return null;
  return writeOutline(kept);
}

// A closed loop crosses itself when two of its sides that are not neighbours meet. Ends count as meeting.
const turn = (p: Pt, q: Pt, r: Pt): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
const between = (p: Pt, q: Pt, r: Pt): boolean => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
function meets(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const t1 = turn(c, d, a);
  const t2 = turn(c, d, b);
  const t3 = turn(a, b, c);
  const t4 = turn(a, b, d);
  if (((t1 > 0 && t2 < 0) || (t1 < 0 && t2 > 0)) && ((t3 > 0 && t4 < 0) || (t3 < 0 && t4 > 0))) return true;
  return (t1 === 0 && between(c, d, a)) || (t2 === 0 && between(c, d, b)) || (t3 === 0 && between(a, b, c)) || (t4 === 0 && between(a, b, d));
}
const side = (loop: Pt[], i: number): Pt => loop[(i + 1) % loop.length]!;
function crossesItself(loop: Pt[]): boolean {
  for (let i = 0; i < loop.length; i++) {
    for (let j = i + 2; j < loop.length; j++) {
      // The first and last sides share a corner: they are neighbours.
      if (i === 0 && j === loop.length - 1) continue;
      if (meets(loop[i]!, side(loop, i), loop[j]!, side(loop, j))) return true;
    }
  }
  return false;
}
function touch(one: Pt[], other: Pt[]): boolean {
  for (let i = 0; i < one.length; i++) {
    for (let j = 0; j < other.length; j++) if (meets(one[i]!, side(one, i), other[j]!, side(other, j))) return true;
  }
  return false;
}
/** Whether a point lies strictly inside a loop (a ray from it crosses the loop an odd number of times). */
function inside(point: Pt, loop: Pt[]): boolean {
  let crossings = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = side(loop, i);
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < ((b[0] - a[0]) * (point[1] - a[1])) / (b[1] - a[1]) + a[0]) crossings++;
  }
  return crossings % 2 === 1;
}
/** With a point that repeats the one before it taken out, and the first point not repeated at the end. */
function tidy(loop: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const point of loop) {
    const last = out.at(-1);
    if (!last || last[0] !== point[0] || last[1] !== point[1]) out.push(point);
  }
  if (out.length > 1 && out[0]![0] === out.at(-1)![0] && out[0]![1] === out.at(-1)![1]) out.pop();
  return out;
}

/**
 * The outline text back as loops, in units: the outline first, then its
 * holes. Anything that is not a sound outline (too many points, a line
 * rather than a shape, a loop that crosses itself) gives null, and a hole
 * that is not plainly inside the outline is left out; so the browser can
 * only ever hand the shop a shape that can be built.
 */
export function readOutline(text: unknown): Pt[][] | null {
  if (typeof text !== 'string' || text.length > 8000) return null;
  const loops: Pt[][] = [];
  let total = 0;
  for (const part of text.split('|')) {
    const loop = tidy(
      part
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => {
          const pair = word.split(',');
          return pair.length === 2 ? ([Number(pair[0]), Number(pair[1])] as Pt) : ([Number.NaN, Number.NaN] as Pt);
        }),
    );
    total += loop.length;
    if (loop.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 100000 || Math.abs(y) > 100000)) return null;
    if (total > MOST_POINTS) return null;
    if (loop.length >= 3 && areaOf(loop) !== 0) loops.push(loop);
  }
  // The largest loop is the outline; the rest can only be holes in it.
  loops.sort((a, b) => Math.abs(areaOf(b)) - Math.abs(areaOf(a)));
  if (loops.length === 0) return null;
  // Brought back to the standard place and size, whatever came in.
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of loops[0]!) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const k = UNITS / (maxX - minX);
  const mapped = loops.map((loop) => tidy(loop.map(([x, y]) => [Math.round((x - minX) * k), Math.round((y - minY) * k)] as Pt)));
  const outline = mapped[0]!;
  if (outline.length < 3 || areaOf(outline) === 0 || crossesItself(outline)) return null;
  const holes: Pt[][] = [];
  let points = outline.length;
  for (const hole of mapped.slice(1)) {
    if (points + hole.length > MOST_POINTS) break;
    if (hole.length < 3 || crossesItself(hole) || !inside(hole[0]!, outline) || touch(hole, outline) || holes.some((other) => touch(hole, other))) continue;
    holes.push(hole);
    points += hole.length;
  }
  return [outline, ...holes];
}

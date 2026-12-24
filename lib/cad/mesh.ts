// Triangle meshes in millimetres, Z up (the way slicers see a print), and the
// geometry every model is built from. Pure code with no dependencies, so the
// same functions run on the server (pricing, exports) and in the browser (preview).

export interface Mesh {
  /** x, y, z for each vertex. */
  positions: Float32Array;
  /** Three vertex indices per triangle, counter-clockwise seen from outside. */
  indices: Uint32Array;
}

/** A point in the plane (x, y). */
export type Pt = [number, number];

const EPS = 1e-9;

/** Collects triangles. Vertices are joined afterwards by `weld`, so callers may add the same point many times. */
export class Builder {
  private positions: number[] = [];
  private indices: number[] = [];

  vertex(x: number, y: number, z: number): number {
    this.positions.push(x, y, z);
    return this.positions.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** A quad from four points, in order around it. */
  quadPts(a: Pt3, b: Pt3, c: Pt3, d: Pt3): void {
    this.quad(this.vertex(...a), this.vertex(...b), this.vertex(...c), this.vertex(...d));
  }

  get count(): number {
    return this.indices.length / 3;
  }

  mesh(): Mesh {
    return { positions: Float32Array.from(this.positions), indices: Uint32Array.from(this.indices) };
  }
}

export type Pt3 = [number, number, number];

export function buildMesh(positions: ArrayLike<number>, indices: ArrayLike<number>): Mesh {
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/** Joins several meshes into one (several closed shells in one file is fine for STL, 3MF and slicers). */
export function mergeMeshes(meshes: Mesh[]): Mesh {
  let vertices = 0;
  let triangles = 0;
  for (const m of meshes) {
    vertices += m.positions.length;
    triangles += m.indices.length;
  }
  const positions = new Float32Array(vertices);
  const indices = new Uint32Array(triangles);
  let vo = 0;
  let io = 0;
  for (const m of meshes) {
    positions.set(m.positions, vo);
    const base = vo / 3;
    for (let i = 0; i < m.indices.length; i++) indices[io + i] = m.indices[i] + base;
    vo += m.positions.length;
    io += m.indices.length;
  }
  return { positions, indices };
}

export function mapMesh(mesh: Mesh, fn: (x: number, y: number, z: number) => Pt3): Mesh {
  const out = new Float32Array(mesh.positions.length);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const [x, y, z] = fn(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]);
    out[i] = x;
    out[i + 1] = y;
    out[i + 2] = z;
  }
  return { positions: out, indices: mesh.indices };
}

/** Moves a mesh, optionally mirroring it (a mirror flips the triangles back so they still face out). */
export function translateMesh(mesh: Mesh, dx = 0, dy = 0, dz = 0): Mesh {
  if (!dx && !dy && !dz) return mesh;
  return mapMesh(mesh, (x, y, z) => [x + dx, y + dy, z + dz]);
}

export function scaleMesh(mesh: Mesh, sx: number, sy = sx, sz = sx): Mesh {
  const flipped = sx * sy * sz < 0;
  const scaled = mapMesh(mesh, (x, y, z) => [x * sx, y * sy, z * sz]);
  return flipped ? flipMesh(scaled) : scaled;
}

/** Turns a mesh about the Z axis by an angle in degrees. */
export function rotateMesh(mesh: Mesh, degrees: number): Mesh {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return mapMesh(mesh, (x, y, z) => [x * c - y * s, x * s + y * c, z]);
}

export function flipMesh(mesh: Mesh): Mesh {
  const indices = new Uint32Array(mesh.indices.length);
  for (let i = 0; i < indices.length; i += 3) {
    indices[i] = mesh.indices[i];
    indices[i + 1] = mesh.indices[i + 2];
    indices[i + 2] = mesh.indices[i + 1];
  }
  return { positions: mesh.positions, indices };
}

export interface Bounds {
  min: Pt3;
  max: Pt3;
  size: Pt3;
}

export function bounds(mesh: Mesh): Bounds {
  const p = mesh.positions;
  if (p.length === 0) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] };
  const min: Pt3 = [p[0], p[1], p[2]];
  const max: Pt3 = [p[0], p[1], p[2]];
  for (let i = 3; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (p[i + k] < min[k]) min[k] = p[i + k];
      if (p[i + k] > max[k]) max[k] = p[i + k];
    }
  }
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

/** Puts the model on the print bed: sitting on z = 0 and centred. */
export function sitOnBed(mesh: Mesh): Mesh {
  const b = bounds(mesh);
  return translateMesh(mesh, -(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]);
}

/** Signed volume in mm³. Positive when the triangles face outward. */
export function volumeMm3(mesh: Mesh): number {
  const p = mesh.positions;
  const idx = mesh.indices;
  let total = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    // a · (b × c) / 6
    const cx = p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1];
    const cy = p[b + 2] * p[c] - p[b] * p[c + 2];
    const cz = p[b] * p[c + 1] - p[b + 1] * p[c];
    total += p[a] * cx + p[a + 1] * cy + p[a + 2] * cz;
  }
  return total / 6;
}

export function surfaceAreaMm2(mesh: Mesh): number {
  const p = mesh.positions;
  const idx = mesh.indices;
  let total = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    total += Math.hypot(cx, cy, cz) / 2;
  }
  return total;
}

/** Unit normal of one triangle. */
export function triangleNormal(mesh: Mesh, t: number): Pt3 {
  const p = mesh.positions;
  const a = mesh.indices[t * 3] * 3;
  const b = mesh.indices[t * 3 + 1] * 3;
  const c = mesh.indices[t * 3 + 2] * 3;
  const ux = p[b] - p[a];
  const uy = p[b + 1] - p[a + 1];
  const uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a];
  const vy = p[c + 1] - p[a + 1];
  const vz = p[c + 2] - p[a + 2];
  const n = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) || 1;
  return [(uy * vz - uz * vy) / n, (uz * vx - ux * vz) / n, (ux * vy - uy * vx) / n];
}

export interface EdgeStats {
  /** Every edge is shared by exactly two triangles, facing opposite ways: a solid that can be printed and exported as CAD. */
  closed: boolean;
  openEdges: number;
  nonManifoldEdges: number;
}

export function edgeStats(mesh: Mesh): EdgeStats {
  const idx = mesh.indices;
  const seen = new Map<string, number>();
  const add = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    seen.set(key, (seen.get(key) ?? 0) + (a < b ? 1 : -1));
  };
  for (let i = 0; i < idx.length; i += 3) {
    add(idx[i], idx[i + 1]);
    add(idx[i + 1], idx[i + 2]);
    add(idx[i + 2], idx[i]);
  }
  let openEdges = 0;
  let nonManifoldEdges = 0;
  for (const balance of seen.values()) {
    if (balance !== 0) openEdges++;
    // |balance| is 2 when both triangles run the same way round: a torn surface.
    if (Math.abs(balance) > 1) nonManifoldEdges++;
  }
  return { closed: seen.size > 0 && openEdges === 0, openEdges, nonManifoldEdges };
}

/**
 * Joins vertices that sit at the same spot and drops the empty triangles that
 * leaves behind. Builders may repeat points freely; this is what turns their
 * output into a clean, closed surface.
 */
export function weld(mesh: Mesh, tolerance = 1e-5): Mesh {
  const p = mesh.positions;
  const lookup = new Map<string, number>();
  const remap = new Uint32Array(p.length / 3);
  const positions: number[] = [];
  const k = 1 / tolerance;
  for (let v = 0; v < p.length / 3; v++) {
    const key = `${Math.round(p[v * 3] * k)},${Math.round(p[v * 3 + 1] * k)},${Math.round(p[v * 3 + 2] * k)}`;
    let index = lookup.get(key);
    if (index === undefined) {
      index = positions.length / 3;
      lookup.set(key, index);
      positions.push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
    }
    remap[v] = index;
  }
  const indices: number[] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = remap[mesh.indices[i]];
    const b = remap[mesh.indices[i + 1]];
    const c = remap[mesh.indices[i + 2]];
    if (a === b || b === c || a === c) continue;
    // Drop slivers (three points in a line): they enclose nothing and break the edge pairing.
    const ux = positions[b * 3] - positions[a * 3];
    const uy = positions[b * 3 + 1] - positions[a * 3 + 1];
    const uz = positions[b * 3 + 2] - positions[a * 3 + 2];
    const vx = positions[c * 3] - positions[a * 3];
    const vy = positions[c * 3 + 1] - positions[a * 3 + 1];
    const vz = positions[c * 3 + 2] - positions[a * 3 + 2];
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (area2 < 1e-8) continue;
    indices.push(a, b, c);
  }
  return { positions: Float32Array.from(positions), indices: Uint32Array.from(indices) };
}

/** Flips the whole model if it was built inside out. */
export function ensureOutward(mesh: Mesh): Mesh {
  return volumeMm3(mesh) < 0 ? flipMesh(mesh) : mesh;
}

/** A copy with every point rounded, for stable comparisons and smaller files. */
export function roundMesh(mesh: Mesh, decimals = 4): Mesh {
  const f = 10 ** decimals;
  const p = new Float32Array(mesh.positions.length);
  for (let i = 0; i < p.length; i++) p[i] = Math.round(mesh.positions[i] * f) / f;
  return { positions: p, indices: mesh.indices };
}

// --- Flat shapes -------------------------------------------------------------

export function signedArea(points: Pt[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** The same loop, turned round if need be so that it runs counter-clockwise (or clockwise) seen from above. */
export function ensureWinding(points: Pt[], counterClockwise: boolean): Pt[] {
  const ccw = signedArea(points) > 0;
  return ccw === counterClockwise ? points.slice() : points.slice().reverse();
}

/** A circle as a regular polygon. */
export function circle(cx: number, cy: number, radius: number, segments = 64): Pt[] {
  const points: Pt[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    points.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
  return points;
}

/** A rectangle from its lower-left corner. */
export function rect(x: number, y: number, width: number, height: number): Pt[] {
  return [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
}

/** A rectangle with rounded ends, lying along x, centred at the origin. */
export function stadium(length: number, width: number, segments = 32): Pt[] {
  const r = width / 2;
  const half = Math.max(0, length / 2 - r);
  const points: Pt[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = -Math.PI / 2 + (i / segments) * Math.PI;
    points.push([half + Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI / 2 + (i / segments) * Math.PI;
    points.push([-half + Math.cos(a) * r, Math.sin(a) * r]);
  }
  return points;
}

/** A ring segment (an arc with thickness), i.e. the shape of a C-clip, centred at the origin. The gap faces +x. */
export function crescent(outerRadius: number, innerRadius: number, gapDegrees: number, segments = 64): Pt[] {
  const start = gapDegrees / 2;
  const sweep = 360 - gapDegrees;
  const points: Pt[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = ((start + (i / segments) * sweep) * Math.PI) / 180;
    points.push([Math.cos(a) * outerRadius, Math.sin(a) * outerRadius]);
  }
  for (let i = segments; i >= 0; i--) {
    const a = ((start + (i / segments) * sweep) * Math.PI) / 180;
    points.push([Math.cos(a) * innerRadius, Math.sin(a) * innerRadius]);
  }
  return points;
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

/** Strictly inside a counter-clockwise triangle. Points on its edges do not count: they never block an ear. */
function pointInTriangle(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  return cross(a, b, p) > EPS && cross(b, c, p) > EPS && cross(c, a, p) > EPS;
}

function samePoint(a: Pt, b: Pt): boolean {
  return Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
}

/** The point of a closed loop closest to p, and how far away it is. */
function nearestOnLoop(loop: Pt[], p: Pt): { point: Pt; distance: number } {
  let best = { point: loop[0], distance: Infinity };
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length2 = dx * dx + dy * dy;
    const t = length2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2)) : 0;
    const q: Pt = [a[0] + dx * t, a[1] + dy * t];
    const distance = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (distance < best.distance) best = { point: q, distance };
  }
  return best;
}

/** Puts a point that lies part-way along one of a loop's edges in between that edge's ends. */
function splitLoopAt(loop: Pt[], p: Pt): boolean {
  if (loop.some((v) => samePoint(v, p))) return false;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length === 0) continue;
    const offLine = Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / length;
    const along = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
    if (offLine > 1e-7 || along < 0 || along > length * length) continue;
    loop.splice(i + 1, 0, p);
    return true;
  }
  return false;
}

function splice(outer: Pt[], pi: number, hole: Pt[], mi: number): Pt[] {
  const h = hole.length;
  const out = outer.slice(0, pi + 1);
  for (let k = 0; k <= h; k++) out.push(hole[(mi + k) % h]);
  out.push(outer[pi]);
  out.push(...outer.slice(pi + 1));
  return out;
}

/** The direction from v to p, as an angle counted counter-clockwise round from the direction from v to from. */
function angleFrom(v: Pt, from: Pt, p: Pt): number {
  const base = Math.atan2(from[1] - v[1], from[0] - v[0]);
  const turn = Math.atan2(p[1] - v[1], p[0] - v[0]) - base;
  return ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
}

/**
 * A loop comes to the corner v from one side and leaves towards another. For a
 * counter-clockwise loop the inside of that visit is the wedge you sweep going
 * clockwise from where it came to where it goes. Anything hung from v (a cut to
 * a hole) has to leave into that wedge, or the loop ends up folded over itself.
 */
function inInnerWedge(v: Pt, pred: Pt, succ: Pt, p: Pt): boolean {
  // Clockwise from pred to succ is the same sweep as counter-clockwise from succ to pred.
  return angleFrom(v, pred, p) > angleFrom(v, pred, succ) + 1e-12;
}

/**
 * Joins a hole to the outline at a chosen point of it, if that can be done
 * cleanly: the cut from the hole's corner must run into the inside of the
 * outline's visit to that point, with nothing of the outline in the way. Where
 * the point lies part-way along an edge the edge is split there (both ways
 * along it, when it is a cut already made for an earlier hole); points that
 * split a real side are handed back so that the walls are given them too.
 */
function attachHole(outline0: Pt[], hole: Pt[], mi: number, target: Pt): { merged: Pt[]; added: Pt[] } | null {
  const outline = outline0.slice();
  const m = hole[mi];
  let copies: number[] = [];
  for (let i = 0; i < outline.length; i++) if (samePoint(outline[i], target)) copies.push(i);
  const added: Pt[] = [];
  if (copies.length === 0) {
    // Part-way along one or more edges: a real side, or a cut (which is travelled twice).
    const edges: number[] = [];
    for (let i = 0; i < outline.length; i++) {
      if (onSegment(target, outline[i], outline[(i + 1) % outline.length])) edges.push(i);
    }
    const real = edges.filter((i) => !isCut(outline, i));
    const toSplit = real.length ? real : edges;
    if (toSplit.length === 0) return null;
    // Later ones first, so that the earlier indexes keep pointing where they did.
    toSplit.sort((x, y) => y - x);
    for (const edge of toSplit) outline.splice(edge + 1, 0, target);
    if (real.length) added.push(target);
    copies = [];
    for (let i = 0; i < outline.length; i++) if (outline[i] === target) copies.push(i);
  }
  for (const pi of copies) {
    const pred = outline[(pi - 1 + outline.length) % outline.length];
    const succ = outline[(pi + 1) % outline.length];
    if (samePoint(pred, m) || samePoint(succ, m)) continue;
    if (!inInnerWedge(target, pred, succ, m)) continue;
    // The cut itself must reach the outline without running through a real side.
    let clear = true;
    for (let i = 0; i < outline.length && clear; i++) {
      const a = outline[i];
      const b = outline[(i + 1) % outline.length];
      if (isCut(outline, i) || samePoint(a, target) || samePoint(b, target)) continue;
      if (segmentsProperlyCross(m, target, a, b)) clear = false;
    }
    if (!clear) continue;
    return { merged: splice(outline, pi, hole, mi), added };
  }
  return null;
}

/** Where a line from a point first meets the outline: the edge and the point of contact. */
function firstContact(outline: Pt[], from: Pt, towards: Pt): { edge: number; point: Pt } | null {
  const dx = towards[0] - from[0];
  const dy = towards[1] - from[1];
  let bestT = Infinity;
  let bestEdge = -1;
  let hit: Pt | null = null;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const den = dx * (b[1] - a[1]) - dy * (b[0] - a[0]);
    if (Math.abs(den) < 1e-12) continue;
    const t = ((a[0] - from[0]) * (b[1] - a[1]) - (a[1] - from[1]) * (b[0] - a[0])) / den;
    const u = ((a[0] - from[0]) * dy - (a[1] - from[1]) * dx) / den;
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 && t < bestT) {
      bestT = t;
      bestEdge = i;
      hit = [from[0] + dx * t, from[1] + dy * t];
    }
  }
  return hit ? { edge: bestEdge, point: hit } : null;
}

/**
 * Joins a hole into the outline around it (both counter-clockwise in, the
 * hole turned clockwise first) with a zero-width cut. The cut is made from the
 * hole's corner nearest to the outline to the nearest point of the outline, so
 * that several holes get short cuts ending in different places. A cut may not
 * run through a hole that is still waiting to be joined (`later`); if the
 * nearest ones all would, or cannot be made cleanly, the cut goes to the right
 * from the hole's right-most corner instead, where no waiting hole is in the
 * way (they all end further left).
 */
function mergeHole(outer: Pt[], hole: Pt[], later: Pt[][]): { merged: Pt[]; added: Pt[] } {
  const corners = hole
    .map((point, index) => ({ index, near: nearestOnLoop(outer, point) }))
    .sort((x, y) => x.near.distance - y.near.distance);
  for (const { index, near } of corners.slice(0, 8)) {
    if (crossesAny(hole[index], near.point, later)) continue;
    const attached = attachHole(outer, hole, index, near.point);
    if (attached) return attached;
  }
  let mi = 0;
  for (let i = 1; i < hole.length; i++) if (hole[i][0] > hole[mi][0]) mi = i;
  const contact = firstContact(outer, hole[mi], [hole[mi][0] + 1e6, hole[mi][1]]);
  if (contact) {
    const attached = attachHole(outer, hole, mi, contact.point);
    if (attached) return attached;
  }
  // Last resort: the nearest corner of the outline as it stands.
  let pi = 0;
  for (let i = 1; i < outer.length; i++) {
    if (Math.hypot(outer[i][0] - hole[mi][0], outer[i][1] - hole[mi][1]) < Math.hypot(outer[pi][0] - hole[mi][0], outer[pi][1] - hole[mi][1])) pi = i;
  }
  return { merged: splice(outer, pi, hole, mi), added: [] };
}

/** True when the outline runs along this edge in both directions: it is a cut made to join an earlier hole, not a real side. */
function isCut(outline: Pt[], edge: number): boolean {
  const n = outline.length;
  const a = outline[edge];
  const b = outline[(edge + 1) % n];
  for (let i = 0; i < n; i++) {
    if (i === edge) continue;
    if (samePoint(outline[i], b) && samePoint(outline[(i + 1) % n], a)) return true;
  }
  return false;
}

/** True when the stretch from a to b runs into any of the loops. */
function crossesAny(a: Pt, b: Pt, loops: Pt[][]): boolean {
  for (const loop of loops) {
    if (insideLoop(a, loop) || insideLoop(b, loop)) return true;
    for (let i = 0; i < loop.length; i++) {
      if (segmentsProperlyCross(a, b, loop[i], loop[(i + 1) % loop.length])) return true;
    }
  }
  return false;
}

/** True when p lies on the closed segment ab. */
function onSegment(p: Pt, a: Pt, b: Pt): boolean {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (Math.abs(cross(a, b, p)) > 1e-9 * (length || 1)) return false;
  const along = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
  return along >= -1e-9 && along <= length * length + 1e-9;
}

/** True when two segments cross at a point inside both of them (touching or overlapping does not count). */
function segmentsProperlyCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(a, b, c);
  const d2 = cross(a, b, d);
  const d3 = cross(c, d, a);
  const d4 = cross(c, d, b);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** True when the part of a polygon's boundary from a to b runs through the inside of a triangle. */
function segmentEntersTriangle(a: Pt, b: Pt, p: Pt, q: Pt, r: Pt): boolean {
  if (pointInTriangle(a, p, q, r) || pointInTriangle(b, p, q, r)) return true;
  if (segmentsProperlyCross(a, b, p, q) || segmentsProperlyCross(a, b, q, r) || segmentsProperlyCross(a, b, r, p)) return true;
  // Both ends sit on the triangle's sides while the line between them cuts across the middle.
  const onSide = (v: Pt) => onSegment(v, p, q) || onSegment(v, q, r) || onSegment(v, r, p);
  if (onSide(a) && onSide(b)) {
    return pointInTriangle([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], p, q, r);
  }
  return false;
}

/**
 * True when no other corner of the loop lies in the open stretch of a cut
 * from a to b. A cut that runs through a corner leaves that corner sitting in
 * the middle of an edge of the triangle on its other side: the surface is
 * whole to the eye, but to a slicer the edge is split. The two copies of a
 * point where a hole is joined on are the same point, and never count.
 */
function cutIsClean(list: Pt[], a: Pt, b: Pt): boolean {
  for (const p of list) {
    if (samePoint(p, a) || samePoint(p, b)) continue;
    if (onSegment(p, a, b)) return false;
  }
  return true;
}

/**
 * A corner is an ear when its triangle turns the right way and nothing of the
 * polygon runs through the inside of that triangle: no vertex, and no stretch
 * of boundary passing through with both ends on its sides. That second part
 * matters for shapes with holes, where the cuts joining the holes to the
 * outline are zero-width and easy to cut across by mistake.
 */
function isEar(list: Pt[], i: number): boolean {
  const n = list.length;
  const prev = list[(i - 1 + n) % n];
  const cur = list[i];
  const next = list[(i + 1) % n];
  if (cross(prev, cur, next) <= EPS) return false; // reflex or straight: not an ear
  if (!cutIsClean(list, prev, next)) return false;
  for (let j = 0; j < n; j++) {
    if (j === i || j === (i - 1 + n) % n) continue; // the ear's own two sides
    if (segmentEntersTriangle(list[j], list[(j + 1) % n], prev, cur, next)) return false;
  }
  return true;
}

function earClip(poly: Pt[], depth = 0): Pt[][] {
  const triangles: Pt[][] = [];
  const list = poly.slice();
  let guard = 0;
  while (list.length > 3 && guard++ < poly.length * poly.length) {
    let clipped = false;
    for (let i = 0; i < list.length; i++) {
      if (!isEar(list, i)) continue;
      const n = list.length;
      triangles.push([list[(i - 1 + n) % n], list[i], list[(i + 1) % n]]);
      list.splice(i, 1);
      clipped = true;
      break;
    }
    if (clipped) continue;
    // Stuck, which happens when the shape touches itself (one cut running past another).
    // Split what is left along a sound diagonal and fill the two halves separately.
    const halves = splitAlongDiagonal(list);
    if (halves) return [...triangles, ...earClip(halves[0], depth + 1), ...earClip(halves[1], depth + 1)];
    // Nothing sound to split along: take the narrowest corner that turns the right way and
    // whose cut is clean, which does the least harm; failing that, any that turns the right way.
    let fallback = -1;
    let fallbackTurn = Infinity;
    let anyTurn = -1;
    let anyFallbackTurn = Infinity;
    for (let i = 0; i < list.length; i++) {
      const n = list.length;
      const turn = cross(list[(i - 1 + n) % n], list[i], list[(i + 1) % n]);
      if (turn <= EPS) continue;
      if (turn < anyFallbackTurn) {
        anyFallbackTurn = turn;
        anyTurn = i;
      }
      if (turn < fallbackTurn && cutIsClean(list, list[(i - 1 + n) % n], list[(i + 1) % n])) {
        fallbackTurn = turn;
        fallback = i;
      }
    }
    if (anyTurn < 0 || depth > 64) break;
    if (fallback < 0) fallback = anyTurn;
    const n = list.length;
    triangles.push([list[(fallback - 1 + n) % n], list[fallback], list[(fallback + 1) % n]]);
    list.splice(fallback, 1);
  }
  if (list.length === 3 && cross(list[0], list[1], list[2]) > EPS) triangles.push([list[0], list[1], list[2]]);
  return triangles;
}

/** Crossing-number test: is a point inside a loop? Cuts that run out and back cancel out. */
function insideLoop(p: Pt, loop: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i];
    const b = loop[j];
    if (a[1] > p[1] === b[1] > p[1]) continue;
    if (a[0] + ((p[1] - a[1]) * (b[0] - a[0])) / (b[1] - a[1]) > p[0]) inside = !inside;
  }
  return inside;
}

/**
 * A line between two corners of a loop that crosses none of its sides and
 * lies inside it: cutting along it gives two smaller loops with the same
 * shape between them. Found by trying the close pairs first, so the cuts are short.
 */
function splitAlongDiagonal(list: Pt[]): [Pt[], Pt[]] | null {
  const n = list.length;
  for (let gap = 2; gap <= n - 2; gap++) {
    for (let i = 0; i + gap < n; i++) {
      const j = i + gap;
      const a = list[i];
      const b = list[j];
      if (samePoint(a, b)) continue;
      if (!cutIsClean(list, a, b)) continue;
      const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let clear = true;
      for (let k = 0; k < n && clear; k++) {
        const p = list[k];
        const q = list[(k + 1) % n];
        if (samePoint(p, a) || samePoint(p, b) || samePoint(q, a) || samePoint(q, b)) continue;
        if (segmentsProperlyCross(a, b, p, q)) clear = false;
        if (onSegment(mid, p, q)) clear = false;
      }
      if (clear && insideLoop(mid, list)) {
        return [list.slice(i, j + 1), [...list.slice(j), ...list.slice(0, i + 1)]];
      }
    }
  }
  return null;
}

/** A flat shape ready to be given height: its outlines (for the walls) and the triangles filling it. */
export interface FlatShape {
  /** The outline first, then each hole, all running the way the walls need. */
  loops: Pt[][];
  triangles: Pt[][];
}

/**
 * Fills a flat shape (an outline with optional holes) with triangles, each
 * counter-clockwise. Ear clipping with the holes bridged into the outline.
 * The outline comes back with extra points where the bridges land, so that
 * the walls built from it meet the filled area edge for edge.
 */
/** The outline with every hole bridged into it: one weakly simple loop. Used by flatten, and handy to look at. */
export function bridgedPolygon(outline: Pt[], holes: Pt[][] = []): Pt[] {
  let merged = ensureWinding(outline, true);
  const ordered = holes.map((h) => ensureWinding(h, false)).sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
  for (let i = 0; i < ordered.length; i++) merged = mergeHole(merged, ordered[i], ordered.slice(i + 1)).merged;
  return merged;
}

export function flatten(outline: Pt[], holes: Pt[][] = []): FlatShape {
  const outer = ensureWinding(outline, true);
  const wallHoles = holes.map((h) => ensureWinding(h, false));
  const ordered = wallHoles.slice().sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
  let merged = outer;
  const walls = outer.slice();
  for (const [index, hole] of ordered.entries()) {
    const { merged: next, added } = mergeHole(merged, hole, ordered.slice(index + 1));
    merged = next;
    // A bridge can land on a hole that was bridged before it, so the point goes into whichever loop has that edge.
    for (const point of added) {
      for (const loop of [walls, ...wallHoles]) if (splitLoopAt(loop, point)) break;
    }
  }
  return { loops: [walls, ...wallHoles], triangles: earClip(merged) };
}

/** Just the triangles that fill a flat shape. */
export function triangulate(outline: Pt[], holes: Pt[][] = []): Pt[][] {
  return flatten(outline, holes).triangles;
}

/** Maps each triangle's points (by value) back to indices in a combined point list. */
export function toIndexed(triangles: Pt[][], z: number, flip: boolean, builder: Builder): void {
  for (const [a, b, c] of triangles) {
    const ia = builder.vertex(a[0], a[1], z);
    const ib = builder.vertex(b[0], b[1], z);
    const ic = builder.vertex(c[0], c[1], z);
    if (flip) builder.tri(ia, ic, ib);
    else builder.tri(ia, ib, ic);
  }
}

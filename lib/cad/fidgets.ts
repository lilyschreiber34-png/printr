// Fidgets that come off the printer already assembled: jointed critters that
// bend in the hand, a chain of links, and a coin that spins on a bearing
// printed into it. The moving parts are printed in place around small gaps
// of air, so the gaps here are real millimetres: these models are not meant
// to be scaled down.
import { bounds, circle, mergeMeshes, mapMesh, type Mesh, type Pt } from './mesh';
import { cylinder, extrude, lathe, translateSolid } from './primitives';

const DEG = Math.PI / 180;

// --- The joint -------------------------------------------------------------------
// Every joint is the same. The piece in front ends in a round knuckle with a
// hole through it. The piece behind comes forward in a fork that fits either
// side of the knuckle and closes over the top of it, with a pin hanging from
// that bridge down through the hole. The two turn about the pin, this way
// and that, until the fork meets the neck of the knuckle.

/** Knuckle: outer radius. */
const KNUCKLE = 3.0;
/** Knuckle: radius of the hole through it. */
const HOLE = 1.9;
/** Pin: radius, leaving 0.3 mm of air all round. */
const PIN = 1.6;
/** Air between the fork and the knuckle, sideways. */
const SIDE_GAP = 0.4;
/** How wide a prong of the fork is. */
const PRONG = 2.4;
/** The fork's reach from the pin: the knuckle, the gap and a prong. */
const FORK = KNUCKLE + SIDE_GAP + PRONG;
/** Air between the top of the knuckle and the bridge over it. */
const UNDER = 0.6;
/** How thick the bridge over the knuckle is. */
const BRIDGE = 1.6;
/** From the pin to the back edge of the body the knuckle belongs to. */
const NECK = 3.4;
/** How far the fork reaches back into the body it grows out of. */
const ROOT = 0.6;
/** The narrowest a body can be and still cover its joint. */
const LEAST_WIDTH = 3.3;

/** Points along an arc, both ends included. */
function arc(cx: number, cy: number, r: number, from: number, to: number): Pt[] {
  const steps = Math.max(2, Math.ceil(Math.abs(to - from) / 9));
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (from + ((to - from) * i) / steps) * DEG;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

/** A rectangle with rounded corners from (x0, y0) to (x1, y1). */
function roundedRect(x0: number, y0: number, x1: number, y1: number, radius: number): Pt[] {
  const r = Math.max(0.05, Math.min(radius, (x1 - x0) / 2 - 0.01, (y1 - y0) / 2 - 0.01));
  return [[x0 + r, y0], ...arc(x1 - r, y0 + r, r, -90, 0), ...arc(x1 - r, y1 - r, r, 0, 90), ...arc(x0 + r, y1 - r, r, 90, 180), ...arc(x0 + r, y0 + r, r, 180, 270)];
}

/** A polygon with every corner rounded off. */
function roundedPolygon(points: Pt[], radius: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < points.length; i++) {
    const before = points[(i - 1 + points.length) % points.length];
    const corner = points[i];
    const after = points[(i + 1) % points.length];
    const r = Math.min(radius, 0.45 * Math.hypot(before[0] - corner[0], before[1] - corner[1]), 0.45 * Math.hypot(after[0] - corner[0], after[1] - corner[1]));
    const from = (Math.atan2(before[1] - corner[1], before[0] - corner[0]) / DEG + 360) % 360;
    const to = (Math.atan2(after[1] - corner[1], after[0] - corner[0]) / DEG + 360) % 360;
    // The short way round, which is the side the corner is on.
    let sweep = to - from;
    if (sweep > 180) sweep -= 360;
    if (sweep < -180) sweep += 360;
    out.push(...arc(corner[0], corner[1], r, from, from + sweep));
  }
  return out;
}

/** A rod with round ends from one point to another. */
function capsule(a: Pt, b: Pt, width: number): Pt[] {
  // Both ends together: a circle, such as a link as wide as it is long.
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) return circle(a[0], a[1], width / 2, 48);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const heading = Math.atan2(b[1] - a[1], b[0] - a[0]) / DEG;
  const nx = ((-width / 2) * (b[1] - a[1])) / length;
  const ny = ((width / 2) * (b[0] - a[0])) / length;
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], ...arc(b[0], b[1], width / 2, heading + 90, heading - 90), [a[0] - nx, a[1] - ny], ...arc(a[0], a[1], width / 2, heading - 90, heading - 270)];
}

/** A shape shrunk towards its own middle: a step on top of a body that rounds it off. */
function shrunk(outline: Pt[], share: number): Pt[] {
  let x = 0;
  let y = 0;
  for (const p of outline) {
    x += p[0] / outline.length;
    y += p[1] / outline.length;
  }
  return outline.map(([px, py]) => [x + (px - x) * share, y + (py - y) * share]);
}

/** True when a hole sits safely inside an outline. */
function fits(hole: Pt[], outline: Pt[]): boolean {
  for (const [x, y] of hole) {
    let inside = false;
    let nearest = Infinity;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i];
      const c = outline[(i + 1) % outline.length];
      if (a[1] !== c[1] && (a[1] > y) !== (c[1] > y) && x < ((c[0] - a[0]) * (y - a[1])) / (c[1] - a[1]) + a[0]) inside = !inside;
      const dx = c[0] - a[0];
      const dy = c[1] - a[1];
      const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      nearest = Math.min(nearest, Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t)));
    }
    if (!inside || nearest < 0.7) return false;
  }
  return true;
}

/** The same outline without a point repeated where two parts of it meet, or repeated at the end. */
function tidy(outline: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of outline) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-4) out.push(p);
  }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-4) out.pop();
  return out;
}

/** One flat piece of a shape, standing from a height. */
interface Slab {
  outline: Pt[];
  holes?: Pt[][];
  z?: number;
  height: number;
}

const lift = (parts: Slab[]): Mesh[] =>
  parts.map((p) => {
    const outline = tidy(p.outline);
    return extrude(outline, (p.holes ?? []).map(tidy).filter((h) => fits(h, outline)), p.height, p.z ?? 0);
  });

/**
 * The fork, drawn for the piece it belongs to: the pin is at x = FORK and
 * the piece's body starts at x = 0. Its two prongs end level with the pin
 * and widen towards the back, where they wrap round the knuckle and join
 * into a collar with rounded corners. With `cover` set the outline closes
 * straight across instead, which is the bridge that spans the knuckle.
 * `from` is where the fork starts at the back.
 */
function fork(cover: boolean, from = -ROOT): Pt[] {
  const inner = KNUCKLE + SIDE_GAP;
  const edge = 0.6;
  const corner = 2;
  const backArc = (side: 1 | -1) => (side === 1 ? arc(from + corner, FORK - corner, corner, 180, 90) : arc(from + corner, -(FORK - corner), corner, -90, -180));
  const pts: Pt[] = cover ? [[FORK - edge, FORK], ...arc(FORK - edge, FORK - edge, edge, 90, 0)] : [[FORK, inner], ...arc(FORK, 0, inner, 90, 270)];
  pts.push([FORK, -(FORK - edge)], ...arc(FORK - edge, -(FORK - edge), edge, 0, -90), [from + corner, -FORK], ...backArc(-1), [from, FORK - corner], ...backArc(1), [FORK - edge, FORK]);
  if (!cover) pts.push(...arc(FORK - edge, FORK - edge, edge, 90, 0));
  return pts;
}

/** The knuckle at the back of a piece whose body is `length` long. */
function knuckle(length: number): { outline: Pt[]; holes: Pt[][] } {
  const at = -length - NECK;
  return { outline: [[at, KNUCKLE], [-length + ROOT, KNUCKLE], [-length + ROOT, -KNUCKLE], [at, -KNUCKLE], ...arc(at, 0, KNUCKLE, -90, -270)], holes: [circle(at, 0, HOLE, 32)] };
}

/** How a chain of pieces is bent: every joint turns the same way (curled up), alternately (a wave), or not at all. */
export type Pose = 'curl' | 'wave' | 'flat';

/**
 * How a chain of pieces is bent. `turns[i]` is the angle, in degrees, at the
 * joint in front of piece i: every joint turns the same way (curled up into
 * a spiral), the turns rise and fall in a smooth S, or none at all.
 */
export function poseTurns(pieces: number, pose: Pose): number[] {
  const turns: number[] = [0];
  for (let i = 1; i < pieces; i++) turns.push(pose === 'curl' ? 18 : pose === 'wave' ? 16 * Math.sin((2 * Math.PI * (i - 0.5)) / (pieces - 1)) : 0);
  return turns;
}

/**
 * A chain of pieces, each drawn running back from x = 0, its front edge.
 * Every piece but the first gets a fork in front; every piece but the last
 * gets a knuckle behind. Each piece is then turned at its front joint.
 */
function jointed(pieces: { body: Slab[]; length: number }[], thickness: number, turns: number[]): Mesh {
  const out: Mesh[] = [];
  let ox = 0;
  let oy = 0;
  let facing = 0;
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i];
    let x = ox;
    let y = oy;
    let turned = facing;
    if (i > 0) {
      turned += (turns[i] ?? 0) * DEG;
      // The joint in front is the knuckle at the back of the piece in front: find where that ended up.
      const back = -pieces[i - 1].length - NECK;
      const bx = ox + Math.cos(facing) * back;
      const by = oy + Math.sin(facing) * back;
      x = bx - Math.cos(turned) * FORK;
      y = by - Math.sin(turned) * FORK;
    }
    const parts = [...lift(piece.body)];
    if (i > 0) {
      parts.push(...lift([{ outline: fork(false), height: thickness }, { outline: fork(false, 0), z: thickness, height: UNDER }, { outline: fork(true, 0), z: thickness + UNDER, height: BRIDGE }]));
      parts.push(translateSolid(cylinder(2 * PIN, thickness + UNDER + BRIDGE * 0.6, 0, 32), FORK, 0, 0));
    }
    if (i < pieces.length - 1) {
      const joint = knuckle(piece.length);
      parts.push(...lift([{ outline: joint.outline, holes: joint.holes, height: thickness }]));
    }
    const cos = Math.cos(turned);
    const sin = Math.sin(turned);
    out.push(...parts.map((mesh) => mapMesh(mesh, (px, py, z) => [x + cos * px - sin * py, y + sin * px + cos * py, z])));
    ox = x;
    oy = y;
    facing = turned;
  }
  return mergeMeshes(out);
}

// --- Animals ---------------------------------------------------------------------

export type Animal = 'snake' | 'worm' | 'lizard' | 'axolotl' | 'shark' | 'butterfly' | 'dragon';

interface AnimalDef {
  id: Animal;
  label: string;
  /** Half the width of each piece from the head back, as a share of the widest piece. */
  widths: number[];
  /** Fewest and most pieces that make a sensible animal. */
  range: [number, number];
  pose: Pose;
}

export const ANIMALS: AnimalDef[] = [
  { id: 'snake', label: 'Snake', widths: [1.05, 0.84, 0.95, 1, 0.97, 0.9, 0.82, 0.74, 0.66, 0.58, 0.5, 0.44, 0.4, 0.38, 0.36, 0.34], range: [8, 16], pose: 'curl' },
  { id: 'worm', label: 'Caterpillar', widths: [0.98, 1.02, 1.05, 1.05, 1, 0.92, 0.82, 0.7, 0.58, 0.5], range: [5, 10], pose: 'wave' },
  { id: 'lizard', label: 'Lizard', widths: [1, 0.7, 0.9, 1, 1, 0.92, 0.74, 0.56, 0.42, 0.34, 0.3], range: [8, 14], pose: 'wave' },
  { id: 'axolotl', label: 'Axolotl', widths: [1.2, 0.8, 0.95, 1.05, 1, 0.86, 0.66, 0.46, 0.36, 0.3], range: [8, 14], pose: 'wave' },
  { id: 'shark', label: 'Shark', widths: [0.78, 0.95, 1, 0.95, 0.8, 0.58, 0.4, 0.34], range: [6, 11], pose: 'wave' },
  { id: 'butterfly', label: 'Butterfly', widths: [0.62, 0.5, 0.56, 0.56, 0.5, 0.44, 0.38, 0.34], range: [5, 10], pose: 'flat' },
  { id: 'dragon', label: 'Dragon', widths: [1, 0.8, 0.95, 1, 0.96, 0.86, 0.7, 0.54, 0.4, 0.34, 0.3], range: [9, 14], pose: 'wave' },
];

export function animalDef(id: string): AnimalDef {
  return ANIMALS.find((a) => a.id === id) ?? ANIMALS[0];
}

const halfWidth = (def: AnimalDef, piece: number, widest: number): number => Math.max(LEAST_WIDTH, (def.widths[Math.min(piece, def.widths.length - 1)] * widest) / 2);

/** How long the body of a piece is. The head is longest, the tail pieces shortest. */
function pieceLength(def: AnimalDef, piece: number, count: number, half: number): number {
  if (def.id === 'worm') return 2 * half;
  if (piece === 0) return Math.max(9, half + 5);
  if (piece >= count - 3) return 6;
  return 7;
}

/** The head: wider than the neck behind it, with eyes through it. Its back edge is the joint at -length. */
function head(def: AnimalDef, half: number, length: number): { outline: Pt[]; holes: Pt[][] } {
  const eyes = (x: number, spread: number, r = 1.05): Pt[][] => [circle(x, half * spread, r, 28), circle(x, -half * spread, r, 28)];
  switch (def.id) {
    case 'shark':
      return {
        outline: capsule([-length + half * 1.03, 0], [-1.4, 0], 2.06 * half),
        // Eyes, and a gill slit behind each one.
        holes: [...eyes(-length * 0.36, 0.5), capsule([-length * 0.66, half * 0.18], [-length * 0.76, half * 0.74], 1.6), capsule([-length * 0.66, -half * 0.18], [-length * 0.76, -half * 0.74], 1.6)],
      };
    case 'lizard':
      return { outline: roundedPolygon([[0.6, 0], [-length * 0.33, half * 0.78], [-length * 0.65, half], [-length, half * 0.9], [-length, -half * 0.9], [-length * 0.65, -half], [-length * 0.33, -half * 0.78]], 1.8), holes: eyes(-length * 0.46, 0.55, 0.95) };
    case 'axolotl':
      return { outline: capsule([-length + half, 0], [-2.2, 0], 2 * half), holes: eyes(-length * 0.36, 0.55, 1.1) };
    case 'butterfly':
      return { outline: capsule([-length + half, 0], [-2.4, 0], 2 * half), holes: eyes(-length * 0.4, 0.5, 0.9) };
    case 'dragon':
      return { outline: roundedPolygon([[1, 0], [-length * 0.28, half * 0.8], [-length * 0.62, half], [-length, half * 0.95], [-length, -half * 0.95], [-length * 0.62, -half], [-length * 0.28, -half * 0.8]], 1.6), holes: eyes(-length * 0.46, 0.55, 0.95) };
    default:
      return { outline: capsule([-length + half, 0], [-1.2, 0], 2 * half), holes: eyes(-length * 0.38, 0.5) };
  }
}

/** The last piece, which narrows to whatever the animal ends in. */
function tail(def: AnimalDef, half: number, length: number): Pt[] {
  switch (def.id) {
    case 'shark':
      return roundedPolygon([[0, half], [-length * 0.55, half * 0.9], [-length - 10, half + 9], [-length - 7.5, half * 0.9], [-length - 5.5, 0], [-length - 7.5, -half * 0.9], [-length - 10, -(half + 9)], [-length * 0.55, -half * 0.9], [0, -half]], 1.2);
    case 'dragon':
      return roundedPolygon([[0, half], [-length * 0.45, half + 1.5], [-length - 1, half * 0.5 + 3.5], [-length - 4.5, 0], [-length - 1, -(half * 0.5 + 3.5)], [-length * 0.45, -(half + 1.5)], [0, -half]], 0.9);
    default:
      return capsule([-length - 1.2, 0], [-half, 0], 2 * half);
  }
}

/** A leg: out and back to a knee, then out and forward to a round foot. */
function leg(length: number, half: number, reaches: boolean): Pt[][] {
  const x = -length / 2;
  const a: Pt = [x, half - 0.4];
  const b: Pt = [x + (reaches ? -5.5 : 5.5), half + 7];
  const c: Pt = [x + (reaches ? 1.5 : -1.5), half + 12.5];
  return [capsule(a, b, 4.6), capsule(b, c, 3.8), circle(c[0], c[1], 2.9, 32)];
}

/**
 * Wings, fins, gills, horns and antennae: flat shapes that stand on the bed
 * beside the body. Nothing here reaches back next to one of the piece's own
 * joints, where the fork of the piece behind turns.
 */
function trimmings(def: AnimalDef, piece: number, half: number, length: number, thickness: number): Slab[] {
  // The same shapes on both sides, each an outline of its own, `share` of the body's thickness.
  const pair = (shapes: () => Pt[][], share: number): Slab[] => [1, -1].flatMap((side) => shapes().map((outline) => ({ outline: outline.map(([x, y]) => [x, y * side] as Pt), height: thickness * share })));
  switch (def.id) {
    case 'worm':
      return piece === 0 ? pair(() => [capsule([-half * 0.2, half * 0.55], [half * 1.5, half * 1.15], 2)], 0.6) : [];
    case 'lizard':
      if (piece === 2 || piece === 5) return pair(() => leg(length, half, piece === 2), 0.85);
      return [];
    case 'axolotl':
      if (piece === 2 || piece === 4) return pair(() => leg(length, half, piece === 2), 0.85);
      if (piece === 0) return pair(() => [capsule([-3.2, half * 0.85], [-6.6, half + 5.5], 2.2), capsule([-4.9, half * 0.9], [-9.6, half + 6.5], 2.2), capsule([-6.6, half * 0.85], [-12.6, half + 5.5], 2.2)], 0.6);
      return [];
    case 'shark':
      if (piece === 2) return pair(() => [roundedPolygon([[-0.6, half - 0.8], [-9.5, half + 9], [-11, half + 7.4], [-7, half - 0.8]], 0.8)], 0.6);
      return [];
    case 'butterfly': {
      // The fore wings sweep forward and out, the hind wings back and out.
      const fore: Pt[] = [[1.2, half], [1.6, half + 10], [-0.5, half + 21], [-6, half + 23], [-10.5, half + 17], [-9.5, half + 9], [-6, 6.6], [-2.8, half]];
      const hind: Pt[] = [[-0.2, half], [-2.6, 7.4], [-4, half + 13], [-10, half + 16], [-15.5, half + 11], [-14.5, half + 4.5], [-9.5, 7], [-3.4, half]];
      const wing = (points: Pt[], dot: Pt, round: number): Slab[] => {
        const outline = roundedPolygon(points, round);
        const spots: Pt[][] = [circle(dot[0], dot[1], 1.6, 28), circle(dot[0] - 3.5, dot[1] - 5, 1.1, 24)].filter((d) => fits(d, outline));
        return [1, -1].map((side) => ({ outline: outline.map(([x, y]) => [x, y * side] as Pt), holes: spots.map((d) => d.map(([x, y]) => [x, y * side] as Pt)), height: thickness * 0.42 }));
      };
      if (piece === 1) return wing(fore, [-4, half + 13], 2.6);
      if (piece === 2) return wing(hind, [-9.5, half + 8], 2.6);
      if (piece === 0) return pair(() => [capsule([-1.4, half * 0.5], [4.6, half * 2.1], 1.7)], 0.55);
      return [];
    }
    case 'dragon':
      if (piece === 2 || piece === 5) return pair(() => leg(length, half, piece === 2), 0.85);
      if (piece === 3)
        return pair(() => [roundedPolygon([[-0.4, half], [-1.5, half + 12], [-4, half + 21], [-9, half + 25], [-15, half + 22], [-12.5, half + 15], [-17, half + 12], [-13, half + 6], [-8, half + 3.2], [-5, half]], 1.4)], 0.42);
      if (piece === 0) return pair(() => [capsule([-5.4, half * 0.45], [-0.8, half * 0.78], 2.6)], 0.8);
      return [];
    default:
      return [];
  }
}

/** The body of one piece, in its own coordinates. */
function pieceBody(def: AnimalDef, piece: number, count: number, widest: number, thickness: number): { body: Slab[]; length: number } {
  const half = halfWidth(def, piece, widest);
  const length = pieceLength(def, piece, count, half);
  const last = piece === count - 1;
  let outline: Pt[];
  let holes: Pt[][] = [];
  if (def.id === 'worm') outline = circle(-half, 0, half, 56);
  else if (piece === 0) ({ outline, holes } = head(def, half, length));
  else if (last) outline = tail(def, half, length);
  else outline = roundedRect(-length, -half, 0, half, Math.min(half, length / 2) * 0.9);

  const body: Slab[] = [{ outline, holes, height: thickness }];
  // A smaller step on top rounds the body off.
  if (def.id === 'worm') {
    body.push({ outline: circle(-half, 0, half - 1.4, 48), z: thickness, height: 1.5 });
    if (half > 5.2) body.push({ outline: circle(-half, 0, half - 3, 40), z: thickness + 1.5, height: 1.4 });
  } else if (half >= 4.6 && piece > 0 && !last) {
    body.push({ outline: roundedRect(-length + 1.1, -half + 1.1, -1.1, half - 1.1, Math.min(half - 1.1, (length - 2.2) / 2) * 0.9), z: thickness, height: 1.5 });
  } else if (half >= 5 && piece === 0) {
    body.push({ outline: shrunk(outline, 0.8), z: thickness, height: 1.4 });
  }
  // A dot through each piece of a snake's back.
  if (def.id === 'snake' && piece > 0 && !last && half >= 4.8) body[0].holes = [circle(-length / 2, 0, 1.2, 28)];
  if (def.id === 'lizard' && piece > 0 && !last && half >= 5.4) body[0].holes = [circle(-length / 2, half * 0.45, 0.95, 24), circle(-length / 2, -half * 0.45, 0.95, 24)];
  return { body: [...body, ...trimmings(def, piece, half, length, thickness)], length };
}

// --- Built models ----------------------------------------------------------------

// Building an animal takes a moment, and the same one is asked for again and again while a page is made.
const built = new Map<string, Mesh>();
function remember(key: string, make: () => Mesh): Mesh {
  let mesh = built.get(key);
  if (!mesh) {
    mesh = make();
    if (built.size > 300) built.clear();
    built.set(key, mesh);
  }
  return mesh;
}

/** The jointed animal, bent into its pose. */
export function critterMesh(animal: string, pieces: number, width: number, thickness: number, pose: string): Mesh {
  return remember([animal, pieces, width, thickness, pose].join('|'), () => {
    const def = animalDef(animal);
    const how = poseTurns(pieces, (['curl', 'wave', 'flat'].includes(pose) ? pose : def.pose) as Pose);
    return jointed(Array.from({ length: pieces }, (_, i) => pieceBody(def, i, pieces, width, thickness)), thickness, how);
  });
}

/** Printed size x, y, z in millimetres. */
export function critterSize(animal: string, pieces: number, width: number, thickness: number, pose: string): [number, number, number] {
  const b = bounds(critterMesh(animal, pieces, width, thickness, pose));
  return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
}

/** How far the animal reaches along the bed, before it is bent: for keeping long ones on the printer. */
export function critterReach(animal: string, pieces: number, width: number): number {
  const def = animalDef(animal);
  let reach = 0;
  for (let i = 0; i < pieces; i++) reach += pieceLength(def, i, pieces, halfWidth(def, i, width)) + (i < pieces - 1 ? NECK + FORK : 0);
  return reach + 12;
}

/** A chain of flat links, each passing its joint through the one in front. */
export function chainMesh(links: number, length: number, width: number, thickness: number, pose: string): Mesh {
  return remember(['chain', links, length, width, thickness, pose].join('|'), () => {
    const side = 2;
    const body: Slab = { outline: capsule([-width / 2, 0], [-length + width / 2, 0], width), height: thickness };
    if (width - 2 * side >= 3.2) body.holes = [capsule([-width / 2, 0], [-length + width / 2, 0], width - 2 * side)];
    const trimmed: Slab = { ...body, outline: roundedRect(-length + 0.9, -width / 2 + 0.9, -0.9, width / 2 - 0.9, Math.min(width / 2 - 0.9, (length - 1.8) / 2) * 0.95), holes: body.holes, z: thickness, height: 1.2 };
    return jointed(Array.from({ length: links }, () => ({ body: [body, trimmed], length })), thickness, poseTurns(links, (['curl', 'wave', 'flat'].includes(pose) ? pose : 'wave') as Pose));
  });
}

export function chainSize(links: number, length: number, width: number, thickness: number, pose: string): [number, number, number] {
  const b = bounds(chainMesh(links, length, width, thickness, pose));
  return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
}

/** A scalloped outline: the grip on the top of the coin. */
function scalloped(radius: number, lobes: number, depth: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 240; i++) {
    const a = (i / 240) * Math.PI * 2;
    const r = radius - depth * (0.5 - 0.5 * Math.cos(lobes * a));
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}

/**
 * The spinner coin: a heavy disc inside a ring, caught between a lip at the
 * bottom of the ring and one at the top. Both are printed in one go: the
 * disc stands on the bed inside the ring, and the sloping undersides of its
 * flange and of the ring's top lip keep them from drooping into each other.
 */
export function coinMesh(diameter: number, height: number): Mesh {
  const outer = diameter / 2;
  const flange = outer - 3.2;
  const core = Math.max(6, flange - 4);
  const lip = 2;
  const air = 0.5;
  const knob = core * 0.72;
  const knobHeight = 3.6;
  const spinner = lathe(
    [
      [0, 0],
      [core, 0],
      [core, lip + 1],
      [flange, lip + 1.8],
      [flange, height - lip - 1.8],
      [core, height - lip - 1],
      [core, height],
      [knob, height],
      [knob, height + knobHeight],
      [knob * 0.78, height + knobHeight + 0.7],
      [0, height + knobHeight + 0.9],
    ],
    96,
  );
  const ring = lathe(
    [
      [core + air, 0],
      [outer, 0],
      [outer, height],
      [core + air, height],
      [core + air, height - lip],
      [flange + air, height - lip - 1.2],
      [flange + air, lip],
      [core + air, lip],
      [core + air, 0],
    ],
    96,
  );
  const grip = extrude(scalloped(knob + 0.55, 18, 0.6), [], knobHeight, height);
  return mergeMeshes([spinner, ring, grip]);
}

export function coinSize(diameter: number, height: number): [number, number, number] {
  return [diameter, diameter, height + 4.5];
}

export { KNUCKLE, FORK, NECK, SIDE_GAP };

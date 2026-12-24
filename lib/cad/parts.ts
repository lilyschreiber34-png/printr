// The parametric parts: one template per kind of thing the shop can draft from
// a few measurements. Each template says which measurements it takes, keeps
// them sensible together, and builds the solid. The shop's own products are
// the same templates with chosen measurements.
import { bounds, circle, crescent, ensureOutward, flipMesh, mapMesh, sitOnBed, stadium, type Mesh, type Pt } from './mesh';
import { box, cup, cylinder, extrude, lathe, tube, vessel } from './primitives';
import { silhouetteOutline } from './silhouettes';
import { ANIMALS, animalDef, chainMesh, chainSize, coinMesh, coinSize, critterMesh, critterSize } from './fidgets';
import { readOutline, UNITS, writeOutline } from '../trace';

/** Parameter values: numbers in millimetres (or plain counts), or a choice id. */
export type Params = Record<string, number | string>;

export interface ParamDef {
  key: string;
  label: string;
  type: 'length' | 'count' | 'angle' | 'choice';
  min?: number;
  max?: number;
  step?: number;
  default: number | string;
  choices?: { value: string; label: string }[];
  help?: string;
}

export interface PartTemplate {
  id: string;
  label: string;
  category: 'part' | 'fun';
  blurb: string;
  params: ParamDef[];
  /** Keeps dependent measurements sensible together (a bore smaller than its flange). Runs after clamping. */
  adjust?(p: Record<string, number>): Record<string, number>;
  /** True for a shape that is not offered to pick, because it only makes sense once something else has been found: the outline of a photo. */
  hidden?: boolean;
  /** Values that are not measurements, checked here and kept as they come out (the outline of a traced part). */
  keep?(input: Record<string, unknown> | null | undefined): Record<string, string | number>;
  build(p: Params): Mesh;
  /** Printed size x, y, z in mm. */
  size(p: Params): [number, number, number];
  /** The angle this model reads best from in the shop's pictures. Left out for models that look right from the usual low angle. */
  view?: { tilt?: number; turn?: number };
}

const SEG = 64;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const length = (key: string, label: string, min: number, max: number, defaultValue: number, help?: string): ParamDef => ({
  key,
  label,
  type: 'length',
  min,
  max,
  step: 0.5,
  default: defaultValue,
  help,
});
const count = (key: string, label: string, min: number, max: number, defaultValue: number, help?: string): ParamDef => ({
  key,
  label,
  type: 'count',
  min,
  max,
  step: 1,
  default: defaultValue,
  help,
});

const num = (p: Params, key: string): number => Number(p[key]) || 0;

/** Evenly spaced positions between two ends, for a row of holes. */
function row(from: number, to: number, n: number): number[] {
  if (n <= 1) return [(from + to) / 2];
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
}

/** An L-shaped plate lying flat, with a row of round holes along the middle of each leg. */
function lBracket(legA: number, legB: number, width: number, thickness: number, holes: number, holeDia: number, inset: number): Mesh {
  const outline: Pt[] = [
    [0, 0],
    [legA, 0],
    [legA, width],
    [width, width],
    [width, legB],
    [0, legB],
  ];
  const loops: Pt[][] = [];
  if (holeDia > 0) {
    const r = holeDia / 2;
    for (const x of row(inset, legA - inset, holes)) loops.push(circle(x, width / 2, r, 32));
    // The corner square belongs to both legs: when the first leg already has a hole
    // in it, the second leg's row starts where the corner ends.
    for (const y of row(inset, legB - inset, holes)) {
      if (inset < width && y < width) continue;
      loops.push(circle(width / 2, y, r, 32));
    }
  }
  return sitOnBed(extrude(outline, loops, thickness));
}

/** A profile drawn across x and y, given thickness along what becomes the y axis (so it stands in x and z). */
function upright(profile: Pt[], thickness: number, holes: Pt[][] = []): Mesh {
  const flat = extrude(profile, holes, thickness);
  // (x, y, z) -> (x, z, y) is a mirror image, so the triangles are turned back the right way round.
  return flipMesh(mapMesh(flat, (x, y, z) => [x, z, y]));
}

/** A profile lying across x and y, run along z, then laid down so it runs along x instead. */
function laid(profile: Pt[], run: number): Mesh {
  const stood = extrude(profile, [], run);
  // (x, y, z) -> (z, x, y) is a rotation, so nothing faces the wrong way.
  return mapMesh(stood, (x, y, z) => [z, x, y]);
}

/** A ribbed outline (a star with flat-tipped ribs): the body of a knob. */
function ribbed(radius: number, ribs: number, depth: number): Pt[] {
  const out: Pt[] = [];
  const step = (Math.PI * 2) / ribs;
  for (let i = 0; i < ribs; i++) {
    const a = i * step;
    out.push([Math.cos(a) * (radius - depth), Math.sin(a) * (radius - depth)]);
    out.push([Math.cos(a + step * 0.3) * radius, Math.sin(a + step * 0.3) * radius]);
    out.push([Math.cos(a + step * 0.7) * radius, Math.sin(a + step * 0.7) * radius]);
  }
  return out;
}

/** A spur gear's outline: simple trapezoidal teeth, fine for toys and light duty. */
function gearOutline(pitchRadius: number, teeth: number): Pt[] {
  const tooth = (pitchRadius * 2) / teeth;
  const tip = pitchRadius + tooth;
  const root = pitchRadius - 1.25 * tooth;
  const step = (Math.PI * 2) / teeth;
  const out: Pt[] = [];
  const at = (r: number, a: number): Pt => [Math.cos(a) * r, Math.sin(a) * r];
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    out.push(at(root, a + step * 0.1));
    out.push(at(root, a + step * 0.2));
    out.push(at(tip, a + step * 0.32));
    out.push(at(tip, a + step * 0.48));
    out.push(at(root, a + step * 0.6));
    out.push(at(root, a + step * 0.85));
  }
  return out;
}

/**
 * Three lobes around a hub, joined into one outline: a fidget spinner. The
 * outline follows each lobe round its far side, then the hub round to the
 * next lobe, always counter-clockwise.
 */
function spinnerOutline(hub: number, arm: number, lobe: number): { outline: Pt[]; lobes: Pt[] } {
  // Where a lobe circle meets the hub circle, as a triangle of sides hub, lobe, arm.
  const a = (arm * arm + hub * hub - lobe * lobe) / (2 * arm);
  const h = Math.sqrt(Math.max(0, hub * hub - a * a));
  const alpha = Math.atan2(h, a); // angle from the arm to a meeting point, seen from the hub
  const gamma = Math.atan2(h, arm - a); // and seen from the lobe
  const outline: Pt[] = [];
  const arc = (cx: number, cy: number, r: number, from: number, sweep: number) => {
    if (sweep <= 0) return;
    const steps = Math.max(3, Math.ceil((sweep * r) / 0.5));
    for (let i = 0; i <= steps; i++) {
      const t = from + (sweep * i) / steps;
      outline.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]);
    }
  };
  const lobes: Pt[] = [];
  for (let i = 0; i < 3; i++) {
    const phi = Math.PI / 2 + (i * Math.PI * 2) / 3;
    const cx = Math.cos(phi) * arm;
    const cy = Math.sin(phi) * arm;
    lobes.push([cx, cy]);
    arc(cx, cy, lobe, phi - Math.PI + gamma, 2 * Math.PI - 2 * gamma);
    arc(0, 0, hub, phi + alpha, (Math.PI * 2) / 3 - 2 * alpha);
  }
  return { outline, lobes };
}

/** How many points a fluted ring is drawn with, and where it starts: a whole number of points per flute, crests included. */
function fluteSampling(flutes: number): { points: number; start: number } {
  const perFlute = Math.max(4, 4 * Math.round(160 / (4 * flutes)));
  return { points: perFlute * flutes, start: Math.PI / 2 / flutes };
}

/** Width and depth of the widest ring of a fluted vase. */
function vaseExtent(radius: number, depth: number, flutes: number): [number, number] {
  const { points, start } = fluteSampling(flutes);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points; i++) {
    const theta = start + (i / points) * Math.PI * 2;
    const r = radius + depth * Math.sin(theta * flutes);
    minX = Math.min(minX, Math.cos(theta) * r);
    maxX = Math.max(maxX, Math.cos(theta) * r);
    minY = Math.min(minY, Math.sin(theta) * r);
    maxY = Math.max(maxY, Math.sin(theta) * r);
  }
  return [maxX - minX, maxY - minY];
}

// --- Replacement parts --------------------------------------------------------

export const TEMPLATES: PartTemplate[] = [
  {
    id: 'block',
    label: 'Block',
    category: 'part',
    blurb: 'A plain rectangular block or blank, cut to size.',
    params: [length('l', 'Length', 5, 250, 50), length('w', 'Width', 5, 250, 30), length('h', 'Height', 2, 200, 20)],
    build: (p) => box(num(p, 'l'), num(p, 'w'), num(p, 'h')),
    size: (p) => [num(p, 'l'), num(p, 'w'), num(p, 'h')],
  },
  {
    id: 'pin',
    label: 'Pin, dowel or rod',
    category: 'part',
    blurb: 'A round shaft, printed standing up so it is strong along its length.',
    params: [length('d', 'Diameter', 1.5, 60, 8), length('l', 'Length', 5, 300, 60)],
    build: (p) => cylinder(num(p, 'd'), num(p, 'l')),
    size: (p) => [num(p, 'd'), num(p, 'd'), num(p, 'l')],
  },
  {
    id: 'spacer',
    label: 'Spacer, bushing or sleeve',
    category: 'part',
    blurb: 'A tube: something fits through the middle, something else fits around the outside.',
    params: [length('od', 'Outer diameter', 3, 120, 16), length('id', 'Inner diameter', 1, 116, 8), length('l', 'Length', 2, 150, 20)],
    adjust: (p) => ({ ...p, id: Math.min(p.id, p.od - 1.6) }),
    build: (p) => tube(num(p, 'od'), num(p, 'id'), num(p, 'l')),
    size: (p) => [num(p, 'od'), num(p, 'od'), num(p, 'l')],
  },
  {
    id: 'washer',
    label: 'Washer, ring or shim',
    category: 'part',
    blurb: 'A flat ring: takes up play, spreads the load of a screw, stops a rattle.',
    params: [length('od', 'Outer diameter', 4, 160, 24), length('id', 'Inner diameter', 1.5, 156, 10), length('t', 'Thickness', 0.4, 12, 1.6)],
    adjust: (p) => ({ ...p, id: Math.min(p.id, p.od - 1.6) }),
    build: (p) => tube(num(p, 'od'), num(p, 'id'), num(p, 't')),
    size: (p) => [num(p, 'od'), num(p, 'od'), num(p, 't')],
  },
  {
    id: 'plug',
    label: 'Cap, plug or foot',
    category: 'part',
    blurb: 'Pushes over the end of something. Solid when the inner size is 0, hollow otherwise.',
    params: [
      length('od', 'Outer diameter', 5, 150, 30),
      length('id', 'Inner diameter (0 = solid)', 0, 146, 25),
      length('h', 'Depth', 3, 120, 15),
      length('f', 'Floor thickness', 1, 20, 3),
    ],
    adjust: (p) => ({ ...p, id: p.id <= 0 ? 0 : Math.min(p.id, p.od - 2.4), f: Math.min(p.f, p.h - 1) }),
    build: (p) =>
      num(p, 'id') > 0
        ? cup({ kind: 'circle', diameter: num(p, 'od') }, num(p, 'h'), (num(p, 'od') - num(p, 'id')) / 2, num(p, 'f'))
        : cylinder(num(p, 'od'), num(p, 'h')),
    size: (p) => [num(p, 'od'), num(p, 'od'), num(p, 'h')],
  },
  {
    id: 'plate',
    label: 'Plate with mounting holes',
    category: 'part',
    blurb: 'A flat plate with screw holes in the corners or in a row along the middle.',
    params: [
      length('l', 'Length', 10, 300, 80),
      length('w', 'Width', 10, 300, 40),
      length('t', 'Thickness', 1, 20, 4),
      length('hole', 'Hole diameter', 0, 14, 4),
      { key: 'pattern', label: 'Holes', type: 'choice', default: 'corners', choices: [{ value: 'corners', label: 'Four corners' }, { value: 'line', label: 'A row along the middle' }] },
      count('n', 'Holes in the row', 2, 8, 4),
      length('inset', 'Hole distance from the edge', 2, 80, 8),
    ],
    adjust: (p) => {
      const inset = clamp(p.inset, p.hole / 2 + 1.5, Math.min(p.l, p.w) / 2 - p.hole / 2 - 1.5);
      return { ...p, inset, hole: p.hole <= 0 ? 0 : Math.min(p.hole, 12) };
    },
    build: (p) => {
      const r = num(p, 'hole') / 2;
      const inset = num(p, 'inset');
      const loops: Pt[][] = [];
      if (r > 0) {
        if (p.pattern === 'line') {
          for (const x of row(-num(p, 'l') / 2 + inset, num(p, 'l') / 2 - inset, num(p, 'n'))) loops.push(circle(x, 0, r, 32));
        } else {
          for (const x of [-num(p, 'l') / 2 + inset, num(p, 'l') / 2 - inset]) {
            for (const y of [-num(p, 'w') / 2 + inset, num(p, 'w') / 2 - inset]) loops.push(circle(x, y, r, 32));
          }
        }
      }
      return extrude([[-num(p, 'l') / 2, -num(p, 'w') / 2], [num(p, 'l') / 2, -num(p, 'w') / 2], [num(p, 'l') / 2, num(p, 'w') / 2], [-num(p, 'l') / 2, num(p, 'w') / 2]], loops, num(p, 't'));
    },
    size: (p) => [num(p, 'l'), num(p, 'w'), num(p, 't')],
  },
  {
    id: 'bracket',
    label: 'Flat L bracket',
    category: 'part',
    blurb: 'An L-shaped plate with a row of screw holes in each leg: joins two flat surfaces at a corner.',
    params: [
      length('a', 'First leg', 15, 220, 60),
      length('b', 'Second leg', 15, 220, 60),
      length('w', 'Leg width', 8, 100, 20),
      length('t', 'Thickness', 1.5, 12, 4),
      length('hole', 'Hole diameter', 0, 14, 4.5),
      count('n', 'Holes per leg', 1, 4, 2),
      length('inset', 'Hole distance from the end', 3, 80, 10),
    ],
    adjust: (p) => ({
      ...p,
      w: Math.min(p.w, p.a - 2, p.b - 2),
      inset: clamp(p.inset, p.hole / 2 + 2, Math.min(p.a, p.b) - p.hole / 2 - 2),
      hole: p.hole <= 0 ? 0 : Math.min(p.hole, Math.min(p.w - 3, 12)),
    }),
    build: (p) => lBracket(num(p, 'a'), num(p, 'b'), num(p, 'w'), num(p, 't'), num(p, 'n'), num(p, 'hole'), num(p, 'inset')),
    size: (p) => [num(p, 'a'), num(p, 'b'), num(p, 't')],
  },
  {
    id: 'angle',
    label: 'Angle bracket (L profile)',
    category: 'part',
    blurb: 'A solid L-shaped rail: shelves, frames, edge trim, corner braces.',
    params: [length('a', 'First leg', 10, 220, 40), length('b', 'Second leg', 10, 220, 40), length('w', 'Width', 6, 150, 40), length('t', 'Thickness', 1, 10, 4)],
    adjust: (p) => ({ ...p, t: Math.min(p.t, p.a - 2, p.b - 2) }),
    build: (p) =>
      upright(
        [
          [0, 0],
          [num(p, 'a'), 0],
          [num(p, 'a'), num(p, 't')],
          [num(p, 't'), num(p, 't')],
          [num(p, 't'), num(p, 'b')],
          [0, num(p, 'b')],
        ],
        num(p, 'w'),
      ),
    size: (p) => [num(p, 'a'), num(p, 'w'), num(p, 'b')],
  },
  {
    id: 'flange',
    label: 'Round flange with bolt circle',
    category: 'part',
    blurb: 'A disc with a bore in the middle and a ring of bolt holes: pipe flanges, mounts, bearing holders.',
    params: [
      length('od', 'Outer diameter', 10, 250, 80),
      length('bore', 'Centre bore (0 = none)', 0, 240, 20),
      length('t', 'Thickness', 1, 25, 6),
      length('hole', 'Bolt hole diameter', 0, 14, 4),
      length('bcd', 'Bolt circle diameter', 6, 245, 60),
      count('n', 'Bolt holes', 2, 12, 4),
    ],
    adjust: (p) => {
      // Leave room for a ring of holes on each side of the bore, and keep the holes apart.
      const hole = p.hole <= 0 ? 0 : p.hole;
      const bore = p.bore <= 0 ? 0 : Math.min(p.bore, p.od - 6, hole > 0 ? p.od - 2 * hole - 5 : p.od);
      const bcd = hole > 0 ? clamp(p.bcd, bore + hole + 2.5, p.od - hole - 2.5) : p.bcd;
      const n = hole > 0 ? Math.min(p.n, Math.max(2, Math.floor((Math.PI * bcd) / (hole + 1.5)))) : p.n;
      return { ...p, bore, hole, bcd, n };
    },
    build: (p) => {
      const loops: Pt[][] = [];
      if (num(p, 'bore') > 0) loops.push(circle(0, 0, num(p, 'bore') / 2, 48));
      if (num(p, 'hole') > 0) {
        for (let i = 0; i < num(p, 'n'); i++) {
          const a = (i / num(p, 'n')) * Math.PI * 2 + Math.PI / num(p, 'n');
          loops.push(circle((Math.cos(a) * num(p, 'bcd')) / 2, (Math.sin(a) * num(p, 'bcd')) / 2, num(p, 'hole') / 2, 24));
        }
      }
      return extrude(circle(0, 0, num(p, 'od') / 2, SEG), loops, num(p, 't'));
    },
    size: (p) => [num(p, 'od'), num(p, 'od'), num(p, 't')],
  },
  {
    id: 'gear',
    label: 'Spur gear',
    category: 'part',
    blurb: 'Simple straight-toothed gear for toys, knobs and light mechanisms. Not a precision gear.',
    params: [
      count('teeth', 'Teeth', 6, 60, 20),
      length('pd', 'Pitch diameter', 8, 220, 40),
      length('bore', 'Centre bore (0 = none)', 0, 210, 6),
      length('t', 'Thickness', 2, 50, 8),
    ],
    adjust: (p) => {
      const root = p.pd / 2 - (1.25 * p.pd) / p.teeth;
      return { ...p, bore: p.bore <= 0 ? 0 : Math.min(p.bore, root * 2 - 3) };
    },
    build: (p) => {
      const holes: Pt[][] = num(p, 'bore') > 0 ? [circle(0, 0, num(p, 'bore') / 2, 40)] : [];
      return extrude(gearOutline(num(p, 'pd') / 2, num(p, 'teeth')), holes, num(p, 't'));
    },
    size: (p) => {
      const d = num(p, 'pd') + (2 * num(p, 'pd')) / num(p, 'teeth');
      return [d, d, num(p, 't')];
    },
  },
  {
    id: 'knob',
    label: 'Knob or lid',
    category: 'part',
    blurb: 'A ribbed grip with a hole for a shaft: replacement knobs, caps, thumbscrews.',
    params: [
      length('d', 'Diameter', 10, 120, 32),
      length('h', 'Height', 6, 80, 16),
      length('bore', 'Shaft hole (0 = solid)', 0, 110, 6),
      count('ribs', 'Grip ribs', 8, 48, 20),
      length('depth', 'Rib depth', 0.3, 5, 1.2),
    ],
    adjust: (p) => {
      const depth = clamp(p.depth, 0.3, p.d * 0.05);
      // The bore has to stay inside the valleys between the ribs, with a wall to spare.
      return { ...p, depth, bore: p.bore <= 0 ? 0 : Math.min(p.bore, p.d - 6, 2 * (p.d / 2 - depth) - 3) };
    },
    build: (p) => {
      const holes: Pt[][] = num(p, 'bore') > 0 ? [circle(0, 0, num(p, 'bore') / 2, 40)] : [];
      return extrude(ribbed(num(p, 'd') / 2, num(p, 'ribs'), num(p, 'depth')), holes, num(p, 'h'));
    },
    size: (p) => {
      // Rib tips do not always point along the axes, so the width is measured, not assumed.
      const outline = ribbed(num(p, 'd') / 2, num(p, 'ribs'), num(p, 'depth'));
      const across = (axis: 0 | 1) => Math.max(...outline.map((q) => q[axis]!)) - Math.min(...outline.map((q) => q[axis]!));
      return [across(0), across(1), num(p, 'h')];
    },
  },
  {
    id: 'clip',
    label: 'C-clip',
    category: 'part',
    blurb: 'A clip that snaps over a pipe or cable and grips it. Flexible filament makes it springy.',
    params: [length('id', 'Inner diameter', 3, 80, 12), length('wall', 'Wall thickness', 1, 8, 2.4), length('w', 'Width', 3, 60, 8), { key: 'gap', label: 'Opening', type: 'angle', min: 20, max: 150, step: 5, default: 55 }],
    build: (p) => extrude(crescent(num(p, 'id') / 2 + num(p, 'wall'), num(p, 'id') / 2, num(p, 'gap'), 72), [], num(p, 'w')),
    size: (p) => {
      const r = num(p, 'id') / 2 + num(p, 'wall');
      const half = (num(p, 'gap') * Math.PI) / 360;
      // The opening faces +x, so the outline falls short only on that side.
      return [r * (1 + Math.cos(half)), 2 * r, num(p, 'w')];
    },
  },
  {
    id: 'channel',
    label: 'U-channel or rail',
    category: 'part',
    blurb: 'A U-shaped runner: drawer slides, guides, cable trays, tracks.',
    params: [length('w', 'Width', 6, 160, 30), length('h', 'Height', 6, 160, 20), length('t', 'Wall thickness', 1, 8, 2.4), length('l', 'Length', 10, 300, 100)],
    adjust: (p) => ({ ...p, t: Math.min(p.t, p.w / 2 - 1.5, p.h - 2) }),
    build: (p) => {
      const w = num(p, 'w') / 2;
      const h = num(p, 'h');
      const t = num(p, 't');
      return laid(
        [
          [-w, 0],
          [w, 0],
          [w, h],
          [w - t, h],
          [w - t, t],
          [-w + t, t],
          [-w + t, h],
          [-w, h],
        ],
        num(p, 'l'),
      );
    },
    size: (p) => [num(p, 'l'), num(p, 'w'), num(p, 'h')],
  },

  // --- Fun things --------------------------------------------------------------
  {
    id: 'planter',
    label: 'Planter pot',
    category: 'fun',
    blurb: 'A tapered pot for a small plant. Watertight when printed with enough walls.',
    params: [
      length('top', 'Top diameter', 30, 220, 90),
      length('bottom', 'Bottom diameter', 15, 215, 65),
      length('h', 'Height', 20, 220, 80),
      length('wall', 'Wall thickness', 1.2, 6, 2.4),
      length('f', 'Floor thickness', 1.5, 10, 2.4),
    ],
    adjust: (p) => ({ ...p, bottom: Math.min(p.bottom, p.top), f: Math.min(p.f, p.h / 3, p.bottom / 2 - p.wall - 1) }),
    build: (p) => {
      const rt = num(p, 'top') / 2;
      const rb = num(p, 'bottom') / 2;
      const wall = num(p, 'wall');
      return lathe(
        [
          [0, 0],
          [rb, 0],
          [rt, num(p, 'h')],
          [rt - wall, num(p, 'h')],
          [Math.max(0.5, rb - wall), num(p, 'f')],
          [0, num(p, 'f')],
        ],
        SEG,
      );
    },
    size: (p) => [num(p, 'top'), num(p, 'top'), num(p, 'h')],
  },
  {
    id: 'tray',
    label: 'Tray or box',
    category: 'fun',
    blurb: 'A rectangular tub with a floor: organisers, planters, parts trays, enclosures.',
    params: [length('l', 'Length', 20, 320, 120), length('w', 'Width', 20, 320, 80), length('h', 'Height', 5, 150, 30), length('wall', 'Wall thickness', 1, 6, 2.4), length('f', 'Floor thickness', 1, 6, 2)],
    adjust: (p) => ({ ...p, wall: Math.min(p.wall, Math.min(p.l, p.w) / 2 - 2), f: Math.min(p.f, p.h - 2) }),
    build: (p) => cup({ kind: 'rect', length: num(p, 'l'), width: num(p, 'w') }, num(p, 'h'), num(p, 'wall'), num(p, 'f')),
    size: (p) => [num(p, 'l'), num(p, 'w'), num(p, 'h')],
  },
  {
    id: 'vase',
    label: 'Fluted vase',
    category: 'fun',
    blurb: 'A curvy vase with soft vertical flutes. Prints watertight in spiral (vase) mode.',
    params: [
      length('top', 'Diameter', 30, 160, 80),
      length('h', 'Height', 30, 260, 140),
      count('flutes', 'Flutes', 6, 48, 18),
      length('depth', 'Flute depth', 0.4, 6, 1.6),
      length('wall', 'Wall thickness', 0.8, 3, 1.6),
      length('f', 'Floor thickness', 1.5, 6, 2.4),
    ],
    adjust: (p) => ({ ...p, f: Math.min(p.f, p.h / 4), depth: clamp(p.depth, 0.4, p.top / 2 * 0.08) }),
    build: (p) => {
      const R = num(p, 'top') / 2;
      const wall = num(p, 'wall');
      const depth = num(p, 'depth');
      const flutes = num(p, 'flutes');
      const H = num(p, 'h');
      const f = num(p, 'f');
      // How wide the vase is at each height, as a share of its widest point.
      const profile: [number, number][] = [
        [0, 0.72],
        [0.28, 1],
        [0.6, 0.8],
        [0.8, 0.62],
        [1, 0.74],
      ];
      const share = (u: number) => {
        for (let i = 1; i < profile.length; i++) {
          const [u0, s0] = profile[i - 1];
          const [u1, s1] = profile[i];
          if (u <= u1) return s0 + ((s1 - s0) * (u - u0)) / (u1 - u0);
        }
        return profile[profile.length - 1][1];
      };
      const levels = 14;
      const { points: ringPoints, start } = fluteSampling(flutes);
      const ring = (r: (theta: number) => number): Pt[] => {
        const points: Pt[] = [];
        for (let i = 0; i < ringPoints; i++) {
          const theta = start + (i / ringPoints) * Math.PI * 2;
          const radius = r(theta);
          points.push([Math.cos(theta) * radius, Math.sin(theta) * radius]);
        }
        return points;
      };
      const outerAt = (u: number) => ring((theta) => share(u) * R + depth * Math.sin(theta * flutes));
      const innerAt = (u: number) => ring((theta) => Math.max(1, share(u) * (R - wall) + depth * Math.sin(theta * flutes)));
      const outer = Array.from({ length: levels + 1 }, (_, i) => ({ z: (H * i) / levels, points: outerAt(i / levels) }));
      const innerSteps = 10;
      const inner = Array.from({ length: innerSteps + 1 }, (_, i) => ({ z: f + ((H - f) * i) / innerSteps, points: innerAt(f / H + (1 - f / H) * (i / innerSteps)) }));
      return vessel(outer, inner);
    },
    size: (p) => [...vaseExtent(num(p, 'top') / 2, num(p, 'depth'), num(p, 'flutes')), num(p, 'h')],
  },
  {
    id: 'coaster',
    label: 'Coaster',
    category: 'fun',
    blurb: 'A drink coaster with a raised rim to catch drips.',
    params: [length('d', 'Diameter', 60, 130, 95), length('h', 'Rim height', 3, 14, 6), length('wall', 'Rim width', 2, 16, 6), length('f', 'Floor thickness', 1, 6, 2.4)],
    adjust: (p) => ({ ...p, f: Math.min(p.f, p.h - 1.5), wall: Math.min(p.wall, p.d / 2 - 4) }),
    build: (p) => cup({ kind: 'circle', diameter: num(p, 'd') }, num(p, 'h'), num(p, 'wall'), num(p, 'f')),
    size: (p) => [num(p, 'd'), num(p, 'd'), num(p, 'h')],
  },
  {
    id: 'spinner',
    label: 'Fidget spinner',
    category: 'fun',
    blurb: 'Three lobes around a hub. Press in a 608 bearing (22 mm) and it spins.',
    params: [
      length('arm', 'Arm length', 22, 70, 38),
      length('lobe', 'Lobe diameter', 14, 44, 26),
      length('bore', 'Centre bearing hole (22 = 608)', 0, 30, 22),
      length('weight', 'Weight holes (0 = none)', 0, 30, 12),
      length('t', 'Thickness', 5, 12, 7),
    ],
    adjust: (p) => {
      const hub = Math.max(9, p.bore / 2 + 4);
      const arm = clamp(p.arm, (p.lobe + 2.5) / 1.732, hub + p.lobe / 2 - 1.5);
      return { ...p, arm, weight: p.weight <= 0 ? 0 : Math.min(p.weight, p.lobe - 5) };
    },
    build: (p) => {
      const hub = Math.max(9, num(p, 'bore') / 2 + 4);
      const { outline, lobes } = spinnerOutline(hub, num(p, 'arm'), num(p, 'lobe') / 2);
      const holes: Pt[][] = [];
      if (num(p, 'bore') > 0) holes.push(circle(0, 0, num(p, 'bore') / 2, 48));
      if (num(p, 'weight') > 0) for (const [x, y] of lobes) holes.push(circle(x, y, num(p, 'weight') / 2, 32));
      return extrude(outline, holes, num(p, 't'));
    },
    size: (p) => [2 * (num(p, 'arm') * 0.866 + num(p, 'lobe') / 2), 1.5 * num(p, 'arm') + num(p, 'lobe'), num(p, 't')],
  },
  {
    id: 'silhouette',
    label: 'Standing figure',
    category: 'fun',
    blurb: 'A flat figure that stands up on its own: desk toys, cake toppers, decorations. Add a hole for a key ring.',
    params: [
      {
        key: 'shape',
        label: 'Figure',
        type: 'choice',
        default: 'cat',
        choices: [
          { value: 'cat', label: 'Cat' },
          { value: 'robot', label: 'Robot' },
          { value: 'rocket', label: 'Rocket' },
          { value: 'dino', label: 'Dinosaur' },
          { value: 'cactus', label: 'Cactus' },
          { value: 'star', label: 'Star' },
          { value: 'heart', label: 'Heart' },
        ],
      },
      length('h', 'Height', 20, 220, 80),
      length('t', 'Thickness', 2, 20, 6),
      length('hole', 'Key ring hole (0 = none)', 0, 8, 4),
    ],
    adjust: (p) => ({ ...p, hole: p.hole <= 0 ? 0 : clamp(p.hole, 3, Math.min(8, p.h * 0.07)) }),
    build: (p) => {
      const { outline, holes } = silhouetteOutline(String(p.shape), num(p, 'h'), num(p, 'hole'));
      return sitOnBed(extrude(outline, holes, num(p, 't')));
    },
    size: (p) => {
      const { outline } = silhouetteOutline(String(p.shape), num(p, 'h'), 0);
      let minX = Infinity;
      let maxX = -Infinity;
      for (const [x] of outline) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
      return [maxX - minX, num(p, 'h'), num(p, 't')];
    },
  },
  {
    id: 'top',
    label: 'Spinning top',
    category: 'fun',
    blurb: 'A weighted spinning top. Heavier filament (PETG, PLA) spins longer.',
    params: [length('d', 'Diameter', 20, 90, 45), length('h', 'Height', 20, 90, 48)],
    build: (p) => {
      const d = num(p, 'd');
      const h = num(p, 'h');
      return lathe(
        [
          [0, 0],
          [d * 0.07, h * 0.12],
          [d * 0.5, h * 0.42],
          [d * 0.5, h * 0.5],
          [d * 0.17, h * 0.56],
          [d * 0.14, h * 0.86],
          [d * 0.22, h * 0.93],
          [d * 0.18, h],
          [0, h],
        ],
        SEG,
      );
    },
    size: (p) => [num(p, 'd'), num(p, 'd'), num(p, 'h')],
  },
  {
    id: 'pawn',
    label: 'Chess pawn',
    category: 'fun',
    blurb: 'A smooth, turned chess pawn. Scale it for a full set.',
    params: [length('h', 'Height', 20, 140, 50), length('base', 'Base diameter', 10, 90, 30)],
    adjust: (p) => ({ ...p, base: Math.min(p.base, p.h * 0.75) }),
    build: (p) => {
      const H = num(p, 'h');
      const R = num(p, 'base') / 2;
      const head = R * 0.4;
      const cz = H - head;
      const profile: [number, number][] = [
        [0, 0],
        [R, 0],
        [R, 0.07 * H],
        [0.86 * R, 0.11 * H],
        [0.6 * R, 0.16 * H],
        [0.34 * R, 0.27 * H],
        [0.26 * R, 0.42 * H],
        [0.23 * R, 0.56 * H],
        [0.42 * R, 0.615 * H],
        [0.46 * R, 0.645 * H],
        [0.24 * R, 0.675 * H],
      ];
      for (let i = 0; i <= 20; i++) {
        const a = -0.6 + (Math.PI / 2 + 0.6) * (i / 20);
        profile.push([head * Math.cos(a), cz + head * Math.sin(a)]);
      }
      return lathe(profile, SEG);
    },
    size: (p) => [num(p, 'base'), num(p, 'base'), num(p, 'h')],
  },
  {
    id: 'phone_stand',
    label: 'Phone stand',
    category: 'fun',
    blurb: 'A stand that holds a phone upright for watching or video calls.',
    params: [length('w', 'Width', 60, 160, 100), length('d', 'Depth', 50, 150, 80), length('h', 'Back height', 50, 200, 110), length('lip', 'Front lip height', 8, 30, 16), length('t', 'Base thickness', 3, 10, 5), length('gap', 'Slot width (phone thickness)', 5, 25, 11)],
    adjust: (p) => ({
      ...p,
      lip: clamp(p.lip, 6, p.h - 10),
      t: clamp(p.t, 3, p.lip - 2),
      gap: clamp(p.gap, 5, p.d - 18),
    }),
    build: (p) => {
      const d = num(p, 'd');
      const t = num(p, 't');
      return upright(
        [
          [0, 0],
          [d, 0],
          [d, num(p, 'h')],
          [d - 6, num(p, 'h')],
          [d - 6, t],
          [6 + num(p, 'gap'), t],
          [6 + num(p, 'gap'), num(p, 'lip')],
          [0, num(p, 'lip')],
        ],
        num(p, 'w'),
      );
    },
    size: (p) => [num(p, 'd'), num(p, 'w'), num(p, 'h')],
  },
  {
    id: 'keychain',
    label: 'Keychain tag',
    category: 'fun',
    blurb: 'A rounded tag with a hole for a ring.',
    params: [length('l', 'Length', 25, 90, 50), length('w', 'Width', 12, 40, 22), length('t', 'Thickness', 2, 6, 3), length('hole', 'Hole diameter', 3, 8, 4.5)],
    adjust: (p) => ({ ...p, hole: clamp(p.hole, 3, p.w - 4) }),
    build: (p) => extrude(stadium(num(p, 'l'), num(p, 'w'), 32), [circle(-num(p, 'l') / 2 + num(p, 'w') / 2, 0, num(p, 'hole') / 2, 32)], num(p, 't')),
    size: (p) => [num(p, 'l'), num(p, 'w'), num(p, 't')],
  },
  {
    id: 'spool',
    label: 'Spool or bobbin',
    category: 'fun',
    blurb: 'A spool for thread, wire, filament offcuts or string lights.',
    params: [length('od', 'Flange diameter', 20, 160, 60), length('core', 'Core diameter', 6, 140, 20), length('w', 'Width', 5, 120, 40), length('f', 'Flange thickness', 1, 6, 2.4)],
    adjust: (p) => ({ ...p, core: Math.min(p.core, p.od - 6), f: clamp(p.f, 1, p.w / 2 - 1) }),
    build: (p) => {
      const R = num(p, 'od') / 2;
      const c = num(p, 'core') / 2;
      const w = num(p, 'w');
      const f = num(p, 'f');
      return lathe(
        [
          [c, 0],
          [R, 0],
          [R, f],
          [c, f],
          [c, w - f],
          [R, w - f],
          [R, w],
          [c, w],
          [c, 0],
        ],
        SEG,
      );
    },
    size: (p) => [num(p, 'od'), num(p, 'od'), num(p, 'w')],
  },
  {
    id: 'funnel',
    label: 'Funnel',
    category: 'fun',
    blurb: 'A kitchen or workshop funnel. Print in PETG for anything that is not food.',
    params: [length('top', 'Mouth diameter', 30, 200, 100), length('neck', 'Tube diameter', 6, 60, 14), length('h', 'Height', 30, 200, 90), length('wall', 'Wall thickness', 0.8, 3, 1.6)],
    adjust: (p) => ({ ...p, neck: Math.min(p.neck, p.top - 10), wall: clamp(p.wall, 0.8, Math.min(3, p.neck / 3)) }),
    build: (p) => {
      const R = num(p, 'top') / 2;
      const rn = num(p, 'neck') / 2;
      const wall = num(p, 'wall');
      const H = num(p, 'h');
      const nl = Math.max(6, H * 0.2);
      return lathe(
        [
          [rn, 0],
          [rn, nl],
          [R, H],
          [R - wall * 1.6, H],
          [Math.max(0.6, rn - wall), nl],
          [Math.max(0.6, rn - wall), 0],
          [rn, 0],
        ],
        SEG,
      );
    },
    size: (p) => [num(p, 'top'), num(p, 'top'), num(p, 'h')],
  },

  // --- Fidgets that print already assembled ------------------------------------------
  // The gaps in their joints are real millimetres, so these are listed with a scale that starts at 1.
  {
    id: 'critter',
    label: 'Wiggle critter',
    category: 'fun',
    blurb: 'A jointed animal that bends in the hand and comes off the printer already moving.',
    params: [
      { key: 'animal', label: 'Animal', type: 'choice', default: 'snake', choices: ANIMALS.map((a) => ({ value: a.id, label: a.label })) },
      length('w', 'Body width', 10, 26, 14),
      count('n', 'Pieces', 5, 16, 14),
      length('t', 'Thickness', 4, 8, 5.6),
      {
        key: 'pose',
        label: 'Shape',
        type: 'choice',
        default: 'curl',
        choices: [
          { value: 'curl', label: 'Curled up' },
          { value: 'wave', label: 'A gentle S' },
          { value: 'flat', label: 'Stretched out' },
        ],
      },
    ],
    // Each animal has a number of pieces that looks right.
    adjust: (p) => ({ ...p, n: clamp(p.n, ...animalDef(String(p.animal)).range) }),
    build: (p) => critterMesh(String(p.animal), num(p, 'n'), num(p, 'w'), num(p, 't'), String(p.pose)),
    size: (p) => critterSize(String(p.animal), num(p, 'n'), num(p, 'w'), num(p, 't'), String(p.pose)),
    // Flat and jointed: it only reads as an animal from above.
    view: { tilt: 66, turn: 0 },
  },
  {
    id: 'chain',
    label: 'Fidget chain',
    category: 'fun',
    blurb: 'A chain of links, printed in one piece, that rolls and folds in the hand.',
    params: [
      count('n', 'Links', 5, 16, 10),
      length('l', 'Link length', 10, 22, 13),
      length('w', 'Link width', 7, 14, 9),
      length('t', 'Thickness', 3, 6, 4),
      {
        key: 'pose',
        label: 'Shape',
        type: 'choice',
        default: 'wave',
        choices: [
          { value: 'wave', label: 'An S curve' },
          { value: 'curl', label: 'Coiled' },
          { value: 'flat', label: 'Straight' },
        ],
      },
    ],
    adjust: (p) => ({ ...p, w: Math.min(p.w, p.l) }),
    build: (p) => chainMesh(num(p, 'n'), num(p, 'l'), num(p, 'w'), num(p, 't'), String(p.pose)),
    size: (p) => chainSize(num(p, 'n'), num(p, 'l'), num(p, 'w'), num(p, 't'), String(p.pose)),
    view: { tilt: 66, turn: 0 },
  },
  {
    id: 'spinner_coin',
    label: 'Spinner coin',
    category: 'fun',
    blurb: 'A pocket-sized coin that spins on a bearing printed into it.',
    params: [length('d', 'Diameter', 40, 80, 52), length('h', 'Thickness', 10, 16, 12)],
    build: (p) => coinMesh(num(p, 'd'), num(p, 'h')),
    size: (p) => coinSize(num(p, 'd'), num(p, 'h')),
    // High enough to show the grip on top, low enough to show it is a thick coin.
    view: { tilt: 56, turn: 0 },
  },

  // --- Found rather than picked ----------------------------------------------------------------------------------------
  // Not offered as a shape to start from: it has an outline only once one has been traced from a photo (lib/trace).
  {
    id: 'traced',
    label: 'Traced from a photo',
    category: 'part',
    hidden: true,
    blurb: 'The outline of the part as it stands in a photo, made solid at one thickness. A first draft, for the maker to put right.',
    params: [length('w', 'Width of the part', 4, 300, 60, 'Across in the photo, from the real measurements. The height follows the photo.'), length('t', 'Thickness', 0.6, 80, 4)],
    keep: (input): Record<string, string | number> => {
      const loops = readOutline(input?.outline);
      return loops ? { outline: writeOutline(loops) } : {};
    },
    build: (p) => {
      // The outline is kept across 1000 units; the real width says how long a unit is.
      const loops = readOutline(p.outline);
      if (!loops) throw new Error('There is no outline to build from.');
      const k = num(p, 'w') / UNITS;
      const flat = loops.map((loop) => loop.map(([x, y]) => [x * k, y * k] as Pt));
      return extrude(flat[0]!, flat.slice(1), num(p, 't'));
    },
    size: (p) => {
      const loops = readOutline(p.outline);
      const tall = loops ? Math.max(...loops[0]!.map(([, y]) => y)) / UNITS : 1;
      return [num(p, 'w'), tall * num(p, 'w'), num(p, 't')];
    },
  },
];

/** The shapes offered to start from, for one kind of request. */
export function pickable(category: 'part' | 'fun'): PartTemplate[] {
  return TEMPLATES.filter((t) => t.category === category && !t.hidden);
}

export function getTemplate(id: string | null | undefined): PartTemplate | null {
  if (!id) return null;
  return TEMPLATES.find((t) => t.id === id) ?? null;
}

/** Every measurement clamped to what its template allows, missing ones filled in, then made consistent. */
export function normalizeParams(template: PartTemplate, input: Record<string, unknown> | null | undefined): Params {
  const out: Record<string, number | string> = {};
  for (const def of template.params) {
    if (def.type === 'choice') {
      const value = input?.[def.key];
      out[def.key] = def.choices?.some((c) => c.value === value) ? String(value) : String(def.default);
      continue;
    }
    let n = Number(input?.[def.key]);
    if (!Number.isFinite(n)) n = Number(def.default);
    n = clamp(n, def.min ?? -Infinity, def.max ?? Infinity);
    if (def.step) n = Math.round(n / def.step) * def.step;
    out[def.key] = Math.round(n * 1000) / 1000;
  }
  if (template.keep) Object.assign(out, template.keep(input));
  // The overall size is kept with the measurements, so what is modelled, shown, exported and printed is one size.
  const scale = Number(input?.scale);
  if (Number.isFinite(scale) && scale > 0 && scale !== 1) out.scale = clamp(Math.round(scale * 100) / 100, 0.2, 5);
  if (!template.adjust) return out;
  return { ...out, ...template.adjust(out as Record<string, number>) };
}

/** The overall size a set of measurements is to be made at; 1 when none was asked for. */
export function scaleOf(params: Params | null | undefined): number {
  const scale = Number(params?.scale);
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

export interface PartMetrics {
  volumeCm3: number;
  areaCm2: number;
  size: [number, number, number];
  closed: boolean;
}

/** Scales a finished model about the middle of its base. */
export function scalePart(mesh: Mesh, scale: number): Mesh {
  if (scale === 1) return mesh;
  const b = bounds(mesh);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  return mapMesh(mesh, (x, y, z) => [(x - cx) * scale + cx, (y - cy) * scale + cy, z * scale]);
}

/** Builds the solid, sitting centred on the bed, the right way round. */
export function buildPart(template: PartTemplate, params: Params, scale = 1): Mesh {
  return scalePart(ensureOutward(sitOnBed(template.build(params))), scale);
}

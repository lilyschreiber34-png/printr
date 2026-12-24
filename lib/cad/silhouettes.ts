// Flat figures that stand on their own: the outline of each one is drawn in a
// 100 x 100 box with the ground at y = 0, then `normalize` fits it to exactly
// 100 high and centres it. They are given thickness and printed upright.
import { circle, type Pt } from './mesh';

/** Drawn outline (any winding) and the point a key ring hole is punched at. */
export interface Silhouette {
  id: string;
  label: string;
  outline: Pt[];
  anchor: Pt;
}

function normalize(points: Pt[], anchor: Pt): Silhouette & { outline: Pt[] } {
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
  const scale = 100 / (maxY - minY);
  const mid = (minX + maxX) / 2;
  const map = ([x, y]: Pt): Pt => [(x - mid) * scale + 50, (y - minY) * scale];
  return { id: '', label: '', outline: points.map(map), anchor: map(anchor) };
}

function star(points = 5): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = Math.PI / 2 + (i / (points * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 50 : 20.5;
    out.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r]);
  }
  return out;
}

function heart(): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 72; i++) {
    const t = (i / 72) * Math.PI * 2;
    out.push([50 + 16 * Math.sin(t) ** 3, 50 + 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)]);
  }
  return out;
}

const ROCKET: Pt[] = [
  [50, 98], [58, 80], [61, 62], [61, 30], [72, 16], [72, 8], [60, 14], [58, 6], [42, 6], [40, 14], [28, 8], [28, 16], [39, 30], [39, 62], [42, 80],
];

const CACTUS: Pt[] = [
  [36, 0], [64, 0], [64, 34], [84, 34], [89, 39], [89, 60], [87, 66], [81, 69], [75, 66], [73, 60], [73, 48], [64, 48],
  [64, 86], [62, 93], [56, 98], [44, 98], [38, 93], [36, 86], [36, 56], [24, 56], [24, 80], [22, 86], [17, 88], [12, 86], [10, 80],
  [10, 50], [12, 46], [16, 44], [36, 44],
];

const ROBOT: Pt[] = [
  [32, 0], [44, 0], [44, 20], [56, 20], [56, 0], [68, 0], [68, 22], [74, 22], [74, 30], [86, 30], [86, 58], [54, 58], [54, 62],
  [70, 62], [70, 92], [54, 92], [54, 95], [54, 99], [46, 99], [46, 95], [50, 95], [50, 92], [30, 92], [30, 62], [46, 62], [46, 58],
  [14, 58], [14, 30], [26, 30], [26, 22], [32, 22],
];

const CAT: Pt[] = [
  [22, 0], [44, 0], [47, 14], [53, 14], [56, 0], [78, 0], [80, 10], [78, 30], [70, 48], [69, 62], [71, 86], [72, 100], [60, 92],
  [50, 94], [40, 92], [28, 100], [29, 86], [31, 62], [30, 48], [22, 30], [20, 10],
];

const DINO: Pt[] = [
  [2, 46], [20, 38], [36, 34], [44, 28], [45, 16], [38, 6], [38, 0], [52, 0], [54, 5], [50, 14], [52, 24], [58, 28], [62, 36],
  [64, 46], [70, 50], [82, 52], [92, 54], [98, 60], [98, 68], [84, 70], [72, 74], [66, 86], [56, 90], [46, 82], [44, 78],
  [30, 70], [16, 60], [4, 54],
];

const RAW: { id: string; label: string; points: Pt[]; anchor: Pt }[] = [
  { id: 'star', label: 'Star', points: star(), anchor: [50, 50] },
  // The heart is drawn about (50, 50), so its hole is given in those coordinates too: low in the body, under the cleft.
  { id: 'heart', label: 'Heart', points: heart(), anchor: [50, 45] },
  { id: 'rocket', label: 'Rocket', points: ROCKET, anchor: [50, 70] },
  { id: 'cactus', label: 'Cactus', points: CACTUS, anchor: [50, 74] },
  { id: 'robot', label: 'Robot', points: ROBOT, anchor: [50, 78] },
  { id: 'cat', label: 'Cat', points: CAT, anchor: [50, 80] },
  { id: 'dino', label: 'Dinosaur', points: DINO, anchor: [62, 80] },
];

export const SILHOUETTES: Silhouette[] = RAW.map((s) => ({ ...normalize(s.points, s.anchor), id: s.id, label: s.label }));

/** The figure with this id, or the first one when there is no such id. */
export function silhouette(id: string): Silhouette {
  return SILHOUETTES.find((s) => s.id === id) ?? SILHOUETTES[0];
}

/** The figure scaled to a height in mm, sitting on y = 0, with its hole as a second loop when wanted. */
export function silhouetteOutline(id: string, height: number, holeDiameter: number): { outline: Pt[]; holes: Pt[][] } {
  const s = silhouette(id);
  const k = height / 100;
  const outline = s.outline.map(([x, y]) => [x * k, y * k] as Pt);
  const holes: Pt[][] = [];
  if (holeDiameter > 0) holes.push(circle(s.anchor[0] * k, s.anchor[1] * k, holeDiameter / 2, 32));
  return { outline, holes };
}

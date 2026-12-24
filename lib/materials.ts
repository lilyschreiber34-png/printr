// The filaments the shop prints with, and what each one is honestly good for.
// Densities are in g/cm³ and temperatures are rough guides for continuous use.

export type MaterialId = 'pla' | 'petg' | 'abs' | 'asa' | 'tpu' | 'pc' | 'pa_cf';

export interface Material {
  id: MaterialId;
  label: string;
  /** g per cm³, for turning a model's volume into a weight. */
  density: number;
  /** Cents per printed gram, material and wear on the machine included. */
  pricePerGramCents: number;
  /** Minutes of print time per gram at 0.2 mm layers on an average printer. */
  minutesPerGram: number;
  /** Around this temperature a part starts to soften. Keep well below it. */
  maxTempC: number;
  strength: 'low' | 'medium' | 'high' | 'very high';
  feel: 'rigid' | 'tough' | 'flexible';
  outdoorOk: boolean;
  difficulty: 'easy' | 'medium' | 'hard';
  /** A sensible colour for previews when none is chosen. */
  hex: string;
  blurb: string;
}

export const MATERIALS: Record<MaterialId, Material> = {
  pla: {
    id: 'pla',
    label: 'PLA',
    density: 1.24,
    pricePerGramCents: 6,
    minutesPerGram: 1.2,
    maxTempC: 55,
    strength: 'medium',
    feel: 'rigid',
    outdoorOk: false,
    difficulty: 'easy',
    hex: '#ff7a45',
    blurb: 'Crisp detail and easy printing. Best for figurines, fidgets, jigs and indoor parts. Softens in a hot car and gets brittle in sunlight.',
  },
  petg: {
    id: 'petg',
    label: 'PETG',
    density: 1.27,
    pricePerGramCents: 7,
    minutesPerGram: 1.3,
    maxTempC: 75,
    strength: 'high',
    feel: 'tough',
    outdoorOk: true,
    difficulty: 'easy',
    hex: '#3aa0e8',
    blurb: 'Tough and slightly springy, handles damp and weather. The everyday choice for brackets, clips and replacement parts.',
  },
  abs: {
    id: 'abs',
    label: 'ABS',
    density: 1.04,
    pricePerGramCents: 8,
    minutesPerGram: 1.3,
    maxTempC: 90,
    strength: 'high',
    feel: 'tough',
    outdoorOk: true,
    difficulty: 'medium',
    hex: '#e4e4e4',
    blurb: 'Hard and heat resistant, the plastic many appliance cases are made of. Layer lines are more visible and thin walls can warp.',
  },
  asa: {
    id: 'asa',
    label: 'ASA',
    density: 1.07,
    pricePerGramCents: 9,
    minutesPerGram: 1.3,
    maxTempC: 90,
    strength: 'high',
    feel: 'tough',
    outdoorOk: true,
    difficulty: 'medium',
    hex: '#2b2b2b',
    blurb: 'Like ABS but does not fade or go brittle in sunlight. The material for anything that lives outdoors.',
  },
  tpu: {
    id: 'tpu',
    label: 'TPU (flexible)',
    density: 1.21,
    pricePerGramCents: 14,
    minutesPerGram: 2.6,
    maxTempC: 80,
    strength: 'medium',
    feel: 'flexible',
    outdoorOk: true,
    difficulty: 'hard',
    hex: '#111111',
    blurb: 'Rubbery and grippy: feet, seals, bumpers, springs, gaskets, cable clips. Slow to print and not for stiff parts.',
  },
  pc: {
    id: 'pc',
    label: 'Polycarbonate',
    density: 1.2,
    pricePerGramCents: 22,
    minutesPerGram: 1.7,
    maxTempC: 115,
    strength: 'very high',
    feel: 'rigid',
    outdoorOk: false,
    difficulty: 'hard',
    hex: '#d9d2c5',
    blurb: 'Very strong, stiff and heat resistant. Needs a hot, enclosed printer, so fewer colours and a longer lead time.',
  },
  pa_cf: {
    id: 'pa_cf',
    label: 'Nylon (carbon fibre)',
    density: 1.17,
    pricePerGramCents: 36,
    minutesPerGram: 1.5,
    maxTempC: 140,
    strength: 'very high',
    feel: 'rigid',
    outdoorOk: true,
    difficulty: 'hard',
    hex: '#3b3b3b',
    blurb: 'The strongest, stiffest and most heat tolerant option. Matte, slightly fuzzy surface; not for fine details or threads.',
  },
};

export const MATERIAL_ORDER: MaterialId[] = ['pla', 'petg', 'abs', 'asa', 'tpu', 'pc', 'pa_cf'];

export function isMaterialId(value: unknown): value is MaterialId {
  return typeof value === 'string' && value in MATERIALS;
}

export interface Color {
  id: string;
  label: string;
  hex: string;
}

export const COLORS: Color[] = [
  { id: 'orange', label: 'Orange', hex: '#ff7a45' },
  { id: 'black', label: 'Black', hex: '#1f1f1f' },
  { id: 'white', label: 'White', hex: '#f2efe9' },
  { id: 'grey', label: 'Grey', hex: '#8d9096' },
  { id: 'silver', label: 'Silver', hex: '#c3c7cc' },
  { id: 'red', label: 'Red', hex: '#d8322b' },
  { id: 'blue', label: 'Blue', hex: '#2a6fdb' },
  { id: 'sky', label: 'Sky blue', hex: '#58b7ea' },
  { id: 'green', label: 'Green', hex: '#2f9e5b' },
  { id: 'lime', label: 'Lime', hex: '#9bd33a' },
  { id: 'yellow', label: 'Yellow', hex: '#f4c531' },
  { id: 'purple', label: 'Purple', hex: '#7d55d6' },
  { id: 'pink', label: 'Pink', hex: '#ef7fb0' },
  { id: 'brown', label: 'Brown', hex: '#7a5234' },
  { id: 'tan', label: 'Wood tone', hex: '#c9a06a' },
];

export function colorById(id: string | null | undefined): Color {
  return COLORS.find((c) => c.id === id) ?? COLORS[0];
}

/** True when a hex string is a colour the viewer can use. */
export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

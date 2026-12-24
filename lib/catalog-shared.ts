// The parts of sizing and describing a model that run anywhere: in the
// browser, so the price follows a slider with no waiting, and on the server,
// for the price that is actually charged. Nothing here touches the database.
import { bounds, surfaceAreaMm2, volumeMm3, type Mesh } from './cad/mesh';
import { buildPart, getTemplate, type Params, type PartTemplate } from './cad/parts';
import { COLORS, MATERIALS, colorById, isMaterialId, type MaterialId } from './materials';
import { quote, type PricingSettings, type ShapeFacts } from './pricing';

/** Nothing bigger than this in any direction: it has to fit on a typical printer. */
export const MAX_SIZE_MM = 240;

/** What a model measures, as far as printing it is concerned. */
export function measure(mesh: Mesh): ShapeFacts {
  return { volumeCm3: Math.abs(volumeMm3(mesh)) / 1000, areaCm2: surfaceAreaMm2(mesh) / 100, heightMm: bounds(mesh).size[2] };
}

/**
 * The scale a model is actually printed at: the one asked for, brought down
 * when it would not fit on the printer.
 */
export function fittingScale(sizeAtScaleOne: readonly [number, number, number], wanted: number): number {
  const longest = Math.max(...sizeAtScaleOne) * wanted;
  return longest > MAX_SIZE_MM ? (wanted * MAX_SIZE_MM) / longest : wanted;
}

/** The colour a buyer picked, or the first one when they picked none. */
export function colorIdOf(value: unknown): string {
  return colorById(typeof value === 'string' ? value : null).id;
}

/** The materials a product comes in, narrowed to those the shop offers. Empty means anything offered. */
export function materialsFor(wanted: readonly unknown[], offered: readonly MaterialId[]): MaterialId[] {
  const list = (wanted.length > 0 ? wanted : offered).filter(isMaterialId);
  return [...new Set(list)].filter((id) => offered.includes(id));
}

/** A few words for a line in the cart and on the order: "PETG · Orange · 120% · 40 × 40 × 12 mm". */
export function describeOptions(size: readonly [number, number, number], scale: number, material: MaterialId, color: string): string {
  const mm = size.map((v) => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10)).join(' × ');
  return [MATERIALS[material].label, colorById(color).label, scale !== 1 ? `${Math.round(scale * 100)}%` : '', `${mm} mm`].filter(Boolean).join(' · ');
}

// --- A draft and what it comes to ------------------------------------------------

/** The maker's rates, as the browser needs them: the fees, and the price of a gram of each material. */
export interface RateCard {
  pricing: PricingSettings;
  pricePerGram: Partial<Record<MaterialId, number>>;
}

/** What a buyer has chosen so far: a shape with its measurements, and how it is printed. */
export interface Draft {
  shape: string | null;
  params: Params;
  scale: number;
  material: MaterialId;
  color: string;
  quantity: number;
}

export interface DraftResult {
  template: PartTemplate | null;
  params: Params;
  /** The scale it is actually made at, which can be smaller than asked for. */
  scale: number;
  mesh: Mesh | null;
  size: [number, number, number];
  grams: number;
  hours: number;
  /** For one, without the order-level fees. */
  eachCents: number | null;
  lineCents: number | null;
  summary: string;
  /** True when it was brought down to fit on the printer. */
  reduced: boolean;
}

/**
 * Builds the draft and prices it: the same arithmetic as the server, run in
 * the browser so the price follows the controls without a round trip.
 */
export function draftResult(draft: Draft, rates: RateCard, options: { custom: boolean; fixedEachCents?: number | null } = { custom: false }): DraftResult {
  const template = draft.shape ? getTemplate(draft.shape) : null;
  const none: DraftResult = { template, params: draft.params, scale: draft.scale, mesh: null, size: [0, 0, 0], grams: 0, hours: 0, eachCents: null, lineCents: null, summary: '', reduced: false };
  if (!template) return none;
  // Brought down to fit the printer when it would not: the model, its size and its price all follow what can be made.
  const wanted = Number.isFinite(draft.scale) && draft.scale > 0 ? draft.scale : 1;
  const scale = fittingScale(template.size(draft.params), wanted);
  let mesh: Mesh;
  try {
    mesh = buildPart(template, draft.params, scale);
  } catch {
    return none;
  }
  const size = bounds(mesh).size;
  const reduced = scale < wanted;
  const quantity = Math.max(1, Math.floor(draft.quantity) || 1);
  const result = quote({
    shape: measure(mesh),
    material: draft.material,
    quantity: 1,
    custom: options.custom,
    pricing: rates.pricing,
    pricePerGramCents: rates.pricePerGram[draft.material],
    perOrderFees: false,
  });
  const eachCents = options.fixedEachCents ?? result.perItemCents;
  return {
    template,
    params: draft.params,
    scale,
    mesh,
    size,
    grams: result.grams,
    hours: result.hours,
    eachCents,
    lineCents: eachCents * quantity,
    summary: describeOptions(size, scale, draft.material, draft.color),
    reduced,
  };
}

export { COLORS, MATERIALS };

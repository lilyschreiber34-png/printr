// Instant prices: how much a part costs from its size, its material and the
// shop's rates. The same arithmetic runs in the browser for live estimates and
// on the server for the price that is actually charged.

import { MATERIALS, type MaterialId } from './materials';

/** Print settings an estimate assumes until a real slicing profile says otherwise. */
export interface PrintAssumptions {
  /** 0 to 1. */
  infill: number;
  /** Perimeter wall count. */
  walls: number;
  layerHeight: number;
  /** Nozzle diameter in mm; with the walls it decides how thick the shell is. */
  nozzle: number;
}

export const DEFAULT_ASSUMPTIONS: PrintAssumptions = { infill: 0.2, walls: 3, layerHeight: 0.2, nozzle: 0.4 };

/** Rates and fees the maker sets for the shop. Cents. */
export interface PricingSettings {
  machineHourCents: number;
  setupFeeCents: number;
  designFeeCents: number;
  /** Nobody prints a part for free: the least any single item can cost. */
  minItemCents: number;
  shippingFlatCents: number;
  shippingFreeOverCents: number | null;
  /** How long an estimate stays good, in days. */
  validDays: number;
}

export const DEFAULT_PRICING: PricingSettings = {
  machineHourCents: 150,
  setupFeeCents: 400,
  designFeeCents: 2000,
  minItemCents: 300,
  shippingFlatCents: 590,
  shippingFreeOverCents: 6000,
  validDays: 14,
};

/** What a model measures, as far as printing it is concerned. */
export interface ShapeFacts {
  /** Solid volume of the model in cm³. */
  volumeCm3: number;
  /** Outside surface in cm². */
  areaCm2: number;
  /** Height in mm. */
  heightMm: number;
}

export interface QuoteLine {
  label: string;
  amountCents: number;
}

export interface Quote {
  /** Filament used, in grams, for one item. */
  grams: number;
  /** Print time for one item, in hours. */
  hours: number;
  perItemCents: number;
  quantity: number;
  subtotalCents: number;
  materialCents: number;
  timeCents: number;
  setupCents: number;
  designCents: number;
  lines: QuoteLine[];
  material: MaterialId;
}

/** The share of the model that is solid: the walls and skins, plus infill in what is left. */
export function solidFraction(shape: ShapeFacts, print: PrintAssumptions): number {
  // Shell thickness around every surface: so many walls wide, and four layers thick on top and underneath.
  const shellMm = print.walls * print.nozzle * 1.05 + 2 * 4 * print.layerHeight;
  const shellVolumeMm3 = shape.areaCm2 * 100 * shellMm;
  const volumeMm3 = Math.max(shape.volumeCm3, 1e-6) * 1000;
  const shellShare = Math.min(1, shellVolumeMm3 / volumeMm3);
  // Infill patterns leave a little more than their nominal share of plastic behind.
  return Math.min(1, shellShare + (1 - shellShare) * print.infill * 1.12);
}

export function estimateGrams(shape: ShapeFacts, material: MaterialId, print: PrintAssumptions = DEFAULT_ASSUMPTIONS): number {
  return shape.volumeCm3 * solidFraction(shape, print) * MATERIALS[material].density;
}

export function estimateHours(shape: ShapeFacts, material: MaterialId, grams: number, print: PrintAssumptions = DEFAULT_ASSUMPTIONS): number {
  // Thinner layers mean more passes for the same plastic.
  const layerFactor = Math.pow(0.2 / print.layerHeight, 0.75);
  const perGram = MATERIALS[material].minutesPerGram * layerFactor;
  // Every layer costs a little on its own: moves, retractions, accelerations.
  const perLayer = 0.1;
  return (grams * perGram + (shape.heightMm / print.layerHeight) * perLayer) / 60;
}

export interface QuoteInput {
  shape: ShapeFacts;
  material: MaterialId;
  quantity: number;
  /** A part designed for this buyer carries the design and review fee. */
  custom: boolean;
  pricing: PricingSettings;
  /** What the shop charges per gram of this material. Left out: the standard price. */
  pricePerGramCents?: number;
  print?: PrintAssumptions;
  /** Leave out the order-level fees (for when the caller adds them once for a whole order). */
  perOrderFees?: boolean;
}

export function quote(input: QuoteInput): Quote {
  const print = input.print ?? DEFAULT_ASSUMPTIONS;
  const pricing = input.pricing;
  const quantity = Math.max(1, Math.floor(input.quantity) || 1);
  const grams = estimateGrams(input.shape, input.material, print);
  const hours = estimateHours(input.shape, input.material, grams, print);
  const material = MATERIALS[input.material] ?? MATERIALS.pla;
  const materialCents = Math.round(grams * (input.pricePerGramCents ?? material.pricePerGramCents));
  const timeCents = Math.round(hours * pricing.machineHourCents);
  const perItem = Math.max(pricing.minItemCents, materialCents + timeCents);
  const setupCents = input.perOrderFees === false ? 0 : pricing.setupFeeCents;
  const designCents = input.perOrderFees === false || !input.custom ? 0 : pricing.designFeeCents;
  const subtotalCents = perItem * quantity + setupCents + designCents;
  const lines: QuoteLine[] = [
    { label: quantity > 1 ? `Material (${material.label}, ${grams.toFixed(0)} g each)` : `Material (${material.label}, ${grams.toFixed(0)} g)`, amountCents: materialCents * quantity },
    { label: `Print time (${formatHours(hours * quantity)})`, amountCents: timeCents * quantity },
  ];
  if (perItem > materialCents + timeCents) lines.push({ label: 'Minimum item price', amountCents: (perItem - materialCents - timeCents) * quantity });
  if (setupCents) lines.push({ label: 'Setup and cleaning', amountCents: setupCents });
  if (designCents) lines.push({ label: 'Design, review and print files', amountCents: designCents });
  return { grams, hours, perItemCents: perItem, quantity, subtotalCents, materialCents, timeCents, setupCents, designCents, lines, material: input.material };
}

export function shippingFor(subtotalCents: number, pricing: PricingSettings): number {
  if (pricing.shippingFreeOverCents != null && subtotalCents >= pricing.shippingFreeOverCents) return 0;
  return pricing.shippingFlatCents;
}

export function formatHours(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return 'under an hour';
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  if (h === 0) return `${Math.max(1, m)} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatGrams(grams: number): string {
  return `${grams < 10 ? grams.toFixed(1) : Math.round(grams)} g`;
}

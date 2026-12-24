// Shop-wide settings the maker can change without touching code: rates, fees,
// which materials are offered, lead time and the note on the front page.
import { fromJson, getDb, jsonb } from '@/db';
import { MATERIAL_ORDER, MATERIALS, isMaterialId, type MaterialId } from './materials';
import { DEFAULT_PRICING, quote, type PricingSettings, type Quote, type QuoteInput } from './pricing';

export interface MaterialOffer {
  id: MaterialId;
  enabled: boolean;
  pricePerGramCents: number;
}

export interface ShopSettings {
  pricing: PricingSettings;
  materials: MaterialOffer[];
  /** Working days a made-to-order item usually ships in. */
  leadDays: number;
  /** A line on the front page and at checkout, e.g. "Closed 24–26 December". Empty hides it. */
  notice: string;
  /** Whether buyers can watch the printer camera while their item prints. Off: the camera shows the maker's workshop. */
  showCameraToBuyers: boolean;
  /** Turn custom requests off while the queue is long. */
  customRequestsOpen: boolean;
}

export const DEFAULT_SETTINGS: ShopSettings = {
  pricing: DEFAULT_PRICING,
  materials: MATERIAL_ORDER.map((id) => ({ id, enabled: id !== 'pa_cf', pricePerGramCents: MATERIALS[id].pricePerGramCents })),
  leadDays: 3,
  notice: '',
  showCameraToBuyers: false,
  customRequestsOpen: true,
};

const KEY = 'shop';

function num(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Fills in anything missing and ignores anything nonsensical, so a half-edited row cannot break the shop. */
export function normalizeSettings(raw: unknown): ShopSettings {
  const d = DEFAULT_SETTINGS;
  const r = fromJson<Record<string, unknown>>(raw, {});
  const p = fromJson<Record<string, unknown>>(r.pricing, {});
  const pricing: PricingSettings = {
    machineHourCents: num(p.machineHourCents, d.pricing.machineHourCents),
    setupFeeCents: num(p.setupFeeCents, d.pricing.setupFeeCents),
    designFeeCents: num(p.designFeeCents, d.pricing.designFeeCents),
    minItemCents: num(p.minItemCents, d.pricing.minItemCents),
    shippingFlatCents: num(p.shippingFlatCents, d.pricing.shippingFlatCents),
    shippingFreeOverCents: p.shippingFreeOverCents == null || p.shippingFreeOverCents === '' ? null : num(p.shippingFreeOverCents, 0),
    validDays: Math.max(1, num(p.validDays, d.pricing.validDays)),
  };
  const rawMaterials = Array.isArray(r.materials) ? (r.materials as Record<string, unknown>[]) : [];
  const materials: MaterialOffer[] = MATERIAL_ORDER.map((id) => {
    const hit = rawMaterials.find((m) => m && m.id === id);
    return {
      id,
      enabled: hit ? hit.enabled !== false : id !== 'pa_cf',
      pricePerGramCents: hit ? num(hit.pricePerGramCents, MATERIALS[id].pricePerGramCents) : MATERIALS[id].pricePerGramCents,
    };
  });
  return {
    pricing,
    materials,
    leadDays: Math.max(1, Math.round(num(r.leadDays, d.leadDays))),
    notice: typeof r.notice === 'string' ? r.notice.slice(0, 200) : '',
    showCameraToBuyers: r.showCameraToBuyers === true,
    customRequestsOpen: r.customRequestsOpen !== false,
  };
}

/** Cents per gram the shop charges for a material right now. */
export function pricePerGram(settings: ShopSettings, material: MaterialId): number {
  return settings.materials.find((m) => m.id === material)?.pricePerGramCents ?? MATERIALS[material].pricePerGramCents;
}

/** An estimate at the shop's own rates: its fees and its price per gram for the material. */
export function priced(settings: ShopSettings, input: Omit<QuoteInput, 'pricing' | 'pricePerGramCents'>): Quote {
  return quote({ ...input, pricing: settings.pricing, pricePerGramCents: pricePerGram(settings, input.material) });
}

export function offeredMaterials(settings: ShopSettings): MaterialOffer[] {
  return settings.materials.filter((m) => m.enabled && isMaterialId(m.id));
}

export async function getSettings(): Promise<ShopSettings> {
  const db = await getDb();
  const { rows } = await db.query<{ value: unknown }>('select value from settings where key = $1', [KEY]);
  return rows[0] ? normalizeSettings(rows[0].value) : DEFAULT_SETTINGS;
}

/** Replaces the whole settings object after cleaning it up. Returns what was stored. */
export async function saveSettings(input: unknown): Promise<ShopSettings> {
  const clean = normalizeSettings(input);
  const db = await getDb();
  await db.query(
    `insert into settings (key, value, updated_at) values ($1, $2::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [KEY, jsonb(clean)],
  );
  return clean;
}

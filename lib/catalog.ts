// The shop's own products: the parametric parts from lib/cad with chosen
// measurements, a description and honest limits. Rows live in the database so
// the maker can edit them; anything missing is added from this list on start-up.
import { fromJson, getDb, jsonb, type Row } from '@/db';
import { bounds, type Mesh } from './cad/mesh';
import { buildPart, getTemplate, normalizeParams, type PartTemplate, type Params } from './cad/parts';
import { MATERIAL_ORDER, colorById, isMaterialId, type MaterialId } from './materials';
import { describeOptions as describe, fittingScale, MAX_SIZE_MM, measure } from './catalog-shared';
import { isUuid } from './ids';
import type { ShapeFacts } from './pricing';

export { MAX_SIZE_MM };
export { measure as factsOfMesh };

export interface Product {
  id: string;
  slug: string;
  name: string;
  category: 'fun' | 'part';
  tagline: string;
  description: string;
  template: string | null;
  params: Params;
  materials: MaterialId[];
  /** Empty means every colour. */
  colors: string[];
  /** Fixed price in cents. Null: the price follows size and material. */
  priceCents: number | null;
  scaleMin: number;
  scaleMax: number;
  leadDays: number;
  active: boolean;
  featured: boolean;
  sort: number;
}

/** What a buyer chooses on a product page. */
export interface ProductOptions {
  params: Params;
  scale: number;
  material: MaterialId;
  color: string;
  quantity: number;
}

export interface ResolvedProduct {
  template: PartTemplate | null;
  params: Params;
  scale: number;
  mesh: Mesh;
  size: [number, number, number];
  facts: ShapeFacts;
}

type Seed = Omit<Product, 'id' | 'active' | 'featured' | 'sort' | 'scaleMin' | 'scaleMax'> &
  Partial<Pick<Product, 'active' | 'featured' | 'sort' | 'scaleMin' | 'scaleMax'>>;

const SEEDS: Seed[] = [
  // --- Replacement parts -----------------------------------------------------
  {
    slug: 'spacer-bushing',
    name: 'Spacer, bushing or sleeve',
    category: 'part',
    tagline: 'The little tube that goes missing from every assembled thing.',
    description:
      'A tube with exact inner and outer diameters. Use it as a spacer between two panels, a bushing for a rod, a stand-off for a screw, or a sleeve to take up play in a loose joint. Tell us what fits through the middle and what fits around the outside and we will add the right amount of play.',
    template: 'spacer',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa', 'tpu'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'washer-shim',
    name: 'Washer, ring or shim',
    category: 'part',
    tagline: 'Takes up play, spreads a load, stops a rattle.',
    description:
      'A flat ring in any outer diameter, inner diameter and thickness from a fraction of a millimetre up. Thinner than 0.8 mm is better cut from sheet plastic; we will tell you if that is the case.',
    template: 'washer',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa', 'tpu'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'cap-plug-foot',
    name: 'Cap, plug or foot',
    category: 'part',
    tagline: 'Pushes over the end of a leg, tube or rod.',
    description:
      'A cup that fits over something, or a solid foot with a rounded choice of sizes. The usual fix for a missing chair foot, a broken tube end cap or a worn stopper. Flexible TPU grips better; PETG and ABS are stiffer and last longer.',
    template: 'plug',
    params: {},
    materials: ['tpu', 'petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'mounting-plate',
    name: 'Mounting plate with holes',
    category: 'part',
    tagline: 'Adapter plates, brackets and blank panels.',
    description:
      'A flat plate with four corner holes or a row along the middle. Choose the hole spacing from the thing you are bolting it to. For an unusual pattern, start a custom request and send a photo.',
    template: 'plate',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'corner-bracket',
    name: 'Flat corner bracket',
    category: 'part',
    tagline: 'Joins two flat panels at a right angle.',
    description:
      'An L-shaped plate with a row of screw holes down each leg. Stronger than it looks in PETG, and available in flexible TPU for corners that get knocked.',
    template: 'bracket',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa', 'tpu'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'angle-bracket',
    name: 'Angle bracket (L profile)',
    category: 'part',
    tagline: 'A solid L-shaped rail for shelves and frames.',
    description:
      'A length of L-profile in any leg size and thickness. Cut lists welcome: for runs longer than the print bed we print sections with joining lugs on request.',
    template: 'angle',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'round-flange',
    name: 'Round flange with bolt circle',
    category: 'part',
    tagline: 'Pipe flanges, bearing holders, lens mounts.',
    description:
      'A disc with a centre bore and a ring of bolt holes. Common as a repair part for fans, pumps and light fittings. Send a photo with a ruler and we will match the bolt circle.',
    template: 'flange',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 4,
  },
  {
    slug: 'spur-gear',
    name: 'Spur gear',
    category: 'part',
    tagline: 'Replacement gears for toys, knobs and light mechanisms.',
    description:
      'Straight-toothed gears with simple, sturdy teeth. Fine for low-speed, low-load mechanisms; not precision gears and not for power tools. Tell us the tooth count and the distance across the teeth (or the number of teeth on the gear it meshes with).',
    template: 'gear',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa', 'pa_cf'],
    colors: [],
    priceCents: null,
    leadDays: 4,
    featured: true,
  },
  {
    slug: 'ribbed-knob',
    name: 'Knob or lid with grip ribs',
    category: 'part',
    tagline: 'The missing knob from the oven, amp or machine.',
    description:
      'A round, ribbed grip with a plain or D-shaped option for the shaft hole. Measure the shaft across its flats and add about 0.2 mm of play; we will advise if it should be tighter.',
    template: 'knob',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'c-clip',
    name: 'C-clip for cables and pipes',
    category: 'part',
    tagline: 'Snaps over a cable or pipe and holds it.',
    description:
      'A one-piece clip with an opening so it pushes on without tools. Flexible TPU is the best choice: it stays springy and grips. Choose the inner diameter to match the cable or pipe.',
    template: 'clip',
    params: {},
    materials: ['tpu', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'u-channel',
    name: 'U-channel or rail',
    category: 'part',
    tagline: 'Guides, runners, cable trays and tracks.',
    description:
      'A U-shaped length in any width, height and wall thickness. Used as a drawer runner, a cable trunking, a sliding guide or edge trim.',
    template: 'channel',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'block-blank',
    name: 'Block or blank',
    category: 'part',
    tagline: 'A solid rectangle, cut to size.',
    description:
      'A plain block for shimming, packing, modelling or machining later. Available in every material, including stiff nylon and carbon-fibre nylon.',
    template: 'block',
    params: {},
    materials: [],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'pin-dowel',
    name: 'Pin, dowel or rod',
    category: 'part',
    tagline: 'A round shaft, printed standing for strength.',
    description:
      'A cylindrical pin in any diameter and length up to the print height. Printed upright so the layers run along the shaft where they are strongest.',
    template: 'pin',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },

  // --- Fun things ---------------------------------------------------------------
  {
    slug: 'fidget-spinner',
    name: 'Fidget spinner',
    category: 'fun',
    tagline: 'Three lobes, one bearing, hours of spinning.',
    description:
      'A classic three-lobe spinner sized for a standard 608 bearing (22 mm). Press the bearing in by hand. Choose lighter lobes without weight holes for a faster spin, or bigger lobes for a longer one.',
    template: 'spinner',
    params: { bore: 22, weight: 12, arm: 38, lobe: 26, t: 7 },
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'spinning-top',
    name: 'Spinning top',
    category: 'fun',
    tagline: 'A weighted top that spins for a minute or more.',
    description:
      'A turned profile with a heavy rim. PLA and PETG spin longest. Safe for ages 6 and up: the tip is small.',
    template: 'top',
    params: {},
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'chess-pawn',
    name: 'Chess pawn',
    category: 'fun',
    tagline: 'A smooth, turned pawn. Order a whole set.',
    description:
      'Printed in one piece with a satin finish. Pick two colours for a set of pawns, or message us for a full set quote.',
    template: 'pawn',
    params: {},
    materials: ['pla', 'petg', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'fluted-vase',
    name: 'Fluted vase',
    category: 'fun',
    tagline: 'Soft vertical flutes, printed watertight.',
    description:
      'A curvy vase with gentle flutes. Printed as a single watertight wall in spiral mode, so it holds water. Choose the height and diameter to fit your shelf.',
    template: 'vase',
    params: {},
    materials: ['pla', 'petg', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 4,
    featured: true,
  },
  {
    slug: 'tapered-planter',
    name: 'Tapered planter pot',
    category: 'fun',
    tagline: 'For succulents, herbs and windowsill cuttings.',
    description:
      'A tapered pot with a solid floor. Watertight with the default walls; add a note at checkout if you would like a drainage hole drilled.',
    template: 'planter',
    params: {},
    materials: ['pla', 'petg', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'desk-tray',
    name: 'Desk organiser tray',
    category: 'fun',
    tagline: 'A tub for screws, pens, pins or change.',
    description:
      'A rectangular tray in any length, width and height. Tough PETG for the workshop, bright PLA for the desk.',
    template: 'tray',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'drip-coaster',
    name: 'Drip-rim coaster',
    category: 'fun',
    tagline: 'Catches the ring so the table does not have to.',
    description:
      'A round coaster with a raised rim. Matte finish, with a cork or felt pad on the base at no extra charge: add a note if you want one.',
    template: 'coaster',
    params: {},
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'phone-stand',
    name: 'Phone stand',
    category: 'fun',
    tagline: 'Holds a phone upright for calls and videos.',
    description:
      'A sturdy stand with a front lip and a wide base. Set the slot width to your phone with its case on; the default fits most phones in a slim case.',
    template: 'phone_stand',
    params: {},
    materials: ['petg', 'pla', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'keychain-tag',
    name: 'Keychain tag',
    category: 'fun',
    tagline: 'A rounded tag for keys and bags.',
    description:
      'A simple, strong tag with a 4.5 mm hole. We can add a name or short word: start a custom request instead and tell us what to write.',
    template: 'keychain',
    params: {},
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 2,
  },
  {
    slug: 'figure-cat',
    name: 'Standing cat figure',
    category: 'fun',
    tagline: 'A cat that sits where you put it.',
    description:
      'A flat cat that stands on its own on a desk or shelf. Choose the height; thicker figures stand more surely.',
    template: 'silhouette',
    params: { shape: 'cat', h: 80, t: 6 },
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
    featured: true,
  },
  {
    slug: 'figure-dino',
    name: 'Standing dinosaur figure',
    category: 'fun',
    tagline: 'A T. rex for a desk, cake or shelf.',
    description:
      'A flat dinosaur that stands on its own. A cake topper at 80 mm, a shelf ornament at 200 mm.',
    template: 'silhouette',
    params: { shape: 'dino', h: 90, t: 5 },
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'figure-rocket',
    name: 'Standing rocket figure',
    category: 'fun',
    tagline: 'Countdown not included.',
    description:
      'A flat rocket that stands on its fins. Make it a decoration with a key-ring hole, or order it solid for younger space fans.',
    template: 'silhouette',
    params: { shape: 'rocket', h: 100, t: 5, hole: 0 },
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'thread-spool',
    name: 'Thread or wire spool',
    category: 'fun',
    tagline: 'For sewing thread, wire, elastic and offcuts.',
    description:
      'A spool with two flanges and a hole through the middle. Choose the core to fit your spool pin or holder.',
    template: 'spool',
    params: {},
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },
  {
    slug: 'funnel',
    name: 'Funnel',
    category: 'fun',
    tagline: 'For the workshop, the garage and the garden shed.',
    description:
      'A smooth-walled funnel with a short neck. Printed plastic is not food-safe unless made specially, so this one is for oils, coolant, soil and similar.',
    template: 'funnel',
    params: {},
    materials: ['petg', 'pla'],
    colors: [],
    priceCents: null,
    leadDays: 3,
  },

  // --- Fidgets ---------------------------------------------------------------
  // The jointed animals are all one model with a different animal chosen.
  critter('wiggle-snake', 'Wiggle snake', 'snake', 14, 'curl', 'Coils up, unrolls and ripples through your fingers.', 'Fourteen jointed pieces from head to tail, printed in one go with every joint already moving. It lies flat and bends in every direction. A dot is cut through each piece of its back.', true, -3),
  critter('wiggle-caterpillar', 'Wiggle caterpillar', 'worm', 8, 'wave', 'A fat, friendly caterpillar that ripples in one hand.', 'Eight round pieces with a stepped, puffy back, antennae and eyes cut through the head. Printed in one piece with the joints already moving.'),
  critter('wiggle-lizard', 'Wiggle lizard', 'lizard', 11, 'wave', 'Four legs, a long tail and a slow wiggle.', 'A gecko for your desk, with four legs, eyes cut through its head and a tapering tail of eleven jointed pieces. Printed in one piece, already moving.'),
  critter('wiggle-axolotl', 'Wiggle axolotl', 'axolotl', 11, 'wave', 'The smiling salamander with feathery gills.', 'A wide head with three gills on each side, four legs and a long tail. Printed in one piece with the joints already moving.'),
  critter('wiggle-shark', 'Wiggle shark', 'shark', 8, 'wave', 'Swims through your fingers.', 'A shark with side fins, gill slits and a forked tail, in eight jointed pieces. Printed in one piece, already swimming.'),
  critter('wiggle-butterfly', 'Wiggle butterfly', 'butterfly', 8, 'flat', 'Broad wings on a jointed body.', 'Fore and hind wings with spots cut through them, on a body of eight jointed pieces. Printed flat in one piece with the joints already moving.'),
  critter('wiggle-dragon', 'Wiggle dragon', 'dragon', 12, 'wave', 'Horns, bat wings and a long, swishing tail.', 'Twelve jointed pieces, four legs, bat wings, horns and a spade on the end of its tail. Printed in one piece, already moving.', true, -2),
  {
    slug: 'fidget-chain',
    name: 'Fidget chain',
    category: 'fun',
    tagline: 'Rolls and folds in the hand, link by link.',
    description:
      'Ten flat links joined by pins, printed in one piece with nothing to assemble. Fold it, roll it between your fingers, or twist it into a loop. Every joint turns this way and that.',
    template: 'chain',
    params: { n: 10, l: 13, w: 9, t: 4, pose: 'wave' },
    materials: ['pla', 'petg', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 2,
    scaleMin: 1,
    scaleMax: 1.5,
  },
  {
    slug: 'spinner-coin',
    name: 'Spinner coin',
    category: 'fun',
    tagline: 'Spins on a bearing that was printed into it.',
    description:
      'A heavy disc inside a ring, caught between two lips so it cannot come apart. Flick the ridged top and it spins. There is no bearing to buy and nothing to snap together: it comes off the printer already turning.',
    template: 'spinner_coin',
    params: { d: 52, h: 12 },
    materials: ['pla', 'petg'],
    colors: [],
    priceCents: null,
    leadDays: 2,
    scaleMin: 1,
    scaleMax: 1.5,
    featured: true,
    // Shown on the front page before the older favourites.
    sort: -1,
  },
];

/** A jointed animal from the shared model, listed on its own. Printed as drawn: its joints need their gaps. */
function critter(slug: string, name: string, animal: string, pieces: number, pose: string, tagline: string, description: string, featured = false, sort = 0): Seed {
  return {
    slug,
    name,
    category: 'fun',
    tagline,
    description,
    template: 'critter',
    params: { animal, w: 14, n: pieces, t: 5.6, pose },
    materials: ['pla', 'petg', 'abs', 'asa'],
    colors: [],
    priceCents: null,
    leadDays: 2,
    scaleMin: 1,
    scaleMax: 1.5,
    featured,
    sort,
  };
}

function mapProduct(row: Row): Product {
  const params = fromJson<Params>(row.params, {});
  const materials = fromJson<string[]>(row.materials, []);
  const colors = fromJson<string[]>(row.colors, []);
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    category: row.category === 'part' ? 'part' : 'fun',
    tagline: String(row.tagline ?? ''),
    description: String(row.description ?? ''),
    template: typeof row.template === 'string' ? row.template : null,
    params,
    materials: materials.filter(isMaterialId),
    colors: colors.filter((c) => colorById(c).id === c),
    priceCents: row.price_cents == null ? null : Number(row.price_cents),
    scaleMin: Number(row.scale_min ?? 0.5),
    scaleMax: Number(row.scale_max ?? 2),
    leadDays: Number(row.lead_days ?? 3),
    active: row.active !== false,
    featured: row.featured === true,
    sort: Number(row.sort ?? 0),
  };
}

let seeding: Promise<void> | null = null;

/** Adds any product from the list that the database does not have yet. Runs once per start. */
function seedDefaults(): Promise<void> {
  seeding ??= (async () => {
    const db = await getDb();
    const { rows } = await db.query<{ slug: string }>('select slug from products');
    const have = new Set(rows.map((r) => r.slug));
    for (const seed of SEEDS) {
      if (have.has(seed.slug)) continue;
      await db.query(
        `insert into products (id, slug, name, category, tagline, description, template, params, materials, colors, price_cents, scale_min, scale_max, lead_days, active, featured, sort)
         values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12, $13, $14, $15, $16, $17)
         on conflict (slug) do nothing`,
        [
          crypto.randomUUID(),
          seed.slug,
          seed.name,
          seed.category,
          seed.tagline,
          seed.description,
          seed.template,
          jsonb(seed.params),
          jsonb(seed.materials),
          jsonb(seed.colors),
          seed.priceCents,
          seed.scaleMin ?? 0.5,
          seed.scaleMax ?? 2,
          seed.leadDays,
          seed.active ?? true,
          seed.featured ?? false,
          seed.sort ?? 0,
        ],
      );
    }
  })().catch((err) => {
    seeding = null;
    throw err;
  });
  return seeding;
}

async function catalogReady(): Promise<void> {
  await seedDefaults();
}

export async function listProducts(options: { category?: 'fun' | 'part'; search?: string; activeOnly?: boolean; featured?: boolean } = {}): Promise<Product[]> {
  await catalogReady();
  const db = await getDb();
  const where: string[] = [];
  const params: unknown[] = [];
  if (options.category) {
    params.push(options.category);
    where.push(`category = $${params.length}`);
  }
  if (options.activeOnly !== false) where.push('active = true');
  if (options.featured) where.push('featured = true');
  if (options.search) {
    params.push(`%${options.search.replace(/[%_\\]/g, ' ').trim()}%`);
    where.push(`(name ilike $${params.length} or tagline ilike $${params.length} or description ilike $${params.length})`);
  }
  const { rows } = await db.query(`select * from products ${where.length ? 'where ' + where.join(' and ') : ''} order by sort, name`, params);
  return rows.map(mapProduct);
}

export async function getProductById(id: string): Promise<Product | null> {
  await catalogReady();
  if (!isUuid(id)) return null;
  const db = await getDb();
  const { rows } = await db.query('select * from products where id = $1', [id]);
  return rows[0] ? mapProduct(rows[0]) : null;
}

/** A few words for a line in the cart and on the order: "PETG · Orange · 120% · 40 × 40 × 12 mm". */
export function describeOptions(resolved: Pick<ResolvedProduct, 'scale' | 'size'>, options: Pick<ProductOptions, 'material' | 'color'>): string {
  return describe(resolved.size, resolved.scale, options.material, options.color);
}

export async function getProduct(slug: string): Promise<Product | null> {
  await catalogReady();
  const db = await getDb();
  const { rows } = await db.query('select * from products where slug = $1', [slug]);
  return rows[0] ? mapProduct(rows[0]) : null;
}

/** What the maker can change about a product from the admin pages. Anything left out stays as it is. */
export interface ProductPatch {
  name?: unknown;
  tagline?: unknown;
  description?: unknown;
  /** A number in cents, or null to let the price follow size and material. */
  priceCents?: unknown;
  leadDays?: unknown;
  active?: unknown;
  featured?: unknown;
}

/** Changes a product. Values are cleaned here, so a half-filled form cannot store nonsense. */
export async function updateProduct(id: string, input: ProductPatch): Promise<Product | null> {
  await catalogReady();
  if (!isUuid(id)) return null;
  const sets: string[] = [];
  const params: unknown[] = [];
  const add = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };
  if (input.name !== undefined) add('name', cleanLine(input.name, 80) || 'Untitled item');
  if (input.tagline !== undefined) add('tagline', cleanLine(input.tagline, 140));
  if (input.description !== undefined) add('description', typeof input.description === 'string' ? input.description.trim().slice(0, 4000) : '');
  if (input.priceCents !== undefined) {
    // Null lets the price follow size and material again.
    const cents = input.priceCents === null ? NaN : Number(typeof input.priceCents === 'number' ? input.priceCents : String(input.priceCents).replace(/[^0-9.]/g, ''));
    add('price_cents', Number.isFinite(cents) && cents > 0 ? Math.min(2_000_000, Math.round(cents)) : null);
  }
  if (input.leadDays !== undefined) add('lead_days', Math.min(60, Math.max(0, Math.round(Number(input.leadDays) || 0))));
  if (input.active !== undefined) add('active', input.active === true);
  if (input.featured !== undefined) add('featured', input.featured === true);
  if (sets.length === 0) return getProductById(id);
  const db = await getDb();
  await db.query(`update products set ${sets.join(', ')} where id = $${params.length + 1}`, [...params, id]);
  return getProductById(id);
}

/** One line of text, with runs of spaces folded: for names and taglines. */
function cleanLine(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';
}

/** The buyer's choices, with everything clamped to what the product and the printer allow. */
export function normalizeOptions(product: Product, input: Record<string, unknown> | null | undefined): ProductOptions {
  const template = getTemplate(product.template);
  const base = template ? normalizeParams(template, { ...product.params, ...(input?.params as Record<string, unknown> | undefined) }) : {};
  const wantedScale = Number(input?.scale);
  const scale = Number.isFinite(wantedScale) && wantedScale > 0 ? Math.min(product.scaleMax, Math.max(product.scaleMin, wantedScale)) : 1;
  const material = isMaterialId(input?.material) && (product.materials.length === 0 || product.materials.includes(input.material)) ? input.material : product.materials[0] ?? 'pla';
  const color = typeof input?.color === 'string' ? colorById(input.color).id : COLORS_DEFAULT;
  const quantity = Math.min(20, Math.max(1, Math.floor(Number(input?.quantity) || 1)));
  return { params: base, scale, material, color, quantity };
}

const COLORS_DEFAULT = 'orange';

/** Builds the model for a product with the buyer's choices and measures it. */
export function resolveProduct(product: Product, options: ProductOptions): ResolvedProduct {
  const template = getTemplate(product.template);
  if (!template) throw new Error(`Product ${product.slug} has no model`);
  // Brought down to fit the printer, keeping the proportions.
  const scale = fittingScale(template.size(options.params), options.scale);
  const mesh = buildPart(template, options.params, scale);
  return { template, params: options.params, scale, mesh, size: bounds(mesh).size, facts: measure(mesh) };
}

/** Materials a product can be printed in, restricted to those the shop offers. */
export function productMaterials(product: Product, offered: MaterialId[]): MaterialId[] {
  const wanted = product.materials.length ? product.materials : offered;
  return MATERIAL_ORDER.filter((id) => wanted.includes(id) && offered.includes(id));
}

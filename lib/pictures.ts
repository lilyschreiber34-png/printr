// Pictures of the shop's products, drawn once and kept. Drawing the layers of
// a model takes a few milliseconds, and a listing shows a couple of dozen.
//
// Pages do not carry these drawings: each links to a picture file (see
// /api/pictures), which the browser fetches as it scrolls and then keeps.
import { normalizeOptions, resolveProduct, type Product } from './catalog';
import { getTemplate } from './cad/parts';
import { colorById } from './materials';
import { layerStackSvg, type IsoOptions, type IsoPicture } from './render/iso';

const kept = new Map<string, IsoPicture>();
const MOST_KEPT = 400;

/** A picture as asked for: how wide, how many layers, and optionally from where and in what colour. */
export interface PictureOptions {
  width: number;
  layers: number;
  tilt?: number;
  turn?: number;
  /** A colour id. Left out for the product's own colour. */
  color?: string;
}

/** Where a picture file is, and how tall it is beside its width. */
export interface PictureFile {
  url: string;
  width: number;
  height: number;
}

/** Height as a share of width, the same for every product picture. */
const ASPECT = 1.05;

/** A fingerprint of the code that draws, set at build time (next.config.ts). Without one (tests, scripts) nothing is kept. */
const VERSION = process.env.NEXT_PICTURE_VERSION ?? 'unversioned';

/**
 * Where the picture of a product, as it comes by default, is kept. The same
 * product asked for the same way always has the same address, so a picture
 * seen on one page is not fetched again on the next.
 */
export function pictureFile(product: Product, options: PictureOptions): PictureFile {
  const parts = [`${options.width}x${options.layers}`];
  if (options.tilt != null) parts.push(`t${Math.round(options.tilt)}`);
  if (options.turn != null) parts.push(`r${Math.round(options.turn)}`);
  if (options.color) parts.push(`c${options.color.replace(/[^a-z0-9]/gi, '').slice(0, 24)}`);
  return {
    url: `/api/pictures/${encodeURIComponent(product.slug)}/${parts.join('-')}/${VERSION}.svg`,
    width: options.width,
    height: Math.round(options.width * ASPECT * 10) / 10,
  };
}

/** Reads back what `pictureFile` wrote. Null for anything that is not a picture this shop offers. */
export function parsePictureView(view: string): PictureOptions | null {
  const m = /^(\d{2,4})x(\d{1,3})(?:-t(-?\d{1,2}))?(?:-r(-?\d{1,3}))?(?:-c([a-z0-9]{1,24}))?$/i.exec(view);
  if (!m) return null;
  const width = Number(m[1]);
  const layers = Number(m[2]);
  if (width < 60 || width > 1200 || layers < 4 || layers > 200) return null;
  const tilt = m[3] == null ? undefined : Number(m[3]);
  const turn = m[4] == null ? undefined : Number(m[4]);
  if (tilt != null && Math.abs(tilt) > 85) return null;
  if (turn != null && Math.abs(turn) > 360) return null;
  return { width, layers, tilt, turn, color: m[5]?.toLowerCase() };
}

/**
 * The product as it comes by default, in the given colour, seen from above and to one side.
 * A model that looks right only from its own angle is drawn from that angle whatever is asked for.
 */
export function productPicture(
  product: Product,
  options: Pick<IsoOptions, 'width' | 'layers' | 'tilt' | 'turn'> & { color?: string } = {},
): IsoPicture {
  const key = [product.slug, product.template, JSON.stringify(product.params), options.color ?? '', options.width ?? 0, options.layers ?? 0, options.tilt ?? 0, options.turn ?? 0].join('|');
  const hit = kept.get(key);
  if (hit) return hit;
  const defaults = normalizeOptions(product, null);
  const { mesh } = resolveProduct(product, defaults);
  const view = getTemplate(product.template)?.view;
  const picture = layerStackSvg(mesh, { ...options, tilt: view?.tilt ?? options.tilt, turn: view?.turn ?? options.turn, id: `p-${product.slug}`, color: colorById(options.color ?? defaults.color).hex });
  if (kept.size >= MOST_KEPT) kept.clear();
  kept.set(key, picture);
  return picture;
}

// The model to show in the 3D viewer, as plain geometry: for a custom order
// a design version (?design=<id>, or the newest), for a shop order one of its
// items (?item=<position>), built from the measurements that were ordered.
import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/auth';
import { getProductById, normalizeOptions, resolveProduct } from '@/lib/catalog';
import { designMesh, designSolid, listDesigns, packMesh } from '@/lib/designs';
import { isUuid } from '@/lib/ids';
import { orderFor, type Order } from '@/lib/orders';

type Context = { params: Promise<{ id: string }> };

const headers = { 'content-type': 'application/octet-stream', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' };

export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  const order = user ? await orderFor(user, id) : null;
  if (!order) return new NextResponse('Not found', { status: 404 });

  const query = request.nextUrl.searchParams;
  const mesh = order.kind === 'custom' ? await customMesh(order, query.get('design')) : await itemMesh(order, Number(query.get('item')) || 0);
  if (!mesh) return new NextResponse('No model', { status: 404 });
  return new NextResponse(packMesh(mesh), { headers });
}

async function customMesh(order: Order, designId: string | null) {
  const designs = await listDesigns(order.id);
  const design = designId && isUuid(designId) ? designs.find((d) => d.id === designId) ?? null : (designs.at(-1) ?? null);
  if (!design) return null;
  return (await designSolid(design)) ?? designMesh(design);
}

async function itemMesh(order: Order, position: number) {
  const item = order.items[position];
  if (!item) return null;
  const product = await getProductById(item.productId);
  if (!product) return null;
  const options = normalizeOptions(product, item.options);
  return resolveProduct(product, options).mesh;
}

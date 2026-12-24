// Every product, including the ones not on the shelf, for the maker's list.
import { makerForApi, refuse } from '@/lib/admin';
import { listProducts } from '@/lib/catalog';

export async function GET() {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  return Response.json({ ok: true, products: await listProducts({ activeOnly: false }) }, { headers: { 'cache-control': 'no-store' } });
}

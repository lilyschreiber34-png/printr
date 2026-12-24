// Changes one product: its words, its price, whether it is on the shelf.
import { makerForApi, refuse } from '@/lib/admin';
import { readJson } from '@/lib/api';
import { updateProduct } from '@/lib/catalog';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  const product = await updateProduct(id, await readJson(request));
  if (!product) return Response.json({ error: 'That product is not there.' }, { status: 404 });
  return Response.json({ ok: true, product }, { headers: { 'cache-control': 'no-store' } });
}

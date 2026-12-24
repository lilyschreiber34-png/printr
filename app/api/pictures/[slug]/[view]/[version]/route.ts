// A product's picture as a file. Pages link here instead of carrying each drawing
// in themselves, so a page of products stays small however many it shows.
import { getProduct } from '@/lib/catalog';
import { productPicture, parsePictureView } from '@/lib/pictures';
import { env } from '@/env';

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string; view: string; version: string }> }) {
  const { slug, view } = await params;
  // The last part only tells one version of the drawing code from the next (see next.config.ts); it is not checked.
  const options = parsePictureView(view);
  const product = options ? await getProduct(decodeURIComponent(slug)) : null;
  // Anything without a model of its own (a custom request, say) has no picture.
  if (!options || !product?.template) return new Response('Not found', { status: 404 });
  const picture = productPicture(product, options);
  return new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${picture.viewBox}">${picture.markup}</svg>`, {
    headers: {
      'content-type': 'image/svg+xml',
      // A picture's address carries a fingerprint of the code that drew it, so it never changes
      // where it is: the browser may keep it for good. While developing, the code changes under it.
      'cache-control': env.isProd ? 'public, max-age=31536000, immutable' : 'no-store',
    },
  });
}

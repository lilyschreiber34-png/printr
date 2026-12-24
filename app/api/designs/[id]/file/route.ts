// A design as a file to keep or to print: STL, 3MF or STEP.
import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/auth';
import { exportDesign, getDesign, type ExportKind } from '@/lib/designs';
import { isUuid } from '@/lib/ids';
import { orderFor } from '@/lib/orders';

type Context = { params: Promise<{ id: string }> };

const TYPES: Record<ExportKind, string> = { stl: 'model/stl', '3mf': 'model/3mf', step: 'model/step' };

export async function GET(request: NextRequest, context: Context) {
  const { id } = await context.params;
  const format = (request.nextUrl.searchParams.get('format') ?? 'stl') as ExportKind;
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  const design = isUuid(id) ? await getDesign(id) : null;
  const order = user && design ? await orderFor(user, design.orderId) : null;
  if (!design || !order) return new NextResponse('Not found', { status: 404 });
  if (!(format in TYPES)) return new NextResponse('Unknown format', { status: 400 });

  const file = await exportDesign(design, format, { ownerId: order.buyerId, byUserId: user?.id ?? null, color: order.request?.color ?? 'orange', material: order.request?.material ?? 'pla' });
  if (!file) return new NextResponse('This design has no model to export yet.', { status: 404 });
  return new NextResponse(new Uint8Array(file.bytes), {
    headers: {
      'content-type': TYPES[format],
      'content-disposition': `attachment; filename="${file.file.name}"`,
      'content-length': String(file.bytes.length),
      'cache-control': 'private, max-age=3600',
    },
  });
}

// Runs on every request before the app. Four jobs:
//   1. Say so, plainly, when the live site is missing a setting it cannot run without.
//   2. Keep the helpers for trying things out (/dev) and the maker's area (/admin)
//      out of sight of anyone who is not meant to be there.
//   3. Block cross-site writes: a request that changes something must come from the same host it is sent to.
//   4. Security headers.
import { NextResponse, type NextRequest } from 'next/server';
import { env, startupProblems } from '@/env';

/** True when a mutating request was issued from the same host it targets. */
export function isSameHostWrite(request: NextRequest): boolean {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '';
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const url = new URL(origin);
      return (url.protocol === 'http:' || url.protocol === 'https:') && url.host.toLowerCase() === host.trim().toLowerCase();
    } catch {
      return false;
    }
  }
  // Browsers always send Origin on writes. Without one, fall back to Fetch
  // Metadata and, failing that, treat it as a non-browser client.
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  return true;
}

/** The maker's pages: /admin and anything under it. */
function isAdminArea(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

function withSecurityHeaders(response: NextResponse, pathname: string): NextResponse {
  const headers = response.headers;
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  // Pages of the maker's area are kept out of search engines; everything else may be indexed.
  headers.set('X-Robots-Tag', isAdminArea(pathname) ? 'noindex' : 'all');
  // The model viewer loads nothing from elsewhere; styles and hydration scripts are inline, as Next emits them.
  headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'" +
      (env.isProd ? '' : " 'unsafe-eval'") +
      "; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  );
  if (env.isProd) headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  return response;
}

/** A small page in the shop's look, for answers that come from here rather than from the app. */
function plainPage(title: string, text: string, status: number, link?: { href: string; label: string }): NextResponse {
  const linkHtml = link ? `<a href="${link.href}">${link.label}</a>` : '';
  const page =
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>` +
    `<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f6f3ee;color:#1b1d22;font-family:system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}div{max-width:460px}a{display:inline-block;margin-top:20px;padding:13px 24px;border-radius:10px;background:#cf4712;color:#fff;font-weight:700;text-decoration:none}p{color:#44474f;line-height:1.6;font-size:16px}h1{font-size:26px;margin:0 0 8px}code{background:#eee9e1;padding:2px 6px;border-radius:4px}</style></head>` +
    `<body><div><h1>${title}</h1><p>${text}</p>${linkHtml}</div></body></html>`;
  return new NextResponse(page, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
}

/** The same "no such page" for whatever is kept out of sight. A fresh response each time: a body is read once. */
function notFoundPage(): NextResponse {
  return plainPage('Not found', 'There is no page at this address.', 404, { href: '/', label: 'Back to the shop' });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // The helpers for trying things out locally are not part of the live build, however they are asked for.
  if (env.isProd && (pathname === '/dev' || pathname.startsWith('/dev/'))) {
    return withSecurityHeaders(notFoundPage(), pathname);
  }

  const isStatic = pathname.startsWith('/_next/') || /\.[a-z0-9]+$/i.test(pathname);
  // Live, the app needs its settings. Rather than starting half-configured and quietly losing an
  // order, it says what is missing.
  const missing = startupProblems();
  if (missing.length > 0 && !isStatic) {
    return withSecurityHeaders(
      plainPage(
        'Not set up yet',
        `${env.appName} is not connected to everything it needs yet. Nothing has been lost. The settings still missing are: <code>${missing.join('</code>, <code>')}</code>.`,
        503,
      ),
      pathname,
    );
  }

  // Nobody signed in has any business in the maker's area, so for them it is not there.
  // It looks like any other missing page: a maker whose session ran out signs in again and is let in.
  if (isAdminArea(pathname) && !request.cookies.has(env.sessionCookie)) {
    return withSecurityHeaders(notFoundPage(), pathname);
  }

  let response = NextResponse.next();
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  if (isWrite && !pathname.startsWith('/api/webhooks/') && !isSameHostWrite(request)) {
    response = NextResponse.json({ error: `This request did not come from ${env.appName}.` }, { status: 403 });
  }
  return withSecurityHeaders(response, pathname);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:png|jpg|jpeg|gif|webp|ico|txt|xml|woff2)$).*)'],
};

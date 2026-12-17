import { NextResponse } from 'next/server';
import { isRetiredDemoHandle } from './lib/retiredDemoHandles';

const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || 'https://api.veyncore.in'
).replace(/\/+$/, '');

function buildProductGoneHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, follow" />
  <title>Product Removed | VEYNCORE</title>
</head>
<body style="font-family:Inter,system-ui,sans-serif;text-align:center;padding:64px 20px;color:#0f172a;background:#ffffff;">
  <h1 style="font-size:24px;letter-spacing:0.06em;text-transform:uppercase;margin:0 0 12px;">410 - Product Permanently Removed</h1>
  <p style="color:#64748b;max-width:480px;margin:0 auto 24px;line-height:1.6;">This discontinued item is no longer available in the VEYNCORE catalog.</p>
  <a href="/collections/all-drops" style="display:inline-block;padding:10px 22px;background:#000000;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;border-radius:4px;">Browse VEYNCORE Drops</a>
</body>
</html>`;
}

function buildProductNotFoundHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, follow" />
  <title>Product Not Found | VEYNCORE</title>
</head>
<body style="font-family:Inter,system-ui,sans-serif;text-align:center;padding:64px 20px;color:#0f172a;background:#ffffff;">
  <h1 style="font-size:28px;font-weight:700;margin:0 0 14px;">404 - Page Not Found</h1>
  <p style="color:#64748b;max-width:480px;margin:0 auto 24px;line-height:1.6;">The product you are looking for does not exist or is no longer available.</p>
  <a href="/collections/all-drops" style="display:inline-block;padding:10px 22px;background:#000000;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;border-radius:4px;">Browse All Drops</a>
</body>
</html>`;
}

function isRscNavigationRequest(request) {
  // Next.js 14 strips RSC/Next-Router-Prefetch/Next-Router-State-Tree and ?_rsc before
  // invoking middleware in Node runtime, while preserving Next-Url on client transitions.
  return (
    request.headers.has('next-url') ||
    request.headers.get('rsc') === '1' ||
    request.headers.has('next-router-prefetch') ||
    request.headers.has('next-router-state-tree') ||
    request.nextUrl.searchParams.has('_rsc')
  );
}

const SECURITY_RESPONSE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'X-Robots-Tag': 'noindex, follow',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function isInvalidProductHandle(handle = '') {
  const clean = String(handle || '').trim();
  return (
    !clean ||
    clean === '.' ||
    clean === '..' ||
    clean.includes('/') ||
    clean.includes('\\')
  );
}

/**
 * Edge middleware returning:
 * - HTTP 410 Gone for the 13 confirmed retired development/demo product URLs
 * - HTTP 404 Not Found for genuinely nonexistent product URLs on direct/crawler requests
 *   before loading.jsx Suspense streaming begins (preserving loading.jsx for client clicks)
 */
export async function middleware(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.next();
  }

  const { pathname } = request.nextUrl;
  if (!pathname.startsWith('/products/')) {
    return NextResponse.next();
  }

  const segments = pathname
    .slice('/products/'.length)
    .split('/')
    .filter(Boolean);

  if (segments.length === 0) {
    return NextResponse.next();
  }

  const rawSegment = segments[0];
  let decodedHandle = rawSegment;
  try {
    decodedHandle = decodeURIComponent(rawSegment);
  } catch {
    decodedHandle = rawSegment;
  }

  // 1. Confirmed retired demo product URLs -> immediate HTTP 410 Gone
  if (segments.length === 1 && isRetiredDemoHandle(decodedHandle)) {
    return new NextResponse(buildProductGoneHtml(), {
      status: 410,
      headers: {
        ...SECURITY_RESPONSE_HEADERS,
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      },
    });
  }

  // Preserve instant loading.jsx skeleton and hover prefetch on client-side RSC transitions
  if (isRscNavigationRequest(request)) {
    return NextResponse.next();
  }

  const cleanHandle = decodedHandle.trim();

  // Nested bogus paths or unsafe/empty handle segments (e.g. '.', '..', '%20') -> HTTP 404
  if (segments.length > 1 || isInvalidProductHandle(cleanHandle)) {
    return new NextResponse(buildProductNotFoundHtml(), {
      status: 404,
      headers: {
        ...SECURITY_RESPONSE_HEADERS,
        'Cache-Control': 'private, no-store, no-cache, must-revalidate',
      },
    });
  }

  // 2. Direct SSR / crawler request: verify handle existence before loading.jsx streams HTTP 200
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 1800);
  try {
    const checkRes = await fetch(
      `${API_BASE_URL}/api/products/${encodeURIComponent(cleanHandle)}`,
      {
        method: 'HEAD',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      }
    );

    if (checkRes.status === 404) {
      return new NextResponse(buildProductNotFoundHtml(), {
        status: 404,
        headers: {
          ...SECURITY_RESPONSE_HEADERS,
          'Cache-Control': 'private, no-store, no-cache, must-revalidate',
        },
      });
    }
  } catch {
    // Fail open on transient network/cold-start delays so genuine products are never falsely marked 404
  } finally {
    clearTimeout(timeoutId);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/products/:path+'],
};

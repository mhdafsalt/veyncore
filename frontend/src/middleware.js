import { NextResponse } from 'next/server';
import { isRetiredDemoHandle } from './lib/retiredDemoHandles';

/**
 * Edge middleware returning genuine HTTP 410 Gone for retired development/demo product URLs
 * without affecting any live storefront, product, collection, checkout, or API route.
 */
export function middleware(request) {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith('/products/')) {
    return NextResponse.next();
  }

  const rawSegment = pathname.slice('/products/'.length).split('/')[0] || '';
  let decodedHandle = rawSegment;
  try {
    decodedHandle = decodeURIComponent(rawSegment);
  } catch {
    decodedHandle = rawSegment;
  }

  if (isRetiredDemoHandle(decodedHandle)) {
    const html = `<!DOCTYPE html>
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

    return new NextResponse(html, {
      status: 410,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Robots-Tag': 'noindex, follow',
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
      },
    });
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/products/:path+'],
};

'use server';

import { revalidateTag, revalidatePath } from 'next/cache';

/**
 * Selectively purge Next.js Server Data Cache and Route Cache for an updated product
 * and collection listings without disabling caching globally.
 */
export async function revalidateProductCache(identifiers = []) {
  try {
    const cleanIds = Array.from(
      new Set(
        (Array.isArray(identifiers) ? identifiers : [identifiers])
          .map((item) => String(item || '').trim())
          .filter(Boolean)
      )
    );

    revalidateTag('products');
    for (const idOrHandle of cleanIds) {
      const lower = idOrHandle.toLowerCase();
      revalidateTag(`product:${lower}`);
      revalidateTag(`product:${idOrHandle}`);
      revalidatePath(`/products/${idOrHandle}`);
      if (lower !== idOrHandle) {
        revalidatePath(`/products/${lower}`);
      }
    }

    revalidatePath('/');
    revalidatePath('/collections/all');
    revalidatePath('/collections/all-drops');
    revalidatePath('/collections/objects');
    revalidatePath('/collections/objects-drops');
    revalidatePath('/collections/launch-sale');
    revalidatePath('/veyn-objects');
    revalidatePath('/sitemap.xml');
    revalidatePath('/feeds/google.xml');
    return { revalidated: true };
  } catch {
    return { revalidated: false };
  }
}

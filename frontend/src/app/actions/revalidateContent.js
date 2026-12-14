'use server';

import { revalidateTag, revalidatePath } from 'next/cache';

/**
 * Purges Next.js Server Data Cache and Route Cache for storefront pages
 * when Admin updates bottom banners or other site content.
 */
export async function revalidateSiteContentCache() {
  try {
    revalidateTag('site-content');
    revalidatePath('/', 'layout');
    revalidatePath('/');
    revalidatePath('/veyn-objects');
    return { revalidated: true };
  } catch {
    return { revalidated: false };
  }
}

/**
 * Confirmed obsolete development/seed product handles removed from the catalog.
 * Shared by Edge middleware (HTTP 410 Gone) and XML sitemap exclusion.
 */
export const RETIRED_DEMO_PRODUCT_HANDLES = new Set([
  'vexo-blue-baggy',
  'tinted-blue-wide',
  'nid-blue-wide',
  'coal-blue-baggy',
  'artic-blue-wide',
  'smoke-ash-semi-bootcut',
  'tactical-crossbody-cargo-bag',
  'heavy-link-industrial-chain',
  'distressed-brutalist-metal-cap',
  'brick-dark-wide',
  'cloud-blue-wide',
  'core-blue-wide',
  'distressed-utility-cap',
]);

export function isRetiredDemoHandle(handle = '') {
  const normalized = String(handle || '').trim().toLowerCase();
  return Boolean(normalized && RETIRED_DEMO_PRODUCT_HANDLES.has(normalized));
}

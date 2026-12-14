import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import app from './app.js';
import connectDB from './config/db.js';
import { selectRelatedProducts, extractProductTaxonomy } from './utils/relatedProductsUtils.js';

// 1. Unit tests covering Glasses, Watches, Bags, Multi-Subcategory Fallback, Stock Priority, Exclusion & Deduplication
{
  const bag1 = { _id: 'b1', handle: 'util-bag-1', category: 'VEYN-OBJECTS', isObject: true, subCategory: 'BAGS', fit: 'bags', inStock: true, featured: false };
  const bag2 = { _id: 'b2', handle: 'util-bag-2', category: 'VEYN-OBJECTS', isObject: true, subCategory: 'BAGS', fit: 'bags', inStock: true, featured: true };
  const bag3Sold = { _id: 'b3', handle: 'util-bag-3', category: 'VEYN-OBJECTS', isObject: true, subCategory: 'BAGS', fit: 'bags', inStock: false, featured: true };
  const watch1 = { _id: 'w1', handle: 'watch-1', category: 'VEYN-OBJECTS', isObject: true, subCategory: 'WATCHES', fit: 'watches', inStock: true, featured: true };
  const shade1 = { _id: 's1', handle: 'shade-aviator-1', category: 'VEYN-OBJECTS', isObject: true, subCategory: 'SHADES', fit: 'aviator', inStock: true, featured: false };
  const shade2 = { _id: 's2', handle: 'shade-aviator-2', category: 'VEYN-OBJECTS', isObject: true, subCategory: 'SHADES', fit: 'aviator', inStock: true, featured: false };
  const shade3 = { _id: 's3', handle: 'shade-wayfarer', category: 'VEYN-OBJECTS', isObject: true, subCategory: 'SHADES', fit: 'wayfarer', inStock: true, featured: true };
  const jeans1 = { _id: 'j1', handle: 'baggy-1', category: 'VEYN-SELECTS', isObject: false, subCategory: 'BAGGY', fit: 'baggy', inStock: true };

  const catalog = [bag1, bag2, bag3Sold, bag2, watch1, shade1, shade2, shade3, jeans1];

  // Bag views only bags, never watches/shades/jeans, excludes current bag, prioritizes featured/in-stock over sold-out, deduplicates
  const bagRecs = selectRelatedProducts(bag1, catalog, 4);
  assert.equal(bagRecs.length, 2);
  assert.deepEqual(bagRecs.map((x) => x.handle), ['util-bag-2', 'util-bag-3']);

  // Single bag (only bag1 exists) -> empty graceful result, no watches/shades fallback
  const singleBagRecs = selectRelatedProducts(bag1, [bag1, watch1, shade1, jeans1], 4);
  assert.deepEqual(singleBagRecs, []);

  // Multi-subcategory priority inside SHADES: same fit ('aviator') ranks ahead of different fit ('wayfarer'), never includes WATCHES
  const shadeRecs = selectRelatedProducts(shade1, catalog, 4);
  assert.deepEqual(shadeRecs.map((x) => x.handle), ['shade-aviator-2', 'shade-wayfarer']);

  // Watches views nothing when only 1 watch exists (no shade/bag leak)
  const watchRecs = selectRelatedProducts(watch1, catalog, 4);
  assert.deepEqual(watchRecs, []);

  // Taxonomy check confirms no hardcoded category assumptions
  assert.equal(extractProductTaxonomy({ category: 'VEYN-OBJECTS', subCategory: 'BELTS', fit: 'leather' }).primaryToken, 'belt');
  assert.equal(extractProductTaxonomy({ category: 'VEYN-OBJECTS', subCategory: 'BELTS', fit: 'leather' }).secondaryToken, 'leather');
  console.log('UNIT_TESTS: PASS');
}

// 2. Live MongoDB + Express API Endpoint Integration Tests
await connectDB();
const server = app.listen(0);
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

try {
  const cases = [
    { handle: 'mba-bl-gold', expectedSub: 'SHADES', expectMin: 4, forbiddenSubs: ['WATCHES', 'BAGS', 'BAGGY', 'TOPS'] },
    { handle: 'fws-dials', expectedSub: 'WATCHES', expectMin: 4, forbiddenSubs: ['SHADES', 'BAGS', 'BAGGY', 'TOPS'] },
    { handle: 'charcoal-wash-straight', expectedSub: 'STRAIGHT', expectMin: 2, forbiddenSubs: ['SHADES', 'WATCHES', 'BAGGY', 'TOPS'] },
    { handle: 'deep-indigo-wash-baggy', expectedSub: 'BAGGY', expectMin: 4, forbiddenSubs: ['WATCHES', 'SHADES', 'STRAIGHT', 'TOPS'] },
    { handle: 'indigo-denim-trouser', expectedSub: 'WIDE', expectMin: 2, forbiddenSubs: ['WATCHES', 'SHADES', 'BAGGY'] },
    { handle: 'black-graphic-tee', expectedSub: 'TOPS', expectExact: 0 },
    { handle: 'blue-flare-semi-bootcut', expectedSub: 'BOOTCUT', expectExact: 0 },
  ];

  for (const tc of cases) {
    const r = await fetch(`${base}/api/products/${encodeURIComponent(tc.handle)}/related?limit=4`);
    assert.equal(r.status, 200, `Expected 200 for ${tc.handle}`);
    const j = await r.json();
    assert.equal(j.success, true);
    const items = j.data || [];
    const handles = items.map((x) => x.handle);

    // Never self or duplicates
    assert.equal(handles.includes(tc.handle), false, `${tc.handle} must not appear in its own recommendations`);
    assert.equal(new Set(handles).size, handles.length, `No duplicate handles for ${tc.handle}`);

    // Lightweight card projection check (no full description/shipping/selectStory)
    for (const item of items) {
      assert.equal(item.description, undefined, 'Should use lean card projection without description');
      assert.equal(item.selectStory, undefined, 'Should use lean card projection without selectStory');
      assert.equal(String(item.subCategory).toUpperCase(), tc.expectedSub, `Expected ${tc.expectedSub}, got ${item.subCategory}`);
      assert.equal((tc.forbiddenSubs || []).includes(String(item.subCategory).toUpperCase()), false);
    }

    if (tc.expectExact !== undefined) {
      assert.equal(items.length, tc.expectExact, `Expected exact ${tc.expectExact} items for ${tc.handle}`);
    } else if (tc.expectMin !== undefined) {
      assert.ok(items.length >= tc.expectMin, `Expected >= ${tc.expectMin} items for ${tc.handle}, got ${items.length}`);
    }

    console.log(`API_CASE [${tc.handle} (${tc.expectedSub})]: count=${items.length}, handles=${JSON.stringify(handles)}`);
  }

  // Deterministic check across repeated calls + 404 check
  const r1 = await fetch(`${base}/api/products/mba-bl-gold/related?limit=4`).then((r) => r.json());
  const r2 = await fetch(`${base}/api/products/mba-bl-gold/related?limit=4`).then((r) => r.json());
  assert.deepEqual(r1.data.map((x) => x.handle), r2.data.map((x) => x.handle), 'Recommendations should be deterministically ordered');

  const r404 = await fetch(`${base}/api/products/non-existent-item-xyz/related`);
  assert.equal(r404.status, 404);
  console.log('API_TESTS: ALL PASSED');
} finally {
  server.close();
  await mongoose.disconnect();
}

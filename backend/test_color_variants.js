import dns from 'node:dns';
dns.setServers(['8.8.8.8', '1.1.1.1']);

import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import connectDB from './config/db.js';
import Product from './models/product.model.js';
import Order from './models/order.model.js';
import {
  createProduct,
  updateProduct,
  getProductByHandleOrId,
} from './controllers/product.controller.js';
import { createOrder, updateOrderStatus } from './controllers/order.controller.js';

const createMockRes = () => {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    set(k, v) {
      this.headers[k] = v;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

const invokeController = async (fn, { params = {}, body = {}, query = {}, user = { role: 'admin' } } = {}) => {
  const req = {
    params,
    body,
    query,
    user,
    ip: '127.0.0.1',
    get: () => 'VeyncoreVariantTest/1.0',
  };
  const res = createMockRes();
  await fn(req, res);
  return res;
};

async function runColorVariantTests() {
  console.log('================================================================');
  console.log('  VEYNCORE COLOR + SIZE VARIANTS INTEGRATION TEST SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let failed = 0;
  const createdProductIds = [];
  const createdOrderIds = [];

  const assert = (cond, msg) => {
    if (cond) {
      console.log(`  PASS: ${msg}`);
      passed += 1;
    } else {
      console.error(`  FAIL: ${msg}`);
      failed += 1;
    }
  };

  try {
    await connectDB();
    assert(mongoose.connection.readyState === 1, 'Connected to MongoDB');

    const ts = Date.now();
    const shirtHandle = `test-oversized-shirt-${ts}`;
    const watchHandle = `test-chrono-watch-${ts}`;
    const legacyHandle = `test-legacy-prod-${ts}`;
    const sizeHandle = `test-size-prod-${ts}`;

    // 1. Validation Negative Tests
    console.log('\n[1/6] Testing Backend Variant Validation...');
    const dupColorRes = await invokeController(createProduct, {
      body: {
        title: `TEST DUP COLOR ${ts}`,
        handle: `dup-color-${ts}`,
        price: 1299,
        images: ['https://example.com/a.jpg'],
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: [
          { colorId: 'c1', name: 'Red', hex: '#DC2626', sizeVariants: [{ variantId: 'v1', size: 'M', sku: 'S1', stock: 5 }] },
          { colorId: 'c2', name: 'red ', hex: '#FF0000', sizeVariants: [{ variantId: 'v2', size: 'M', sku: 'S2', stock: 5 }] },
        ],
      },
    });
    assert(dupColorRes.statusCode === 400, 'Rejects duplicate color names');

    const badHexRes = await invokeController(createProduct, {
      body: {
        title: `TEST BAD HEX ${ts}`,
        handle: `bad-hex-${ts}`,
        price: 1299,
        images: ['https://example.com/a.jpg'],
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: [
          { colorId: 'c1', name: 'Red', hex: 'NOTHEX', sizeVariants: [{ variantId: 'v1', size: 'M', sku: 'S1', stock: 5 }] },
        ],
      },
    });
    assert(badHexRes.statusCode === 400, 'Rejects invalid HEX code');

    const dupSkuRes = await invokeController(createProduct, {
      body: {
        title: `TEST DUP SKU ${ts}`,
        handle: `dup-sku-${ts}`,
        price: 1299,
        images: ['https://example.com/a.jpg'],
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: [
          { colorId: 'c1', name: 'Red', hex: '#DC2626', sizeVariants: [{ variantId: 'v1', size: 'M', sku: 'SAME-SKU', stock: 5 }] },
          { colorId: 'c2', name: 'Blue', hex: '#2563EB', sizeVariants: [{ variantId: 'v2', size: 'M', sku: 'same-sku', stock: 5 }] },
        ],
      },
    });
    assert(dupSkuRes.statusCode === 400, 'Rejects duplicate SKU across colors');

    const negStockRes = await invokeController(createProduct, {
      body: {
        title: `TEST NEG STOCK ${ts}`,
        handle: `neg-stock-${ts}`,
        price: 1299,
        images: ['https://example.com/a.jpg'],
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: [
          { colorId: 'c1', name: 'Red', hex: '#DC2626', sizeVariants: [{ variantId: 'v1', size: 'M', sku: 'NEG-1', stock: -3 }] },
        ],
      },
    });
    assert(negStockRes.statusCode === 400, 'Rejects negative variant stock');

    // 2. Create Multi-Color VEYN-SELECTS & VEYN-OBJECTS Products
    console.log('\n[2/6] Creating VEYN-SELECTS & VEYN-OBJECTS Color-Variant Products...');
    const createShirtRes = await invokeController(createProduct, {
      body: {
        title: `OVERSIZED SHIRT ${ts}`,
        handle: shirtHandle,
        category: 'VEYN-SELECTS',
        subCategory: 'TOPS',
        price: 1499,
        images: ['https://example.com/shirt-default.jpg'],
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: [
          {
            colorId: `col_red_${ts}`,
            name: 'Red',
            hex: '#DC2626',
            images: ['https://example.com/shirt-red-1.jpg', 'https://example.com/shirt-red-2.jpg'],
            isActive: true,
            sizeVariants: [
              { variantId: `vr_s_${ts}`, size: 'S', sku: `SHIRT-RED-S-${ts}`, stock: 10 },
              { variantId: `vr_m_${ts}`, size: 'M', sku: `SHIRT-RED-M-${ts}`, stock: 15 },
              { variantId: `vr_l_${ts}`, size: 'L', sku: `SHIRT-RED-L-${ts}`, stock: 8 },
              { variantId: `vr_xl_${ts}`, size: 'XL', sku: `SHIRT-RED-XL-${ts}`, stock: 5 },
            ],
          },
          {
            colorId: `col_blue_${ts}`,
            name: 'Blue',
            hex: '#2563EB',
            images: ['https://example.com/shirt-blue-1.jpg'],
            isActive: true,
            sizeVariants: [
              { variantId: `vb_s_${ts}`, size: 'S', sku: `SHIRT-BLUE-S-${ts}`, stock: 5 },
              { variantId: `vb_m_${ts}`, size: 'M', sku: `SHIRT-BLUE-M-${ts}`, stock: 12 },
              { variantId: `vb_l_${ts}`, size: 'L', sku: `SHIRT-BLUE-L-${ts}`, stock: 6 },
              { variantId: `vb_xl_${ts}`, size: 'XL', sku: `SHIRT-BLUE-XL-${ts}`, stock: 3 },
            ],
          },
          {
            colorId: `col_black_${ts}`,
            name: 'Black',
            hex: '#111827',
            images: [],
            isActive: true,
            sizeVariants: [
              { variantId: `vk_s_${ts}`, size: 'S', sku: `SHIRT-BLK-S-${ts}`, stock: 8 },
              { variantId: `vk_m_${ts}`, size: 'M', sku: `SHIRT-BLK-M-${ts}`, stock: 10 },
              { variantId: `vk_l_${ts}`, size: 'L', sku: `SHIRT-BLK-L-${ts}`, stock: 4 },
              { variantId: `vk_xl_${ts}`, size: 'XL', sku: `SHIRT-BLK-XL-${ts}`, stock: 2 },
            ],
          },
        ],
      },
    });
    assert(createShirtRes.statusCode === 201 && createShirtRes.body?.success, 'Created multi-color Oversized Shirt');
    const shirt = createShirtRes.body.data;
    createdProductIds.push(shirt._id);
    assert(shirt.inventoryMode === 'color_size' && shirt.hasColorVariants === true, 'Shirt inventoryMode is color_size');
    assert(shirt.stock === 88 && shirt.availableStock === 88, `Calculated shirt total stock is 88 (got ${shirt.stock})`);

    const createWatchRes = await invokeController(createProduct, {
      body: {
        title: `CHRONO WATCH ${ts}`,
        handle: watchHandle,
        category: 'VEYN-OBJECTS',
        subCategory: 'WATCHES',
        isObject: true,
        price: 1999,
        images: ['https://example.com/watch-default.jpg'],
        inventoryMode: 'color_size',
        hasColorVariants: true,
        colorVariants: [
          {
            colorId: `col_wblk_${ts}`,
            name: 'Matte Black',
            hex: '#111827',
            images: ['https://example.com/watch-black.jpg'],
            sizeVariants: [{ variantId: `vw_blk_${ts}`, size: 'ONE SIZE', sku: `WATCH-BLK-${ts}`, stock: 1 }],
          },
          {
            colorId: `col_wslv_${ts}`,
            name: 'Silver',
            hex: '#CBD5E1',
            images: ['https://example.com/watch-silver.jpg'],
            sizeVariants: [{ variantId: `vw_slv_${ts}`, size: 'ONE SIZE', sku: `WATCH-SLV-${ts}`, stock: 4 }],
          },
        ],
      },
    });
    assert(createWatchRes.statusCode === 201, 'Created VEYN-OBJECTS ONE SIZE multi-color watch');
    const watch = createWatchRes.body.data;
    createdProductIds.push(watch._id);
    assert(watch.stock === 5, 'Watch total stock is 5 across Black (1) + Silver (4)');

    // 3. Public API Sanitization Check
    console.log('\n[3/6] Verifying Public API Sanitization...');
    const pubShirtRes = await invokeController(getProductByHandleOrId, { params: { handleOrId: shirtHandle } });
    assert(pubShirtRes.statusCode === 200, 'Public GET product succeeded');
    const pubShirt = pubShirtRes.body.data;
    assert(
      pubShirt.reservedStock === undefined &&
        pubShirt.stock === undefined &&
        pubShirt.availableStock === 88 &&
        pubShirt.colorVariants?.[0]?.sizeVariants?.[0]?.reservedStock === undefined &&
        pubShirt.colorVariants?.[0]?.sizeVariants?.[1]?.availableStock === 15,
      'Public API hides reservedStock/raw stock while exposing derived availableStock'
    );

    // 4. Order Isolation, Cross-Color Tamper Rejection & Reservation Protection
    console.log('\n[4/6] Testing Order Validation, Isolation & Reservation Protection...');
    const badSkuOrder = await invokeController(createOrder, {
      body: {
        customer: { name: 'Test Buyer', phone: '9876543210' },
        shippingAddress: { addressLine: '123 MG Road Kochi', pincode: '682001' },
        items: [
          {
            productId: shirt._id,
            handle: shirtHandle,
            title: shirt.title,
            colorId: `col_red_${ts}`,
            colorName: 'Red',
            size: 'M',
            sku: `SHIRT-BLUE-M-${ts}`, // Wrong color SKU!
            quantity: 1,
          },
        ],
      },
    });
    assert(badSkuOrder.statusCode === 400 && badSkuOrder.body?.code === 'INVALID_SKU', 'Rejects order with mismatched SKU across colors');

    const redOrderRes = await invokeController(createOrder, {
      body: {
        customer: { name: 'Afsal Test', phone: '9876543210' },
        shippingAddress: { addressLine: '123 MG Road Kochi', pincode: '682001' },
        items: [
          {
            productId: shirt._id,
            handle: shirtHandle,
            title: shirt.title,
            colorId: `col_red_${ts}`,
            colorName: 'Red',
            variantId: `vr_m_${ts}`,
            size: 'M',
            sku: `SHIRT-RED-M-${ts}`,
            quantity: 3,
          },
        ],
      },
    });
    assert(redOrderRes.statusCode === 201 && redOrderRes.body?.success, 'Created order for Red / M (qty 3)');
    const redOrder = redOrderRes.body.order;
    createdOrderIds.push(redOrder.id);
    assert(
      redOrder.items?.[0]?.colorName === 'Red' &&
        redOrder.items?.[0]?.sku === `SHIRT-RED-M-${ts}` &&
        redOrder.items?.[0]?.thumbnail === 'https://example.com/shirt-red-1.jpg',
      'Order snapshot stores exact Color, SKU, and color-specific thumbnail'
    );

    const afterRedOrder = await Product.findById(shirt._id).lean();
    const redM = afterRedOrder.colorVariants[0].sizeVariants.find((v) => v.size === 'M');
    const blueM = afterRedOrder.colorVariants[1].sizeVariants.find((v) => v.size === 'M');
    assert(redM.reservedStock === 3 && redM.stock === 15, 'Red / M reservedStock incremented to 3');
    assert(blueM.reservedStock === 0 && blueM.stock === 12, 'Blue / M inventory completely untouched');

    // Attempt to remove Red color while Red / M has 3 reserved
    const removeRedAttempt = await invokeController(updateProduct, {
      params: { id: shirt._id },
      body: {
        inventoryMode: 'color_size',
        hasColorVariants: true,
        images: shirt.images,
        colorVariants: afterRedOrder.colorVariants.slice(1),
      },
    });
    assert(removeRedAttempt.statusCode === 400, 'Blocks removing Red color while Red / M has active reservations');

    // Cancel order -> exact reservation released; repeat cancel -> blocked/no negative stock
    const cancelRes = await invokeController(updateOrderStatus, {
      params: { id: redOrder.id },
      body: { status: 'cancelled' },
    });
    assert(cancelRes.statusCode === 200, 'Order cancelled cleanly');

    const dupCancelRes = await invokeController(updateOrderStatus, {
      params: { id: redOrder.id },
      body: { status: 'cancelled' },
    });
    assert(dupCancelRes.statusCode === 200 && dupCancelRes.body?.data?.inventoryStatus === 'released', 'Duplicate cancel does not double-release');

    const afterCancel = await Product.findById(shirt._id).lean();
    assert(afterCancel.colorVariants[0].sizeVariants.find((v) => v.size === 'M').reservedStock === 0, 'Red / M reservedStock released back to 0');

    // 5. Commit & Restore + Concurrency Race Protection
    console.log('\n[5/6] Testing Commit/Restore & Concurrent Last-Unit Purchase Race...');
    const order2Res = await invokeController(createOrder, {
      body: {
        customer: { name: 'Race User 1', phone: '9876543211' },
        shippingAddress: { addressLine: '123 Link Road Kochi', pincode: '682001' },
        items: [
          {
            productId: shirt._id,
            colorId: `col_red_${ts}`,
            colorName: 'Red',
            variantId: `vr_m_${ts}`,
            size: 'M',
            quantity: 2,
          },
        ],
      },
    });
    createdOrderIds.push(order2Res.body.order.id);
    await invokeController(updateOrderStatus, { params: { id: order2Res.body.order.id }, body: { status: 'confirmed' } });
    const afterCommit = await Product.findById(shirt._id).lean();
    const committedRedM = afterCommit.colorVariants[0].sizeVariants.find((v) => v.size === 'M');
    assert(committedRedM.stock === 13 && committedRedM.reservedStock === 0, 'Confirmed order deducts physical stock (15 -> 13) & clears reserved');

    await invokeController(updateOrderStatus, { params: { id: order2Res.body.order.id }, body: { status: 'cancelled' } });
    const afterRestore = await Product.findById(shirt._id).lean();
    assert(afterRestore.colorVariants[0].sizeVariants.find((v) => v.size === 'M').stock === 15, 'Cancelling confirmed order restores physical stock (13 -> 15)');

    // Concurrent race for last 1 unit of Matte Black Watch
    const racePayload = (idx) => ({
      body: {
        customer: { name: `Concurrent Buyer ${idx}`, phone: '9876543212' },
        shippingAddress: { addressLine: '456 Residency Rd', pincode: '560001' },
        items: [
          {
            productId: watch._id,
            colorId: `col_wblk_${ts}`,
            colorName: 'Matte Black',
            variantId: `vw_blk_${ts}`,
            size: 'ONE SIZE',
            quantity: 1,
          },
        ],
      },
    });
    const [race1, race2] = await Promise.all([
      invokeController(createOrder, racePayload(1)),
      invokeController(createOrder, racePayload(2)),
    ]);
    const raceCodes = [race1.statusCode, race2.statusCode].sort();
    if (race1.body?.order?.id) createdOrderIds.push(race1.body.order.id);
    if (race2.body?.order?.id) createdOrderIds.push(race2.body.order.id);
    assert(
      raceCodes[0] === 201 && raceCodes[1] === 409,
      `Concurrent last-unit requests allow exactly 1 win & 1 conflict (got [${raceCodes.join(', ')}])`
    );

    const watchAfterRace = await Product.findById(watch._id).lean();
    assert(
      watchAfterRace.colorVariants[0].sizeVariants[0].reservedStock === 1 &&
        watchAfterRace.colorVariants[1].sizeVariants[0].reservedStock === 0,
      'Watch Matte Black reserved=1 and Silver untouched (no oversell)'
    );

    // 6. Backward Compatibility (Legacy & Size Mode + Safe Conversion Guard)
    console.log('\n[6/6] Testing Legacy & Size Mode Backward Compatibility...');
    const legacyProdRes = await invokeController(createProduct, {
      body: {
        title: `LEGACY TEST ${ts}`,
        handle: legacyHandle,
        price: 999,
        stock: 10,
        images: ['https://example.com/legacy.jpg'],
        inventoryMode: 'legacy',
      },
    });
    createdProductIds.push(legacyProdRes.body.data._id);
    const legOrderRes = await invokeController(createOrder, {
      body: {
        customer: { name: 'Legacy Buyer', phone: '9876543213' },
        shippingAddress: { addressLine: '789 Anna Salai', pincode: '600001' },
        items: [{ productId: legacyProdRes.body.data._id, title: 'LEGACY', size: '30', quantity: 2 }],
      },
    });
    assert(legOrderRes.statusCode === 201, 'Legacy product order works unchanged');
    createdOrderIds.push(legOrderRes.body.order.id);

    const blockedConvert = await invokeController(updateProduct, {
      params: { id: legacyProdRes.body.data._id },
      body: {
        inventoryMode: 'color_size',
        hasColorVariants: true,
        confirmColorConversion: true,
        images: ['https://example.com/legacy.jpg'],
        colorVariants: [
          { colorId: 'conv1', name: 'Black', hex: '#111827', sizeVariants: [{ variantId: 'cv1', size: '30', stock: 10 }] },
        ],
      },
    });
    assert(blockedConvert.statusCode === 400, 'Blocks converting legacy product with open reservation');

    const sizeProdRes = await invokeController(createProduct, {
      body: {
        title: `SIZE TEST ${ts}`,
        handle: sizeHandle,
        price: 1299,
        images: ['https://example.com/size.jpg'],
        inventoryMode: 'size',
        sizeVariants: [{ size: '32', stock: 5, sku: `SZ-32-${ts}` }],
      },
    });
    createdProductIds.push(sizeProdRes.body.data._id);
    const sizeOrderRes = await invokeController(createOrder, {
      body: {
        customer: { name: 'Size Buyer', phone: '9876543214' },
        shippingAddress: { addressLine: '101 Kochi Marine Drive', pincode: '682001' },
        items: [{ productId: sizeProdRes.body.data._id, title: 'SIZE', size: '32', quantity: 2 }],
      },
    });
    assert(sizeOrderRes.statusCode === 201, 'Flat size-wise product order works unchanged');
    createdOrderIds.push(sizeOrderRes.body.order.id);

    console.log(`\nSUMMARY: Passed=${passed}, Failed=${failed}`);
    process.exitCode = failed === 0 ? 0 : 1;
  } catch (err) {
    console.error('Fatal test failure:', err);
    process.exitCode = 1;
  } finally {
    if (createdOrderIds.length > 0) {
      await Order.deleteMany({ _id: { $in: createdOrderIds } }).catch(() => {});
    }
    if (createdProductIds.length > 0) {
      await Product.deleteMany({ _id: { $in: createdProductIds } }).catch(() => {});
    }
    await mongoose.disconnect().catch(() => {});
  }
}

runColorVariantTests();

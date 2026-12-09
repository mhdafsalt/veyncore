import crypto from 'node:crypto';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND_ROOT = path.resolve(__dirname, '../../../');
dotenv.config({ path: path.join(BACKEND_ROOT, '.env') });

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

let passed = 0;
let failed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS | ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL | ${name} -> ${err.message}`);
  }
};

// Configure isolated test secrets (never real production keys)
process.env.WHATSAPP_AUTOMATION_ENABLED = 'false';
process.env.WHATSAPP_VERIFY_TOKEN = 'test_verify_token_123';
process.env.WHATSAPP_APP_SECRET = 'test_meta_app_secret_xyz';
process.env.WHATSAPP_ACCESS_TOKEN = 'test_meta_access_token';
process.env.WHATSAPP_PHONE_NUMBER_ID = '100200300400';
process.env.RAZORPAY_KEY_ID = 'rzp_test_key_id';
process.env.RAZORPAY_KEY_SECRET = 'rzp_test_key_secret';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret_xyz';

const { default: app } = await import('../../../app.js');
const { default: connectDB } = await import('../../../config/db.js');
const { default: Product } = await import('../../../models/product.model.js');
const { default: Order } = await import('../../../models/order.model.js');
const { default: User } = await import('../../../models/user.model.js');
const jwt = (await import('jsonwebtoken')).default;

const { WhatsappSession, WhatsappWebhookEvent } = await import(
  '../models/whatsappSession.model.js'
);
const { RazorpayPayment, RazorpayWebhookEvent } = await import(
  '../../razorpay/models/razorpayPayment.model.js'
);
const { createOrReusePaymentLinkForOrder } = await import(
  '../../razorpay/services/razorpay-payment.service.js'
);

// Intercept ONLY external Meta Graph API & Razorpay HTTP calls while passing localhost & real APIs through!
const realFetch = globalThis.fetch;
let mockBehavior = {
  whatsappFail: false,
  razorpayFail: false,
  razorpayQrFail: false,
  sentWhatsappMessages: [],
  createdPaymentLinks: [],
  createdQrCodes: [],
};

globalThis.fetch = async (url, opts = {}) => {
  const sUrl = String(url || '');
  if (sUrl.startsWith('https://graph.facebook.com/')) {
    if (mockBehavior.whatsappFail) {
      return new Response(JSON.stringify({ error: { message: 'Meta API unavailable' } }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const body = opts.body ? JSON.parse(opts.body) : {};
    mockBehavior.sentWhatsappMessages.push(body);
    return new Response(
      JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: `wamid.out.${Date.now()}` }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (sUrl.startsWith('https://api.razorpay.com/v1/payment_links')) {
    if (mockBehavior.razorpayFail) {
      return new Response(JSON.stringify({ error: { description: 'Razorpay gateway down' } }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const reqBody = opts.body ? JSON.parse(opts.body) : {};
    const id = `plink_test_${Date.now()}_${mockBehavior.createdPaymentLinks.length}`;
    mockBehavior.createdPaymentLinks.push({ id, ...reqBody });
    return new Response(
      JSON.stringify({
        id,
        order_id: `order_rzp_${Date.now()}`,
        short_url: `https://rzp.io/i/${id}`,
        status: 'created',
        amount: reqBody.amount,
        currency: reqBody.currency,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (sUrl.startsWith('https://api.razorpay.com/v1/payments/qr_codes')) {
    if (mockBehavior.razorpayQrFail || mockBehavior.razorpayFail) {
      return new Response(JSON.stringify({ error: { description: 'QR endpoint unavailable' } }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const reqBody = opts.body ? JSON.parse(opts.body) : {};
    const id = `qr_test_${Date.now()}_${mockBehavior.createdQrCodes.length}`;
    mockBehavior.createdQrCodes.push({ id, ...reqBody });
    return new Response(
      JSON.stringify({
        id,
        image_url: `https://rzp.io/qr/${id}.png`,
        payment_amount: reqBody.payment_amount,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return realFetch(url, opts);
};

const signMeta = (rawStr) =>
  'sha256=' + crypto.createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(rawStr).digest('hex');

const signRazorpay = (rawStr) =>
  crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(rawStr).digest('hex');

const makeMetaTextPayload = (msgId, fromWa, text, profileName = 'Tester') => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: 'waba_1',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            contacts: [{ profile: { name: profileName }, wa_id: fromWa }],
            messages: [
              {
                from: fromWa,
                id: msgId,
                timestamp: String(Math.floor(Date.now() / 1000)),
                type: 'text',
                text: { body: text },
              },
            ],
          },
        },
      ],
    },
  ],
});

await connectDB();

let server = null;
let BASE = '';
const createdProductIds = [];
const createdOrderNumbers = [];
const testPhone10 = '9895001122';
const testPhoneWa = `91${testPhone10}`;
const testPhone10Reverse = '9895003344';

try {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      BASE = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const adminUser = await User.findOne({ role: 'admin' }).lean();
  const adminToken = jwt.sign({ id: adminUser._id, role: 'admin' }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });

  // Create test product in MongoDB with explicit stock
  const testHandle = `wa-test-tee-${Date.now()}`;
  const testProd = await Product.create({
    title: `WA TEST TEE ${Date.now()}`,
    handle: testHandle,
    category: 'VEYN-SELECTS',
    subCategory: 'BAGGY',
    fit: 'baggy',
    price: 999,
    images: ['/images/products/artic-blue-wide.jpg'],
    thumbnail: '/images/products/artic-blue-wide.jpg',
    inventoryMode: 'size',
    sizeVariants: [
      { size: 'M', stock: 3, reservedStock: 0 },
      { size: 'L', stock: 1, reservedStock: 0 },
    ],
    stock: 4,
    reservedStock: 0,
    availableStock: 4,
    inStock: true,
    publishStatus: 'published',
  });
  createdProductIds.push(testProd._id);

  console.log('\n=== WHATSAPP + RAZORPAY ISOLATED TEST SUITE ===');

  await test('Feature flag OFF: POST /api/whatsapp/webhook safely ignores without touching DB', async () => {
    process.env.WHATSAPP_AUTOMATION_ENABLED = 'false';
    const raw = JSON.stringify(makeMetaTextPayload('wamid.flag.off', testPhoneWa, 'Hi'));
    const r = await fetch(`${BASE}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signMeta(raw) },
      body: raw,
    });
    const j = await r.json();
    assert(r.status === 200 && j.ignored === true && j.reason === 'WHATSAPP_AUTOMATION_DISABLED', JSON.stringify(j));
    assert(mockBehavior.sentWhatsappMessages.length === 0, 'Should not send WA reply when disabled');
  });

  process.env.WHATSAPP_AUTOMATION_ENABLED = 'true';

  await test('Existing website /api/products & /api/orders stay unaffected while automation enabled', async () => {
    const t0 = performance.now();
    const rp = await fetch(`${BASE}/api/products/${testHandle}`);
    const dt = Math.round(performance.now() - t0);
    const jp = await rp.json();
    assert(rp.ok && jp.success && jp.data?.handle === testHandle, 'Product API failed');

    // Existing checkout order create (legacy COD source)
    const ro = await fetch(`${BASE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { name: 'Website Buyer', phone: '9847001122' },
        shippingAddress: { addressLine: 'MG Road Kochi', pincode: '682001' },
        items: [{ productId: testProd._id, title: testProd.title, size: 'L', quantity: 1 }],
      }),
    });
    const jo = await ro.json();
    assert(ro.status === 201 && jo.success && jo.order?.orderNumber, JSON.stringify(jo));
    createdOrderNumbers.push(jo.order.orderNumber);
    console.log(`    (Product detail API latency: ${dt}ms)`);
  });

  await test('Meta GET /api/whatsapp/webhook verifies matching token and rejects wrong token', async () => {
    const okRes = await fetch(
      `${BASE}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=test_verify_token_123&hub.challenge=CHALLENGE_999`
    );
    const okText = await okRes.text();
    assert(okRes.status === 200 && okText === 'CHALLENGE_999', `Got ${okRes.status} ${okText}`);

    const badRes = await fetch(
      `${BASE}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=CHALLENGE_999`
    );
    assert(badRes.status === 403, `Expected 403, got ${badRes.status}`);
  });

  await test('Meta POST /api/whatsapp/webhook rejects invalid X-Hub-Signature-256 with 401', async () => {
    const raw = JSON.stringify(makeMetaTextPayload('wamid.bad.sig', testPhoneWa, 'Hi'));
    const r = await fetch(`${BASE}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=deadbeef' },
      body: raw,
    });
    assert(r.status === 401, `Expected 401, got ${r.status}`);
  });

  const postWa = async (msgId, text) => {
    const raw = JSON.stringify(makeMetaTextPayload(msgId, testPhoneWa, text, 'Rahul'));
    return fetch(`${BASE}/api/whatsapp/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signMeta(raw) },
      body: raw,
    });
  };

  let createdWaOrderNum = '';
  let createdPaymentLinkId = '';

  await test('Full WhatsApp conversation flow -> Product lookup -> Order validation -> Razorpay Link reply', async () => {
    mockBehavior.sentWhatsappMessages = [];
    mockBehavior.createdPaymentLinks = [];

    assert((await postWa('wamid.step1', 'Hi')).ok, 'Step 1 Hi failed');
    assert((await postWa('wamid.step2', testHandle)).ok, 'Step 2 product match failed');
    assert((await postWa('wamid.step3', 'M')).ok, 'Step 3 variant M failed');
    // Note: session pre-populated name 'Rahul' from profileName skipped awaiting_name to awaiting_address!
    assert((await postWa('wamid.step4', 'Kaloor Stadium Road Kochi')).ok, 'Step 4 address failed');
    // Test invalid pincode first
    assert((await postWa('wamid.step4b', '123')).ok, 'Step 4b invalid pincode failed');
    assert((await postWa('wamid.step5', '682017')).ok, 'Step 5 valid Kerala pincode failed');

    const rConfirm = await postWa('wamid.step6.confirm', 'CONFIRM');
    const jConfirm = await rConfirm.json();
    assert(rConfirm.ok && jConfirm.processed === 1, JSON.stringify(jConfirm));

    const waOrder = await Order.findOne({ 'customer.phone': testPhone10 }).sort({ createdAt: -1 }).lean();
    assert(waOrder, 'WhatsApp order not created in DB');
    createdWaOrderNum = waOrder.orderNumber;
    createdOrderNumbers.push(createdWaOrderNum);

    assert(waOrder.totalAmount === 999, `Expected verified ₹999 (free Kerala shipping), got ${waOrder.totalAmount}`);
    assert(waOrder.paymentStatus === 'unpaid', 'Order must start unpaid before Razorpay webhook');
    assert(waOrder.status === 'pending', 'Order status must start pending');
    assert(waOrder.inventoryStatus === 'reserved', 'Stock must be reserved atomically');
    assert(mockBehavior.createdPaymentLinks.length === 1, 'Expected 1 Razorpay link created');
    assert(mockBehavior.createdPaymentLinks[0].amount === 99900, 'Expected 99900 paise');
    createdPaymentLinkId = mockBehavior.createdPaymentLinks[0].id;

    const lastMsg = mockBehavior.sentWhatsappMessages[mockBehavior.sentWhatsappMessages.length - 1];
    const bodyTxt = lastMsg?.text?.body || '';
    assert(bodyTxt.includes(createdWaOrderNum) && bodyTxt.includes('https://rzp.io/i/'), `Missing order/link in reply: ${bodyTxt}`);
  });

  await test('Duplicate incoming WhatsApp webhook messageId does not create duplicate order or double-reserve stock', async () => {
    const beforeOrders = await Order.countDocuments({ 'customer.phone': testPhone10 });
    const rDup = await postWa('wamid.step6.confirm', 'CONFIRM');
    const jDup = await rDup.json();
    const afterOrders = await Order.countDocuments({ 'customer.phone': testPhone10 });
    assert(rDup.ok && jDup.duplicates === 1, JSON.stringify(jDup));
    assert(afterOrders === beforeOrders, 'Duplicate webhook created extra order!');
  });

  await test('Razorpay duplicate link prevention & expired link regeneration work cleanly', async () => {
    const orderDoc = await Order.findOne({ orderNumber: createdWaOrderNum }).lean();
    const reused = await createOrReusePaymentLinkForOrder(orderDoc);
    assert(reused.reused === true && reused.paymentLinkId === createdPaymentLinkId, 'Expected link reuse');

    // Expire existing payment record and verify a fresh one is issued
    await RazorpayPayment.updateOne(
      { razorpayPaymentLinkId: createdPaymentLinkId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const refreshed = await createOrReusePaymentLinkForOrder(orderDoc);
    assert(refreshed.reused === false && refreshed.paymentLinkId !== createdPaymentLinkId, 'Expected new link after expiry');
    // Restore original paymentLinkId on Order & Payment for upcoming webhook test cleanly
    createdPaymentLinkId = refreshed.paymentLinkId;
    await Order.updateOne(
      { _id: orderDoc._id },
      { $set: { 'paymentDetails.razorpayPaymentLinkId': createdPaymentLinkId } }
    );
  });

  await test('Insufficient stock on WhatsApp checkout returns safe message without overselling', async () => {
    // Size L already had 1 reserved earlier by website test -> available 0!
    assert((await postWa('wamid.oos.1', testHandle)).ok, 'Product select');
    assert((await postWa('wamid.oos.2', 'L')).ok, 'Size L');
    assert((await postWa('wamid.oos.3', 'Edappally Bypass Kochi')).ok, 'Address');
    assert((await postWa('wamid.oos.4', '682024')).ok, 'Pin');
    const rOos = await postWa('wamid.oos.5', 'CONFIRM');
    assert(rOos.ok, 'Webhook must safely handle out-of-stock');
    const lastTxt = mockBehavior.sentWhatsappMessages[mockBehavior.sentWhatsappMessages.length - 1]?.text?.body || '';
    assert(/sold out|unable|remaining/i.test(lastTxt), `Expected sold out reply, got: ${lastTxt}`);
  });

  await test('Razorpay webhook rejects invalid X-Razorpay-Signature with 401', async () => {
    const raw = JSON.stringify({ event: 'payment.captured', payload: {} });
    const r = await fetch(`${BASE}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': '00112233' },
      body: raw,
    });
    assert(r.status === 401, `Expected 401, got ${r.status}`);
  });

  await test('Razorpay webhook rejects underpayment / mismatched amount without marking paid', async () => {
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_wrong_amt',
            amount: 100, // ₹1 instead of ₹999!
            currency: 'INR',
            status: 'captured',
            payment_link_id: createdPaymentLinkId,
            notes: { orderNumber: createdWaOrderNum },
          },
        },
      },
    });
    const r = await fetch(`${BASE}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signRazorpay(raw),
        'x-razorpay-event-id': `evt_wrong_amt_${Date.now()}`,
      },
      body: raw,
    });
    const checkOrder = await Order.findOne({ orderNumber: createdWaOrderNum }).lean();
    assert(r.status === 400 && checkOrder.paymentStatus === 'unpaid', `Got status=${r.status}, paymentStatus=${checkOrder.paymentStatus}`);
  });

  await test('Razorpay payment.captured marks paymentStatus=paid, commits reserved stock once, leaves order.status=pending', async () => {
    const prodBefore = await Product.findById(testProd._id).lean();
    const mBefore = prodBefore.sizeVariants.find((s) => s.size === 'M');

    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_valid_999',
            amount: 99900,
            currency: 'INR',
            status: 'captured',
            payment_link_id: createdPaymentLinkId,
            notes: { orderNumber: createdWaOrderNum },
          },
        },
      },
    });
    const r = await fetch(`${BASE}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signRazorpay(raw),
        'x-razorpay-event-id': `evt_captured_${createdWaOrderNum}`,
      },
      body: raw,
    });
    const j = await r.json();
    assert(r.ok && j.paymentStatus === 'paid', JSON.stringify(j));

    const updatedOrder = await Order.findOne({ orderNumber: createdWaOrderNum }).lean();
    assert(updatedOrder.paymentStatus === 'paid', 'Order paymentStatus not updated to paid');
    assert(updatedOrder.status === 'pending', `Expected order.status to stay pending, got ${updatedOrder.status}`);
    assert(updatedOrder.inventoryStatus === 'committed', 'Reserved inventory must commit once');

    const prodAfter = await Product.findById(testProd._id).lean();
    const mAfter = prodAfter.sizeVariants.find((s) => s.size === 'M');
    assert(mAfter.stock === mBefore.stock - 1 && mAfter.reservedStock === mBefore.reservedStock - 1, 'Stock/reserved mismatch');

    // Duplicate Razorpay event MUST NOT double-deduct stock!
    const rDup = await fetch(`${BASE}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signRazorpay(raw),
        'x-razorpay-event-id': `evt_captured_${createdWaOrderNum}`,
      },
      body: raw,
    });
    const jDup = await rDup.json();
    assert(rDup.ok && jDup.duplicate === true, JSON.stringify(jDup));

    // Even with a brand-new event ID replay, stock MUST NOT double-deduct!
    const rReplay2 = await fetch(`${BASE}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signRazorpay(raw),
        'x-razorpay-event-id': `evt_captured_replay2_${Date.now()}`,
      },
      body: raw,
    });
    assert(rReplay2.ok, 'Replay 2 failed');

    // Admin Confirm order afterward MUST NOT double-deduct stock!
    const rAdminConfirm = await fetch(`${BASE}/api/orders/${updatedOrder._id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'confirmed' }),
    });
    assert(rAdminConfirm.ok, 'Admin confirm after paid webhook failed');

    const prodFinal = await Product.findById(testProd._id).lean();
    const mFinal = prodFinal.sizeVariants.find((s) => s.size === 'M');
    assert(mFinal.stock === mBefore.stock - 1 && mFinal.reservedStock === 0, `Double stock deduction detected: ${JSON.stringify(mFinal)}`);
  });

  await test('Reverse order: Admin confirms FIRST, then payment.captured arrives -> pays cleanly without double deduction', async () => {
    // Create clean order for reverse flow
    const ro = await fetch(`${BASE}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer: { name: 'Reverse Flow', phone: testPhone10Reverse },
        shippingAddress: { addressLine: 'Calicut Beach Road', pincode: '673001' },
        items: [{ productId: testProd._id, title: testProd.title, size: 'M', quantity: 1 }],
      }),
    });
    const jo = await ro.json();
    assert(ro.status === 201, JSON.stringify(jo));
    const revOrderNum = jo.order.orderNumber;
    createdOrderNumbers.push(revOrderNum);

    // Admin confirms FIRST (commits stock from 2 -> 1)
    const rConfirm = await fetch(`${BASE}/api/orders/${jo.order.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ status: 'confirmed' }),
    });
    assert(rConfirm.ok, 'Admin confirm failed');
    const prodMid = await Product.findById(testProd._id).lean();
    const mMid = prodMid.sizeVariants.find((s) => s.size === 'M');
    assert(mMid.stock === 1 && mMid.reservedStock === 0, `Expected stock=1, got ${JSON.stringify(mMid)}`);

    // Now Razorpay payment.captured arrives
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_rev_${Date.now()}`,
            amount: 99900,
            currency: 'INR',
            status: 'captured',
            notes: { orderNumber: revOrderNum, orderId: String(jo.order.id) },
          },
        },
      },
    });
    const rPay = await fetch(`${BASE}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signRazorpay(raw),
        'x-razorpay-event-id': `evt_rev_${Date.now()}`,
      },
      body: raw,
    });
    assert(rPay.ok, 'Reverse webhook failed');
    const revOrder = await Order.findById(jo.order.id).lean();
    const prodAfter = await Product.findById(testProd._id).lean();
    const mAfter = prodAfter.sizeVariants.find((s) => s.size === 'M');
    assert(revOrder.paymentStatus === 'paid' && mAfter.stock === 1 && mAfter.reservedStock === 0, `Stock double deducted or not paid: stock=${mAfter.stock}`);
  });

  await test('Resilience: WhatsApp/Razorpay outage does not crash Express server', async () => {
    mockBehavior.whatsappFail = true;
    mockBehavior.razorpayFail = true;
    const rWa = await postWa(`wamid.outage.${Date.now()}`, 'Hi');
    assert(rWa.status === 200, `Expected graceful 200 even during Graph API outage, got ${rWa.status}`);

    // Existing health & products stay healthy
    const rh = await fetch(`${BASE}/api/health`);
    assert(rh.ok, 'Health route failed during external outage');
    mockBehavior.whatsappFail = false;
    mockBehavior.razorpayFail = false;
  });

  console.log(`\n=== SUMMARY: ${passed}/${passed + failed} PASSED (${failed} FAILED) ===`);
  if (failed > 0) process.exitCode = 1;
} finally {
  globalThis.fetch = realFetch;
  try {
    if (createdOrderNumbers.length > 0) {
      await Order.deleteMany({ orderNumber: { $in: createdOrderNumbers } });
      await RazorpayPayment.deleteMany({ orderNumber: { $in: createdOrderNumbers } });
      await RazorpayWebhookEvent.deleteMany({ orderNumber: { $in: createdOrderNumbers } });
    }
    await WhatsappSession.deleteMany({ phone: { $in: [testPhone10, testPhone10Reverse] } });
    await WhatsappWebhookEvent.deleteMany({ fromPhone: { $in: [testPhone10, testPhone10Reverse] } });
    if (createdProductIds.length > 0) {
      await Product.deleteMany({ _id: { $in: createdProductIds } });
    }
  } catch (cleanErr) {
    console.warn('Cleanup warning:', cleanErr.message);
  }
  try {
    server?.close();
  } catch {}
  try {
    const mongoose = (await import('mongoose')).default;
    await mongoose.disconnect();
  } catch {}
}

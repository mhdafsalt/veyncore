import crypto from 'node:crypto';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '.env') });

process.env.WHATSAPP_VERIFY_TOKEN = 'test_webhook_verify_tok_987';
process.env.WHATSAPP_APP_SECRET = 'test_webhook_app_secret_654';
process.env.WHATSAPP_ACCESS_TOKEN = 'secret_wa_access_tok_never_log';

const { default: app } = await import('./app.js');
const { default: connectDB } = await import('./config/db.js');
const { WhatsappWebhookEvent } = await import(
  './modules/whatsapp/models/whatsappSession.model.js'
);

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const signRaw = (rawStr) =>
  'sha256=' +
  crypto.createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(rawStr).digest('hex');

const capturedLogs = [];
const origLog = console.log;
const origWarn = console.warn;
const origErr = console.error;
console.log = (...args) => {
  capturedLogs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  origLog(...args);
};
console.warn = (...args) => {
  capturedLogs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  origWarn(...args);
};
console.error = (...args) => {
  capturedLogs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
  origErr(...args);
};

// Spy outbound fetch to assert ZERO automatic replies or payment calls happen
const realFetch = globalThis.fetch;
const unexpectedOutboundCalls = [];
globalThis.fetch = async (url, opts) => {
  const sUrl = String(url || '');
  if (sUrl.startsWith('https://graph.facebook.com/') || sUrl.startsWith('https://api.razorpay.com/')) {
    unexpectedOutboundCalls.push(sUrl);
    return new Response('{}', { status: 200 });
  }
  return realFetch(url, opts);
};

let passed = 0;
let failed = 0;
const test = async (name, fn) => {
  try {
    await fn();
    passed += 1;
    origLog(`  PASS | ${name}`);
  } catch (err) {
    failed += 1;
    origErr(`  FAIL | ${name} -> ${err.message}`);
  }
};

await connectDB();

let server = null;
let BASE = '';
const testMsgId = `wamid.webhook.only.${Date.now()}`;
const testStatusMsgId = `wamid.status.only.${Date.now()}`;
const testSecretBodyText = 'PRIVATE_SECRET_CUSTOMER_PAYLOAD_TEXT_DO_NOT_LOG';

try {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      BASE = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });

  origLog('\n=== WHATSAPP CLOUD API WEBHOOK TEST SUITE ===');

  await test('GET /api/webhooks/whatsapp returns challenge (200) for valid verify token', async () => {
    const r = await fetch(
      `${BASE}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${process.env.WHATSAPP_VERIFY_TOKEN}&hub.challenge=challenge_meta_12345`
    );
    const body = await r.text();
    assert(r.status === 200 && body === 'challenge_meta_12345', `Expected 200+challenge, got ${r.status} ${body}`);
  });

  await test('GET /api/webhooks/whatsapp returns 403 for invalid verify token or invalid mode', async () => {
    const rBadTok = await fetch(
      `${BASE}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong_token&hub.challenge=abc`
    );
    assert(rBadTok.status === 403, `Expected 403 for bad token, got ${rBadTok.status}`);

    const rBadMode = await fetch(
      `${BASE}/api/webhooks/whatsapp?hub.mode=unsubscribe&hub.verify_token=${process.env.WHATSAPP_VERIFY_TOKEN}&hub.challenge=abc`
    );
    assert(rBadMode.status === 403, `Expected 403 for bad mode, got ${rBadMode.status}`);
  });

  await test('POST /api/webhooks/whatsapp rejects missing or invalid X-Hub-Signature-256 with 401', async () => {
    const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
    const rMissing = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: raw,
    });
    assert(rMissing.status === 401, `Expected 401 missing sig, got ${rMissing.status}`);

    const rBad = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=deadbeef' },
      body: raw,
    });
    assert(rBad.status === 401, `Expected 401 bad sig, got ${rBad.status}`);
  });

  await test('POST /api/webhooks/whatsapp handles valid incoming message promptly (200) without auto-reply/QR', async () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'waba_test',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                messages: [
                  {
                    from: '919895004321',
                    id: testMsgId,
                    timestamp: '1765300000',
                    type: 'text',
                    text: { body: testSecretBodyText },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const raw = JSON.stringify(payload);
    const r = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signRaw(raw) },
      body: raw,
    });
    const j = await r.json();
    assert(r.status === 200 && j.messagesReceived === 1 && j.statusesReceived === 0, JSON.stringify(j));
    assert(unexpectedOutboundCalls.length === 0, `Unexpected outbound API call: ${unexpectedOutboundCalls.join(',')}`);

    const saved = await WhatsappWebhookEvent.findOne({ messageId: testMsgId }).lean();
    assert(saved && saved.fromPhone === '****4321', `Expected masked phone in event record, got ${JSON.stringify(saved)}`);

    // Duplicate replay protection
    const rDup = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signRaw(raw) },
      body: raw,
    });
    const jDup = await rDup.json();
    assert(rDup.status === 200 && jDup.duplicates === 1, JSON.stringify(jDup));
  });

  await test('POST /api/webhooks/whatsapp handles delivery/read/failed status events separately (200)', async () => {
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'waba_test',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                statuses: [
                  { id: testStatusMsgId, status: 'delivered', timestamp: '1765300001', recipient_id: '919895004321' },
                  { id: testStatusMsgId, status: 'read', timestamp: '1765300002', recipient_id: '919895004321' },
                  {
                    id: testStatusMsgId,
                    status: 'failed',
                    timestamp: '1765300003',
                    recipient_id: '919895004321',
                    errors: [{ code: 131026, title: 'Message undeliverable' }],
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const raw = JSON.stringify(payload);
    const r = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signRaw(raw) },
      body: raw,
    });
    const j = await r.json();
    assert(r.status === 200 && j.statusesReceived === 3 && j.messagesReceived === 0, JSON.stringify(j));
  });

  await test('POST /api/webhooks/whatsapp rejects malformed JSON and malformed object structures (400)', async () => {
    const badJson = '{"object":"whatsapp_business_account",';
    const rSyntax = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signRaw(badJson) },
      body: badJson,
    });
    assert(rSyntax.status === 400, `Expected 400 on invalid JSON, got ${rSyntax.status}`);

    const wrongObj = JSON.stringify({ object: 'other_object', entry: [] });
    const rObj = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signRaw(wrongObj) },
      body: wrongObj,
    });
    assert(rObj.status === 400, `Expected 400 on wrong object, got ${rObj.status}`);

    const missingEntry = JSON.stringify({ object: 'whatsapp_business_account', entry: 'not-an-array' });
    const rEntry = await fetch(`${BASE}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signRaw(missingEntry) },
      body: missingEntry,
    });
    assert(rEntry.status === 400, `Expected 400 on non-array entry, got ${rEntry.status}`);
  });

  await test('Privacy check: never logs secrets, tokens, or customer message text', async () => {
    const combinedLogs = capturedLogs.join('\n');
    assert(!combinedLogs.includes(process.env.WHATSAPP_VERIFY_TOKEN), 'Verify token leaked in logs!');
    assert(!combinedLogs.includes(process.env.WHATSAPP_APP_SECRET), 'App secret leaked in logs!');
    assert(!combinedLogs.includes(process.env.WHATSAPP_ACCESS_TOKEN), 'Access token leaked in logs!');
    assert(!combinedLogs.includes(testSecretBodyText), 'Customer message payload leaked in logs!');
  });

  await test('Existing backend routes (/api/health, /api/products) continue working cleanly', async () => {
    const rh = await fetch(`${BASE}/api/health`);
    const rp = await fetch(`${BASE}/api/products?limit=2`);
    assert(rh.ok && rp.ok, `Existing APIs failed: health=${rh.status}, products=${rp.status}`);
  });

  origLog(`\n=== SUMMARY: ${passed}/${passed + failed} PASSED (${failed} FAILED) ===`);
  if (failed > 0) process.exitCode = 1;
} finally {
  console.log = origLog;
  console.warn = origWarn;
  console.error = origErr;
  globalThis.fetch = realFetch;
  try {
    await WhatsappWebhookEvent.deleteMany({
      messageId: {
        $in: [
          testMsgId,
          `status:${testStatusMsgId}:delivered:1765300001`,
          `status:${testStatusMsgId}:read:1765300002`,
          `status:${testStatusMsgId}:failed:1765300003`,
        ],
      },
    });
  } catch {}
  try { server?.close(); } catch {}
  try {
    const mongoose = (await import('mongoose')).default;
    await mongoose.disconnect();
  } catch {}
}

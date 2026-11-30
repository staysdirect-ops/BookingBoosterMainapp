// When Stripe refuses to start Connect onboarding, the host is sent back to the console with a reason, not an error page.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const SECRET = 'whsec_test_123';
const start = require('./harness');

let mock, t;
test.before(async () => {
  let raw = '';
  mock = http.createServer((q, s) => { q.on('data', c => raw += c); q.on('end', () => {
    if (q.url === '/v1/accounts') { s.writeHead(400, { 'content-type': 'application/json' }); return s.end(JSON.stringify({ error: { message: "You can only create new accounts if you've signed up for Connect, which you can do at https://dashboard.stripe.com/connect." } })); }
    s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ id: 'cs_plan', url: 'https://checkout.stripe.test/cs' }));
  }); }).listen(0);
  t = await start({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_PRICE_GROWTH: 'price_g', STRIPE_API_BASE: 'http://localhost:' + mock.address().port });
  await t.signup();
  raw = ''; await t.call('/app/billing/start', { body: '', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const workspace = new URLSearchParams(raw).get('metadata[workspace]');
  const ev = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_plan', customer: 'cus_host', metadata: { workspace, kind: 'plan', plan: 'Growth' } } } }), ts = Math.floor(Date.now() / 1000);
  await t.call('/webhooks/stripe', { body: ev, headers: { 'stripe-signature': 't=' + ts + ',v1=' + crypto.createHmac('sha256', SECRET).update(ts + '.' + ev).digest('hex') } });
});
test.after(() => { t.stop(); mock.close(); });

test('Connect not enabled on the platform: back to connections with a clear reason', async () => {
  const go = await t.call('/app/stripe/connect');
  assert.equal(go.status, 302);
  assert.equal(go.headers.get('location'), '/app?stripe=platform#connections');
});

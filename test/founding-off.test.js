// The £1 founding-host offer is withdrawn (it runs at a loss), so by default nothing offers it: /founding lands on the
// normal sign-up, a founding sign-up or cookie gets no coupon and pays the normal price, and the dialler script leaves it out.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

let mock, t; const bodies = [];
test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', d => raw += d); q.on('end', () => {
    s.setHeader('content-type', 'application/json');
    if (q.url.startsWith('/v1/coupons')) return s.end('{"id":"should_not_be_used","valid":true}');
    if (q.url.startsWith('/v1/checkout/sessions/')) return s.end(JSON.stringify({ status: 'open', metadata: {} }));
    if (q.url === '/v1/checkout/sessions') bodies.push(new URLSearchParams(raw));
    s.end('{"id":"cs_' + bodies.length + '","url":"https://checkout.stripe.test/cs_' + bodies.length + '"}'); }); }).listen(0);
  t = await start({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_API_BASE: 'http://localhost:' + mock.address().port, FOUNDING_UNTIL: '2099-12-31',
    STRIPE_PRICE_GROWTH: 'price_g_m', STRIPE_PRICE_GROWTH_ANNUAL: 'price_g_y', STRIPE_WEBHOOK_SECRET: 'whsec_p' });
});
test.after(() => { t.stop(); mock.close(); });

test('/founding goes to the normal sign-up, with no offer and no offer cookie', async () => {
  const r = await t.call('/founding?utm_source=call'); assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/start?utm_source=call');
  assert.equal((await t.call('/founding')).headers.get('location'), '/start');
  const page = await t.call('/start?offer=founding');
  assert.doesNotMatch(page.body, /"offer":"founding"/); assert.doesNotMatch(page.headers.get('set-cookie') || '', /bb_offer=founding/);
});

test('a founding sign-up (body or old cookie) pays the normal price, with no coupon', async () => {
  await t.call('/api/signup', { body: { plan: 'Growth', account: { name: 'Old Link', business: 'Stays X', email: 'oldlink@example.co.uk', password: 'correcthorse1' }, offer: 'founding' }, headers: { cookie: 'bb_offer=founding' } });
  const b = bodies[bodies.length - 1]; assert.ok(b, 'Checkout opened');
  assert.equal(b.get('discounts[0][coupon]'), null); assert.equal(b.get('line_items[0][price]'), 'price_g_m');
  const pay = (await t.call('/app/pay')).body;
  assert.doesNotMatch(pay, /founding host offer/i); assert.doesNotMatch(pay, /£1 for your first month/);
});

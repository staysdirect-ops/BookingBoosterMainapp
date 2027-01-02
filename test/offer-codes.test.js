// Personal discount codes: /start?code=… shows the code's price on the sign-up, Checkout gets the code's Stripe promotion
// code (made once, with its limits), the pay page shows the discounted price then the full price, and a used or expired
// code never lets a host reach Stripe expecting the discount. Runs against a stand-in for Stripe.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');
const offerCodes = require('../server/offer-codes');

let mock, t; const bodies = []; const coupons = {}; const promos = []; const versions = [];
test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => {
    s.setHeader('content-type', 'application/json');
    if (/coupons|promotion_codes/.test(q.url)) versions.push(q.headers['stripe-version']);
    if (q.url.startsWith('/v1/coupons/') && q.method === 'GET') { const c = coupons[q.url.split('/').pop()]; if (!c) { s.writeHead(404); return s.end(JSON.stringify({ error: { code: 'resource_missing', message: 'No such coupon' } })); } return s.end(JSON.stringify(c)); }
    if (q.url === '/v1/coupons') { const f = new URLSearchParams(raw); const c = Object.fromEntries(f); c.valid = true; coupons[c.id] = c; return s.end(JSON.stringify(c)); }
    if (q.url.startsWith('/v1/promotion_codes?')) { const code = new URL(q.url, 'http://x').searchParams.get('code'); return s.end(JSON.stringify({ data: promos.filter(p => p.code === code) })); }
    if (q.url === '/v1/promotion_codes') { const f = Object.fromEntries(new URLSearchParams(raw)); const p = Object.assign(f, { id: 'promo_' + (promos.length + 1), coupon: { id: f.coupon }, active: true, times_redeemed: 0, max_redemptions: +f.max_redemptions, expires_at: +f.expires_at }); promos.push(p); return s.end(JSON.stringify(p)); }
    if (q.url.startsWith('/v1/checkout/sessions/')) return s.end(JSON.stringify({ status: 'open', metadata: {} }));
    if (q.url === '/v1/checkout/sessions') bodies.push(new URLSearchParams(raw));
    s.end('{"id":"cs_' + bodies.length + '","url":"https://checkout.stripe.test/cs_' + bodies.length + '"}'); }); }).listen(0);
  t = await start({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_API_BASE: 'http://localhost:' + mock.address().port,
    OFFER_CODES: JSON.stringify({ TEST25: { percent: 25, months: 12, uses: 1, newOnly: true, until: '2099-12-31', plan: 'Growth' }, OLD25: { percent: 25, months: 12, uses: 1, until: '2020-01-01' } }),
    STRIPE_PRICE_GROWTH: 'price_g_m', STRIPE_PRICE_GROWTH_ANNUAL: 'price_g_y', STRIPE_PRICE_CALENDAR_SYNC: 'price_a_m', STRIPE_PRICE_CALENDAR_SYNC_ANNUAL: 'price_a_y', STRIPE_WEBHOOK_SECRET: 'whsec_p' });
});
test.after(() => { t.stop(); mock.close(); });
const acct = n => ({ account: { name: 'Code Host', business: 'Stays ' + n, email: 'code' + n + '@example.co.uk', password: 'correcthorse1' }, property: undefined });
const last = () => bodies[bodies.length - 1];

test('EMMA25: 25% off Growth for 12 months is £147.75 a month, one use, new customers, until the end of 15 January 2027 UK time', () => {
  const d = offerCodes.find('emma25', Date.parse('2027-01-02T10:00:00Z'));
  assert.ok(d); assert.equal(d.percent, 25); assert.equal(d.months, 12); assert.equal(d.uses, 1); assert.equal(d.newOnly, true);
  assert.equal(offerCodes.monthly(d), 147.75);
  assert.equal(new Date(d.expires).toISOString(), '2027-01-15T23:59:59.000Z', 'January is GMT');
  assert.ok(offerCodes.find('EMMA25', Date.parse('2027-01-15T23:59:00Z')));
  assert.equal(offerCodes.find('EMMA25', Date.parse('2027-01-16T00:00:01Z')), null, 'expired the next day');
  assert.equal(new Date(offerCodes.endOfUkDay('2027-07-15')).toISOString(), '2027-07-15T22:59:59.000Z', 'summer is BST');
});

test('/start?code= shows the code on the sign-up and remembers it; an expired code says so', async () => {
  const page = await t.call('/start?code=test25');
  assert.match(page.body, /"code":"TEST25"/); assert.match(page.body, /"codePrice":147.75/); assert.match(page.body, /"codeMonths":12/);
  assert.match(page.headers.get('set-cookie') || '', /bb_code=TEST25/);
  const old = await t.call('/start?code=OLD25'); assert.doesNotMatch(old.body, /"code":"OLD25"/); assert.match(old.body, /"codeEnded":true/);
  assert.doesNotMatch((await t.call("/start")).body, /"codePrice"/, 'the normal sign-up has no code');
});

test('a sign-up with the code goes to Checkout with its promotion code, made once with the limits, and the pay page shows £147.75 then £197', async () => {
  const r = await t.signup(Object.assign(acct(1), { code: 'TEST25' })); assert.equal(r.status, 200);
  assert.match(r.body.redirect, /^https:\/\/checkout\.stripe\.test\//);
  const b = last(); assert.equal(b.get('discounts[0][promotion_code]'), 'promo_1'); assert.equal(b.get('allow_promotion_codes'), null);
  assert.equal(b.get('line_items[0][price]'), 'price_g_m'); assert.equal(b.get('metadata[code]'), 'TEST25');
  const c = coupons.BB_OFFER_TEST25; assert.equal(c.percent_off, '25'); assert.equal(c.duration, 'repeating'); assert.equal(c.duration_in_months, '12'); assert.equal(c.max_redemptions, '1');
  const p = promos[0]; assert.equal(p.code, 'TEST25'); assert.equal(p.max_redemptions, 1); assert.equal(p['restrictions[first_time_transaction]'], 'true'); assert.ok(p.expires_at > Date.now() / 1000);
  assert.ok(versions.every(v => v === '2024-06-20'), 'pinned API version');
  const page = (await t.call('/app/pay')).body;
  assert.match(page, /£147\.75 for your first month \(code TEST25: 25% off for 12 months, then £197 a month\)/);
  assert.match(page, /£147\.75 a month for your first 12 months/);
  // A second Checkout for the same host reuses the same promotion code; no second one is made.
  await t.call('/app/billing/start', { method: 'POST', body: {} });
  assert.equal(promos.length, 1); assert.equal(last().get('discounts[0][promotion_code]'), 'promo_1');
});

test('the code cookie counts too; annual billing and a normal sign-up get no discount', async () => {
  await t.call('/api/signup', { body: Object.assign({ plan: 'Growth' }, acct(2)), headers: { cookie: 'bb_code=TEST25' } });
  assert.equal(last().get('discounts[0][promotion_code]'), 'promo_1');
  await t.signup(Object.assign(acct(3), { code: 'TEST25', annual: true }));
  assert.equal(last().get('discounts[0][promotion_code]'), null); assert.equal(last().get('line_items[0][price]'), 'price_g_y');
  await t.signup(acct(4));
  assert.equal(last().get('discounts[0][promotion_code]'), null); assert.equal(last().get('allow_promotion_codes'), 'true', 'the code box is still there');
});

test('once the code is used, the host goes to the full-price pay page, never to Stripe expecting the discount', async () => {
  promos[0].times_redeemed = 1; const n = bodies.length;
  const r = await t.signup(Object.assign(acct(5), { code: 'TEST25' }));
  assert.equal(r.body.redirect, '/app/pay?msg=code-ended'); assert.equal(bodies.length, n, 'no Checkout was opened'); assert.equal(promos.length, 1, 'no second code made');
  const page = (await t.call('/app/pay?msg=code-ended')).body;
  assert.match(page, /discount code has expired or been used/); assert.match(page, /£197 for your first month/);
});

test('JAMES25: 25% off Growth for 12 months is £147.75 a month, one use, new customers, until the end of 16 January 2027 UK time', () => {
  const d = offerCodes.find('james25', Date.parse('2027-01-02T12:00:00Z'));
  assert.ok(d);
  assert.equal(d.code, 'JAMES25');
  assert.equal(offerCodes.monthly(d), 147.75);
  assert.equal(d.uses, 1);
  assert.equal(d.newOnly, true);
  assert.ok(offerCodes.find('JAMES25', Date.parse('2027-01-16T23:59:00Z')));
  assert.equal(offerCodes.find('JAMES25', Date.parse('2027-01-17T00:00:01Z')), null, 'expired the next day');
});

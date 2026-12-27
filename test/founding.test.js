// Founding-host offer: /founding opens the sign-up at £1 for the first month (monthly only), Checkout gets the founding
// coupon instead of a promotion-code box, the £1 month carries a £5 AI allowance, and a full or closed offer never lets a
// host reach Stripe expecting £1. Runs against a stand-in for Stripe. The offer is withdrawn (off by default); these
// tests switch it on with FOUNDING_OFFER=on to keep the switch working. founding-off.test.js checks the default.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

let mock, t; const bodies = []; const sessions = {}; const coupons = {}; let couponValid = true;
test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => {
    s.setHeader('content-type', 'application/json');
    if (q.url.startsWith('/v1/coupons/') && q.method === 'GET') { const c = coupons[q.url.split('/').pop()]; if (!c) { s.writeHead(404); return s.end(JSON.stringify({ error: { code: 'resource_missing', message: 'No such coupon' } })); } return s.end(JSON.stringify(Object.assign({}, c, { valid: couponValid }))); }
    if (q.url === '/v1/coupons') { const f = new URLSearchParams(raw); const c = { id: f.get('id'), amount_off: +f.get('amount_off'), max_redemptions: +f.get('max_redemptions'), duration: f.get('duration'), valid: true }; coupons[c.id] = c; return s.end(JSON.stringify(c)); }
    if (q.url.startsWith('/v1/checkout/sessions/')) return s.end(JSON.stringify(sessions[q.url.split('/').pop()] || { status: 'open', metadata: {} }));
    if (q.url === '/v1/checkout/sessions') bodies.push(new URLSearchParams(raw));
    s.end('{"id":"cs_' + bodies.length + '","url":"https://checkout.stripe.test/cs_' + bodies.length + '"}'); }); }).listen(0);
  t = await start({ STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_API_BASE: 'http://localhost:' + mock.address().port, FOUNDING_OFFER: 'on', FOUNDING_UNTIL: '2099-12-31',
    STRIPE_PRICE_GROWTH: 'price_g_m', STRIPE_PRICE_GROWTH_ANNUAL: 'price_g_y', STRIPE_PRICE_CALENDAR_SYNC: 'price_a_m', STRIPE_PRICE_CALENDAR_SYNC_ANNUAL: 'price_a_y', STRIPE_WEBHOOK_SECRET: 'whsec_p' });
});
test.after(() => { t.stop(); mock.close(); });
const acct = n => ({ account: { name: 'Founding Host', business: 'Stays ' + n, email: 'founder' + n + '@example.co.uk', password: 'correcthorse1' }, property: undefined });
const last = () => bodies[bodies.length - 1];

test('/founding opens the sign-up with the £1 offer and remembers it', async () => {
  const r = await t.call('/founding?utm_source=call'); assert.equal(r.status, 302);
  assert.match(r.headers.get('location'), /^\/start\?utm_source=call&offer=founding$/);
  const page = await t.call('/start?offer=founding'); assert.match(page.body, /"offer":"founding"/); assert.match(page.body, /"offerPrice":1/);
  assert.match(page.headers.get('set-cookie') || '', /bb_offer=founding/);
  assert.doesNotMatch((await t.call('/start')).body, /"offer":"founding"/, 'the normal sign-up has no offer');
});

test('a founding sign-up goes to Checkout with the founding coupon, and the pay page says £1 then £197', async () => {
  const r = await t.signup(Object.assign(acct(1), { offer: 'founding' })); assert.equal(r.status, 200);
  const b = last(); assert.match(b.get('discounts[0][coupon]') || '', /^BB_FOUNDING_19600_100_/);
  assert.equal(b.get('allow_promotion_codes'), null, 'Stripe takes a coupon or a code box, not both');
  assert.equal(b.get('line_items[0][price]'), 'price_g_m'); assert.equal(b.get('metadata[offer]'), 'founding');
  const c = Object.values(coupons)[0]; assert.equal(c.amount_off, 19600); assert.equal(c.max_redemptions, 100); assert.equal(c.duration, 'once');
  assert.match((await t.call('/app/pay')).body, /£1 for your first month \(founding host offer\), then £197 a month/);
});

test('the offer cookie counts too, and annual billing or a normal sign-up gets no coupon', async () => {
  await t.call('/api/signup', { body: Object.assign({ plan: 'Growth' }, acct(2)), headers: { cookie: 'bb_offer=founding' } });
  assert.ok(last().get('discounts[0][coupon]'), 'from the cookie');
  await t.signup(Object.assign(acct(3), { offer: 'founding', annual: true }));
  assert.equal(last().get('discounts[0][coupon]'), null); assert.equal(last().get('line_items[0][price]'), 'price_g_y');
  await t.signup(acct(4));
  assert.equal(last().get('discounts[0][coupon]'), null); assert.equal(last().get('allow_promotion_codes'), 'true');
});

test('once the offer is full, the host is sent to the full-price pay page, never to Stripe expecting £1', async () => {
  couponValid = false; const n = bodies.length;
  const r = await t.signup(Object.assign(acct(5), { offer: 'founding' }));
  assert.equal(r.body.redirect, '/app/pay?msg=founding-full'); assert.equal(bodies.length, n, 'no Checkout was opened');
  const page = (await t.call('/app/pay?msg=founding-full')).body;
  assert.match(page, /founding host offer has now closed/); assert.match(page, /£197 for your first month/);
  couponValid = true;
});

test('the £1 month includes £5 of AI credit, not £50', async () => {
  const wid = (await t.sql("SELECT workspace_id AS w FROM users WHERE email = 'founder1@example.co.uk'"))[0].w;
  await t.sql("UPDATE workspaces SET billing_status = 'active', stripe_customer = 'cus_f' WHERE id = ?", wid);
  const r = (await t.sql('SELECT v FROM kv WHERE k = ?', 'founding:' + wid)); assert.equal(r.length, 1);
  const Credits = require('../server/credits');
  const kv = { ['founding:' + wid]: { v: '{}' } };
  const fake = { prepare: sql => ({ get: async k => /FROM kv/.test(sql) ? kv[k] : /FROM workspaces/.test(sql) ? { kind: 'live', billing_status: 'active' } : null }) };
  const c = Credits({ cfg: { credits: { enabled: true, monthly: 50, demo: 1, markup: 1, usdToGbp: 0.8, lowWarning: 5 }, stripe: { key: 'sk' }, founding: { ai: 5 } }, db: fake });
  assert.equal(await c.allowanceFor(wid, 0), 5, 'founding first month');
  assert.equal(await c.allowanceFor(wid, 1), 50, 'full allowance from month two');
  assert.equal(await c.allowanceFor('other', 0), 50, 'normal hosts are unchanged');
});

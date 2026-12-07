// Selling inside a DM: the ManyChat HELP flow links to /pay/dm, the person pays the Growth plan in Stripe Checkout before
// they have an account, the sale is logged and the team emailed, and the account they then create opens already paid.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const start = require('./harness');

const SECRET = 'whsec_dm';
const calls = [], sessions = {};
let mock, t, n = 0;
test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => {
    const body = new URLSearchParams(raw); calls.push({ method: q.method, path: q.url, body }); let out = { id: 'x' };
    if (q.url === '/v1/checkout/sessions') { const id = 'cs_dm_' + (++n); const md = {}; for (const [k, v] of body) { const m = /^metadata\[(\w+)\]$/.exec(k); if (m) md[m[1]] = v; }
      sessions[id] = { id, status: 'open', metadata: md, line: body.get('line_items[0][price]') }; out = { id, url: 'https://checkout.stripe.test/' + id }; }
    else if (q.url.startsWith('/v1/checkout/sessions/')) out = sessions[q.url.split('/').pop().split('?')[0]] || { status: 'open', metadata: {} };
    else if (q.url.startsWith('/v1/subscriptions')) out = { data: [] };
    s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(out));
  }); }).listen(0);
  t = await start({ STRIPE_SECRET_KEY: 'sk_test_dm', STRIPE_WEBHOOK_SECRET: SECRET, STRIPE_API_BASE: 'http://localhost:' + mock.address().port,
    STRIPE_PRICE_GROWTH: 'price_g_m', STRIPE_PRICE_GROWTH_ANNUAL: 'price_g_y', ADMIN_EMAILS: 'team@example.co.uk' });
});
test.after(() => { t.stop(); mock.close(); });

const hook = ev => { const raw = JSON.stringify(Object.assign({ id: 'evt_' + crypto.randomUUID() }, ev)), ts = Math.floor(Date.now() / 1000);
  return t.call('/webhooks/stripe', { body: raw, headers: { 'stripe-signature': 't=' + ts + ',v1=' + crypto.createHmac('sha256', SECRET).update(ts + '.' + raw).digest('hex') } }); };
const outbox = async like => (await t.sql('SELECT count(*)::int AS n FROM outbox WHERE subject LIKE ?', like))[0].n;

let sid;
test('the DM link opens a Growth plan checkout tagged with the chat it came from', async () => {
  const r = await fetch(t.base + '/pay/dm?c=instagram&s=987654&path=setup', { redirect: 'manual' });
  assert.equal(r.status, 302); assert.match(r.headers.get('location'), /^https:\/\/checkout\.stripe\.test\/cs_dm_/);
  sid = r.headers.get('location').split('/').pop();
  assert.deepEqual(sessions[sid].metadata, { kind: 'dm-sale', subscriber: '987654', channel: 'instagram', path: 'setup' });
  assert.equal(sessions[sid].line, 'price_g_m');
});

test('paying logs the sale once, emails the team, and the new account opens already paid', async () => {
  Object.assign(sessions[sid], { status: 'complete', customer: 'cus_dm', subscription: 'sub_dm', amount_total: 19700, customer_details: { email: 'buyer@example.co.uk' } });
  assert.equal((await hook({ type: 'checkout.session.completed', data: { object: sessions[sid] } })).status, 200);
  const back = await fetch(t.base + '/paid?session=' + sid, { redirect: 'manual' }); // the return page after the webhook: no second email
  assert.equal(back.status, 200); assert.match(back.headers.get('set-cookie'), /bb_paid=cs_dm_/); assert.match(await back.text(), /call you on the next working day/);
  assert.equal(await outbox('PAID in DM%'), 1);
  const r = await t.call('/api/signup', { body: { plan: 'Growth', account: { name: 'Pat Buyer', business: 'Pat Stays', email: 'buyer@example.co.uk', password: 'correcthorse1' } }, headers: { cookie: 'bb_paid=' + sid } });
  assert.equal(r.status, 200); assert.equal(r.body.redirect, '/app/setup?paid=1');
  const w = (await t.sql("SELECT billing_status, stripe_customer FROM workspaces WHERE kind = 'live'"))[0];
  assert.equal(w.billing_status, 'active'); assert.equal(w.stripe_customer, 'cus_dm');
  assert.ok(calls.some(c => c.path === '/v1/subscriptions/sub_dm' && c.body.get('metadata[kind]') === 'plan'));
  // the same browser cannot open a second account on the same payment
  const again = await t.call('/api/signup', { body: { plan: 'Growth', account: { name: 'Sam Other', business: 'Sam Stays', email: 'other@example.co.uk', password: 'correcthorse1' } }, headers: { cookie: 'bb_paid=' + sid } });
  assert.match(again.body.redirect, /checkout\.stripe\.test/);
});

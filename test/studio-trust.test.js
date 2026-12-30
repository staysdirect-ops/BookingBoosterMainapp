// What guests can trust on a Site builder site: the widget quotes the prices and minimum stays the booking server
// charges, the host's contact details, booking terms and privacy notice are on every page, and sign-up never fills in
// a made-up home.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const start = require('./harness');
const render = require('../server/studio/render');

// the widget's own price and minimum-stay functions, run as the guest's browser runs them
function widget(K) {
  const src = render.CLIENT.match(/function price\(x\)\{[\s\S]*?(?=\nfunction quote)/)[0].replace(/\\\\/g, '\\');
  const ctx = { K, P: s => { const p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); } };
  vm.runInNewContext(src + ';this.price=price;this.minOf=minOf', ctx); return ctx;
}

test('the widget quotes the host\'s prices and minimum stays for single dates, as the booking server charges', () => {
  const p = { nightly: 100, weekend: 20, minNights: 2, nights: { '2027-03-05': { price: 250 }, '2027-03-06': { min: 4 }, '2026-01-01': { price: 9 } } };
  const r = render.rates(p, '2027-01-01');
  assert.deepEqual(r, { '2027-03-05': [250, 0], '2027-03-06': [0, 4] }, 'past dates are left out');
  const w = widget({ nightly: 100, weekend: 20, minNights: 2, rates: r });
  assert.equal(w.price('2027-03-05'), 250, 'the host\'s own price for the date');
  assert.equal(w.price('2027-03-06'), 120, 'a Saturday with no price set: usual price plus the weekend extra');
  assert.equal(w.price('2027-03-08'), 100);
  assert.equal(w.minOf('2027-03-06'), 4); assert.equal(w.minOf('2027-03-08'), 2);
});

let t;
test.before(async () => { t = await start(); await t.signup(); await t.launch(); });
test.after(() => t.stop());

test('a published design shows who guests book with, how to reach them, the booking terms and the privacy notice', async () => {
  const { p, url } = await t.home();
  await t.act('setNights', p.id, '2027-02-10', '2027-02-12', { price: 333, min: 3 });
  await t.call('/api/studio/choose', { body: { propertyId: p.id, look: 0 } });
  await t.call('/api/studio/publish', { body: { propertyId: p.id } });
  // the host adds what guests see in their account
  const f = new URLSearchParams({ owner: 'Test Host', business: 'Test Stays', email: 'host@example.co.uk', phone: '', address: '4 Henrietta Street, Whitby YO22 4DW', contactEmail: 'stay@teststays.co.uk', contactPhone: '01947 600 000', slug: new URL(url).pathname.split('/')[2] });
  const sv = await t.call('/app/account/profile', { body: f.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(sv.status, 302, String(sv.body).slice(0, 300));
  const site = await t.call(new URL(url).pathname);
  assert.equal(site.status, 200);
  assert.match(site.body, /Test Stays<\/b>, run by Test Host\. 4 Henrietta Street, Whitby YO22 4DW/);
  assert.match(site.body, /mailto:stay@teststays\.co\.uk/); assert.match(site.body, /tel:01947600000/);
  assert.match(site.body, new RegExp('href="' + url.replace(/\/$/, '') + '/terms"')); assert.match(site.body, /\/privacy">Privacy notice/);
  assert.match(site.body, /"2027-02-10":\[333,3\]/, 'per-date prices reach the widget');
  assert.match(site.body, /"terms":"[^"]+\/terms"/, 'the terms are linked next to the pay button');
  const terms = await t.call(new URL(url).pathname + '/terms');
  assert.equal(terms.status, 200); assert.match(terms.body, /Booking terms/); assert.match(terms.body, /4 Henrietta Street/); assert.match(terms.body, /14-day cancellation right/);
  assert.match(terms.body, /cancel for a full refund up to 7 days before arrival/, 'the default cancellation policy is stated');
  await t.act('setCancelPolicy', 0, '');
  assert.match((await t.call(new URL(url).pathname + '/terms')).body, /Bookings are non-refundable/, 'and follows the host\'s choice');
  await t.act('setCancelPolicy', 7, '');
  const priv = await t.call(new URL(url).pathname + '/privacy');
  assert.equal(priv.status, 200); assert.match(priv.body, /controller/); assert.match(priv.body, /30 days after checkout/);
  // a bad guest email is refused
  f.set('contactEmail', 'not-an-email');
  const bad = await t.call('/app/account/profile', { body: f.toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(bad.status, 400); assert.match(bad.body, /valid email for guests/);
});

test('sign-up says plainly that a listing cannot be copied, and never fills in a made-up home', () => {
  const src = fs.readFileSync(require.resolve('../web/src/site.js'), 'utf8');
  assert.doesNotMatch(src, /Importing your listing|Copied 38 photos|212 reviews|startImport/);
  assert.match(src, /can’t copy your listing from Airbnb or Vrbo automatically/);
  assert.match(src, /reviews: 0, rating: 0/);
  assert.match(src, /\(REAL\(\) \? '' : '<button type="button" class="btn ghost" data-act="sample">/, 'the sample home is only in the demo');
});

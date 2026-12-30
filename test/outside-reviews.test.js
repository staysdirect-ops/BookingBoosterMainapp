// Reviews from other sites: the host pastes each one with its source, month and link and confirms it is genuine,
// complete and (for Airbnb, Vrbo, Booking.com and direct) shown with the reviewer's agreement. The site labels each one
// with where it came from, and none of them count towards the rating or the structured data.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');

let t, home;
test.before(async () => { t = await start(); await t.signup(); await t.launch(); home = await t.home(); });
test.after(() => t.stop());
const add = r => t.act('addOutsideReview', home.p.id, r).then(x => x.body.result);
const ok = { genuine: true, complete: true };
const state = async () => (await t.call('/api/state')).body.state;

test('a review needs its source, a real link, the month and the host’s confirmations', async () => {
  const g = { src: 'google', name: 'Sarah T.', date: '2026-03', stars: 5, url: 'https://maps.app.goo.gl/abc123', text: 'Lovely cottage, spotless and warm. We will be back.' };
  assert.match((await add(Object.assign({}, g, { src: 'tripadvisor' }, ok))).error, /Choose where/);
  assert.match((await add(Object.assign({}, g, ok, { url: '' }))).error, /link to the review on Google/);
  assert.match((await add(Object.assign({}, g, ok, { url: 'https://evil.example/x' }))).error, /https link to the review on Google/);
  assert.match((await add(Object.assign({}, g, ok, { date: '2099-01' }))).error, /month/);
  assert.match((await add(Object.assign({}, g, ok, { stars: 7 }))).error, /Stars must be 1 to 5/);
  assert.match((await add(Object.assign({}, g, { complete: true }))).error, /real and copied word for word/);
  assert.match((await add(Object.assign({}, g, { genuine: true }))).error, /not leaving out/);
  const a = { src: 'airbnb', name: 'Tom', date: '2026-05-14', url: 'https://www.airbnb.co.uk/rooms/123', text: 'Great base for the coast path and the pub is close by.' };
  assert.match((await add(Object.assign({}, a, ok))).error, /reviewer agreed/, 'Airbnb reviews need the reviewer’s agreement');
  assert.equal((await add(Object.assign({}, g, ok))).ok, true);
  assert.equal((await add(Object.assign({}, a, ok, { permission: true }))).ok, true);
  assert.equal((await add({ src: 'direct', name: 'Priya K.', date: '2026-08', text: 'Thank you for a perfect week, the kids loved the garden.', genuine: true, complete: true, permission: true })).ok, true, 'a direct one needs no link');
  const p = (await state()).properties.find(x => x.id === home.p.id);
  assert.equal(p.outside.length, 3);
  assert.equal(p.rating || 0, 0); assert.equal(p.reviews || 0, 0, 'pasted reviews never change the rating or count');
});

test('the booking site shows them labelled and linked, and keeps them out of the rating and structured data', async () => {
  const html = await (await fetch(home.url.replace(/^https?:\/\/[^/]+/, t.base))).text();
  assert.match(html, /"outside":\[/, 'the site gets them');
  assert.doesNotMatch(html, /"aggregateRating"/, 'no rating is made from them');
  const render = require('../server/studio/render');
  const s = (await state()), p = s.properties.find(x => x.id === home.p.id);
  const site = render.site(Object.assign({ website: { faqs: {} }, integrations: [], guests: [], bookings: [] }, { account: s.account, live: true }), p,
    { direction: 'linen', sections: [{ type: 'hero', variant: 'type' }, { type: 'book', variant: 'panel' }], copy: { headline: 'Hi' } }, { url: 'https://x.test/', bookUrl: '#', today: '2026-11-17' });
  assert.match(site, /Reviews from other sites/, 'a design made before there were reviews still shows them');
  assert.match(site, /href="https:\/\/maps\.app\.goo\.gl\/abc123"[^>]*>Google, March 2026</);
  assert.match(site, />Airbnb, May 2026</); assert.match(site, /Sent to the host, August 2026/);
  assert.match(site, /not counted in any rating/);
  assert.doesNotMatch(site, /AggregateRating/);
});

test('the host can remove one', async () => {
  const p = (await state()).properties.find(x => x.id === home.p.id);
  assert.equal((await t.act('removeOutsideReview', home.p.id, p.outside[0].id)).body.result.ok, true);
  assert.equal((await state()).properties.find(x => x.id === home.p.id).outside.length, 2);
});

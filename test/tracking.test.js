// Meta Pixel and Google Analytics: our IDs on our marketing pages (set in /admin/settings), each host's own IDs on
// their booking site and funnels (set in Search health), the cookie banner before anything loads, and conversions.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');
const tracking = require('../server/tracking');

let t;
test.before(async () => { t = await start({ META_PIXEL_ID: '1111111111111111' }); await t.signup(); await t.launch(); });
test.after(() => t.stop());
const UA = { 'user-agent': 'Mozilla/5.0' };

test('the tags wait for consent and map conversions to Meta and GA4', () => {
  assert.equal(tracking.tags({}), '', 'no IDs, no tags');
  const s = tracking.tags({ pixel: '123456789012345', ga: 'g-ab12cd34' }, [['Purchase', { value: 412.5, id: 'b1' }], ['Nope', {}]]);
  assert.match(s, /^<script data-bb-track>/); assert.match(s, /"p":"123456789012345"/); assert.match(s, /"g":"G-AB12CD34"/);
  assert.match(s, /\["Purchase",\{"value":412.5,"currency":"GBP","id":"b1"\}\]/); assert.doesNotMatch(s, /Nope/);
  assert.match(s, /bb_consent/); assert.match(s, /connect\.facebook\.net\/en_US\/fbevents\.js/); assert.match(s, /googletagmanager\.com\/gtag\/js/);
  assert.match(s, /generate_lead/); assert.match(s, /"Schedule":"book_call"/);
  assert.match(tracking.tags({ ga: 'G-AB12CD34' }, [['Schedule', {}]]), /\["Schedule",\{\}\]/, 'a booked call is a conversion');
  assert.equal(tracking.tags({ pixel: '<script>', ga: 'UA-1' }), '', 'bad IDs are dropped');
  assert.equal(tracking.inject('<html><head></head></html>', '<x>'), '<html><head><x></head></html>');
});

test('our pixel is on the marketing pages and the form script, from the server setting', async () => {
  const home = await fetch(t.base + '/', { headers: UA }).then(r => r.text());
  assert.match(home, /data-bb-track/); assert.match(home, /"p":"1111111111111111"/);
  const forms = await fetch(t.base + '/embed/forms.js').then(r => r.text());
  assert.match(forms, /bbTrack\('Lead'/); assert.match(forms, /bbTrack\('Schedule'/); assert.match(forms, /"p":"1111111111111111"/); assert.doesNotMatch(forms, /<script data-bb-track|<\/script>\s*;?\s*$/);
});

test('the team can set our IDs in admin settings, and bad IDs are refused', async () => {
  await t.sql("INSERT INTO kv (k, v) VALUES ('config:admins', 'host@example.co.uk') ON CONFLICT (k) DO UPDATE SET v = excluded.v");
  assert.match((await t.call('/admin/settings')).body, /Ad and visitor tracking/);
  const form = b => t.call('/admin/tracking', { body: new URLSearchParams(b).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const bad = await form({ pixel: 'abc', ga: '' }); assert.match(bad.body, /Meta Pixel ID is the long number/);
  const ok = await form({ pixel: '2222222222222222', ga: 'G-TEST1234' }); assert.match(ok.body, /Tracking saved/);
  const home = await fetch(t.base + '/pricing', { headers: UA }).then(r => r.text());
  assert.match(home, /"p":"2222222222222222"/); assert.match(home, /"g":"G-TEST1234"/);
});

test('a host\'s own IDs go on their booking site, never ours', async () => {
  const { p, url } = await t.home();
  let site = await fetch(url, { headers: UA }).then(r => r.text());
  assert.doesNotMatch(site, /data-bb-track/, 'nothing until the host adds IDs'); assert.doesNotMatch(site, /2222222222222222/);
  await t.act('updateSeo', p.id, { metaPixel: '3333 3333 3333 3333', ga4: 'g-host9999' });
  const st = (await t.call('/api/state')).body.state; const seo = st.properties[0].seo;
  assert.equal(seo.metaPixel, '3333333333333333'); assert.equal(seo.ga4, 'G-HOST9999');
  site = await fetch(url, { headers: UA }).then(r => r.text());
  assert.match(site, /"p":"3333333333333333"/); assert.match(site, /"g":"G-HOST9999"/); assert.doesNotMatch(site, /2222222222222222/);
  await t.act('updateSeo', p.id, { metaPixel: 'not a pixel' });
  assert.equal((await t.call('/api/state')).body.state.properties[0].seo.metaPixel, '', 'a bad ID removes it rather than saving junk');
});

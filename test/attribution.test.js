'use strict';
// Campaign tags from the first visit reach the sign-up and lead records, and nothing is stored on the device without
// cookie consent.
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const start = require('./harness');
const attribution = require('../server/attribution');

test('a sign-up keeps the campaign tags it was sent, cleaned', async () => {
  const t = await start({});
  try {
    const r = await t.signup({ utm: { utm_source: 'instagram', utm_medium: 'social', utm_campaign: 'profile<b>', landing: '/', junk: 'x' } });
    assert.ok(r.status < 400, JSON.stringify(r.body));
    const utm = (await t.call('/api/state')).body.state.account.utm;
    assert.strictEqual(utm.utm_source, 'instagram'); assert.strictEqual(utm.utm_medium, 'social'); assert.strictEqual(utm.utm_campaign, 'profileb');
    assert.strictEqual(utm.landing, '/'); assert.ok(!utm.junk);
    const home = String((await t.call('/?utm_source=instagram')).body);
    assert.match(home, /data-bb-utm/, 'the marketing pages carry the tags runtime');
    const forms = String((await t.call('/embed/forms.js')).body);
    assert.match(forms, /window\.bbUtm/);
  } finally { await t.stop(); }
});

// A tiny browser stand-in for the runtime.
function page(href, consent) {
  const store = {}; if (consent) store.bb_consent = consent;
  const listeners = [];
  const loc = new URL(href);
  const win = { location: { search: loc.search, pathname: loc.pathname, href: loc.href, origin: loc.origin },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    document: { addEventListener: (n, f) => listeners.push(f) }, URL, URLSearchParams, JSON, Date, setTimeout: f => f() };
  win.window = win;
  vm.runInNewContext(attribution.JS, Object.assign(win, { d: win.document }));
  const click = a => { listeners.forEach(f => f({ target: { closest: s => s === 'a[href]' ? a : null } })); return a.href; };
  return { win, store, click };
}

test('without consent: nothing stored, but links to other pages carry the tags', () => {
  const p = page('https://booking-booster.co.uk/?utm_source=instagram&utm_medium=social&utm_campaign=profile');
  assert.ok(!p.store.bb_utm, 'nothing stored without consent');
  assert.strictEqual(p.win.bbUtm().utm_source, 'instagram');
  const to = p.click({ href: 'https://booking-booster.co.uk/guides' });
  assert.match(to, /utm_source=instagram/); assert.match(to, /utm_campaign=profile/);
  assert.strictEqual(p.click({ href: 'https://example.com/x' }), 'https://example.com/x', 'other sites are left alone');
});

test('with consent: the first visit is kept and wins over later tags', () => {
  const p = page('https://booking-booster.co.uk/pricing?utm_source=instagram&utm_campaign=profile', 'y');
  const saved = JSON.parse(p.store.bb_utm); assert.strictEqual(saved.utm_source, 'instagram'); assert.strictEqual(saved.landing, '/pricing');
  const later = page('https://booking-booster.co.uk/start?utm_source=facebook', 'y');
  later.store.bb_utm = p.store.bb_utm; // same browser
  assert.strictEqual(later.win.bbUtm().utm_source, 'instagram', 'the first visit wins');
  const again = page('https://booking-booster.co.uk/start', 'y'); again.store.bb_utm = p.store.bb_utm;
  assert.strictEqual(again.win.bbUtm().utm_source, 'instagram');
  assert.strictEqual(again.win.bbUtm().landing, '/pricing');
  const no = page('https://booking-booster.co.uk/start', 'n'); no.store.bb_utm = p.store.bb_utm;
  assert.strictEqual(no.win.bbUtm(), null, 'a "No thanks" ignores anything stored');
});

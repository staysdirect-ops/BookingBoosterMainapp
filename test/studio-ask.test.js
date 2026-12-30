// "Ask for changes" in the Site builder: plain-English edits done by rules (no AI key, no cost), and with a key,
// only what the rules cannot do goes to Claude.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');
const D = require('../server/studio/design');
const I = require('../server/studio/instruct');
const G = require('../server/studio/generate');

const photos = n => Array.from({ length: n }, (_, i) => ({ url: 'https://example.com/' + i + '.jpg', cap: 'Photo ' + i }));
const facts = (o) => Object.assign({ photos: photos(7), guide: [{ place: 'Pub' }], amenities: ['Hot tub', 'Sea view'], reviews: [], rating: 0, reviewCount: 0 }, o || {});
const draft = f => ({ direction: 'harbour', style: {}, template: 'classic', sections: G.fromTemplate(f, 'classic'),
  copy: { headline: 'Gulls at *breakfast*', highlights: [{ title: 'Sea view', text: 'From the bed.' }, { title: 'The hot tub', text: 'Under the stars.' }, { title: 'Fast Wi-Fi', text: 'Work away.' }] } });
const ask = (text, o) => { const f = facts(o); return I.interpret(text, draft(f), f); };
const types = r => r.spec.sections.map(x => x.type);

test('the rules understand the common requests, several at once', () => {
  let r = ask('Make it darker, more space between sections and move the gallery up');
  assert.ok(D.PALETTES[r.spec.style.palette].dark); assert.equal(r.spec.style.spacing, 'airy');
  assert.ok(types(r).indexOf('gallery') < 4); assert.equal(r.did.length, 3); assert.deepEqual(r.missed, []);
  r = ask('bigger headlines; rounded corners. outline buttons, film grain'); assert.deepEqual([r.spec.style.scale, r.spec.style.corners, r.spec.style.buttons, r.spec.style.texture], ['loud', 'round', 'outline', 'grain']);
  r = ask('use a serif font'); assert.ok(D.FONTS[r.spec.style.font]); assert.match(D.FONTS[r.spec.style.font].feel, /serif/i);
  r = ask('Use Playfair'); assert.equal(r.spec.style.font, 'playfair');
  r = ask('magazine layout'); assert.equal(r.spec.template, 'magazine'); assert.equal(r.spec.relay, 'magazine');
  r = ask('full width hero'); assert.equal(r.spec.sections[0].variant, 'cinematic');
  r = ask('no photo in the hero'); assert.equal(r.spec.sections[0].variant, 'type');
  r = ask('gallery as a scrolling strip'); assert.equal(r.spec.sections.find(x => x.type === 'gallery').variant, 'strip');
  r = ask('move the area guide above the gallery'); assert.equal(types(r).indexOf('area') + 1, types(r).indexOf('gallery'));
  r = ask('remove the area guide'); assert.ok(!types(r).includes('area'));
  r = ask('make it feel more cosy'); assert.equal(r.spec.direction, 'ember'); assert.equal(r.spec.style.palette, undefined);
  r = ask('centre the logo'); assert.equal(r.spec.style.nav, 'centered'); assert.equal(r.spec.sections[0].variant, 'split', 'the menu, not the hero');
  r = ask('frame the photos'); assert.equal(r.spec.style.images, 'framed'); assert.ok(types(r).includes('gallery'));
  r = ask('lead with the hot tub'); assert.equal(r.spec.copy.highlights[0].title, 'The hot tub'); assert.equal(types(r)[1], 'highlights');
});

test('words go on the page exactly as typed, and colours are only used when they can be read', () => {
  let r = ask('change the headline to "Sea air, and log fires"'); assert.equal(r.spec.copy.headline, 'Sea air, and log fires');
  r = ask('make the button say Book your stay'); assert.equal(r.spec.copy.cta, 'Book your stay');
  r = ask('green buttons'); assert.ok(D.hexOk(r.spec.accent)); assert.equal(D.palette('harbour', r.spec.accent).accent, r.spec.accent);
  r = ask('#1a5c3a accent'); assert.equal(r.spec.accent, '#1A5C3A');
  r = ask('#f5f0e0 accent'); assert.equal(r.spec.accent, null, 'a pale accent on a pale page is refused'); assert.equal(r.missed.length, 1);
  r = ask('dark green background'); assert.equal(r.spec.style.palette, 'heritage');
  // every named colour finds a readable shade on at least one light and one dark palette
  for (const [name, shades] of Object.entries(I.COLOURS)) {
    assert.ok(shades.some(h => D.palette('linen', h).accent.toUpperCase() === h), name + ' on a light page');
    assert.ok(shades.some(h => D.palette('linen', h, 'ember').accent.toUpperCase() === h), name + ' on a dark page');
  }
});

test('the rules say what they could not do, and never make up reviews', () => {
  let r = ask('remove the FAQ'); assert.deepEqual(r.did, []); assert.match(r.missed[0], /has to stay/);
  r = ask('add reviews'); assert.match(r.missed[0], /never make any up/); assert.ok(!types(r).includes('reviews'));
  r = ask('add the gallery', { photos: photos(2) }); assert.match(r.missed[0], /at least 4 photos/);
  r = ask('make it pop, and bigger headlines'); assert.equal(r.spec.style.scale, 'loud'); assert.deepEqual(r.missed, ['"make it pop"']);
});

let t;
test.before(async () => { t = await start(); await t.signup(); await t.launch(); });
test.after(() => t.stop());

test('without a key, Ask for changes edits the draft, keeps history for undo and explains what it did', async () => {
  const { p } = await t.home();
  await t.act('updateProperty', p.id, { photos: photos(8), about: 'A stone cottage above the bay.', amenities: ['Sea view', 'Wood burner'] });
  const meta = await t.call('/api/studio/meta'); assert.equal(meta.body.ai, false); assert.ok(meta.body.askExamples.length >= 6);
  // every example the console offers is understood by the rules
  for (const x of meta.body.askExamples) assert.ok(I.interpret(x, draft(facts()), facts()).did.length, x);
  const none = await t.call('/api/studio/ask', { body: { propertyId: p.id, text: 'darker' } }); assert.equal(none.status, 400); assert.match(none.body.error, /Pick a look/);
  await t.call('/api/studio/choose', { body: { propertyId: p.id, look: 0 } });
  const r = await t.call('/api/studio/ask', { body: { propertyId: p.id, text: 'Make it darker, bigger headlines and change the headline to "Sea light"' } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.by, 'rules'); assert.equal(r.body.did.length, 3);
  const sp = r.body.spec; assert.ok(D.PALETTES[sp.style.palette].dark); assert.equal(sp.style.scale, 'loud'); assert.equal(sp.copy.headline, 'Sea light');
  assert.ok(sp.qa.length >= 10);
  const site = r.body.state.studio.sites[p.id]; assert.ok(site.history.length >= 1);
  const pv = await t.call('/app/studio/' + p.id); assert.match(pv.body, /Sea light/);
  const magazine = await t.call('/api/studio/ask', { body: { propertyId: p.id, text: 'magazine layout' } });
  assert.equal(magazine.body.spec.template, 'magazine'); assert.equal(magazine.body.spec.sections[0].variant, 'editorial');
  const bad = await t.call('/api/studio/ask', { body: { propertyId: p.id, text: 'make it pop' } }); assert.equal(bad.status, 400); assert.match(bad.body.error, /Try things like/);
  const undo = await t.call('/api/studio/undo', { body: { propertyId: p.id } }); assert.equal(undo.status, 200);
  assert.equal(undo.body.state.studio.sites[p.id].draft.template, sp.template);
});

test('with a key, simple changes stay free and only what the rules cannot do goes to Claude', async () => {
  const calls = [];
  const mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { const b = JSON.parse(raw); calls.push(b);
    const prev = JSON.parse(b.messages[0].content.slice(-1)[0].text.split('Their current site spec (revise it; keep what works):\n')[1].split('\n')[0]);
    const copy = Object.assign({}, prev.copy, { headline: 'Bay light, *slow* mornings' });
    s.writeHead(200, { 'content-type': 'application/json' });
    s.end(JSON.stringify({ stop_reason: 'end_turn', model: 'claude-opus-5-5', usage: { input_tokens: 9000, output_tokens: 3000, cache_read_input_tokens: 2500 }, content: [{ type: 'text', text: JSON.stringify(Object.assign({ rationale: 'Warmer words.', heroVariant: prev.sections[0].variant }, prev, { accent: '', copy })) }] })); }); });
  await new Promise(ok => mock.listen(0, ok));
  const t2 = await start({ ANTHROPIC_API_KEY: 'sk-ant-test', ANTHROPIC_API_BASE: 'http://localhost:' + mock.address().port });
  try {
    await t2.signup(); const { p } = await t2.home();
    await t2.call('/api/studio/choose', { body: { propertyId: p.id, look: 1 } });
    const a = await t2.call('/api/studio/ask', { body: { propertyId: p.id, text: 'more space between sections and rounded corners' } });
    assert.equal(a.status, 200, JSON.stringify(a.body)); assert.equal(a.body.by, 'rules'); assert.equal(calls.length, 0, 'no AI call, no cost');
    const b = await t2.call('/api/studio/ask', { body: { propertyId: p.id, text: 'rewrite the headline so it sounds warmer' } });
    assert.equal(b.status, 200, JSON.stringify(b.body)); assert.equal(b.body.by, 'ai'); assert.ok(calls.length >= 1);
    assert.match(calls[0].messages[0].content.slice(-1)[0].text, /sounds warmer/);
    assert.equal(b.body.spec.copy.headline, 'Bay light, *slow* mornings'); assert.equal(b.body.spec.by, 'ai');
    const cr = (await t2.call('/api/credits')).body; assert.ok(cr.recent.some(x => x.feature === 'studio'), 'charged as Site builder use');
  } finally { t2.stop(); mock.close(); }
});

test('a dark design keeps its words-only top banner dark, with a menu that can be read', () => {
  const render = require('../server/studio/render');
  const s = { account: { business: 'Stays', owner: 'Sam' }, live: false, website: { faqs: {} }, integrations: [], guests: [], bookings: [] };
  const p = { id: 'h', name: 'Test House', area: 'Keswick, Cumbria', nightly: 150, maxGuests: 4, bedrooms: 2, baths: 1 };
  const spec = st => ({ direction: 'fell', style: st, sections: [{ type: 'hero', variant: 'type' }, { type: 'book', variant: 'panel' }], copy: { headline: 'Hi' } });
  const ctx = { url: 'https://x.test/', bookUrl: '#', today: '2026-11-17', preview: true };
  const dark = render.site(s, p, spec({ palette: 'pine' }), ctx), light = render.site(s, p, spec({}), ctx);
  assert.match(dark, /class="nav ov[^"]*ovt/); assert.match(dark, /\.h-type\{--deep:var\(--bg2\)/);
  assert.doesNotMatch(light, /\.h-type\{--deep:var\(--bg2\)/);
});

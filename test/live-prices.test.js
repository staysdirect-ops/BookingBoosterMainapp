// Live prices and free dates on each home's page and llms.txt, worked out by the booking rules, for crawlers and AI assistants.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Workspace, seedDemo } = require('../server/engine');
const seo = require('../server/seo');

function home() { const w = new Workspace('w1', seedDemo()); return { w, p: w.state.properties[0] }; }

test('next free stays are really free and cost what the booking server charges', () => {
  const { w, p } = home(); const BB = w.BB;
  const lv = seo.live(w, p);
  assert.ok(lv.stays.length > 0 && lv.stays.length <= 3);
  for (const x of lv.stays) {
    assert.ok(x.checkIn > w.state.today, 'starts after today');
    assert.ok(BB.q.isAvailable(p.id, x.checkIn, x.checkOut), x.checkIn + ' is free');
    assert.ok(x.nights >= BB.nightMin(p, x.checkIn), 'meets the minimum stay');
    assert.equal(x.total, BB.quote(p.id, x.checkIn, x.checkOut, { adults: 2 }).total, 'same total as the booking quote');
  }
  for (let i = 1; i < lv.stays.length; i++) assert.ok(lv.stays[i].checkIn >= lv.stays[i - 1].checkOut, 'stays do not overlap');
});

test('the from price is the cheapest open night, and a blocked night is never offered', () => {
  const { w, p } = home(); const BB = w.BB, D = BB.D;
  const first = seo.live(w, p).stays[0];
  BB.act.addBlock ? BB.act.addBlock(p.id, first.checkIn, first.checkOut, 'test') : w.state.blocks.push({ id: 'bx', propertyId: p.id, from: first.checkIn, to: first.checkOut, note: 'test' });
  const lv = seo.live(w, p);
  for (const x of lv.stays) assert.ok(x.checkOut <= first.checkIn || x.checkIn >= first.checkOut, 'skips the blocked nights');
  let min = Infinity; const bl = BB.q.blocked(p.id);
  for (let k = 1; k <= 365; k++) { const d = D.add(w.state.today, k); if (!bl.has(d)) min = Math.min(min, BB.nightPrice(p, d)); }
  assert.equal(lv.from, min);
});

test('page text, structured data and llms.txt carry the live facts', () => {
  const { w, p } = home(); const lv = seo.live(w, p), url = 'https://x.example/';
  const html = seo.content(w.state, p, url, lv);
  assert.match(html, /<h2>Prices and next free dates<\/h2>/);
  assert.match(html, /in total including cleaning/);
  assert.match(html, /Prices and free dates checked /);
  const offer = seo.jsonLd(w.state, p, url, lv)['@graph'].find(n => n['@type'] === 'LodgingBusiness').makesOffer;
  assert.equal(offer.price, lv.from);
  const llms = seo.llms(w.state, p, url, lv);
  assert.match(llms, /## Next free dates\n\n- \w{3} \d+ \w{3} \d{4} to /);
  assert.ok(llms.includes('- Price: from £' + lv.from.toLocaleString('en-GB') + ' a night'));
  // without live facts (the IndexNow change check) the text stays as before
  assert.doesNotMatch(seo.llms(w.state, p, url), /Next free dates/);
});

test('a fully booked half year says so instead of listing dates', () => {
  const { w, p } = home();
  w.state.blocks.push({ id: 'full', propertyId: p.id, from: w.state.today, to: w.BB.D.add(w.state.today, 400), note: 'full' });
  const lv = seo.live(w, p);
  assert.equal(lv.stays.length, 0); assert.equal(lv.from, p.nightly);
  assert.match(seo.content(w.state, p, 'https://x.example/', lv), /No free dates in the next six months/);
  assert.equal(seo.jsonLd(w.state, p, 'https://x.example/', lv)['@graph'].find(n => n['@type'] === 'LodgingBusiness').makesOffer.availability, 'https://schema.org/LimitedAvailability');
});

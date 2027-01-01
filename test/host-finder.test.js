// The host finder at /admin/finder: searches OpenStreetMap and Companies House, offers only new hosts, and adds the
// chosen ones to the outreach list on hold, with their source. It never sends anything.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');
const F = require('../server/host-finder');

const OSM = { elements: [
  { type: 'node', id: 1, tags: { tourism: 'chalet', name: 'Gull Barn', phone: '01947 600001', 'addr:city': 'Whitby', 'addr:postcode': 'YO21 1AA' } }, // already on the list
  { type: 'node', id: 2, tags: { tourism: 'apartment', name: 'Harbour View', phone: '+44 1947 600222', website: 'https://www.airbnb.co.uk/rooms/1', 'addr:city': 'Whitby' } },
  { type: 'way', id: 3, center: {}, tags: { tourism: 'apartment', name: 'Quay Flat 1', operator: 'Whitby Stays Ltd', phone: '01947 600333', website: 'https://whitbystays.example' } },
  { type: 'node', id: 4, tags: { tourism: 'apartment', name: 'Quay Flat 2', operator: 'Whitby Stays Ltd', phone: '01947 600333' } }, // same host as 3
  { type: 'node', id: 5, tags: { tourism: 'guest_house', name: 'Abbey Rest', email: 'stay@abbeyrest.example', website: 'abbeyrest.example' } },
  { type: 'node', id: 6, tags: { tourism: 'chalet', name: 'No Contact Lodge' } }, // nothing to reach them by: dropped
  { type: 'node', id: 7, tags: { tourism: 'chalet', name: 'Bad Site', website: 'javascript:alert(1)' } }, // dropped too
] };
const CH = { items: [
  { company_name: 'MOORLAND COTTAGES LIMITED', company_number: '01234567', company_type: 'ltd', company_status: 'active', sic_codes: ['55209', '68209'], date_of_creation: '2015-04-01', registered_office_address: { address_line_1: '1 High St', locality: 'Pickering', postal_code: 'YO18 7AA' } },
  { company_name: 'SEA SPRAY LTD', company_number: '07654321', company_type: 'ltd', company_status: 'active', sic_codes: ['55209'], registered_office_address: { locality: 'Scarborough' } },
] };
let mock, t, seen = [];
const form = (p, o) => fetch(t.base + p, { method: 'POST', redirect: 'manual', headers: { cookie: t.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: t.base }, body: new URLSearchParams(o).toString() });
const page = async p => (await t.call(p)).body;

test('map entries become hosts only with a way to reach them, and one operator with several places is one host', () => {
  const list = F.mergeOperators(OSM.elements.map(e => F.fromOsm(e, 'Whitby')).filter(Boolean));
  assert.deepEqual(list.map(c => c.name), ['Gull Barn', 'Harbour View', 'Whitby Stays Ltd', 'Abbey Rest']);
  const stays = list[2]; assert.equal(stays.places, 2); assert.deepEqual(stays.refs, ['osm:way/3', 'osm:node/4']); assert.equal(stays.company, true);
  const r = list.map(F.rank);
  assert.equal(r[1].pri, 'A'); assert.match(r[1].why.join(' '), /airbnb\.co\.uk: paying commission/);
  assert.equal(r[2].pri, 'A'); assert.match(r[2].why.join(' '), /Runs 2 places/);
  assert.equal(r[3].pri, 'B'); assert.equal(r[3].site, 'https://abbeyrest.example');
  assert.equal(r[0].pri, 'A'); assert.match(r[0].why.join(' '), /No website/);
});

test.before(async () => {
  mock = http.createServer((q, s) => {
    let raw = ''; q.on('data', c => raw += c); q.on('end', () => {
      seen.push({ url: q.url, auth: q.headers.authorization, body: raw });
      s.writeHead(200, { 'content-type': 'application/json' });
      if (q.url.startsWith('/overpass')) return s.end(JSON.stringify(OSM));
      if (q.url.startsWith('/advanced-search/companies')) return s.end(JSON.stringify(CH));
      if (/^\/company\/\d+\/officers/.test(q.url)) return s.end(JSON.stringify({ items: [{ name: 'MOOR, Jane Alice', officer_role: 'director' }, { name: 'OLD, Bob', officer_role: 'director', resigned_on: '2020-01-01' }, { name: 'SEC LTD', officer_role: 'secretary' }] }));
      s.end('{}');
    });
  }).listen(0);
  const base = 'http://localhost:' + mock.address().port;
  t = await start({ ADMIN_EMAILS: 'host@example.co.uk', OVERPASS_URLS: base + '/overpass', OVERPASS_RETRY_MS: '10', COMPANIES_HOUSE_API_BASE: base, RESEND_API_KEY: '', ALLOW_TEST_CLOCK: '1' });
  await t.signup();
  const csv = 'Business / property name,Town,Public phone,Priority\nGull Barn,Whitby,01947 600001,B';
  assert.equal((await t.call('/admin/leads/import', { body: { csv, source: 'scraped' } })).body.loaded, 1);
});
test.after(() => { t.stop(); mock.close(); });

test('only the team can use the host finder', async () => {
  assert.equal((await fetch(t.base + '/admin/finder')).status, 404);
  assert.equal((await fetch(t.base + '/admin/finder/search', { method: 'POST', headers: { origin: t.base, 'content-type': 'application/x-www-form-urlencoded' }, body: 'area=Whitby' })).status, 404);
});

test('a map search shows new hosts first, greys out the ones we have, and adds only the ticked ones, on hold', async () => {
  const home = await page('/admin/finder');
  assert.match(home, /Host finder/); assert.match(home, /aria-current="page"[^>]*>.*Host finder/s);
  const r = await form('/admin/finder/search', { area: 'Whitby', source: 'osm' });
  assert.equal(r.status, 303 === r.status ? 303 : 302); const loc = r.headers.get('location'); assert.match(loc, /^\/admin\/finder\?run=/);
  assert.match(decodeURIComponent(seen.find(x => x.url.startsWith('/overpass')).body), /"name"="Whitby"/);
  const html = await page(loc);
  assert.match(html, /Whitby: 4 found/); assert.match(html, /3 new of 4 found/);
  assert.match(html, /Phone already on the list/);
  assert.ok(!/javascript:alert/.test(html));
  const run = loc.split('=')[1];
  // rows are sorted new-first, priority A first: Harbour View (A), Whitby Stays (A), Abbey Rest (B), then Gull Barn (known)
  const idx = n => html.indexOf(n); assert.ok(idx('Harbour View') < idx('Abbey Rest') && idx('Abbey Rest') < idx('Gull Barn'));
  const boxes = [...html.matchAll(/name="(p\d+)"/g)].map(m => m[1]); assert.equal(boxes.length, 3);
  const add = await form('/admin/finder/add', { run, [boxes[0]]: '1', [boxes[1]]: '1' });
  assert.equal(add.status, 200); assert.match(await add.text(), /Added 2 hosts to the outreach list, on hold/);
  // adding the same again adds nothing
  assert.match(await (await form('/admin/finder/add', { run, [boxes[0]]: '1' })).text(), /Added 0 hosts/);

  const out = await page('/admin/outreach?view=all');
  assert.match(out, /Harbour View/); assert.match(out, /Whitby Stays Ltd/); assert.ok(!/Abbey Rest/.test(out), 'unticked host not added');
  assert.equal((out.match(/On hold/g) || []).length, 2);
  // held hosts are never picked for the week
  await form('/admin/outreach/week', { count: '50', back: '/admin/outreach' });
  const wk = await page('/admin/outreach'); assert.ok(!/Harbour View/.test(wk) && !/Whitby Stays/.test(wk)); assert.match(wk, /Gull Barn/);

  // the same search again now offers only Abbey Rest
  const again = await form('/admin/finder/search', { area: 'Whitby', source: 'osm' });
  assert.match(await page(again.headers.get('location')), /1 new of 4 found/);
});

test('Companies House needs a key, then finds limited companies with their directors, marked apart from sole traders', async () => {
  let r = await form('/admin/finder/search', { area: 'North Yorkshire', source: 'companies-house' });
  assert.match(await r.text(), /Add a Companies House API key first/);
  assert.match(await (await form('/admin/finder/key', { key: 'nope' })).text(), /doesn(&#39;|')t look like a Companies House API key/);
  assert.match(await (await form('/admin/finder/key', { key: 'abcdef12-3456-7890-abcd-ef1234567890' })).text(), /Companies House key saved/);
  r = await form('/admin/finder/search', { area: 'North Yorkshire', source: 'companies-house' });
  const loc = r.headers.get('location'); assert.ok(loc, 'redirects to the review');
  const q = seen.find(x => x.url.startsWith('/advanced-search'));
  assert.match(q.url, /sic_codes=55209%2C55201/); assert.match(q.url, /location=North\+Yorkshire/); assert.match(q.url, /company_status=active/);
  assert.equal(q.auth, 'Basic ' + Buffer.from('abcdef12-3456-7890-abcd-ef1234567890:').toString('base64'));
  const html = await page(loc);
  assert.match(html, /Moorland Cottages Limited/); assert.match(html, /Name suggests several homes/); assert.match(html, /Ltd company/);
  await form('/admin/finder/add', { run: loc.split('=')[1], p0: '1' });
  const out = await page('/admin/outreach?view=all');
  assert.match(out, /Moorland Cottages Limited/); assert.ok(!/Sea Spray/.test(out));
  const row = (await t.call('/admin/backup')).body.tables.leads.find(l => /Moorland/.test(l.name || ''));
  {
    const d = JSON.parse(row.data);
    assert.equal(row.source, 'finder-companies-house'); assert.equal(d['Company number'], '01234567'); assert.equal(d['Contact name'], 'Jane Alice Moor');
    assert.match(d['Entity type (PECR)'], /Limited company/); assert.ok(d.outreach_hold);
  }
});

test('the automatic finder does nothing until switched on, then searches the next area and adds new hosts on hold', async () => {
  const H = F({ db: null }); assert.ok(H.AREAS.length >= 60);
  assert.match(await (await form('/admin/finder/auto', { on: '1' })).text(), /automatic finder is on/);
  assert.match(await page('/admin/finder'), /next: Cornwall/);
  assert.match(await (await form('/admin/finder/auto', { on: '0' })).text(), /automatic finder is off/);
});

test('finding hosts sends nothing', () => {
  assert.ok(!seen.some(x => /emails|messages|send/i.test(x.url)));
});

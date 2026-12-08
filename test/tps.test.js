// Automatic TPS and CTPS screening in the dialler: numbers are checked through the API before they are offered,
// in priority order, within the monthly cap, and nothing is marked clear on an unclear answer.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

const CSV = ['#,Business / property name,Accommodation type,Priority,Town,County,Region,Website,Public phone,Business email (to find),Entity type (PECR),Pitch angle,Source URL,Outreach status',
  '1,Lark Barn,Self-catering / holiday let,B,Whitby,North Yorkshire,Yorkshire,,01947 600021,,Company (Ltd/LLP in name),No website found,,Not contacted',
  '2,Tern House,Self-catering / holiday let,A,Whitby,North Yorkshire,Yorkshire,,01947 600022,,Company (Ltd/LLP in name),No website found,,Not contacted',
  '3,Wren Hut,Glamping,A,Whitby,North Yorkshire,Yorkshire,,01947 600023,,Company (Ltd/LLP in name),No website found,,Not contacted',
  '4,Odd One,Glamping,C,Whitby,North Yorkshire,Yorkshire,,01947 600024,,Company (Ltd/LLP in name),No website found,,Not contacted'].join('\n');
let t, mock; const seen = [];
const form = (p, o) => fetch(t.base + p, { method: 'POST', redirect: 'manual', headers: { cookie: t.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: t.base }, body: new URLSearchParams(o).toString() });
const tps = async () => Object.fromEntries((await t.sql("SELECT name, data FROM leads WHERE kind = 'import'")).map(r => [r.name, (JSON.parse(r.data).tps || {}).state || null]));

test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => {
    const b = JSON.parse(raw || '{}'); seen.push({ auth: q.headers.authorization, phone: b.phone });
    s.writeHead(200, { 'content-type': 'application/json' });
    if (b.phone === '+441947600023') return s.end(JSON.stringify({ phone: b.phone, tps: false, ctps: true }));
    if (b.phone === '+441947600024') return s.end(JSON.stringify({ phone: b.phone, message: 'pending' }));
    s.end(JSON.stringify({ phone: b.phone, tps: false, ctps: false }));
  }); }).listen(0);
  t = await start({ ADMIN_EMAILS: 'host@example.co.uk', DIALLER_ANY_HOUR: '1', TPS_API_BASE: 'http://localhost:' + mock.address().port });
  await t.signup();
  assert.equal((await t.call('/admin/leads/import', { body: { csv: CSV, source: 'scraped' } })).body.loaded, 4);
});
test.after(() => { t.stop(); mock.close(); });

test('without a key nothing is checked; with one, numbers are screened in priority order within the cap', async () => {
  assert.match((await t.call('/admin/dialler/settings')).body, /Automatic screening/);
  assert.equal(seen.length, 0);
  assert.equal((await form('/admin/dialler/tps/auto', { key: 'test_key_12345', cap: '2', go: 'save' })).status, 200);
  const r = await form('/admin/dialler/tps/auto', { key: '', cap: '2', go: 'now' });
  assert.match(await r.text(), /Screened 2 numbers/);
  assert.equal(seen.length, 2, 'stops at the monthly cap');
  assert.equal(seen[0].auth, 'Token test_key_12345');
  assert.deepEqual(seen.map(x => x.phone), ['+441947600022', '+441947600023'], 'priority A first');
  let s = await tps(); assert.equal(s['Tern House'], 'clear'); assert.equal(s['Wren Hut'], 'listed', 'CTPS counts'); assert.equal(s['Lark Barn'], null);
  await form('/admin/dialler/tps/auto', { key: '', cap: '10', go: 'now' });
  s = await tps(); assert.equal(s['Lark Barn'], 'clear'); assert.equal(s['Odd One'], null, 'an unclear answer is never treated as clear');
  assert.match((await t.call('/admin/dialler/settings')).body, /Unexpected answer/);
  // a screened number can be called, a listed one is never offered
  const html = (await t.call('/admin/dialler')).body;
  assert.match(html, /Tern House/); assert.match(html, /href="tel:\+441947600022"/);
});

test('the owner can switch the screening requirement off; TPS-listed numbers and do-not-call still hold', async () => {
  const id = Number((await t.sql("SELECT id FROM leads WHERE name = 'Odd One'"))[0].id), listed = Number((await t.sql("SELECT id FROM leads WHERE name = 'Wren Hut'"))[0].id);
  let r = await form('/admin/dialler/start', { lead: id }); assert.equal(r.status, 200); assert.match(await r.text(), /Screen this number/);
  assert.match(await (await form('/admin/dialler/tps/required', { off: '1' })).text(), /Screening is off/);
  assert.match((await t.call('/admin/dialler/settings')).body, /Switched off by host@example.co.uk/);
  assert.equal((await form('/admin/dialler/start', { lead: id })).status, 302, 'unscreened number can be called');
  r = await form('/admin/dialler/start', { lead: listed }); assert.equal(r.status, 200); assert.match(await r.text(), /on TPS or CTPS/);
  await form('/admin/dialler/tps/required', { off: '0' });
  r = await form('/admin/dialler/start', { lead: id }); assert.match(await r.text(), /Screen this number/);
});

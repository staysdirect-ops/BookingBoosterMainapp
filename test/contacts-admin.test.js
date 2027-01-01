// The team's Contacts tab at /admin/contacts: every contact listed, filtered by source, edited in full, tagged and
// deleted one at a time or in bulk, with no emails sent and opt-outs kept on the opt-out list.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

const mails = [];
let mock, t;
const form = (p, o) => fetch(t.base + p, { method: 'POST', redirect: 'manual', headers: { cookie: t.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: t.base }, body: new URLSearchParams(o).toString() });
const page = async p => (await t.call(p)).body;
const idOf = async e => (await t.sql('SELECT id FROM leads WHERE email = ?', e))[0].id;
const toContacts = () => mails.filter(m => /anna@|ben@|cara@/i.test([].concat(m.to).join()));
const dataOf = async id => JSON.parse((await t.sql('SELECT data FROM leads WHERE id = ?', id))[0].data);

test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { try { mails.push(JSON.parse(raw)); } catch (_) {} s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"id":"m"}'); }); }).listen(0);
  t = await start({ RESEND_API_KEY: 're_test_fake', EMAIL_API_BASE: 'http://localhost:' + mock.address().port, ADMIN_EMAILS: 'host@example.co.uk' });
  await t.signup();
  assert.equal((await t.call('/admin/leads/import', { body: { csv: 'Name,Email,Phone,Town\nAnna Bell,anna@example.co.uk,01632 960001,Whitby\nBen Cole,ben@example.co.uk,,Bude\nCara Dunn,cara@example.co.uk,,Tenby\n', source: 'scraped' } })).body.loaded, 3);
  await t.sql("UPDATE leads SET source = 'file-upload-1' WHERE email IN ('anna@example.co.uk', 'ben@example.co.uk', 'cara@example.co.uk')");
  mails.length = 0;
});
test.after(() => { t.stop(); mock.close(); });

test('only the team can open Contacts, and it is in the menu', async () => {
  assert.equal((await fetch(t.base + '/admin/contacts')).status, 404);
  assert.equal((await fetch(t.base + '/admin/contacts/bulk', { method: 'POST', headers: { origin: t.base, 'content-type': 'application/x-www-form-urlencoded' }, body: 'act=delete&confirm=yes' })).status, 404);
  const admin = await page('/admin');
  assert.match(admin, /href="\/admin\/contacts"[^>]*>[\s\S]{0,400}?Contacts/);
});

test('lists every contact, with a File upload 1 filter, search and tag filter', async () => {
  const all = await page('/admin/contacts');
  assert.match(all, /File upload 1 \(3\)/);
  for (const n of ['Anna Bell', 'Ben Cole', 'Cara Dunn']) assert.match(all, new RegExp(n));
  const only = await page('/admin/contacts?src=file-upload-1&q=bude');
  assert.match(only, /Ben Cole/); assert.doesNotMatch(only, /Anna Bell/);
});

test('edits a contact in full without sending anything', async () => {
  const id = await idOf('anna@example.co.uk');
  const r = await form('/admin/contacts/' + id, { n: '1', k_0: 'Town', v_0: 'Scarborough', name: 'Anna Bell-Hart', email: 'Anna@Example.co.uk', phone: '07700 900001', source: 'file-upload-1', tags: 'Hot, Yorkshire', status: 'Call back later', k_new: 'Notes', v_new: 'Has 3 cottages' });
  assert.equal(r.status, 302);
  const row = (await t.sql('SELECT name, email, phone, source FROM leads WHERE id = ?', id))[0];
  assert.deepEqual(row, { name: 'Anna Bell-Hart', email: 'anna@example.co.uk', phone: '07700 900001', source: 'file-upload-1' });
  const d = await dataOf(id);
  assert.equal(d.Town, 'Scarborough'); assert.equal(d.Notes, 'Has 3 cottages'); assert.equal(d.Tags, 'Hot, Yorkshire'); assert.equal(d['Outreach status'], 'Call back later');
  assert.equal((await t.sql('SELECT count(*)::int AS n FROM lead_seq WHERE lead_id = ?', id))[0].n, 0, 'no series started');
  assert.equal(toContacts().length, 0, 'nothing sent');
  assert.match(await page('/admin/contacts/' + id), /Scarborough/);
});

test('tags and untags several at once', async () => {
  const a = await idOf('anna@example.co.uk'), b = await idOf('ben@example.co.uk');
  await form('/admin/contacts/bulk', { ['id_' + a]: '1', ['id_' + b]: '1', act: 'tag', tag: 'January push', back: '/admin/contacts' });
  assert.equal((await dataOf(a)).Tags, 'Hot, Yorkshire, January push'); assert.equal((await dataOf(b)).Tags, 'January push');
  assert.match(await page('/admin/contacts?tag=January+push'), /Ben Cole/);
  await form('/admin/contacts/bulk', { ['id_' + b]: '1', act: 'untag', tag: 'January push', back: '/admin/contacts' });
  assert.equal((await dataOf(b)).Tags, undefined);
  assert.equal(toContacts().length, 0, 'nothing sent');
});

test('deletes only after confirming, and keeps an opted-out email on the opt-out list', async () => {
  const b = await idOf('ben@example.co.uk'), c = await idOf('cara@example.co.uk');
  await form('/admin/contacts/bulk', { ['id_' + b]: '1', act: 'delete', back: '/admin/contacts' });
  assert.equal((await t.sql('SELECT count(*)::int AS n FROM leads WHERE id = ?', b))[0].n, 1, 'not deleted without confirming');
  await form('/admin/contacts/' + c, { n: '0', name: 'Cara Dunn', email: 'cara@example.co.uk', status: 'Do not contact' });
  await form('/admin/contacts/' + c + '/delete', { confirm: 'yes' });
  await form('/admin/contacts/bulk', { ['id_' + b]: '1', act: 'delete', confirm: 'yes', back: '/admin/contacts' });
  assert.equal((await t.sql('SELECT count(*)::int AS n FROM leads WHERE id IN (?, ?)', b, c))[0].n, 0);
  assert.equal((await t.sql("SELECT count(*)::int AS n FROM lead_optout WHERE email = 'cara@example.co.uk'"))[0].n, 1, 'opt-out kept');
  assert.equal((await t.sql("SELECT count(*)::int AS n FROM lead_optout WHERE email = 'ben@example.co.uk'"))[0].n, 0);
});

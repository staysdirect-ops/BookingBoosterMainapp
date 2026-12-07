// ManyChat DMs: the webhook saves the lead, answers with the guide link and sends the guide by email.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

const mails = [];
let mock, t;
const DAY = 864e5, KEY = 'mc-test-secret-0123456789abcdef';
const to = e => mails.filter(m => [].concat(m.to).includes(e));
const hook = (body, key) => fetch(t.base + '/webhooks/manychat', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, key === null ? {} : { 'x-bb-key': key || KEY }), body: JSON.stringify(body) });
const runAt = at => t.call('/admin/leads/run', { body: { at } });

test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { try { mails.push(JSON.parse(raw)); } catch (_) {} s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"id":"m_' + mails.length + '"}'); }); }).listen(0);
  t = await start({ RESEND_API_KEY: 're_test_fake', EMAIL_API_BASE: 'http://localhost:' + mock.address().port, ADMIN_EMAILS: 'host@example.co.uk', ALLOW_TEST_CLOCK: '1', MANYCHAT_SECRET: KEY });
  await t.signup();
});
test.after(() => { t.stop(); mock.close(); });

test('the webhook refuses requests without the shared secret', async () => {
  assert.equal((await hook({ email: 'x@example.co.uk', guide: 'leak' }, null)).status, 401);
  assert.equal((await hook({ email: 'x@example.co.uk', guide: 'leak' }, 'wrong-secret-0123456789abcdefgh')).status, 401);
  assert.equal((await hook({ email: 'not-an-email', guide: 'leak' })).status, 400);
});

test('a DM guide request with consent gets the guide now and three tips, then stops', async () => {
  const now = Date.now();
  const r = await hook({ email: 'dm@example.co.uk', name: 'Robin Host', guide: 'LEAK', channel: 'instagram', consent: 'yes', subscriber_id: '123' });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.guide_title, 'Fee Leak Worksheet');
  assert.match(j.guide_url, /\/guides\/leak$/);
  assert.match(j.signup_url, /utm_source=instagram/);
  const g1 = await t.until(async () => to('dm@example.co.uk')[0]);
  assert.match(g1.subject, /Your copy: Fee Leak Worksheet/);
  assert.match(g1.html, /\/guides\/fee-leak-worksheet\.pdf/);
  assert.match(g1.html, /Hi Robin,/);
  assert.doesNotMatch(g1.html + g1.text, /\{[a-z_]+\}|undefined|NaN/);
  for (const d of [3, 6, 9, 40]) await runAt(now + d * DAY);
  assert.deepEqual(to('dm@example.co.uk').map(m => m.subject), ['Your copy: Fee Leak Worksheet', 'Where direct bookings actually come from', 'Do I have to leave Airbnb?', 'Your direct booking site, set up for you']);
  const rows = await t.sql("SELECT source, consent_at, kind FROM leads WHERE email = 'dm@example.co.uk'");
  assert.equal(rows[0].source, 'manychat'); assert.ok(rows[0].consent_at); assert.equal(rows[0].kind, 'manychat-guide');
});

test('without consent only the guide itself is emailed', async () => {
  const now = Date.now();
  await hook({ email: 'quiet@example.co.uk', guide: 'templates', channel: 'whatsapp', consent: 'no' });
  const g1 = await t.until(async () => to('quiet@example.co.uk')[0]);
  assert.match(g1.subject, /Guest Message Template Pack/);
  assert.match(g1.html, /only email you will get/);
  for (const d of [3, 6, 9]) await runAt(now + d * DAY);
  assert.equal(to('quiet@example.co.uk').length, 1);
});

test('a sales DM without a guide is saved for the team with no email series', async () => {
  const r = await hook({ email: 'call@example.co.uk', name: 'Sam', topic: 'book-call', homes: '2', channel: 'facebook' });
  assert.equal(r.status, 200); assert.equal((await r.json()).guide_url, '');
  await t.until(async () => mails.find(m => /New ManyChat lead \(book-call\): call@example\.co\.uk/.test(m.subject)));
  assert.equal(to('call@example.co.uk').length, 0);
});

test('a key saved in the kv table also opens the webhook, so it can be set without a redeploy', async () => {
  const KV = 'kv-saved-secret-abcdef0123456789';
  assert.equal((await hook({ email: 'kv@example.co.uk', topic: 'book-call' }, KV)).status, 401);
  await t.sql("INSERT INTO kv (k, v) VALUES ('config:manychat_secret', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", KV);
  assert.equal((await hook({ email: 'kv@example.co.uk', topic: 'book-call' }, KV)).status, 200);
  assert.equal((await hook({ email: 'kv2@example.co.uk', topic: 'book-call' })).status, 200, 'the MANYCHAT_SECRET setting still works');
});

test('a DM lead who gives a phone number goes to the top of the power dialler', async () => {
  const r = await hook({ email: 'caller@example.co.uk', name: 'Sam Caller', topic: 'book-call', channel: 'instagram', phone: '07700 900123', town: 'Whitby' });
  assert.equal(r.status, 200);
  const row = (await t.sql("SELECT phone FROM leads WHERE email = 'caller@example.co.uk'"))[0];
  assert.equal(row.phone, '07700900123');
  const html = (await t.call('/admin/dialler')).body;
  assert.match(html, /Sam Caller/); assert.match(html, /Messaged us in a DM/); assert.match(html, /asked for a call/);
});

test('the key also works as X-ManyChat-Key or a Bearer token, which get past the website forwarder', async () => {
  const send = h => fetch(t.base + '/webhooks/manychat', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, h), body: JSON.stringify({ email: 'hdr@example.co.uk', topic: 'question' }) });
  assert.equal((await send({ 'x-manychat-key': KEY })).status, 200);
  assert.equal((await send({ authorization: 'Bearer ' + KEY })).status, 200);
  assert.equal((await send({ 'x-manychat-key': 'nope-nope-nope-nope-nope-nope-00' })).status, 401);
});

test('ManyChat "Full Contact Data" bodies are understood, custom fields included', async () => {
  const r = await hook({ id: '987', name: 'Full Contact', first_name: 'Full', email: 'full@example.co.uk', phone: '', ig_id: 555, ig_username: 'fullhost', custom_fields: { bb_guide: 'leak', bb_consent: 'yes', bb_topic: null, bb_homes: '3' } });
  assert.equal(r.status, 200);
  const j = await r.json(); assert.match(j.guide_url, /\/guides\/leak$/); assert.match(j.signup_url, /utm_source=instagram/);
  const row = (await t.sql("SELECT kind, name, data FROM leads WHERE email = 'full@example.co.uk'"))[0];
  assert.equal(row.kind, 'manychat-guide'); assert.equal(row.name, 'Full Contact');
  const d = JSON.parse(row.data); assert.equal(d.consent, 'yes'); assert.equal(d.homes, '3'); assert.equal(d.instagram, 'fullhost'); assert.equal(d.subscriber_id, '987');
});

test('asking twice gives one lead and one welcome email, and a later yes switches the tips on', async () => {
  const em = 'twice@example.co.uk';
  assert.equal((await hook({ email: em, guide: 'audit', consent: 'no', channel: 'facebook' })).status, 200);
  await new Promise(r => setTimeout(r, 500)); // a person taps "yes" seconds later, after the guide email has gone
  const r2 = await hook({ email: em, guide: 'audit', consent: 'yes', channel: 'facebook' }); assert.equal(r2.status, 200);
  const rows = await t.sql("SELECT id, consent_at, data FROM leads WHERE email = ?", em);
  assert.equal(rows.length, 1); assert.ok(rows[0].consent_at); assert.equal(JSON.parse(rows[0].data).consent, 'yes');
  const seq = (await t.sql('SELECT vars, status FROM lead_seq WHERE lead_id = ?', rows[0].id))[0];
  assert.equal(JSON.parse(seq.vars).consent, 'yes'); assert.notEqual(seq.status, 'done');
  await new Promise(r => setTimeout(r, 300));
  assert.equal(to(em).filter(m => /audit/i.test(m.subject || '')).length <= 1, true, 'one welcome email');
});

test('the guide lookup picks the guide from the words sent, with no secret, and falls back to the Playbook', async () => {
  const look = async b => (await fetch(t.base + '/webhooks/manychat/guide', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json();
  const a = await look({ id: '1', last_input_text: 'swipe please', custom_fields: { bb_guide: 'leak' } });
  assert.equal(a.guide, 'swipe');
  assert.equal(a.guide_title, 'Repeat Guest Swipe File');
  assert.match(a.guide_url, /\/guides\/swipe$/);
  assert.match(a.intro, /^The Repeat Guest Swipe File/);
  assert.equal((await look({ last_input_text: 'AUDIT' })).guide, 'audit');
  assert.equal((await look({ id: '2', name: 'Sam' })).guide, 'playbook');
});

test('the guide lookup can answer as a ManyChat Dynamic Block that saves the guide on the contact', async () => {
  const r = await (await fetch(t.base + '/webhooks/manychat/guide?dynamic=1', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ig_id: 5, first_name: 'Sam Jones', last_input_text: 'leak' }) })).json();
  assert.equal(r.version, 'v2');
  assert.equal(r.content.type, 'instagram');
  assert.equal(r.content.messages.length, 2);
  assert.equal(r.content.messages[0].type, 'image'); assert.match(r.content.messages[0].url, /\/media\/guide-leak\.jpg$/);
  assert.match(r.content.messages[1].text, /^Fee Leak Worksheet 👆 Grab last year/);
  assert.deepEqual(r.content.actions.map(a => a.field_name + '=' + a.value.split('/').pop()), ['bb_guide=leak', 'bb_guide_url=leak']);
});

test('each guide has a web page on the site that links the PDF, and unknown guides are 404', async () => {
  const r = await fetch(t.base + '/guides/leak'); assert.equal(r.status, 200);
  assert.equal((await fetch(t.base + '/media/guide-leak.jpg')).headers.get('content-type'), 'image/jpeg');
  const h = await r.text(); assert.match(h, /Fee Leak Worksheet/); assert.match(h, /href="\/guides\/fee-leak-worksheet\.pdf"/);
  assert.equal((await fetch(t.base + '/guides/nope')).status, 404);
  assert.match(h, /href="\/guides\/swipe"/);
});

test('a HELP lead who wants setup done for them is flagged hot for the team, with phone and techy saved', async () => {
  const r = await hook({ id: '77', name: 'Pat', email: 'pat@example.co.uk', phone: '+447700900123', ig_id: 9, custom_fields: { bb_topic: 'help', bb_techy: 'non-techy', bb_homes: '2-3', bb_callback: 'yes' } });
  assert.equal(r.status, 200);
  await t.until(async () => mails.find(m => /^HOT: .*New ManyChat lead \(help\): pat@example\.co\.uk/.test(m.subject)));
  const row = (await t.sql("SELECT kind, phone, data FROM leads WHERE email = 'pat@example.co.uk'"))[0];
  assert.equal(row.kind, 'manychat-sales'); assert.equal(JSON.parse(row.data).techy, 'non-techy'); assert.match(row.phone, /447700900123/);
});

test('the team ManyChat page shows the key to paste, whether leads are arriving, and DM sales', async () => {
  await hook({ email: 'x@example.co.uk', guide: 'leak' }, null); // refused: no key
  let r = await t.call('/admin/manychat'); assert.equal(r.status, 200);
  assert.match(r.body, /bb_webhook_key/); assert.match(r.body, new RegExp(KEY)); assert.match(r.body, /Copy key/);
  assert.match(r.body, /wrong key, or none/);
  await hook({ email: 'ok@example.co.uk', guide: 'leak', channel: 'instagram' });
  r = await t.call('/admin/manychat'); assert.match(r.body, /Connected/); assert.match(r.body, /No DM sales yet/);
});

test('the DM checkout link falls back to the sign-up page when card payments are off', async () => {
  const r = await fetch(t.base + '/pay/dm?c=instagram&s=123&path=setup', { redirect: 'manual' });
  assert.equal(r.status, 302); assert.match(r.headers.get('location'), /^\/start\?plan=growth&utm_source=instagram/);
  assert.equal((await fetch(t.base + '/paid?session=cs_nope', { redirect: 'manual' })).headers.get('location'), '/start?plan=growth');
});

test('the explainer Dynamic Block sends the explainer video', async () => {
  const r = await (await fetch(t.base + '/webhooks/manychat/explainer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 1 }) })).json();
  assert.equal(r.version, 'v2');
  assert.equal(r.content.type, 'messenger');
  assert.equal(r.content.messages[0].type, 'video');
  assert.match(r.content.messages[0].url, /\/media\/explainer\.mp4$/);
});

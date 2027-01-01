// The team's Unified Inbox (/admin/inbox) and Mail workspace (/admin/mail): built from real leads and real emails,
// replies and one-to-one emails go through the outbox, channels show their true connection state, team only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');

let t, markId, emmaId;
const form = (p, o) => t.call(p, { body: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const lead = async (kind, email, name, source, data, at) => (await t.sql('INSERT INTO leads (kind, email, name, source, data, created_at, has_email) VALUES (?, ?, ?, ?, ?, ?, 1) RETURNING id', kind, email, name, source, JSON.stringify(data), at))[0].id;

test.before(async () => {
  t = await start({ ALLOW_TEST_CLOCK: '1' }); await t.signup(); await t.sql('DELETE FROM leads'); // the sign-up's own lead
  const now = Date.now();
  markId = await lead('contact', 'mark@riverside.example', 'Mark Reynolds', 'website', { message: 'We run 18 homes. Could we talk about a partnership?', business: 'Riverside Stays Group', website: 'riverside.example' }, now - 60e3);
  emmaId = await lead('manychat-guide', 'emma@seaview.example', 'Emma Roberts', 'manychat', { channel: 'instagram', guide: 'playbook', instagram: 'seaview' }, now - 3600e3);
  await lead('import', 'cold@list.example', 'Cold Lead', 'import', {}, now);
});
test.after(() => t.stop());

test('hosts cannot open the team inbox or mail', async () => {
  assert.equal((await t.call('/admin/inbox')).status, 404);
  assert.equal((await t.call('/admin/mail')).status, 404);
});

test('the Unified Inbox lists real conversations by channel, with true channel states', async () => {
  await t.sql("INSERT INTO kv (k, v) VALUES ('config:admins', 'host@example.co.uk') ON CONFLICT (k) DO UPDATE SET v = excluded.v");
  const r = await t.call('/admin/inbox'); assert.equal(r.status, 200);
  assert.match(r.body, /Unified Inbox/); assert.match(r.body, /Mark Reynolds/); assert.match(r.body, /Emma Roberts/);
  assert.doesNotMatch(r.body, /Cold Lead/, 'imported call lists are not conversations');
  assert.match(r.body, /Conversations \(2\)/);
  assert.match(r.body, /Asked for The Direct Booking Playbook/);
  assert.match(r.body, /LinkedIn: Not connected/);
  assert.match(r.body, /Instagram: Waiting on ManyChat/);
  assert.match(r.body, /1 of 8 channels connected/, 'only the website forms are live on a test server');
  const ig = await t.call('/admin/inbox?ch=instagram'); assert.match(ig.body, /Conversations \(1\)/); assert.match(ig.body, /Emma Roberts/);
  const s = await t.call('/admin/inbox?q=partnership'); assert.match(s.body, /Conversations \(1\)/);
  assert.match((await t.call('/admin')).body, /href="\/admin\/inbox"/, 'the team menu links to it');
});

test('a reply goes out by email through the outbox and shows in the thread', async () => {
  const r = await form('/admin/inbox/c/' + markId + '/reply', { text: 'Hi {{first_name}},\n\nHappy to talk. How is Tuesday?', act: 'send', back: '/admin/inbox?c=' + markId });
  assert.equal(r.status, 302); assert.match(r.headers.get('location'), /^\/admin\/inbox\?c=\d+&note=/);
  const out = await t.sql("SELECT recipient, subject, body, html, meta FROM outbox WHERE recipient = 'mark@riverside.example'");
  assert.equal(out.length, 1); assert.match(out[0].body, /Hi Mark,/); assert.match(out[0].subject, /^Re: /); assert.match(out[0].meta, /"team":"host@example.co.uk"/);
  assert.match((await t.call('/admin/inbox?c=' + markId)).body, /You \(BookingBooster\)[\s\S]*Happy to talk/);
});

test('notes, assign, star and resolve change what each tab shows', async () => {
  await form('/admin/inbox/c/' + emmaId + '/note', { text: 'Called, wants a demo', back: '/admin/inbox' });
  await form('/admin/inbox/c/' + emmaId + '/assign', { back: '/admin/inbox' });
  await form('/admin/inbox/c/' + emmaId + '/star', { back: '/admin/inbox' });
  assert.match((await t.call('/admin/inbox?tab=assigned')).body, /Conversations \(1\)/);
  assert.match((await t.call('/admin/inbox?c=' + emmaId + '&rt=notes')).body, /Called, wants a demo/);
  await form('/admin/inbox/c/' + emmaId + '/resolve', { back: '/admin/inbox' });
  assert.match((await t.call('/admin/inbox')).body, /Conversations \(1\)/);
  assert.match((await t.call('/admin/inbox?tab=all')).body, /Conversations \(2\)/);
});

test('Mail: the template renders as the recipient sees it, and scripts never get through', async () => {
  const p = await t.call('/admin/mail?to=emma@seaview.example'); assert.equal(p.status, 200);
  assert.match(p.body, /Recipient preview/); assert.match(p.body, /Product introduction \(host\)/); assert.match(p.body, /Hi Emma,/);
  const pv = await t.call('/admin/mail/preview', { body: { to: 'emma@seaview.example', subject: 'Hello {{first_name}}', heading: 'Big news', body: '<p>Hi {{first_name}}</p><script>alert(1)</script><p onclick="x()">ok</p>' } });
  assert.equal(pv.body.subject, 'Hello Emma'); assert.match(pv.body.html, /Big news/); assert.doesNotMatch(pv.body.html, /<script|onclick/);
});

test('Mail: save a draft, send a test to yourself, then send it', async () => {
  const base = { to: 'emma@seaview.example', from: 'Bookingbooster <hello@booking-booster.co.uk>', subject: 'A better way, {{first_name}}', heading: 'Take more direct bookings', body: '<p>Hi {{first_name}},</p><p>Here it is.</p>', attach: 'playbook' };
  const s = await form('/admin/mail/save', Object.assign({ act: 'save' }, base)); const id = s.headers.get('location').match(/d=([a-z0-9]+)/)[1];
  assert.match((await t.call('/admin/mail?f=drafts')).body, /Drafts \(1\)/);
  await form('/admin/mail/save', Object.assign({ act: 'test', id }, base));
  const test1 = await t.sql("SELECT subject, html FROM outbox WHERE recipient = 'host@example.co.uk' AND subject LIKE '[Test]%'");
  assert.equal(test1.length, 1); assert.match(test1[0].html, /direct-booking-playbook\.pdf/);
  const r = await form('/admin/mail/save', Object.assign({ act: 'send', id, from: 'Someone <x@gmail.com>' }, base, { from: 'Someone <x@gmail.com>' }));
  assert.match(r.headers.get('location'), /f=sent/);
  const sent = await t.sql("SELECT subject, meta FROM outbox WHERE recipient = 'emma@seaview.example'");
  assert.equal(sent.length, 1); assert.equal(sent[0].subject, 'A better way, Emma'); assert.match(sent[0].meta, /booking-booster\.co\.uk/, 'only our own from addresses');
  assert.match((await t.call('/admin/mail?f=drafts')).body, /Drafts \(0\)/, 'the draft is gone once sent');
  assert.match((await t.call('/admin/mail?f=sent')).body, /A better way, Emma/);
});

test('Mail: a scheduled email waits, then goes out once, from the background job', async () => {
  const at = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 16);
  const s = await form('/admin/mail/save', { act: 'schedule', at, to: 'mark@riverside.example', subject: 'Following up', heading: 'Hi', body: '<p>Hello</p>', from: 'Bookingbooster <hello@booking-booster.co.uk>' });
  assert.match(decodeURIComponent(s.headers.get('location')), /Scheduled for/);
  assert.match((await t.call('/admin/mail?f=scheduled')).body, /Following up/);
  assert.equal((await t.call('/admin/mail/run', { body: { at: Date.now() } })).body.sent, 0);
  assert.equal((await t.call('/admin/mail/run', { body: { at: Date.now() + 3 * 864e5 } })).body.sent, 1);
  assert.equal((await t.call('/admin/mail/run', { body: { at: Date.now() + 4 * 864e5 } })).body.sent, 0);
  assert.equal((await t.sql("SELECT count(*) AS n FROM outbox WHERE subject = 'Following up'"))[0].n, 1);
});

test('a scheduled email with signoff "none" goes out with only its own sign-off, not "Kind regards"', async () => {
  const d = { from: 'Bookingbooster <hello@booking-booster.co.uk>', to: 'mark@riverside.example', subject: 'Own sign-off', body: '<p>Hi Mark,</p><p>Best wishes,<br>Booking Booster</p>', style: 'plain', signoff: 'none', sendAt: Date.now() + 864e5, scheduledBy: 'test', updated: Date.now() };
  await t.sql("INSERT INTO kv (k, v) VALUES ('mail:draft:ownsign1', ?)", JSON.stringify(d));
  assert.equal((await t.call('/admin/mail/run', { body: { at: Date.now() + 2 * 864e5 } })).body.sent, 1);
  const o = (await t.sql("SELECT * FROM outbox WHERE subject = 'Own sign-off'"))[0]; const all = JSON.stringify(o);
  assert.match(all, /Best wishes/); assert.doesNotMatch(all, /Kind regards/);
});

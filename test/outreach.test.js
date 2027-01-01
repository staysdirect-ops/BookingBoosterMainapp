// Outreach sequences A and B for imported leads: inactive drafts that cannot send, and what they do once switched on.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');
const OUT = require('../server/outreach-emails');
const fakeSmtp = require('./smtp-fake');

const DAY = 864e5;
const resendMails = []; // outreach must never reach Resend
let mock, off, on, smtpSrv, mails;
const to = e => mails.filter(m => [].concat(m.to).includes(e));
const imp = (t, csv, source) => t.call('/admin/leads/import', { body: { csv, source } });
const enroll = (t, id, at) => t.call('/admin/leads/outreach/enroll', { body: { id, at } });
const runAt = (t, at) => t.call('/admin/leads/run', { body: { at } });
const idOf = async (t, email) => (await t.sql('SELECT id FROM leads WHERE email = ?', email))[0].id;

test('both sequences are inactive drafts in the code', () => {
  assert.deepEqual(Object.keys(OUT.series), ['outreach-a', 'outreach-b', 'company-test-a', 'company-test-b']);
  for (const k of ['outreach-a', 'outreach-b']) assert.strictEqual(OUT.series[k].active, false, OUT.series[k].name + ' must ship switched off');
  for (const k of ['company-test-a', 'company-test-b']) { const S = OUT.series[k]; assert.deepEqual(S.sources, [], k + ' takes no one by source'); assert.ok(S.leads.length && S.startAt, k + ' is a fixed list with a start time'); }
  assert.equal(OUT.series['company-test-a'].leads.length + OUT.series['company-test-b'].leads.length, 17, 'the 17 hosts the owner approved');
});

test('sequence A is 4 emails for scraped leads, B is 3 for Stays Direct and Contractor Stop, with the approved copy', () => {
  const A = OUT.series['outreach-a'], B = OUT.series['outreach-b'];
  assert.deepEqual(A.sources, ['scraped']); assert.deepEqual(B.sources, ['stays-direct', 'contractor-stop']);
  assert.deepEqual(A.steps.map(s => [s.key, s.day]), [['A1', 1], ['A2', 4], ['A3', 9], ['A4', 15]]);
  assert.deepEqual(B.steps.map(s => [s.key, s.day]), [['B1', 1], ['B2', 5], ['B3', 10]]);
  assert.deepEqual([...A.steps, ...B.steps].map(s => s.subject), ['{property_name}: bookings without the commission', 'What the £197 a month covers', 'Can a guest find {property_name} without a platform?', 'Shall I close this off?',
    'A booking site of your own, with no commission', 'Your guests, your list', 'Last note on this']);
  for (const s of A.steps) assert.match(s.body, /^Hi \{first_name\},\n\n/);
  for (const s of B.steps) assert.match(s.body, /^\{greeting\},\n\n/);
  for (const s of [...A.steps, ...B.steps]) { assert.match(s.body, /\{link\}/); assert.match(s.body, /\{sender_name\}/); }
  assert.match(B.steps[0].body, /signed up as a host with \{brand\} and said you were happy to hear about services for hosts\./);
  assert.match(B.steps[0].body, /£197 a month including VAT for up to 3 homes/);
  assert.doesNotMatch(B.steps[0].body + B.steps[0].subject, /\{property_name\}/, 'the host lists have no property names');
  assert.equal(OUT.forSource('scraped'), 'outreach-a'); assert.equal(OUT.forSource('stays-direct'), 'outreach-b'); assert.equal(OUT.forSource('contractor-stop'), 'outreach-b'); assert.equal(OUT.forSource('website'), null);
  assert.deepEqual(OUT.BRANDS, { 'stays-direct': 'Stays Direct', 'contractor-stop': 'Contractor Stop' });
  assert.equal(OUT.SENDER, 'Faster Software Group trading as Booking Booster');
});

test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { try { resendMails.push(JSON.parse(raw)); } catch (_) {} s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"id":"m_' + resendMails.length + '"}'); }); }).listen(0);
  smtpSrv = fakeSmtp(); mails = smtpSrv.mails; await new Promise(r => smtpSrv.server.listening ? r() : smtpSrv.server.once('listening', r));
  const env = { RESEND_API_KEY: 're_test_fake', EMAIL_API_BASE: 'http://localhost:' + mock.address().port, ADMIN_EMAILS: 'host@example.co.uk', ALLOW_TEST_CLOCK: '1',
    SALES_MAILBOXES: JSON.stringify([{ user: 'jay@getbookingbooster.example', pass: 'p1', name: 'Jay Smith' }, { user: 'jay@trybookingbooster.example', pass: 'p2', name: 'Jay Smith' }]),
    SALES_SMTP_HOST: '127.0.0.1', SALES_SMTP_PORT: String(smtpSrv.port()), SALES_SMTP_PLAIN: '1', SALES_RAMP_START: '2026-01-01', SALES_GAP_MIN: '0', SALES_ANY_HOUR: '1' };
  off = await start(env); await off.signup();
  on = await start(Object.assign({ OUTREACH_TEST_ON: 'outreach-a,outreach-b,company-test-a,company-test-b', COMPANY_NUMBER: '12345678', COMPANY_ADDRESS: '1 Test Street, Bude EX23 8AA' }, env)); await on.signup();
});
test.after(() => { off.stop(); on.stop(); mock.close(); smtpSrv.close(); });
test.after(() => assert.equal(resendMails.filter(m => /\/u\/lead\//.test(m.text || '')).length, 0, 'no outreach email ever went through Resend'));

test('while inactive nobody can be enrolled, and a row put there by hand still sends nothing', async () => {
  await imp(off, 'Business name,Town,Email,Contact name\nGull Cottage,Whitby,gull@example.co.uk,Ann Lee\n', 'scraped');
  const id = await idOf(off, 'gull@example.co.uk');
  const r = await enroll(off, id);
  assert.equal(r.body.error, 'This outreach series is an inactive draft'); assert.equal(r.body.seq, 'outreach-a');
  assert.equal((await off.sql('SELECT count(*)::int AS n FROM lead_seq'))[0].n, 0);
  await off.sql("INSERT INTO kv (k, v) VALUES ('outreach-settings', ?)", JSON.stringify({ link: 'https://booking-booster.co.uk/demo', sender_name: 'Jay', company_footer: 'Registered in England' }));
  await off.sql("INSERT INTO lead_seq (lead_id, seq, idx, status, next_at, sent, vars, updated_at) VALUES (?, 'outreach-a', 0, 'active', NULL, '{}', '{}', 1)", id);
  for (const d of [0, 1, 5, 20]) await runAt(off, Date.now() + d * DAY);
  await new Promise(r => setTimeout(r, 200));
  assert.equal(to('gull@example.co.uk').length, 0, 'nothing sent');
  assert.deepEqual((await off.sql('SELECT idx, status, sent FROM lead_seq WHERE lead_id = ?', id))[0], { idx: 0, status: 'active', sent: '{}' }, 'row untouched');
});

test('the template gallery shows every draft as inactive, merge fields in curly brackets, footer and unsubscribe link', async () => {
  const page = await off.call('/admin/emails');
  assert.match(page.body, /To imported leads: outreach sequences \(inactive drafts\)/);
  assert.equal((page.body.match(/Inactive draft, cannot send/g) || []).length, 9);
  for (const k of ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3']) {
    const seq = k[0] === 'A' ? 'outreach-a' : 'outreach-b';
    const r = await off.call('/admin/emails/out.' + seq + '.' + k + '/preview');
    assert.equal(r.status, 200, k + ' preview');
    const html = r.body;
    assert.match(html, /\{(first_name|greeting)\}/, k + ' keeps merge fields');
    assert.match(html, /\{company_footer\}/, k + ' has the footer placeholder');
    assert.match(html, /Unsubscribe in one click/, k + ' has the unsubscribe link');
    assert.match(html, /Faster Software Group trading as Booking Booster/, k + ' names the sender');
  }
});

test('switched on (test server only): held until every merge field has a value, then sent on schedule with brand, footer and unsubscribe', async () => {
  const now = Date.now();
  await imp(on, 'Property name,Town,Email,Contact name\nFell Barn,Keswick,fell@example.co.uk,Sam Hill\nNo Contact Name,Bath,nocontact@example.co.uk,\n', 'stays-direct');
  const id = await idOf(on, 'fell@example.co.uk');
  assert.deepEqual((await enroll(on, id, now)).body, { ok: true, seq: 'outreach-b' });
  assert.equal((await enroll(on, id, now)).body.error, 'Already on a series');
  await runAt(on, now + 60e3);
  assert.equal(to('fell@example.co.uk').length, 0, 'held: link, sender and footer not set yet');
  assert.equal((await on.sql('SELECT status FROM lead_seq WHERE lead_id = ?', id))[0].status, 'waiting');

  await on.sql("INSERT INTO kv (k, v) VALUES ('outreach-settings', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", JSON.stringify({ link: 'https://booking-booster.co.uk/demo', sender_name: 'Jay Smith', company_footer: 'Faster Software Group Ltd, registered in England' }));
  await runAt(on, now + 60e3);
  const b1 = await on.until(async () => to('fell@example.co.uk')[0]);
  assert.equal(b1.subject, 'A booking site of your own, with no commission');
  assert.match(b1.text, /^Hi Sam,\n\nYou are getting this because you signed up as a host with Stays Direct and/);
  assert.match(b1.text, /Nothing changes with your Stays Direct listing\./);
  assert.match(b1.text, /Have a look: https:\/\/booking-booster\.co\.uk\/demo\n\nJay Smith/);
  assert.match(b1.text, /Sent by Faster Software Group trading as Booking Booster\.\nFaster Software Group Ltd, registered in England\n\nUnsubscribe: \S+\/u\/lead\//);
  assert.doesNotMatch(b1.text + b1.html + b1.subject, /\{[a-z_]+\}/, 'no unfilled fields');
  assert.ok(b1.headers['List-Unsubscribe'], 'one-click unsubscribe header');

  await runAt(on, now + 3 * DAY); assert.equal(to('fell@example.co.uk').length, 1, 'B2 is day 5');
  await runAt(on, now + 5 * DAY - 36e5); assert.deepEqual(to('fell@example.co.uk').map(m => m.subject), ['A booking site of your own, with no commission', 'Your guests, your list']);
  const unsub = b1.text.match(/Unsubscribe: (\S+)/)[1].replace(/^https?:\/\/[^/]+/, '');
  await on.call(unsub, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' });
  await runAt(on, now + 12 * DAY);
  assert.equal(to('fell@example.co.uk').length, 2, 'nothing after unsubscribing');

  // a lead with no contact name is held rather than sent ", "
  const id2 = await idOf(on, 'nocontact@example.co.uk');
  await enroll(on, id2, now); await runAt(on, now + 60e3);
  assert.equal(to('nocontact@example.co.uk').length, 0);
  assert.deepEqual(JSON.parse((await on.sql('SELECT vars FROM lead_seq WHERE lead_id = ?', id2))[0].vars).missing, ['greeting']);

  // host-list contacts carry the host's own name and no property name: first name, or Hello for a business name
  await imp(on, 'Name,Email,Town\nsean Stephenson,sean@example.co.uk,Hull\nKinara Properties,kinara@example.co.uk,Solihull\n', 'contractor-stop');
  for (const [email, hi] of [['sean@example.co.uk', 'Hi Sean,'], ['kinara@example.co.uk', 'Hello,']]) {
    await enroll(on, await idOf(on, email), now); await runAt(on, now + 60e3);
    const m = await on.until(async () => to(email)[0]);
    assert.ok(m.text.startsWith(hi + '\n\nYou are getting this because you signed up as a host with Contractor Stop'), email + ': ' + m.text.slice(0, 80));
  }
});

test('phone-only leads and website leads cannot be enrolled', async () => {
  await imp(on, 'Name,Phone\nPhone Only,01632 960777\n', 'scraped');
  const pid = (await on.sql("SELECT id FROM leads WHERE phone = '+441632960777'"))[0].id;
  assert.equal((await enroll(on, pid)).body.error, 'No email address');
  await fetch(on.base + '/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'site@example.co.uk', page: 'contact' }) });
  assert.equal((await enroll(on, await idOf(on, 'site@example.co.uk'))).body.error, 'No outreach series for this source');
});

test('the approved company test: only the listed hosts, not before Monday 8am, weekdays 8am to 6pm, one email each', async () => {
  const A = OUT.series['company-test-a'], B = OUT.series['company-test-b'], a = A.leads[0], b = B.leads[0];
  const ins = (id, name, email) => on.sql("INSERT INTO leads (id, kind, email, name, source, data, created_at) VALUES (?, 'import', ?, ?, 'scraped', ?, 1)", id, email, name, JSON.stringify({ 'Business / property name': name, Town: 'Bude' }));
  await ins(a, 'Wheelwrights', 'enquiries@wheelwrights.example.co.uk'); await ins(b, 'Treworgans', 'enquiry@treworgans.example.co.uk'); await ins(99001, 'Not Listed', 'nope@example.co.uk');
  const n = () => mails.filter(m => /wheelwrights|treworgans|nope@/.test([].concat(m.to).join())).length;
  await runAt(on, A.startAt - 2 * 36e5); assert.equal((await on.sql('SELECT count(*)::int AS n FROM lead_seq WHERE lead_id IN (?, ?)', a, b))[0].n, 0, 'nobody enrolled early');
  await runAt(on, A.startAt - 30 * 6e4); await new Promise(r => setTimeout(r, 200)); assert.equal(n(), 0, 'nothing before 8am Monday');
  await runAt(on, A.startAt + 6e4);
  const m = await on.until(async () => to('enquiries@wheelwrights.example.co.uk')[0]);
  assert.equal(m.subject, 'Wheelwrights: can guests book you in one go?');
  assert.match(m.text, /^Hello,\n\nI was looking at Wheelwrights in Bude\./);
  assert.match(m.text, /Unsubscribe: \S+\/u\/lead\//); assert.doesNotMatch(m.text + m.subject, /\{[a-z_]+\}/);
  assert.equal(to('enquiry@treworgans.example.co.uk').length, 0, 'group B starts at 9:30');
  await runAt(on, B.startAt + 9 * 36e5); await new Promise(r => setTimeout(r, 200)); // 6:30pm: after hours
  assert.equal(to('enquiry@treworgans.example.co.uk').length, 0, 'not after 6pm');
  await runAt(on, B.startAt + 24 * 36e5);
  assert.equal((await on.until(async () => to('enquiry@treworgans.example.co.uk')[0])).subject, 'Treworgans: more direct bookings from Google and AI search');
  await runAt(on, B.startAt + 26 * 36e5); await new Promise(r => setTimeout(r, 200));
  assert.equal(to('enquiries@wheelwrights.example.co.uk').length + to('enquiry@treworgans.example.co.uk').length, 2, 'one email each, no follow-ups');
  assert.equal(to('nope@example.co.uk').length, 0, 'hosts not on the list get nothing');
  assert.match(m.text, /company number 12345678\. Registered office: 1 Test Street/, 'the footer names the company number and registered office');
  assert.match(m.text, /How we use your details: \S+\/privacy/);
});

test('the company test is paused, and when switched on skips bank holidays', async () => {
  const B = OUT.series['company-test-b'], c = B.leads[1];
  await off.sql("INSERT INTO leads (id, kind, email, name, source, data, created_at) VALUES (?, 'import', ?, ?, 'scraped', ?, 1)", c, 'info@nodetails.example.co.uk', 'No Details', JSON.stringify({ 'Business / property name': 'No Details', Town: 'Bude' }));
  await runAt(off, Date.UTC(2026, 11, 29, 10, 0)); await new Promise(r => setTimeout(r, 300));
  assert.equal(to('info@nodetails.example.co.uk').length, 0, 'paused in the code (Resend bans cold email): nothing sends');
  assert.equal((await off.sql('SELECT count(*)::int AS n FROM lead_seq WHERE lead_id = ?', c))[0].n, 0, 'and nobody is enrolled');
  await on.sql("INSERT INTO leads (id, kind, email, name, source, data, created_at) VALUES (?, 'import', ?, ?, 'scraped', ?, 1)", c, 'info@holiday.example.co.uk', 'Holiday Test', JSON.stringify({ 'Business / property name': 'Holiday Test', Town: 'Bude' }));
  await runAt(on, Date.UTC(2026, 11, 28, 10, 0)); await new Promise(r => setTimeout(r, 300));
  assert.equal(to('info@holiday.example.co.uk').length, 0, 'nothing on the Monday 28 December bank holiday');
  await runAt(on, Date.UTC(2026, 11, 29, 10, 0));
  assert.ok(await on.until(async () => to('info@holiday.example.co.uk')[0]), 'sends on Tuesday 29 December');
});

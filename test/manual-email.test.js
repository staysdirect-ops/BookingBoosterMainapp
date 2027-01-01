// Emailing any contact by hand from /admin/mail: imported hosts included, opt-outs and Do not contact never,
// imported hosts only from the sales mailboxes (never Resend), with an unsubscribe link that really works.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');
const fakeSmtp = require('./smtp-fake');

const mk = t => ({
  form: (p, o) => t.call(p, { body: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } }),
  lead: async (kind, email, name, source, data) => (await t.sql('INSERT INTO leads (kind, email, name, source, data, created_at, has_email) VALUES (?, ?, ?, ?, ?, ?, 1) RETURNING id', kind, email, name, source, JSON.stringify(data || {}), Date.now()))[0].id,
  outbox: async to => t.sql('SELECT recipient, status, provider, html, body FROM outbox WHERE lower(recipient) = lower(?)', to),
  admin: () => t.sql("INSERT INTO kv (k, v) VALUES ('config:admins', 'host@example.co.uk') ON CONFLICT (k) DO UPDATE SET v = excluded.v"),
});
const msgOf = (o, to) => Object.assign({ act: 'send', from: 'Bookingbooster <hello@booking-booster.co.uk>', to, subject: 'Hello {{first_name}}', heading: 'Hi', body: '<p>Hi {{first_name}}, a quick note.</p>' }, o || {});

test.describe('without sales mailboxes', () => {
  let t, h;
  test.before(async () => { t = await start({ ALLOW_TEST_CLOCK: '1' }); h = mk(t); await t.signup(); await h.admin();
    await h.lead('contact', 'warm@ours.example', 'Wendy Warm', 'website', { message: 'Tell me more' });
    await h.lead('import', 'cold@list.example', 'Colin Cold', 'file-upload-1', {});
    await h.lead('import', 'held@list.example', 'Hattie Held', 'file-upload-1', { outreach_hold: 'consent not confirmed' });
    await h.lead('import', 'dnc@list.example', 'Dan Nocontact', 'file-upload-1', { 'Outreach status': 'Do not contact' });
    await h.lead('contact', 'gone@ours.example', 'Gina Gone', 'website', {});
    await t.sql('INSERT INTO lead_optout (email, at) VALUES (?, ?)', 'gone@ours.example', Date.now());
  });
  test.after(() => t.stop());

  test('any contact can be opened in the composer, imported hosts included', async () => {
    const r = await t.call('/admin/mail?to=cold@list.example'); assert.equal(r.status, 200);
    assert.match(r.body, /Colin Cold/, 'the contact panel knows imported hosts');
    assert.match(r.body, /<option value="cold@list\.example">Colin Cold/, 'imported hosts are in the To suggestions');
    assert.match(r.body, /sales mailboxes, which are not set up yet/);
    assert.match(r.body, /value="send" disabled/, 'Send is switched off with the reason');
  });

  test('a person who contacted us is emailed from the team address', async () => {
    const r = await h.form('/admin/mail/save', msgOf({}, 'warm@ours.example')); assert.equal(r.status, 302);
    assert.match(decodeURIComponent(r.headers.get('location')), /f=sent/);
    const o = await h.outbox('warm@ours.example'); assert.equal(o.length, 1); assert.equal(o[0].provider, 'test-outbox');
    assert.match(o[0].html, /Hi Wendy/);
  });

  test('an imported host is not emailed while the sales mailboxes are missing, and the owner is told why', async () => {
    const r = await h.form('/admin/mail/save', msgOf({}, 'cold@list.example'));
    assert.match(decodeURIComponent(r.headers.get('location')), /err=Not sent\. Colin Cold is an imported host.*not set up yet/);
    assert.equal((await h.outbox('cold@list.example')).length, 0, 'nothing written, nothing through Resend');
  });

  test('opted out, Do not contact and on-hold contacts are never emailed, by send or schedule', async () => {
    for (const [to, why] of [['gone@ours.example', /unsubscribed/], ['dnc@list.example', /Do not contact/], ['held@list.example', /on hold/]]) {
      const r = await h.form('/admin/mail/save', msgOf({}, to)); assert.match(decodeURIComponent(r.headers.get('location')), why);
      const at = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 16);
      const s = await h.form('/admin/mail/save', msgOf({ act: 'schedule', at }, to)); assert.match(decodeURIComponent(s.headers.get('location')), /Not scheduled/);
      assert.equal((await h.outbox(to)).length, 0, to);
    }
    assert.match((await t.call('/admin/mail?to=gone@ours.example')).body, /Gina Gone unsubscribed on/);
  });

  test('a test to yourself still works whoever the draft is for', async () => {
    const r = await h.form('/admin/mail/save', msgOf({ act: 'test' }, 'dnc@list.example'));
    assert.match(decodeURIComponent(r.headers.get('location')), /Test saved to the outbox/);
  });
});

test.describe('with sales mailboxes', () => {
  let t, h, srv;
  test.before(async () => {
    srv = fakeSmtp(); await new Promise(r => srv.server.listening ? r() : srv.server.once('listening', r));
    t = await start({ ALLOW_TEST_CLOCK: '1', SALES_MAILBOXES: JSON.stringify([{ user: 'jay@getbookingbooster.example', pass: 'p1', name: 'Jay Smith' }]),
      SALES_SMTP_HOST: '127.0.0.1', SALES_SMTP_PORT: String(srv.port()), SALES_SMTP_PLAIN: '1', SALES_RAMP_START: '2026-01-01', SALES_GAP_MIN: '0', SALES_ANY_HOUR: '1' });
    h = mk(t); await t.signup(); await h.admin();
    await h.lead('import', 'cold@list.example', 'Colin Cold', 'file-upload-1', {});
  });
  test.after(() => { t.stop(); srv.server.close(); });

  test('an imported host is emailed from the sales mailbox with an unsubscribe link that works', async () => {
    assert.match((await t.call('/admin/mail?to=cold@list.example')).body, /goes from the sales mailbox jay@getbookingbooster\.example/);
    const cc = await h.form('/admin/mail/save', msgOf({ cc: 'someone@else.example' }, 'cold@list.example'));
    assert.match(decodeURIComponent(cc.headers.get('location')), /Cc is not available/);
    const r = await h.form('/admin/mail/save', msgOf({}, 'cold@list.example'));
    assert.match(decodeURIComponent(r.headers.get('location')), /from the sales mailbox jay@getbookingbooster\.example/);
    const o = await h.outbox('cold@list.example'); assert.equal(o.length, 1); assert.equal(o[0].provider, 'sales-smtp'); assert.equal(o[0].status, 'sent');
    assert.equal(srv.mails.length, 1); assert.match(srv.mails[0].html, /Hi Colin/); assert.match(srv.mails[0].html, /Unsubscribe/);
    assert.match(srv.mails[0].headers['List-Unsubscribe'] || '', /\/u\/lead\//);
    const u = srv.mails[0].text.match(/Unsubscribe: (\S+)/)[1].replace(/^https?:\/\/[^/]+/, '');
    assert.equal((await t.call(u, { method: 'POST', body: '' })).status, 200);
    const again = await h.form('/admin/mail/save', msgOf({}, 'cold@list.example'));
    assert.match(decodeURIComponent(again.headers.get('location')), /unsubscribed/, 'after unsubscribing they cannot be emailed');
    assert.equal(srv.mails.length, 1);
    assert.match((await t.call('/admin/mail?f=sent')).body, /cold@list\.example/, 'the email shows in Sent');
  });
});

test('the Leads page has an Email button on each contact with an address', async () => {
  const t = await start({ ALLOW_TEST_CLOCK: '1' }); const h = mk(t);
  try { await t.signup(); await h.admin(); await h.lead('import', 'cold@list.example', 'Colin Cold', 'file-upload-1', {});
    assert.match((await t.call('/admin/leads')).body, /href="\/admin\/mail\?to=cold%40list\.example"/);
  } finally { t.stop(); }
});

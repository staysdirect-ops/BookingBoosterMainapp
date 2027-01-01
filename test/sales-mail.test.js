// Sales mailboxes: outreach goes by SMTP from the sales domains, never Resend, with a warm-up ramp, daily caps,
// spacing and UK business hours.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const salesMail = require('../server/sales-mail');
const messaging = require('../server/messaging');
const smtp = require('../server/smtp');
const fakeSmtp = require('./smtp-fake');

// a tiny stand-in for the database: just the outbox and the do-not-email list
function fakeDb() {
  const outbox = [], suppress = {};
  return {
    outbox, suppress,
    prepare(sql) {
      return {
        async run(...a) {
          if (/^INSERT INTO outbox/.test(sql)) { const [workspace_id, channel, recipient, subject, body, html, status, provider, meta, created_at] = a; outbox.push({ id: outbox.length + 1, workspace_id, channel, recipient, subject, body, html, status, provider, meta, created_at }); return { lastInsertRowid: outbox.length, changes: 1 }; }
          if (/^UPDATE outbox SET status = \?, provider_id = \?, error = \? WHERE/.test(sql)) { const r = outbox[a[3] - 1]; Object.assign(r, { status: a[0], provider_id: a[1], error: a[2] }); return { changes: 1 }; }
          return { changes: 0 };
        },
        async get(x) { return /email_suppress/.test(sql) ? (suppress[x] ? { reason: suppress[x] } : undefined) : undefined; },
        async all() { return /provider = 'sales-smtp'/.test(sql) ? outbox.filter(r => r.provider === 'sales-smtp' && ['sent', 'sending'].includes(r.status)).slice().reverse() : []; },
      };
    },
  };
}
const boxes = [{ user: 'jay@getbookingbooster.example', pass: 'p1', name: 'Jay Smith' }, { user: 'jay@trybookingbooster.example', pass: 'p2', name: 'Jay Smith' }, { user: 'jay@joinbookingbooster.example', pass: 'p3', name: 'Jay Smith' }];
const cfgFor = (sales, extra) => Object.assign({ baseUrl: 'http://x', company: { name: 'Test Ltd' }, email: { provider: 'resend', resendKey: 're_x', apiBase: 'http://127.0.0.1:9' }, sales }, extra);
const uk = (d, h, m) => Date.parse(d + 'T' + String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0') + ':00Z'); // January: UK time is UTC

test('SALES_MAILBOXES is read as JSON, and bad entries are dropped', () => {
  assert.deepEqual(salesMail.parseMailboxes(JSON.stringify([{ user: ' Jay@Get.example ', pass: 'x' }, { user: 'nope', pass: 'x' }, { user: 'a@b.example' }])), [{ user: 'jay@get.example', pass: 'x', name: '' }]);
  assert.deepEqual(salesMail.parseMailboxes('not json'), []); assert.deepEqual(salesMail.parseMailboxes(''), []);
});

test('warm-up ramp: nothing before the start date, then 10, 20 and 30 a day per mailbox', () => {
  const s = salesMail(fakeDb(), cfgFor({ mailboxes: boxes, rampStart: '2027-01-11', dailyMax: 30 }));
  assert.equal(s.capFor(uk('2027-01-08', 10)), 0);
  assert.equal(s.capFor(uk('2027-01-11', 8)), 10); assert.equal(s.capFor(uk('2027-01-17', 12)), 10);
  assert.equal(s.capFor(uk('2027-01-18', 8)), 20); assert.equal(s.capFor(uk('2027-01-25', 8)), 30); assert.equal(s.capFor(uk('2027-03-01', 8)), 30);
  assert.equal(salesMail(fakeDb(), cfgFor({ mailboxes: boxes })).capFor(uk('2027-02-01', 10)), 0, 'no start date: nothing sends');
});

test('sending hours: UK weekdays 8am to 6pm, never on a bank holiday', () => {
  const s = salesMail(fakeDb(), cfgFor({ mailboxes: boxes, rampStart: '2027-01-11' }));
  assert.equal(s.openNow(uk('2027-01-11', 7, 59)), false); assert.equal(s.openNow(uk('2027-01-11', 8)), true); assert.equal(s.openNow(uk('2027-01-11', 17, 59)), true); assert.equal(s.openNow(uk('2027-01-11', 18)), false);
  assert.equal(s.openNow(uk('2027-01-09', 10)), false, 'Saturday'); assert.equal(s.openNow(uk('2027-01-01', 10)), false, 'New Year bank holiday');
  assert.equal(s.openNow(Date.parse('2027-06-01T07:30:00Z')), true, '8:30am BST');
});

test('each recipient always gets the same mailbox, and the three share the load', () => {
  const s = salesMail(fakeDb(), cfgFor({ mailboxes: boxes }));
  assert.equal(s.pick('Host@Example.co.uk').user, s.pick('host@example.co.uk').user);
  const used = new Set(); for (let i = 0; i < 60; i++) used.add(s.pick('host' + i + '@example.co.uk').user);
  assert.equal(used.size, 3);
});

test('SMTP: logs in, sends text and HTML with a one-click unsubscribe header, and reports a refused login', async () => {
  const srv = fakeSmtp({ badPass: 'wrong' }); await new Promise(r => srv.server.once('listening', r));
  const conn = { host: '127.0.0.1', port: srv.port(), secure: false, user: 'jay@getbookingbooster.example', pass: 'p1' };
  const reply = await smtp.send(conn, { from: 'Jay Smith <jay@getbookingbooster.example>', to: 'host@example.co.uk', subject: 'Fell Barn: £197 a month', text: 'Hello.\n.\nA line with a dot.', html: '<p>Hello</p>',
    headers: { 'List-Unsubscribe': '<https://booking-booster.co.uk/u/lead/x>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
  assert.match(reply, /^250/);
  const m = srv.mails[0];
  assert.deepEqual(m.to, ['host@example.co.uk']); assert.equal(m.from, 'jay@getbookingbooster.example'); assert.equal(m.user, 'jay@getbookingbooster.example');
  assert.equal(m.subject, 'Fell Barn: £197 a month'); assert.equal(m.text, 'Hello.\n.\nA line with a dot.'); assert.equal(m.html, '<p>Hello</p>');
  assert.equal(m.headers['List-Unsubscribe'], '<https://booking-booster.co.uk/u/lead/x>'); assert.equal(m.headers.From, 'Jay Smith <jay@getbookingbooster.example>');
  await assert.rejects(smtp.send(Object.assign({}, conn, { pass: 'wrong' }), { from: conn.user, to: 'host@example.co.uk', subject: 'x', text: 'x' }), e => e.status === 535);
  srv.close();
});

test('messaging: via sales never touches Resend, keeps caps and spacing, and holds when no mailbox is set up', async () => {
  const srv = fakeSmtp(); await new Promise(r => srv.server.once('listening', r));
  let resendCalls = 0; const realFetch = global.fetch; global.fetch = async () => { resendCalls++; throw new Error('Resend must not be called'); };
  try {
    // not set up: deferred, nothing written, nothing sent
    const none = messaging(fakeDb(), cfgFor({ mailboxes: [] }));
    const r0 = await none.sendEmail({ to: 'a@example.co.uk', subject: 's', text: 't', via: 'sales', at: uk('2027-01-11', 10) });
    assert.equal(r0.ok, false); assert.equal(r0.deferred, true); assert.match(r0.error, /not set up/);

    const db = fakeDb();
    const msg = messaging(db, cfgFor({ mailboxes: [boxes[0]], host: '127.0.0.1', port: srv.port(), secure: false, rampStart: '2027-01-11', dailyMax: 30, gapMin: 3 }));
    const send = (to, at) => msg.sendEmail({ to, subject: 'Hi', text: 'Hello', from: 'hello@booking-booster.co.uk', replyTo: 'help@booking-booster.co.uk', unsubscribeUrl: 'https://x/u/lead/1', via: 'sales', at });
    assert.match((await send('a@example.co.uk', uk('2027-01-08', 10))).error, /has not started/, 'before the ramp starts');
    assert.match((await send('a@example.co.uk', uk('2027-01-11', 7))).error, /Outside sending hours/);
    const ok = await send('a@example.co.uk', uk('2027-01-11', 9));
    assert.equal(ok.ok, true); assert.equal(ok.mailbox, 'jay@getbookingbooster.example');
    assert.equal(srv.mails[0].headers.From, 'Jay Smith <jay@getbookingbooster.example>', 'sent as the mailbox, not the Resend address');
    assert.equal(srv.mails[0].headers['Reply-To'], undefined, 'replies come back to the mailbox');
    assert.match((await send('b@example.co.uk', uk('2027-01-11', 9, 2))).error, /Spacing/, '3 minutes between sends');
    // fill the first-week cap of 10
    for (let i = 1; i < 10; i++) assert.equal((await send('h' + i + '@example.co.uk', uk('2027-01-11', 10, i * 4))).ok, true);
    assert.match((await send('h11@example.co.uk', uk('2027-01-11', 15))).error, /Daily limit reached .*\(10\)/);
    assert.equal((await send('h11@example.co.uk', uk('2027-01-12', 9))).ok, true, 'a new day');
    assert.equal(srv.mails.length, 11); assert.equal(db.outbox.filter(r => r.status === 'sent' && r.provider === 'sales-smtp').length, 11);
    // the do-not-email list still applies
    db.suppress['x@example.co.uk'] = 'complaint';
    assert.equal((await send('x@example.co.uk', uk('2027-01-12', 11))).suppressed, 'complaint'); assert.equal(srv.mails.length, 11);
    assert.equal(resendCalls, 0);
  } finally { global.fetch = realFetch; srv.close(); }
});

test('every outreach series sends through the sales mailboxes', () => {
  const OUT = require('../server/outreach-emails');
  for (const [k, S] of Object.entries(OUT.series)) assert.equal(S.via, 'sales', k);
});

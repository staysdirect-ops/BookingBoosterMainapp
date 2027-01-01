// Team campaigns to imported host-list leads go from the sales mailboxes, never Resend, at the mailbox pace;
// leads who opted in on our own forms still get theirs through Resend.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');
const fakeSmtp = require('./smtp-fake');

const resend = [];
let mock, t, smtp;
const form = (p, o) => t.call(p, { body: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });

test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { try { resend.push(JSON.parse(raw)); } catch (_) {} s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"id":"m_' + resend.length + '"}'); }); }).listen(0);
  smtp = fakeSmtp(); await new Promise(r => smtp.server.listening ? r() : smtp.server.once('listening', r));
  t = await start({ RESEND_API_KEY: 're_test_fake', EMAIL_API_BASE: 'http://localhost:' + mock.address().port, ADMIN_EMAILS: 'host@example.co.uk', ALLOW_TEST_CLOCK: '1',
    SALES_MAILBOXES: JSON.stringify([{ user: 'jay@getbookingbooster.example', pass: 'p1', name: 'Jay Smith' }]), SALES_SMTP_HOST: '127.0.0.1', SALES_SMTP_PORT: String(smtp.port()), SALES_SMTP_PLAIN: '1',
    SALES_RAMP_START: '2026-01-01', SALES_GAP_MIN: '3', SALES_ANY_HOUR: '1' });
  await t.signup();
});
test.after(() => { t.stop(); mock.close(); smtp.close(); });

test('imported leads go by the sales mailbox, one per gap; opted-in leads by Resend; the rest wait, not fail', async () => {
  for (const [id, email, kind] of [[91001, 'barn@hostlist.example', 'import'], [91002, 'mill@hostlist.example', 'import'], [91003, 'optin@example.co.uk', 'form']]) {
    await t.sql("INSERT INTO leads (id, kind, email, name, source, data, created_at) VALUES (?, ?, ?, 'Pat Lee', 'stays-direct', '{}', 1)", id, kind, email);
    await t.sql("INSERT INTO lead_seq (lead_id, seq, idx, status, next_at, sent, vars, updated_at) VALUES (?, 'fee', 9, 'done', NULL, '{}', '{}', 1)", id);
  }
  let r = await form('/admin/campaigns/new', { then: '1', name: 'January news', audience: 'leads:all', subject: 'January at Booking Booster', body: 'Hi {{first_name}},\n\nNews for the new year.' });
  const id = (await t.sql("SELECT k FROM kv WHERE k LIKE 'campaign:c-%'"))[0].k.slice(9);
  r = await form('/admin/campaigns/' + id + '/test', {});
  const page = await t.call('/admin/campaigns/' + id);
  const n = +page.body.match(/Type (\d+) to confirm/)[1];
  assert.equal(n, 3);
  r = await form('/admin/campaigns/' + id + '/send', { confirm: String(n) });
  const viaResend = resend.filter(m => m.subject === 'January at Booking Booster').map(m => [].concat(m.to)[0]);
  const viaSmtp = smtp.mails.filter(m => m.subject === 'January at Booking Booster');
  assert.deepEqual(viaResend, ['optin@example.co.uk'], 'only the opted-in lead goes through Resend');
  assert.equal(viaSmtp.length, 1, 'one imported lead now; the other waits 3 minutes for the same mailbox');
  assert.ok(/hostlist\.example/.test(viaSmtp[0].to[0])); assert.equal(viaSmtp[0].user, 'jay@getbookingbooster.example');
  assert.ok(viaSmtp[0].headers['List-Unsubscribe'], 'one-click unsubscribe');
  const s = JSON.parse((await t.sql('SELECT v FROM kv WHERE k = ?', 'campaign:' + id))[0].v);
  assert.equal(s.status, 'sending', 'still sending: the waiting lead is not a failure');
  assert.deepEqual(s.failed, {});
  assert.equal(Object.keys(s.sent).length, 2);
});

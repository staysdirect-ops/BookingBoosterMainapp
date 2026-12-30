// Email sending health (/admin/sending) against a stand-in Resend API: pasting the key sets up the domains and the
// signed webhook, held emails can be released, bounces and spam complaints fill the do-not-email list, and temporary
// errors are retried instead of lost.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const start = require('./harness');

const SECRET = 'whsec_' + Buffer.from('a-test-signing-secret-32-bytes!!').toString('base64');
const mails = [], domains = [], hooks = [], patched = [];
let failNext = 0, nextId = 1, mock, t;

test.before(async () => {
  mock = http.createServer((q, s) => {
    let raw = ''; q.on('data', c => raw += c); q.on('end', () => {
      const j = raw ? JSON.parse(raw) : {}, out = (code, o) => { s.writeHead(code, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)); };
      if (q.headers.authorization !== 'Bearer re_full_access_key_123') return out(401, { name: 'validation_error', message: 'API key is invalid' });
      if (q.url === '/emails') { if (failNext > 0) { failNext--; return out(503, { message: 'Service unavailable' }); } const id = 'em_' + nextId++; mails.push(Object.assign({ id }, j)); return out(200, { id }); }
      if (q.url === '/domains' && q.method === 'GET') return out(200, { data: domains.map(d => ({ id: d.id, name: d.name, status: d.status })) });
      if (q.url === '/domains' && q.method === 'POST') { const d = { id: 'dom_' + (domains.length + 1), name: j.name, status: 'not_started', region: j.region, records: [{ record: 'DKIM', type: 'TXT', name: 'resend._domainkey', value: 'p=MIGf', status: 'not_started', ttl: 'Auto' }, { record: 'SPF', type: 'MX', name: 'send', value: 'feedback-smtp.eu-west-1.amazonses.com', priority: 10, status: 'not_started', ttl: 'Auto' }] }; domains.push(d); return out(200, d); }
      let m;
      if ((m = q.url.match(/^\/domains\/([^/]+)$/))) return out(200, domains.find(d => d.id === m[1]));
      if ((m = q.url.match(/^\/domains\/([^/]+)\/verify$/))) return out(200, { object: 'domain', id: m[1] });
      if (q.url === '/webhooks' && q.method === 'GET') return out(200, { data: hooks.map(h => ({ id: h.id, endpoint: h.endpoint })) });
      if (q.url === '/webhooks' && q.method === 'POST') { const h = { id: 'wh_1', endpoint: j.endpoint, events: j.events, signing_secret: SECRET }; hooks.push(h); return out(200, { object: 'webhook', id: h.id, signing_secret: SECRET }); }
      if ((m = q.url.match(/^\/webhooks\/([^/]+)$/)) && q.method === 'PATCH') { const h = hooks.find(h => h.id === m[1]); h.endpoint = j.endpoint; patched.push(j); return out(200, { object: 'webhook', id: h.id }); }
      if ((m = q.url.match(/^\/webhooks\/([^/]+)$/))) return out(200, hooks.find(h => h.id === m[1]));
      out(404, { message: 'not found' });
    });
  }).listen(0);
  t = await start({ EMAIL_API_BASE: 'http://localhost:' + mock.address().port, ALLOW_TEST_CLOCK: '1' });
  await t.signup(); // made while sending is off: the welcome email is held
  await t.sql("INSERT INTO kv (k, v) VALUES ('config:admins', 'host@example.co.uk') ON CONFLICT (k) DO UPDATE SET v = excluded.v");
});
test.after(() => { t.stop(); mock.close(); });

const form = (p, o) => t.call(p, { body: o instanceof URLSearchParams ? o.toString() : new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: t.base } });
function signed(body, secret = SECRET) {
  const raw = JSON.stringify(body), id = 'msg_' + crypto.randomBytes(4).toString('hex'), ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(id + '.' + ts + '.' + raw).digest('base64');
  return fetch(t.base + '/webhooks/resend', { method: 'POST', headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': 'v1,' + sig }, body: raw });
}

test('before a key, the page says email is off with the held email listed', async () => {
  const page = await t.call('/admin/sending'); assert.equal(page.status, 200);
  assert.match(page.body, /No email goes out until this is connected/);
  assert.match(page.body, /Welcome to Bookingbooster/, 'the held welcome email is listed');
  assert.match((await t.call('/admin')).body, /href="\/admin\/sending"/, 'the overview links to it');
});

test('a wrong key is refused, a good one sets up both domains and the signed webhook', async () => {
  assert.match((await form('/admin/sending/key', { key: 'nope' })).body, /does not look like a Resend API key/);
  assert.match((await form('/admin/sending/key', { key: 're_wrong_key_9999999' })).body, /Resend did not accept that key/);
  const r = await form('/admin/sending/key', { key: 're_full_access_key_123' });
  assert.match(r.body, /Key saved and Resend set up/);
  assert.deepEqual(domains.map(d => d.name).sort(), ['booking-booster.co.uk', 'mail.booking-booster.co.uk']);
  assert.equal(hooks.length, 1); assert.equal(hooks[0].endpoint, t.base + '/webhooks/resend'); assert.ok(hooks[0].events.includes('email.bounced'));
  assert.match(r.body, /resend\._domainkey/, 'the DNS records to add are shown');
  const kv = (await t.sql("SELECT v FROM kv WHERE k = 'config:resend_key'"))[0];
  assert.ok(kv && !kv.v.includes('re_full_access_key_123'), 'the key is stored encrypted');
});

test('a webhook made for an old address is moved once and keeps its signing secret', async () => {
  const st = JSON.parse((await t.sql("SELECT v FROM kv WHERE k = 'config:resend'"))[0].v);
  assert.equal(st.hookUrl, t.base + '/webhooks/resend', 'the address it was made for is kept');
  st.hookUrl = 'https://old.example/webhooks/resend';
  await t.sql("UPDATE kv SET v = '" + JSON.stringify(st).replace(/'/g, "''") + "' WHERE k = 'config:resend'");
  await form('/admin/sending/verify', {});
  assert.deepEqual(patched, [{ endpoint: t.base + '/webhooks/resend' }]);
  await form('/admin/sending/verify', {});
  assert.equal(patched.length, 1, 'only once');
  const now = JSON.parse((await t.sql("SELECT v FROM kv WHERE k = 'config:resend'"))[0].v);
  assert.equal(now.webhookSecret, st.webhookSecret);
  assert.equal((await signed({ type: 'email.opened', data: {} })).status, 200, 'the same secret still signs');
});

test('the team sends themselves a test and releases the held welcome email', async () => {
  assert.match((await form('/admin/sending/test', {})).body, /Test sent to host@example\.co\.uk/);
  const held = await t.sql("SELECT id FROM outbox WHERE status = 'test' AND subject = 'Welcome to Bookingbooster'");
  assert.equal(held.length, 1);
  const before = mails.length;
  assert.match((await form('/admin/sending/release', new URLSearchParams([['id', String(held[0].id)], ['id', String(held[0].id)]]))).body, /1 sent/);
  assert.equal(mails.length, before + 1); assert.equal(mails[mails.length - 1].subject, 'Welcome to Bookingbooster');
  assert.equal((await t.sql('SELECT status FROM outbox WHERE id = $1', held[0].id))[0].status, 'sent');
  assert.match((await form('/admin/sending/release', { id: String(held[0].id) })).body, /0 sent, 1 could not be sent/, 'never sent twice');
});

test('unsigned or forged webhooks are refused', async () => {
  assert.equal((await fetch(t.base + '/webhooks/resend', { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await signed({ type: 'email.bounced', data: { to: ['x@example.co.uk'] } }, 'whsec_' + Buffer.from('wrong').toString('base64'))).status, 401);
});

test('a delivery is recorded, a hard bounce stops all email, a complaint stops marketing only', async () => {
  const last = mails[mails.length - 1];
  assert.equal((await signed({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: last.id, to: [last.to[0]] } })).status, 200);
  assert.equal((await t.sql('SELECT status FROM outbox WHERE provider_id = $1', last.id))[0].status, 'delivered');
  assert.equal((await signed({ type: 'email.opened', created_at: new Date().toISOString(), data: { email_id: last.id, to: [last.to[0]] } })).status, 200);
  const recent = (await t.call('/admin/sending')).body.split('Recent emails')[1] || '';
  assert.match(recent, new RegExp(last.to[0].replace(/[.]/g, '\\.'))); assert.match(recent, /Delivered/);
  assert.ok(!/Held, not sent|Nothing held/.test(recent.split('Problems')[0]), 'recent list sits on its own card');

  assert.equal((await signed({ type: 'email.bounced', data: { email_id: 'em_x', to: ['Gone@Example.co.uk'], bounce: { type: 'Permanent', subType: 'General', message: 'Mailbox does not exist' } } })).status, 200);
  assert.equal((await signed({ type: 'email.complained', data: { email_id: 'em_y', to: ['grumpy@example.co.uk'] } })).status, 200);
  const sup = await t.sql('SELECT email, reason FROM email_suppress ORDER BY email');
  assert.deepEqual(sup.map(x => x.email + ':' + x.reason), ['gone@example.co.uk:bounce', 'grumpy@example.co.uk:complaint']);
  assert.equal((await t.sql("SELECT count(*)::int AS n FROM lead_optout WHERE email = 'grumpy@example.co.uk'"))[0].n, 1, 'complainers leave the lead series');

  // a lead form to each: the team alert goes, but the bounced address is never emailed again
  const before = mails.length;
  await fetch(t.base + '/api/leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'feeleak', email: 'gone@example.co.uk', name: 'Gone' }) });
  await t.until(async () => (await t.sql("SELECT count(*)::int AS n FROM outbox WHERE recipient = 'gone@example.co.uk'"))[0].n > 0);
  assert.ok(!mails.slice(before).some(m => m.to[0] === 'gone@example.co.uk'), 'nothing sent to a hard bounce');
  const rows = await t.sql("SELECT status FROM outbox WHERE recipient = 'gone@example.co.uk'"); assert.ok(rows.every(r => r.status === 'suppressed'));
  const page = (await t.call('/admin/sending')).body;
  assert.match(page, /gone@example\.co\.uk/); assert.match(page, /Marked as spam/);
});

test('the team can add and remove someone by hand', async () => {
  assert.match((await form('/admin/sending/suppress', { email: 'stop@example.co.uk' })).body, /Added stop@example\.co\.uk/);
  assert.equal((await t.sql("SELECT reason FROM email_suppress WHERE email = 'stop@example.co.uk'"))[0].reason, 'manual');
  await form('/admin/sending/unsuppress', { email: 'stop@example.co.uk' });
  assert.equal((await t.sql("SELECT count(*)::int AS n FROM email_suppress WHERE email = 'stop@example.co.uk'"))[0].n, 0);
});

test('a temporary Resend error is retried by the background job, not lost or sent twice', async () => {
  failNext = 1; const before = mails.length;
  assert.match((await form('/admin/sending/test', {})).body, /will be retried/);
  const row = (await t.sql("SELECT id, status, meta FROM outbox WHERE subject = 'Test email from Bookingbooster' ORDER BY id DESC LIMIT 1"))[0];
  assert.equal(row.status, 'retry'); assert.equal(JSON.parse(row.meta).tries, 1);
  await t.sql("UPDATE outbox SET meta = replace(meta, '\"next\":', '\"was\":') WHERE id = $1", row.id); // due now
  await t.sql("INSERT INTO kv (k, v) VALUES ('config:jobs_key', 'k-test-123') ON CONFLICT (k) DO UPDATE SET v = excluded.v");
  assert.equal((await fetch(t.base + '/jobs/tick', { method: 'POST', headers: { 'x-jobs-key': 'k-test-123' } })).status, 200);
  await t.until(async () => (await t.sql('SELECT status FROM outbox WHERE id = $1', row.id))[0].status === 'sent');
  assert.equal((await t.sql('SELECT status FROM outbox WHERE id = $1', row.id))[0].status, 'sent');
  assert.equal(mails.length, before + 1, 'delivered exactly once');
});

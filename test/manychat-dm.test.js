// ManyChat conversations: every DM a flow posts to /webhooks/manychat/message shows in the Unified Inbox as one chat per
// contact (both sides), replies typed in the inbox go back through ManyChat's API, and the channel states tell the truth.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

const KEY = 'mc-test-secret-0123456789abcdef', sent = [];
let t, mock;
const form = (p, o) => t.call(p, { body: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const msg = (body, key) => fetch(t.base + '/webhooks/manychat/message', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, key === null ? {} : { 'x-manychat-key': key || KEY }), body: JSON.stringify(body) });
// ManyChat's "Full Contact Data" body, as an External Request sends it
const contact = (text, extra) => Object.assign({ id: '987654321', name: 'Jo Coast', first_name: 'Jo', ig_id: 555, ig_username: 'jocoast', last_input_text: text, custom_fields: {} }, extra || {});

test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { sent.push({ path: q.url, method: q.method, auth: q.headers.authorization, body: JSON.parse(raw || '{}') }); if (/9999999:/.test(q.headers.authorization || '')) { s.writeHead(401, { 'content-type': 'application/json' }); return s.end('{"status":"error","message":"Wrong token"}'); } s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"status":"success"}'); }); }).listen(0);
  t = await start({ MANYCHAT_SECRET: KEY, MANYCHAT_API_BASE: 'http://localhost:' + mock.address().port });
  await t.signup(); await t.sql('DELETE FROM leads');
  await t.sql("INSERT INTO kv (k, v) VALUES ('config:admins', 'host@example.co.uk') ON CONFLICT (k) DO UPDATE SET v = excluded.v");
});
test.after(() => { t.stop(); mock.close(); });

test('the message webhook needs the ManyChat key and a contact id', async () => {
  assert.equal((await msg(contact('hi'), null)).status, 401);
  assert.equal((await msg(contact('hi'), 'wrong-secret-0123456789abcdefgh')).status, 401);
  assert.equal((await msg({ last_input_text: 'hi' })).status, 400);
});

test('an Instagram DM becomes a conversation, with every message in order and no duplicates', async () => {
  assert.equal((await msg(contact('Hi, do you work with cottages in Cornwall?'))).status, 200);
  assert.equal((await msg(contact('Hi, do you work with cottages in Cornwall?'))).status, 200, 'ManyChat retrying is fine');
  await msg(contact('We have 3 homes'));
  const rows = await t.sql("SELECT kind, source, email, data FROM leads WHERE source = 'manychat'");
  assert.equal(rows.length, 1); assert.equal(rows[0].kind, 'manychat-chat'); assert.equal(rows[0].email, null);
  assert.equal((await t.sql('SELECT count(*)::int AS n FROM dm_messages'))[0].n, 2);
  const inbox = await t.call('/admin/inbox');
  assert.match(inbox.body, /Jo Coast/); assert.match(inbox.body, /Hi, do you work with cottages in Cornwall\?/);
  assert.match(inbox.body, /Instagram: Synced through ManyChat/);
  assert.match(inbox.body, /WhatsApp: WhatsApp is not connected in ManyChat/);
  const id = rows.length && (await t.sql("SELECT id FROM leads WHERE source = 'manychat'"))[0].id;
  const th = await t.call('/admin/inbox?c=' + id);
  assert.ok(th.body.indexOf('Cornwall') < th.body.indexOf('We have 3 homes'), 'oldest first');
});

test('a lead from a flow lands in the same conversation', async () => {
  const r = await fetch(t.base + '/webhooks/manychat', { method: 'POST', headers: { 'content-type': 'application/json', 'x-manychat-key': KEY }, body: JSON.stringify({ email: 'jo@coast.example', name: 'Jo Coast', guide: 'leak', channel: 'instagram', subscriber_id: '987654321' }) });
  assert.equal(r.status, 200);
  const dms = await t.sql("SELECT dir, text FROM dm_messages WHERE sub = '987654321' ORDER BY id");
  assert.equal(dms[dms.length - 1].dir, 'bot'); assert.match(dms[dms.length - 1].text, /Fee Leak Worksheet/);
});

test('replies from the inbox go back through ManyChat once the API key is saved', async () => {
  const id = (await t.sql("SELECT id FROM leads WHERE kind = 'manychat-chat'"))[0].id;
  let th = await t.call('/admin/inbox?c=' + id);
  assert.match(th.body, /Add the ManyChat API key to reply from here/);
  assert.equal((await form('/admin/manychat', { api_key: 'not a key' })).headers.get('location'), '/admin/manychat?api=bad');
  assert.equal((await form('/admin/manychat', { api_key: '9999999:abcdef0123456789abcdef0123456789' })).headers.get('location'), '/admin/manychat?api=refused', 'a key ManyChat refuses is not kept');
  assert.equal((await t.sql("SELECT count(*)::int AS n FROM kv WHERE k = 'config:manychat_api_key'"))[0].n, 0);
  assert.equal((await form('/admin/manychat', { api_key: '1234567:abcdef0123456789abcdef0123456789' })).headers.get('location'), '/admin/manychat?api=pushed');
  const push = sent.find(s => s.path === '/fb/page/setBotFieldByName' && /1234567:/.test(s.auth));
  assert.ok(push, 'the site key is put into ManyChat'); assert.deepEqual(push.body, { field_name: 'bb_webhook_key', field_value: KEY });
  assert.ok(sent.some(s => s.path === '/fb/page/getInfo' && s.method === 'GET'));
  th = await t.call('/admin/inbox?c=' + id);
  assert.match(th.body, /Write your Instagram reply to Jo/);
  const r = await form('/admin/inbox/c/' + id + '/reply', { text: 'Hi {{first_name}}, yes we do. Want a quick call?', via: 'instagram', act: 'send', back: '/admin/inbox?c=' + id });
  assert.match(r.headers.get('location'), /note=Sent%20on%20Instagram/);
  const call = sent.find(s => s.path === '/fb/sending/sendContent');
  assert.ok(call); assert.equal(call.auth, 'Bearer 1234567:abcdef0123456789abcdef0123456789');
  assert.equal(call.body.subscriber_id, 987654321); assert.equal(call.body.data.content.type, 'instagram');
  assert.equal(call.body.data.content.messages[0].text, 'Hi Jo, yes we do. Want a quick call?');
  const out = await t.sql("SELECT dir, text FROM dm_messages WHERE dir = 'out'");
  assert.equal(out.length, 1);
  assert.match((await t.call('/admin/inbox?c=' + id)).body, /You \(BookingBooster\)[\s\S]*Hi Jo, yes we do/);
});

test('the guide block keeps the keyword and what it sent when ManyChat sends the key', async () => {
  const before = (await t.sql('SELECT count(*)::int AS n FROM dm_messages'))[0].n;
  const r = await fetch(t.base + '/webhooks/manychat/guide?dynamic=1', { method: 'POST', headers: { 'content-type': 'application/json', 'x-manychat-key': KEY }, body: JSON.stringify(contact('SWIPE', { id: '111222333', name: 'Sam Shore', ig_username: 'samshore' })) });
  assert.equal(r.status, 200); assert.equal((await r.json()).version, 'v2');
  const rows = await t.sql("SELECT dir, text FROM dm_messages WHERE sub = '111222333' ORDER BY id");
  assert.deepEqual(rows.map(x => x.dir + ':' + x.text), ['in:SWIPE', 'bot:Sent Repeat Guest Swipe File']);
  await fetch(t.base + '/webhooks/manychat/guide?dynamic=1', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(contact('LEAK', { id: '444555666' })) });
  assert.equal((await t.sql('SELECT count(*)::int AS n FROM dm_messages'))[0].n, before + 2, 'without the key nothing is kept');
});

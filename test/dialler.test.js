// The team's power dialler at /admin/dialler: one host at a time, TPS screening, call results, follow-ups and the per-agent dashboard.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const crypto = require('node:crypto');
const start = require('./harness');
const D = require('../server/dialler');

let t, mock; const twilio = [];
const form = (p, o, extra) => fetch(t.base + p, { method: 'POST', redirect: 'manual', headers: Object.assign({ cookie: t.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: t.base }, extra || {}), body: new URLSearchParams(o).toString() });
const page = async p => (await t.call(p)).body;
const CSV = ['#,Business / property name,Accommodation type,Priority,Town,County,Region,Website,Public phone,Business email (to find),Entity type (PECR),Pitch angle,Source URL,Outreach status',
  '1,Gull Barn,Self-catering / holiday let,B,Whitby,North Yorkshire,Yorkshire,https://gullbarn.example,01947 600001,,Assume sole trader: no cold email until checked,Has own site,,Not contacted',
  '2,Heron Huts,Glamping,A,Keswick,Cumbria,North West England,,01768 700002,,Assume sole trader: no cold email until checked,No website found,,Not contacted',
  '3,Puffin Lodge,Holiday park / lodges,C,Tenby,Pembrokeshire,Wales,,01834 800003,,Company (Ltd/LLP in name),No website found,,Not contacted'].join('\n');
const ids = async () => Object.fromEntries((await t.sql("SELECT id, name FROM leads WHERE kind = 'import'")).map(r => [r.name, Number(r.id)]));

test('calling hours, UK times and phone numbers', () => {
  assert.equal(D.inHours(Date.parse('2026-12-07T10:00:00Z')), true, 'Monday morning');
  assert.equal(D.inHours(Date.parse('2026-12-07T20:30:00Z')), false, 'Monday after 8pm');
  assert.equal(D.inHours(Date.parse('2026-12-05T11:00:00Z')), true, 'Saturday late morning');
  assert.equal(D.inHours(Date.parse('2026-12-05T16:30:00Z')), false, 'Saturday after 4pm');
  assert.equal(D.inHours(Date.parse('2026-12-06T12:00:00Z')), false, 'Sunday');
  assert.equal(D.inHours(Date.parse('2026-07-06T07:30:00Z')), false, '8:30am BST is too early');
  assert.equal(D.inHours(Date.parse('2026-07-06T08:30:00Z')), true, '9:30am BST');
  assert.equal(D.ukLocal('2026-07-06T09:30'), Date.parse('2026-07-06T08:30:00Z'));
  assert.equal(D.ukLocal('2026-12-07T09:30'), Date.parse('2026-12-07T09:30:00Z'));
  assert.equal(D.e164('01947 600001'), '+441947600001'); assert.equal(D.e164('+44 7700 900123'), '+447700900123'); assert.equal(D.e164('0044 7700900123'), '+447700900123'); assert.equal(D.e164('hello'), '');
  assert.equal(D.secs('3:05'), 185); assert.equal(D.secs('90'), 90); assert.equal(D.secs(''), null);
});

test.before(async () => {
  mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { twilio.push({ url: q.url, body: Object.fromEntries(new URLSearchParams(raw)) }); s.writeHead(201, { 'content-type': 'application/json' }); s.end('{"sid":"CA123"}'); }); }).listen(0);
  t = await start({ ADMIN_EMAILS: 'host@example.co.uk', DIALLER_ANY_HOUR: '1', SMS_API_BASE: 'http://localhost:' + mock.address().port });
  await t.signup();
  assert.equal((await t.call('/admin/leads/import', { body: { csv: CSV, source: 'scraped' } })).body.loaded, 3);
});
test.after(() => { t.stop(); mock.close(); });

test('only the team can open the dialler, and the Twilio callbacks need their key', async () => {
  assert.equal((await fetch(t.base + '/admin/dialler')).status, 404);
  assert.equal((await fetch(t.base + '/admin/dialler/stats')).status, 404);
  assert.equal((await fetch(t.base + '/webhooks/twilio-voice/bridge?call=1&k=nope', { method: 'POST' })).status, 404);
});

test('the dialler offers priority A first and will not call until the number is TPS screened', async () => {
  let html = await page('/admin/dialler');
  assert.match(html, /Power dialler/); assert.match(html, /Heron Huts/); assert.match(html, /Not TPS screened/);
  assert.ok(!/href="tel:/.test(html), 'no call link before screening');
  const id = (await ids())['Heron Huts'];
  const r = await form('/admin/dialler/start', { lead: id }, { accept: 'application/json' });
  assert.equal(r.status, 409); assert.match((await r.json()).error, /TPS/);
  assert.equal((await form('/admin/dialler/tps', { lead: id, state: 'clear' })).status, 302);
  html = await page('/admin/dialler');
  assert.match(html, /href="tel:\+441768700002"/); assert.match(html, /TPS screened/);
});

test('a number on TPS is never offered again', async () => {
  const id = (await ids())['Gull Barn'];
  await form('/admin/dialler/tps/bulk', { clear: '01834 800003', listed: '+44 1947 600001' });
  const all = await t.sql("SELECT data FROM leads WHERE id = ?", id);
  assert.equal(JSON.parse(all[0].data).tps.state, 'listed');
  const r = await form('/admin/dialler/start', { lead: id }, { accept: 'application/json' }); assert.equal(r.status, 409);
});

test('a call is logged with agent, result, notes, talk time and follow-up, and the outreach list follows', async () => {
  const id = (await ids())['Heron Huts'];
  const s = await form('/admin/dialler/start', { lead: id }, { accept: 'application/json' });
  const call = (await s.json()).call; assert.ok(call);
  let r = await form('/admin/dialler/save', { lead: id, call, outcome: 'callback', notes: 'Owner out, ring tomorrow', duration: '1:30', go: 'next' });
  assert.equal(r.status, 200); assert.match(await r.text(), /Add a date and time to call them back/);
  const tomorrow = new Date(Date.now() + 86400e3).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T').slice(0, 16);
  r = await form('/admin/dialler/save', { lead: id, call, outcome: 'callback', notes: 'Owner out, ring tomorrow', duration: '1:30', follow_up: tomorrow, go: 'next' });
  assert.equal(r.status, 302);
  const c = (await t.sql('SELECT * FROM dial_calls WHERE id = ?', call))[0];
  assert.equal(c.agent, 'host@example.co.uk'); assert.equal(c.outcome, 'callback'); assert.equal(Number(c.duration), 90); assert.equal(c.notes, 'Owner out, ring tomorrow'); assert.ok(Number(c.follow_up_at) > Date.now());
  const d = JSON.parse((await t.sql('SELECT data FROM leads WHERE id = ?', id))[0].data);
  assert.equal(d['Outreach status'], 'Call back later'); assert.equal(d.Response, 'Owner out, ring tomorrow');
  const html = await page('/admin/dialler');
  assert.ok(!/<div class="dl-num">01768700002/.test(html), 'not offered again until the follow-up is due');
  assert.match(html, /Puffin Lodge/); assert.match(html, /Your follow-ups/);
  // a call logged without pressing Call (the agent rang from their own phone)
  const p = (await ids())['Puffin Lodge'];
  assert.equal((await form('/admin/dialler/save', { lead: p, outcome: 'demo', notes: 'Demo Thursday 2pm', duration: '6:10', go: 'stop' })).status, 302);
  // the follow-up comes back first once it is due
  await t.sql('UPDATE dial_calls SET follow_up_at = ? WHERE id = ?', Date.now() - 1000, call);
  assert.match(await page('/admin/dialler'), /Follow-up due[\s\S]*Heron Huts|Heron Huts[\s\S]*Follow-up due/);
});

test('the team dashboard shows each agent\'s numbers and the CSV has every call', async () => {
  const html = await page('/admin/dialler/stats?range=today');
  assert.match(html, /Calls by agent/); assert.match(html, /Host/); assert.match(html, /Demo booked/); assert.match(html, /Demo Thursday 2pm/);
  assert.match(html, /<td class="num">2<\/td>/, 'two dials');
  assert.match(html, /7m 40s/, 'talk time adds up');
  const csv = await page('/admin/dialler/calls.csv?range=all');
  assert.match(csv, /Demo booked/); assert.match(csv, /Call back later/); assert.equal(csv.trim().split('\r\n').length, 3);
  assert.match(await page('/admin/outreach?view=all'), /Demo booked/);
});

test('do not call is final', async () => {
  const id = (await ids())['Puffin Lodge'];
  await t.sql("UPDATE leads SET data = jsonb_set(data::jsonb, '{Outreach status}', '\"Not contacted\"')::text WHERE id = ?", id);
  await t.sql('DELETE FROM dial_calls WHERE lead_id = ?', id);
  const r = await form('/admin/dialler/save', { lead: id, outcome: 'dnc', go: 'next' }); assert.equal(r.status, 302);
  const s = await form('/admin/dialler/start', { lead: id }, { accept: 'application/json' }); assert.equal(s.status, 409);
});

test('through Twilio: rings the agent, connects the host from our number, and keeps the real talk time', async () => {
  const tw = await start({ ADMIN_EMAILS: 'host@example.co.uk', DIALLER_ANY_HOUR: '1', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 'tok', DIALLER_CALLER_ID: '+441130000000', SMS_API_BASE: 'http://localhost:' + mock.address().port });
  try {
    await tw.signup(); await tw.call('/admin/leads/import', { body: { csv: CSV, source: 'scraped' } });
    const f = (p, o) => fetch(tw.base + p, { method: 'POST', redirect: 'manual', headers: { cookie: tw.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: tw.base }, body: new URLSearchParams(o).toString() });
    const id = Number((await tw.sql("SELECT id FROM leads WHERE name = 'Heron Huts'"))[0].id);
    await f('/admin/dialler/tps', { lead: id, state: 'clear' });
    assert.match((await tw.call('/admin/dialler')).body, /Add your phone/);
    await f('/admin/dialler/settings', { name: 'Marc', phone: '07700 900123' });
    const html = (await tw.call('/admin/dialler')).body;
    assert.match(html, /Twilio rings your phone \(07700900123\)/); assert.match(html, /action="\/admin\/dialler\/start"/);
    twilio.length = 0;
    const r = await f('/admin/dialler/start', { lead: id }); assert.equal(r.status, 302);
    const call = new URL(r.headers.get('location'), tw.base).searchParams.get('call');
    assert.equal(twilio.length, 1); assert.match(twilio[0].url, /\/Accounts\/AC1\/Calls\.json$/);
    assert.equal(twilio[0].body.To, '+447700900123'); assert.equal(twilio[0].body.From, '+441130000000');
    const bridge = new URL(twilio[0].body.Url), k = bridge.searchParams.get('k');
    const hook = (p, o) => fetch(tw.base + '/webhooks/twilio-voice/' + p + '?call=' + call + '&k=' + k, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o || {}).toString() });
    const x = await (await hook('bridge')).text();
    assert.match(x, /<Dial callerId="\+441130000000"/); assert.match(x, /<Number[^>]*>\+441768700002<\/Number>/); assert.ok(!/record=/.test(x), 'not recorded by default');
    await hook('answered');
    assert.equal((await tw.call('/admin/dialler/call/' + call + '.json')).body.text, 'Connected.');
    await hook('done', { DialCallStatus: 'completed', DialCallDuration: '125', DialCallSid: 'CA9' });
    const st = (await tw.call('/admin/dialler/call/' + call + '.json')).body; assert.equal(st.ended, true); assert.equal(st.duration, 125);
    await f('/admin/dialler/save', { lead: id, call, outcome: 'interested', notes: 'Wants pricing', duration: '0:10', go: 'next' });
    const c = (await tw.sql('SELECT * FROM dial_calls WHERE id = ?', call))[0];
    assert.equal(Number(c.duration), 125, 'Twilio\'s talk time wins'); assert.equal(c.mode, 'twilio'); assert.equal(c.outcome, 'interested');
    assert.match((await tw.call('/admin/dialler/stats?range=today')).body, /Marc/);
  } finally { tw.stop(); }
});

test('a host imported on hold is never offered, cannot be called and cannot be picked for the week', async () => {
  const id = (await ids())['Gull Barn'];
  const [row] = await t.sql('SELECT data FROM leads WHERE id = ' + id); const d = JSON.parse(row.data);
  const put = o => t.sql("UPDATE leads SET data = '" + JSON.stringify(o).replace(/'/g, "''") + "' WHERE id = " + id);
  await put(Object.assign({}, d, { outreach_hold: 'Not cleared for outreach yet', 'Outreach status': 'Not contacted', week: undefined }));
  assert.match(await page('/admin/dialler?lead=' + id), /On hold: Not cleared for outreach yet/);
  const r = await form('/admin/dialler/start', { lead: id }, { accept: 'application/json' });
  assert.equal(r.status, 409); assert.match((await r.json()).error, /on hold/);
  assert.doesNotMatch(await page('/admin/dialler'), new RegExp('data-lead="' + id + '"|name="lead" value="' + id + '"'), 'not offered in the dialler');
  await form('/admin/outreach/week', { count: 200, back: '/admin/outreach' });
  const [after] = await t.sql('SELECT data FROM leads WHERE id = ' + id);
  assert.equal(JSON.parse(after.data).week, undefined, 'not picked for the week');
  assert.match(await page('/admin/outreach?view=all'), /On hold/);
  await put(d);
});

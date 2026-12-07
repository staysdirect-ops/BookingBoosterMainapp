// The daily sales operation at /admin/sales: stages, the follow-up cadence, the scoreboard, cash from Stripe and next steps.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');
const S = require('../server/sales');
const DB = require('../server/db');

const CSV = ['#,Business / property name,Accommodation type,Priority,Town,County,Region,Website,Public phone,Business email (to find),Entity type (PECR),Pitch angle,Source URL,Outreach status',
  '1,Wren Cottage,Self-catering / holiday let,A,Whitby,North Yorkshire,Yorkshire,,01947 600011,,Company (Ltd/LLP in name),No website found,,Not contacted'].join('\n');

test('stages only move forward, and the cadence follows day 2, 4, 7, 14 and 21', () => {
  assert.equal(S.forward('Qualified', 'Contacted'), 'Qualified');
  assert.equal(S.forward('Contacted', 'Demo booked'), 'Demo booked');
  assert.equal(S.forward('Demo booked', 'Lost'), 'Lost');
  assert.equal(S.forward('Won', 'Lost'), 'Won');
  assert.equal(S.forward(null, 'Contacted'), 'Contacted');
  const first = Date.parse('2026-12-07T11:00:00Z');
  assert.equal(S.nextCadence(first, first), Date.parse('2026-12-09T10:00:00Z'), 'day 2 at 10am UK');
  assert.equal(S.nextCadence(first, Date.parse('2026-12-09T12:00:00Z')), Date.parse('2026-12-11T10:00:00Z'), 'then day 4');
  assert.equal(S.nextCadence(first, Date.parse('2026-12-29T12:00:00Z')), null, 'nothing after day 21');
});

test('Stripe payments become cash once, and close the matching deal', async () => {
  const db = DB.open({}); await db.ready;
  const t = Date.now();
  await db.prepare('INSERT INTO workspaces (id, kind, state, created_at, updated_at, last_seen, stripe_customer) VALUES (?, ?, ?, ?, ?, ?, ?)').run('w1', 'live', '{}', t, t, t, 'cus_1');
  await db.prepare('INSERT INTO users (id, email, pass, workspace_id, created_at) VALUES (?, ?, ?, ?, ?)').run('u1', 'Owner@Example.co.uk', 'x', 'w1', t);
  await db.prepare('INSERT INTO leads (kind, email, name, data, created_at) VALUES (?, ?, ?, ?, ?)').run('import', 'owner@example.co.uk', 'Owl Barn', JSON.stringify({ Stage: 'Payment link sent' }), t);
  const ev = { type: 'invoice.paid', created: Math.floor(t / 1000), data: { object: { id: 'in_1', customer: 'cus_1', amount_paid: 19700, billing_reason: 'subscription_create' } } };
  const ws = async c => (c === 'cus_1' ? 'w1' : null);
  await S.stripeEvent(db, ev, ws); await S.stripeEvent(db, ev, ws); // Stripe sends events more than once
  const cash = await db.prepare("SELECT * FROM sales_events WHERE kind = 'cash'").all();
  assert.equal(cash.length, 1); assert.equal(Number(cash[0].amount), 19700); assert.match(cash[0].note, /new customer/);
  const lead = await db.prepare('SELECT data FROM leads').get();
  assert.equal(JSON.parse(lead.data).Stage, 'Won');
  assert.equal((await db.prepare("SELECT * FROM sales_events WHERE kind = 'stage' AND stage = 'Won'").all()).length, 1);
  await S.stripeEvent(db, { type: 'charge.refunded', data: { object: { id: 'ch_1', amount_refunded: 19700 } } }, ws);
  assert.equal((await db.prepare("SELECT * FROM sales_events WHERE kind = 'refund'").all()).length, 1);

  // every open deal gets a next step on the cadence
  await db.prepare('INSERT INTO leads (kind, email, name, data, created_at) VALUES (?, ?, ?, ?, ?)').run('import', '', 'Kite Lodge', JSON.stringify({ Stage: 'Qualified', 'First contact': t }), t);
  const sales = require('../server/sales')({ db, cfg: { admins: ['team@example.co.uk'] }, E: s => s, ui: {}, email: async () => '', send() {}, redirect() {}, formBody() {}, json() {} });
  assert.equal(await sales.nextSteps(t), 1);
  assert.equal(await sales.nextSteps(t), 0, 'not twice');
  const fu = await db.prepare("SELECT * FROM dial_calls WHERE mode = 'note'").get();
  assert.equal(fu.agent, 'team@example.co.uk'); assert.equal(Number(fu.follow_up_at), S.nextCadence(t, t));
  await db.close();
});

let t;
const form = (p, o) => fetch(t.base + p, { method: 'POST', redirect: 'manual', headers: { cookie: t.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: t.base }, body: new URLSearchParams(o).toString() });
test.before(async () => {
  t = await start({ ADMIN_EMAILS: 'host@example.co.uk', DIALLER_ANY_HOUR: '1' });
  await t.signup();
  assert.equal((await t.call('/admin/leads/import', { body: { csv: CSV, source: 'scraped' } })).body.loaded, 1);
});
test.after(() => t.stop());

test('only the team can open the sales pages', async () => {
  for (const p of ['/admin/sales', '/admin/sales/pipeline', '/admin/sales/scripts', '/admin/sales/settings']) assert.equal((await fetch(t.base + p)).status, 404, p);
  for (const p of ['/admin/sales', '/admin/sales/pipeline', '/admin/sales/scripts', '/admin/sales/settings']) assert.equal((await t.call(p)).status, 200, p);
  assert.match((await t.call('/admin/sales/scripts')).body, /£197 a month including VAT/);
});

test('a call moves the deal on, sets the next step and fills the scoreboard', async () => {
  const id = Number((await t.sql("SELECT id FROM leads WHERE kind = 'import'"))[0].id);
  await form('/admin/dialler/tps', { lead: id, state: 'clear' });
  assert.equal((await form('/admin/dialler/save', { lead: id, outcome: 'interested', notes: 'Pays about £4k a year in fees', duration: '4:10' })).status, 302);
  const d = JSON.parse((await t.sql('SELECT data FROM leads WHERE id = ?', id))[0].data);
  assert.equal(d.Stage, 'Qualified'); assert.ok(d['First contact']);
  const fu = await t.sql('SELECT follow_up_at FROM dial_calls WHERE lead_id = ? AND follow_up_done = 0', id);
  assert.equal(fu.length, 1); assert.ok(Number(fu[0].follow_up_at) > Date.now(), 'interested with no date still gets a follow-up');
  let s = (await t.call('/admin/sales/today.json')).body;
  assert.equal(s.calls, 1); assert.equal(s.conversations, 1); assert.equal(s.qualified, 1);

  // an open deal must have a next step
  let r = await form('/admin/sales/lead/' + id, { stage: 'Payment link sent', value: '197', dm: 'Sam (owner)', problem: 'OTA fees', follow_up: '' });
  assert.equal(r.status, 200); assert.match(await r.text(), /needs a next follow-up/);
  r = await form('/admin/sales/lead/' + id, { stage: 'Payment link sent', value: '197', dm: 'Sam (owner)', problem: 'OTA fees', follow_up: '2030-01-02T10:00', note: 'Sent booking-booster.co.uk/start' });
  assert.equal(r.status, 302);
  assert.equal((await t.sql('SELECT * FROM dial_calls WHERE lead_id = ? AND follow_up_done = 0', id)).length, 1, 'one open next step');
  s = (await t.call('/admin/sales/today.json')).body;
  assert.equal(s.invoices, 1); assert.equal(s.calls, 1, 'a note is not a call'); assert.equal(s.month.linkOut, 1); assert.equal(s.month.outstanding, 197);
  const pipe = (await t.call('/admin/sales/pipeline')).body;
  assert.match(pipe, /Wren Cottage/); assert.match(pipe, /Sam \(owner\)/);

  // tallies and cash received outside Stripe; unpaid links never count as cash
  assert.equal(s.cash, 0);
  await form('/admin/sales/tally', { kind: 'referral' });
  await form('/admin/sales/cash', { amount: '197', note: 'Bank transfer from Sam' });
  s = (await t.call('/admin/sales/today.json')).body;
  assert.equal(s.referrals, 1); assert.equal(s.cash, 197); assert.equal(s.month.cash, 197);
  const today = (await t.call('/admin/sales')).body;
  assert.match(today, /Daily scoreboard/); assert.match(today, /What the cash target needs/); assert.match(today, /Nothing stalled, overdue or unpaid/);
  // a payment link left unpaid for 3 days is flagged
  const d2 = JSON.parse((await t.sql('SELECT data FROM leads WHERE id = ?', id))[0].data); d2['Stage changed'] = Date.now() - 3 * 86400e3;
  await t.sql('UPDATE leads SET data = ? WHERE id = ?', JSON.stringify(d2), id);
  assert.match((await t.call('/admin/sales')).body, /Unpaid 3 days/);
});

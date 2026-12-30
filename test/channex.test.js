// All channels (server/channex.js), run in-process against a fake Channex API.
// Checks the gate (never on at a loss), home set-up, availability and price ranges, the booking feed with ack,
// cancellations, the connect screen link, and the add-on price on a running Stripe subscription.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Workspace, seedDemo } = require('../server/engine');
const makeChannex = require('../server/channex');
const ical = require('../server/ical');

function fakeDb(paying) {
  const kv = new Map();
  return {
    kv, paying,
    prepare(sql) {
      return {
        get: async k => kv.has(k) ? { v: kv.get(k) } : undefined,
        run: async (k, v) => { kv.set(k, v); },
        all: async () => /billing_status/.test(sql) ? paying.map(a => ({ state: JSON.stringify({ account: a }) })) : [],
      };
    },
  };
}
function rig({ paying = [], minHosts = 2 } = {}) {
  const w = new Workspace('w1', seedDemo()); w.kind = 'live';
  const ws = { open: async () => w, withWs: async (id, fn) => { const r = fn(w.BB, w); w.drainEffects(); return r; } };
  const db = fakeDb(paying);
  const cfg = { secret: 'test', baseUrl: 'https://booking-booster.co.uk', channex: { key: 'cx-key', base: 'https://staging.channex.io', minHosts } };
  return { w, db, cfg, cx: makeChannex({ cfg, ws, db, log: () => {} }) };
}
function fakeFetch(handlers) {
  const calls = []; const real = global.fetch;
  global.fetch = async (url, opts = {}) => {
    const u = new URL(url); const body = opts.body ? (String((opts.headers || {})['content-type']).includes('json') ? JSON.parse(opts.body) : Object.fromEntries(new URLSearchParams(String(opts.body)))) : null;
    const c = { method: opts.method || 'GET', host: u.host, path: u.pathname, q: u.searchParams, headers: opts.headers || {}, body }; calls.push(c);
    for (const h of handlers) { const r = h(c); if (r !== undefined) return new Response(JSON.stringify(r[1]), { status: r[0], headers: { 'content-type': 'application/json' } }); }
    return new Response('{}', { status: 404 });
  };
  return { calls, restore: () => { global.fetch = real; } };
}
function channexApi(feed) {
  let n = 0; const id = t => t + '-' + (++n);
  return [
    c => c.host === 'staging.channex.io' && c.headers['user-api-key'] !== 'cx-key' ? [401, { errors: { code: 'unauthorized' } }] : undefined,
    c => c.path === '/api/v1/groups' ? [201, { data: { type: 'group', id: id('grp') } }] : undefined,
    c => c.path === '/api/v1/properties' ? (c.body.property.currency === 'GBP' ? [201, { data: { type: 'property', id: id('prop') } }] : [422, { errors: { code: 'validation_error', details: { currency: ['bad'] } } }]) : undefined,
    c => c.path === '/api/v1/room_types' ? [201, { data: { type: 'room_type', id: id('room') } }] : undefined,
    c => c.path === '/api/v1/rate_plans' ? [201, { data: { type: 'rate_plan', id: id('rate') } }] : undefined,
    c => c.path === '/api/v1/availability' || c.path === '/api/v1/restrictions' ? [200, { data: [{ id: id('task'), type: 'task' }], meta: { message: 'Success' } }] : undefined,
    c => c.path === '/api/v1/booking_revisions/feed' ? [200, { data: feed.splice(0, feed.length).map(x => ({ type: 'booking_revision', id: x.id, attributes: x })), meta: { total: 0 } }] : undefined,
    c => /\/ack$/.test(c.path) ? [200, { meta: { message: 'Success' } }] : undefined,
    c => c.path === '/api/v1/auth/one_time_token' ? [200, { data: { token: 'ott-1' } }] : undefined,
  ];
}

test('All channels waits until enough hosts pay for it, then lists every home and sends open dates', async () => {
  const paying = [{ addon: true }];
  const { w, cx, db } = rig({ paying });
  const s = w.state; const f = fakeFetch(channexApi([]));
  try {
    w.BB.act.joinAllChannels(false); w.drainEffects();
    const i = w.BB.q.integration('hub');
    assert.equal(i.connected, true); assert.equal(s.account.addon, true); assert.ok(!s.account.tier);
    await cx.run(w);
    assert.equal(f.calls.length, 0, 'nothing is sent to Channex while it would run at a loss');
    assert.equal(i.waiting, true);
    assert.deepEqual(cx.pub(), { sale: false, ready: true, live: false, paying: 1, need: 2, provider: 'Channex.io' });

    paying.push({ addon: true }, { addon: false }); await cx.gate(true);
    await cx.run(w);
    assert.equal(cx.pub().live, true);
    assert.equal(i.waiting, false);
    assert.ok(!i.error, i.error);
    assert.equal(f.calls.filter(c => c.path === '/api/v1/groups').length, 1, 'one group per account');
    const props = f.calls.filter(c => c.path === '/api/v1/properties');
    assert.equal(props.length, s.properties.length, 'every home becomes a Channex property');
    assert.ok(props.every(c => c.body.property.currency === 'GBP' && c.body.property.timezone === 'Europe/London' && c.body.property.group_id));
    const rooms = f.calls.filter(c => c.path === '/api/v1/room_types');
    assert.ok(rooms.every(c => c.body.room_type.count_of_rooms === 1 && c.body.room_type.occ_adults >= 1));
    const rates = f.calls.filter(c => c.path === '/api/v1/rate_plans');
    assert.ok(rates.every(c => c.body.rate_plan.options.length === 1 && c.body.rate_plan.options[0].is_primary && c.body.rate_plan.currency === 'GBP'));
    for (const p of s.properties) { const m = i.map[p.id]; assert.ok(m.property && m.room && m.rate); assert.deepEqual(JSON.parse(db.kv.get('channex:prop:' + m.property)), { wid: 'w1', pid: p.id }); }

    const av = f.calls.filter(c => c.path === '/api/v1/availability');
    assert.equal(av.length, 1, 'one availability request for all homes (full sync)');
    assert.deepEqual([...new Set(av[0].body.values.map(v => v.property_id))].sort(), s.properties.map(p => i.map[p.id].property).sort(), 'every home is in it');
    assert.equal(f.calls.filter(c => c.path === '/api/v1/restrictions').length, 0, 'no prices on the dates-only plan');
    const p = s.properties[0]; const vals = av[0].body.values.filter(v => v.property_id === i.map[p.id].property);
    const nightAt = d => vals.find(v => v.date_from <= d && v.date_to >= d);
    assert.equal(vals[0].date_from, s.today); assert.equal(vals[vals.length - 1].date_to, ical.addDay(s.today, 499));
    const bl = w.BB.q.blocked(p.id);
    for (let k = 0; k < 120; k++) { const d = ical.addDay(s.today, k); assert.equal(nightAt(d).availability, bl.has(d) ? 0 : 1, d); }
    assert.ok(vals.length < 200, 'sent as ranges, not night by night');

    const before = f.calls.length; await cx.run(w);
    assert.equal(f.calls.length, before, 'nothing changed, nothing sent');
  } finally { f.restore(); }
});

test('All channels with price sync sends nightly prices and minimum stays, and a new booking reopens nothing it should not', async () => {
  const { w, cx } = rig({ paying: [{ addon: true }], minHosts: 1 });
  const s = w.state; const f = fakeFetch(channexApi([]));
  try {
    w.BB.act.joinAllChannels(true); w.drainEffects(); await cx.gate(true); await cx.run(w);
    assert.equal(s.account.tier, 'all');
    const i = w.BB.q.integration('hub'); const p = s.properties[0];
    const rs = f.calls.filter(c => c.path === '/api/v1/restrictions');
    assert.equal(rs.length, 1, 'one prices request for all homes');
    const vals = rs[0].body.values.filter(v => v.property_id === i.map[p.id].property);
    const at = d => vals.find(v => v.date_from <= d && v.date_to >= d);
    for (let k = 0; k < 14; k++) { const d = ical.addDay(s.today, k); const dow = new Date(d + 'T12:00:00Z').getUTCDay(); assert.equal(at(d).rate, (p.nightly + ([5, 6].includes(dow) ? p.weekend : 0)).toFixed(2), d); assert.equal(at(d).min_stay_arrival, p.minNights); }
    assert.ok(vals.every(v => v.rate_plan_id === i.map[p.id].rate));

    // a price change goes out; the dates do not need sending again
    const n0 = f.calls.length;
    w.BB.act.updateProperty ? w.BB.act.updateProperty(p.id, { nightly: p.nightly + 10 }) : (p.nightly += 10);
    await cx.run(w);
    const sent = f.calls.slice(n0);
    assert.equal(sent.filter(c => c.path === '/api/v1/restrictions').length, 1, 'only the home whose price changed');
    assert.equal(sent.filter(c => c.path === '/api/v1/availability').length, 0);
  } finally { f.restore(); }
});

test('bookings from every site come in through the feed, are acknowledged, and cancellations reopen the dates', async () => {
  const { w, cx } = rig({ paying: [{ addon: true }], minHosts: 0 });
  const s = w.state; const feed = []; const f = fakeFetch(channexApi(feed));
  try {
    w.BB.act.joinAllChannels(false); w.drainEffects(); await cx.gate(true); await cx.run(w);
    const i = w.BB.q.integration('hub'); const p = s.properties[1]; const prop = i.map[p.id].property;
    const from = ical.addDay(s.today, 200), to = ical.addDay(s.today, 203);
    feed.push({ id: 'rev-1', property_id: prop, booking_id: 'bk-1', status: 'new', ota_name: 'Airbnb', ota_reservation_code: 'HM123', arrival_date: from, departure_date: to, amount: '540.00', currency: 'GBP', customer: { name: 'Sam', surname: 'Taylor', mail: 'sam@example.com' }, rooms: [{ checkin_date: from, checkout_date: to }] });
    feed.push({ id: 'rev-x', property_id: 'not-ours', booking_id: 'bk-x', status: 'new', arrival_date: from, departure_date: to });
    const notes0 = s.notifications.length;
    const r = await cx.pull();
    assert.equal(r.read, 1);
    const k = s.blocks.find(x => x.sync === 'hub' && x.ref === 'bk-1');
    assert.ok(k, 'the stay is on the calendar');
    assert.deepEqual([k.propertyId, k.from, k.to, k.ota, k.guest, k.code], [p.id, from, to, 'Airbnb', 'Sam T.', 'HM123']);
    assert.ok(!JSON.stringify(s).includes('sam@example.com'), 'guest contact details are not kept');
    assert.ok(!w.BB.q.isAvailable(p.id, from, to), 'those nights are closed on the booking site');
    assert.ok(s.notifications.length > notes0 && /New Airbnb booking/.test(s.notifications[0].title));
    const acks = f.calls.filter(c => /\/ack$/.test(c.path)).map(c => c.path);
    assert.deepEqual(acks, ['/api/v1/booking_revisions/rev-1/ack'], 'acknowledged once saved; an unknown property is left in the feed');

    // the same booking read again changes nothing
    feed.push({ id: 'rev-1b', property_id: prop, booking_id: 'bk-1', status: 'modified', ota_name: 'Airbnb', arrival_date: from, departure_date: to, customer: { name: '***', surname: '***' } });
    await cx.pull();
    assert.equal(s.blocks.filter(x => x.ref === 'bk-1').length, 1);

    feed.push({ id: 'rev-2', property_id: prop, booking_id: 'bk-1', status: 'cancelled', ota_name: 'Airbnb', arrival_date: from, departure_date: to });
    await cx.pull();
    assert.equal(s.blocks.filter(x => x.ref === 'bk-1').length, 0, 'cancelled on Airbnb, open again');
    assert.ok(w.BB.q.isAvailable(p.id, from, to));
    assert.ok(/Cancelled on Airbnb/.test(s.notifications[0].title));
  } finally { f.restore(); }
});

test('the connect screen link, the webhook secret, and switching off', async () => {
  const { w, cx } = rig({ paying: [], minHosts: 0 });
  const f = fakeFetch(channexApi([]));
  try {
    w.BB.act.joinAllChannels(false); w.drainEffects(); await cx.gate(true); await cx.run(w);
    const p = w.state.properties[0]; const i = w.BB.q.integration('hub');
    const url = new URL(await cx.connectUrl(w, p.id));
    assert.equal(url.host, 'staging.channex.io'); assert.equal(url.pathname, '/auth/exchange');
    assert.equal(url.searchParams.get('oauth_session_key'), 'ott-1'); assert.equal(url.searchParams.get('app_mode'), 'headless');
    assert.equal(url.searchParams.get('redirect_to'), '/channels'); assert.equal(url.searchParams.get('property_id'), i.map[p.id].property);
    const tok = f.calls.find(c => c.path === '/api/v1/auth/one_time_token').body.one_time_token;
    assert.equal(tok.property_id, i.map[p.id].property); assert.ok(tok.username);
    assert.equal(cx.hookOk(cx.hookSecret()), true); assert.equal(cx.hookOk('nope'), false); assert.equal(cx.hookOk(''), false);

    w.BB.act.leaveAllChannels(); w.drainEffects();
    assert.equal(i.connected, false); assert.ok(!w.state.account.tier);
    const n = f.calls.length; await cx.run(w); assert.equal(f.calls.length, n, 'nothing sent once switched off');
  } finally { f.restore(); }
});

test('the add-on on a running subscription follows the plan the host picks', async () => {
  const cfg = { stripe: { key: 'sk_test_x', prices: { addon: 'p_add', addonAnnual: 'p_add_y', allChannels: 'p_all', allChannelsAnnual: 'p_all_y', Growth: 'p_g' } } };
  const stripe = require('../server/stripe')(cfg);
  assert.equal(stripe.addonPrice({ addon: true }), 'p_add');
  assert.equal(stripe.addonPrice({ addon: true, tier: 'all', annual: true }), 'p_all_y');
  assert.equal(stripe.addonPrice({ addon: false, tier: 'all' }), null);
  let items = [{ id: 'si_g', price: { id: 'p_g' } }, { id: 'si_a', price: { id: 'p_add' } }];
  const f = fakeFetch([
    c => c.path === '/v1/subscriptions' ? [200, { data: [{ id: 'sub_1', items: { data: items } }] }] : undefined,
    c => c.path === '/v1/subscription_items' && c.method === 'POST' ? (items.push({ id: 'si_' + c.body.price, price: { id: c.body.price } }), [200, {}]) : undefined,
    c => c.path.startsWith('/v1/subscription_items/') && c.method === 'DELETE' ? (items = items.filter(x => '/v1/subscription_items/' + x.id !== c.path), [200, {}]) : undefined,
  ]);
  try {
    assert.equal((await stripe.syncAddon('cus_1', 'p_add')).changed, false);
    await stripe.syncAddon('cus_1', 'p_all');
    assert.deepEqual(items.map(x => x.price.id), ['p_g', 'p_all'], '£29 replaces £15, never both');
    assert.equal(f.calls.find(c => c.method === 'POST').body.proration_behavior, 'create_prorations');
    await stripe.syncAddon('cus_1', null);
    assert.deepEqual(items.map(x => x.price.id), ['p_g'], 'switching off removes it; the plan stays');
  } finally { f.restore(); }
});

test('hosts never see the Channex name: not in the app, the styles or the errors', async () => {
  const b = require('../web/build')();
  for (const [k, v] of Object.entries({ css: b.css, prod: b.prodJs, demo: b.demoJs })) assert.doesNotMatch(v, /channex/i, k);
  const src = require('fs').readFileSync(require.resolve('../server/channex'), 'utf8');
  assert.ok(!/error = 'Channex/.test(src), 'errors shown to hosts do not name Channex');
  assert.ok(!/email: s\.account\.email/.test(src), 'the host email is never given to Channex, so it cannot email them');
});

test('the team settings page shows the channel key status and the Google feed links', async () => {
  const t2 = await require('./harness')({ ADMIN_EMAILS: 'host@example.co.uk' });
  try {
    await t2.signup();
    const r = await t2.call('/admin/settings');
    assert.equal(r.status, 200);
    const html = String(r.body);
    assert.match(html, /Channel connections/);
    assert.match(html, /CHANNEX_API_KEY/);
    const m = html.match(/\/feeds\/google-vr\/([a-f0-9]{24})\/listings\.zip/); assert.ok(m, 'feed link shown');
    assert.equal((await t2.call('/feeds/google-vr/' + m[1] + '/pos.xml')).status, 200, 'the shown link works');
  } finally { t2.stop(); }
});

test('only the nights that changed are sent, and a busy Channex is retried rather than dropped', async () => {
  const { w, cx, cfg } = rig({ paying: [{ addon: true }], minHosts: 0 });
  cfg.channex.retryWaits = [5, 5, 5];
  const s = w.state; let busy = 2;
  const f = fakeFetch([c => c.path === '/api/v1/availability' && busy > 0 && c.body.values.length < 5 ? (busy--, [429, { errors: { code: 'rate_limited' } }]) : undefined].concat(channexApi([])));
  try {
    w.BB.act.joinAllChannels(false); w.drainEffects(); await cx.gate(true); await cx.run(w);
    const p = s.properties[0]; const i = w.BB.q.integration('hub');
    const free = k => { for (; k < 300; k++) { const d = ical.addDay(s.today, k); if (!w.BB.q.blocked(p.id).has(d)) return d; } };
    const d = free(200);
    const n0 = f.calls.length;
    w.BB.act.addBlock ? w.BB.act.addBlock(p.id, d, ical.addDay(d, 1), 'Owner stay') : s.blocks.push({ propertyId: p.id, from: d, to: ical.addDay(d, 1) });
    await cx.run(w);
    const av = f.calls.slice(n0).filter(c => c.path === '/api/v1/availability');
    assert.equal(av.length, 3, 'two 429 answers, then it went through');
    const ok = av[av.length - 1].body.values;
    assert.deepEqual(ok.map(v => [v.date_from, v.date_to, v.availability]), [[d, d, 0]], 'only the one night that closed');
    assert.equal(ok[0].property_id, i.map[p.id].property);
    assert.ok(!i.error, 'no error once it went through');
  } finally { f.restore(); }
});

test('a booking made in Channex itself arrives through the webhook by its revision id, and its cancellation reopens the nights', async () => {
  const { w, cx } = rig({ paying: [{ addon: true }], minHosts: 0 });
  const s = w.state; const revs = {};
  const f = fakeFetch([c => { const m = c.path.match(/^\/api\/v1\/booking_revisions\/([0-9a-f-]{36})$/); return m && revs[m[1]] ? [200, { data: { type: 'booking_revision', id: m[1], attributes: revs[m[1]] } }] : undefined; }].concat(channexApi([])));
  try {
    w.BB.act.joinAllChannels(false); w.drainEffects(); await cx.gate(true); await cx.run(w);
    const i = w.BB.q.integration('hub'); const p = s.properties[0]; const prop = i.map[p.id].property;
    const from = ical.addDay(s.today, 150), to = ical.addDay(s.today, 152);
    const r1 = '11111111-1111-4111-8111-111111111111', r2 = '22222222-2222-4222-8222-222222222222';
    revs[r1] = { property_id: prop, booking_id: 'bk-crs', status: 'new', ota_name: 'Offline', arrival_date: from, departure_date: to, acknowledge_status: 'acknowledged', is_crs_revision: true };
    await cx.pull({ event: 'booking_new', payload: { revision_id: r1, booking_id: 'bk-crs', property_id: prop } });
    assert.ok(s.blocks.find(x => x.sync === 'hub' && x.ref === 'bk-crs'), 'the stay is on the calendar');
    assert.equal(f.calls.filter(c => /\/ack$/.test(c.path)).length, 0, 'already acknowledged by Channex, so no second ack');
    revs[r2] = Object.assign({}, revs[r1], { status: 'cancelled' });
    await cx.pull({ event: 'booking_cancellation', payload: { revision_id: r2 } });
    assert.ok(!s.blocks.find(x => x.sync === 'hub' && x.ref === 'bk-crs'), 'cancelled: the nights are open again');
    await cx.pull({ payload: { revision_id: '../../properties' } });
    assert.ok(!f.calls.some(c => c.path.includes('properties/..')), 'only a real revision id is ever looked up');
  } finally { f.restore(); }
});

test('prices and minimum stays set on the calendar go out as only those nights and only the field that changed, in one call', async () => {
  const { w, cx, cfg } = rig({ paying: [{ addon: true }], minHosts: 0 });
  const s = w.state; const f = fakeFetch(channexApi([]));
  try {
    w.BB.act.joinAllChannels(true); w.drainEffects(); await cx.gate(true); await cx.run(w);
    cfg.channex.batchMs = 60;
    const [p, q] = s.properties; const i = w.BB.q.integration('hub');
    const d1 = ical.addDay(s.today, 300), d2 = ical.addDay(s.today, 310), d3 = ical.addDay(s.today, 320);
    const n0 = f.calls.length;
    assert.equal(w.BB.act.setNights(p.id, d1, ical.addDay(d1, 1), { price: 333 }).ok, true);
    const a = cx.run(w);
    w.BB.act.setNights(q.id, d2, ical.addDay(d2, 3), { price: 312.66, min: 3 }); const b = cx.run(w);
    w.BB.act.setNights(p.id, d3, ical.addDay(d3, 1), { min: 5 }); const c = cx.run(w);
    await Promise.all([a, b, c]);
    const sent = f.calls.slice(n0);
    const rs = sent.filter(x => x.path === '/api/v1/restrictions');
    assert.equal(rs.length, 1, 'one call for all three changes');
    assert.equal(sent.filter(x => x.path === '/api/v1/availability').length, 0, 'open nights did not change');
    const v = rs[0].body.values.map(x => [x.property_id, x.date_from, x.date_to, x.rate, x.min_stay_arrival]);
    assert.deepEqual(v.sort(), [
      [i.map[p.id].property, d1, d1, '333.00', undefined], // price only
      [i.map[q.id].property, d2, ical.addDay(d2, 2), '312.66', 3], // both changed
      [i.map[p.id].property, d3, d3, undefined, 5], // minimum stay only
    ].sort());
    assert.ok(rs[0].body.values.every(x => Object.keys(x).length === ('rate' in x) + ('min_stay_arrival' in x) + 4), 'no other fields ride along');
    assert.ok(!('min_stay_arrival' in rs[0].body.values.find(x => x.date_from === d1)) && !('rate' in rs[0].body.values.find(x => x.date_from === d3)));
    assert.equal(w.BB.quote(p.id, d1, ical.addDay(d1, 1)).nightly, 333, 'the booking site charges the same price');
    assert.match(w.BB.quote(p.id, d3, ical.addDay(d3, 2)).problems.join(' '), /Minimum stay is 5 nights/);
    assert.equal(w.BB.act.setNights(p.id, d1, ical.addDay(d1, 1), { price: 0 }).ok, false, 'a zero price is refused');
    w.BB.act.setNights(p.id, d1, ical.addDay(d1, 1), { price: null, min: null }); await cx.run(w);
    const back = f.calls.filter(x => x.path === '/api/v1/restrictions').pop().body.values;
    assert.deepEqual(back.map(x => [x.date_from, x.rate, x.min_stay_arrival]), [[d1, w.BB.nightPrice(p, d1).toFixed(2), undefined]], 'back to the usual price, and only the price');
  } finally { f.restore(); }
});

test('webhook: on Supabase it goes straight to the function, with the secret in a header the pass-through keeps; a changed secret repairs the same webhook', async () => {
  const { db, cfg, cx } = rig();
  cfg.serverless = true; cfg.supabaseUrl = 'https://proj.supabase.co'; cfg.channex.always = true;
  const f = fakeFetch([c => c.method === 'POST' && c.path === '/api/v1/webhooks' ? [201, { data: { id: 'hook-1' } }] : undefined,
                       c => c.method === 'PUT' && c.path === '/api/v1/webhooks/hook-1' ? [200, { data: { id: 'hook-1' } }] : undefined]);
  try {
    await cx.ensureHook();
    const made = f.calls.filter(c => c.path.startsWith('/api/v1/webhooks'));
    assert.strictEqual(made.length, 1); assert.strictEqual(made[0].method, 'POST');
    assert.strictEqual(made[0].body.webhook.callback_url, 'https://proj.supabase.co/functions/v1/bb/webhooks/channex');
    const first = made[0].body.webhook.headers['x-cx-hook'];
    assert.ok(cx.hookOk(first));
    await cx.ensureHook(); // nothing changed: no call
    assert.strictEqual(f.calls.filter(c => c.path.startsWith('/api/v1/webhooks')).length, 1);
    cfg.channex.hookSecret = 'a-new-secret-0123456789abcdef0123456789'; // the secret changed
    await cx.ensureHook();
    const fix = f.calls.filter(c => c.path.startsWith('/api/v1/webhooks'))[1];
    assert.strictEqual(fix.method, 'PUT'); assert.strictEqual(fix.path, '/api/v1/webhooks/hook-1');
    assert.strictEqual(fix.body.webhook.headers['x-cx-hook'], 'a-new-secret-0123456789abcdef0123456789');
    assert.ok(!JSON.stringify([...db.kv.values()]).includes('a-new-secret'), 'the secret itself is not stored');
  } finally { f.restore(); }
});

test('the Supabase adapter lets only the signed webhooks in without the pass-through key', async () => {
  const adapter = require('../supabase/adapter');
  const seen = [];
  const app = { handle: async (req, res) => { seen.push({ url: req.url, h: req.headers }); res.writeHead(200, {}); res.end('ok'); }, ws: { settle: async () => {} } };
  const serve = adapter(app, { proxyKey: 'k'.repeat(32), prefix: '/bb' });
  const R = (path, method, headers) => serve(new Request('https://proj.supabase.co/bb' + path, { method, headers, body: method === 'POST' ? '{}' : undefined }));
  assert.strictEqual((await R('/webhooks/channex', 'POST', { 'x-cx-hook': 's', 'x-bb-host': 'evil.example', 'x-bb-ip': '1.2.3.4' })).status, 200);
  assert.strictEqual(seen[0].url, '/webhooks/channex'); assert.strictEqual(seen[0].h['x-cx-hook'], 's');
  assert.strictEqual(seen[0].h.host, 'proj.supabase.co', 'a caller cannot claim a host'); assert.strictEqual(seen[0].h['x-forwarded-for'], '');
  assert.strictEqual((await R('/webhooks/channex', 'GET', {})).status, 404);
  for (const p of ['/webhooks/stripe', '/webhooks/resend', '/webhooks/manychat', '/webhooks/manychat/guide']) assert.strictEqual((await R(p, 'POST', { 'stripe-signature': 't=1,v1=x', 'svix-id': 'm' })).status, 200, p);
  assert.strictEqual(seen[1].h['stripe-signature'], 't=1,v1=x', 'signature headers reach the app');
  assert.strictEqual((await R('/webhooks/stripe', 'GET', {})).status, 404);
  assert.strictEqual((await R('/webhooks/twilio-voice/x', 'POST', {})).status, 404);
  assert.strictEqual((await R('/api/leads', 'POST', {})).status, 404);
  assert.strictEqual((await R('/admin', 'GET', {})).status, 404);
  assert.strictEqual((await R('/admin', 'GET', { 'x-bb-proxy': 'k'.repeat(32) })).status, 200);
  assert.strictEqual(seen.length, 6);
});

test('changes saved on two copies of the server still go to Channex as one update', async () => {
  const { w, db, cfg, cx } = rig({ paying: [{ addon: true }], minHosts: 0 });
  const cx2 = makeChannex({ cfg, ws: { open: async () => w, withWs: async () => {} }, db, log: () => {} });
  const s = w.state; const f = fakeFetch(channexApi([]));
  try {
    w.BB.act.joinAllChannels(true); w.drainEffects(); await cx.gate(true); await cx.run(w);
    cfg.channex.batchMs = 150;
    const [p] = s.properties; const d1 = ical.addDay(s.today, 200), d2 = ical.addDay(s.today, 220);
    const n0 = f.calls.length;
    w.BB.act.setNights(p.id, d1, ical.addDay(d1, 1), { min: 4 }); const a = cx.run(w);
    await new Promise(r => setTimeout(r, 60));
    w.BB.act.setNights(p.id, d2, ical.addDay(d2, 1), { min: 6 }); const b = cx2.run(w);
    await new Promise(r => setTimeout(r, 140)); // the first copy's own wait is over by now, but the second change restarted it
    assert.equal(f.calls.slice(n0).filter(x => x.path === '/api/v1/restrictions').length, 0, 'the first copy stepped aside');
    await Promise.all([a, b]);
    const rs = f.calls.slice(n0).filter(x => x.path === '/api/v1/restrictions');
    assert.equal(rs.length, 1, 'one restrictions call');
    assert.deepEqual(rs[0].body.values.map(x => [x.date_from, x.min_stay_arrival, 'rate' in x]).sort(), [[d1, 4, false], [d2, 6, false]]);
  } finally { f.restore(); }
});

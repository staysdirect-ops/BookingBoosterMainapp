// All channels: one Channex account, run by Bookingbooster, that lists every host's homes on Airbnb, Booking.com, Vrbo,
// Expedia and 70+ more booking sites. The host never signs up to anything else.
//
//   provision  each home becomes a Channex property with one room type (one unit) and one nightly rate plan in GBP
//   push       open nights (availability 1 or 0) for the next 500 days, and on the All channels plan the nightly price
//              and minimum stay as well, sent as date ranges so a home costs two requests however long the window
//   pull       new, changed and cancelled bookings from every site, read from the Channex booking feed (a webhook nudges
//              it straight away, and the scheduled tick reads it every minute anyway), saved here and then acknowledged
//   connect    the host links their Airbnb, Booking.com or Vrbo account in the Channex screen shown inside Connections
//
// Money: Channex charges a monthly platform fee plus a little per home with a live channel. It only switches on once
// enough hosts pay for the add-on to cover that (cfg.channex.minHosts, 9 by default), so it never runs at a loss.
// Until then hosts can still join: their homes are set up the moment it switches on.
'use strict';
const crypto = require('crypto');
const ical = require('./ical');

class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
const DAYS = 500;

module.exports = function ({ cfg, ws, db, log }) {
  const C = cfg.channex || {};
  const base = () => String(C.base || 'https://staging.channex.io').replace(/\/+$/, '');
  const ready = () => !!C.key;
  const kvGet = db.prepare('SELECT v FROM kv WHERE k = ?'), kvSet = db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)');
  const payingRows = db.prepare("SELECT state FROM workspaces WHERE kind = 'live' AND billing_status = 'active'");
  const hookSecret = () => C.hookSecret || crypto.createHmac('sha256', String(cfg.secret || 'bb')).update('channex-hook').digest('hex').slice(0, 40);

  // Every call goes through here. Channex allows 20 price and availability updates a minute per property: ariSlot()
  // spaces them out, and a 429 or 5xx answer is retried with a growing wait (Retry-After when Channex gives one).
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const WAITS = C.retryWaits || [2000, 5000, 15000];
  async function api(method, path, { body, query } = {}) {
    if (!ready()) throw new ApiError('is not set up on this server yet.');
    const qs = query ? '?' + new URLSearchParams(query).toString() : '';
    for (let attempt = 0; ; attempt++) {
      let r;
      try {
        r = await fetch(base() + '/api/v1' + path + qs, { method, headers: { 'user-api-key': C.key, accept: 'application/json', 'content-type': 'application/json', 'user-agent': 'Bookingbooster (+https://booking-booster.co.uk)' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      } catch (e) {
        if (attempt < WAITS.length) { await sleep(WAITS[attempt]); continue; }
        throw new ApiError(e.name === 'TimeoutError' ? 'took too long to answer.' : 'could not be reached.');
      }
      if ((r.status === 429 || r.status >= 500) && attempt < WAITS.length) {
        const ra = +r.headers.get('retry-after'); await r.text().catch(() => {});
        log('channex retry', method, path, r.status, 'attempt', attempt + 1);
        await sleep(ra > 0 ? Math.min(ra * 1000, 60000) : WAITS[attempt]); continue;
      }
      return await answer(r);
    }
  }
  async function answer(r) {
    const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch (_) {}
    if (r.status === 429) throw new ApiError('asked us to slow down. We will send it again shortly.', 429);
    if (!r.ok) {
      const e = j && j.errors; const det = e && e.details ? Object.entries(e.details).map(([k, v]) => k + ' ' + [].concat(v).join(', ')).join('; ') : '';
      throw new ApiError('answered with error ' + r.status + (e ? ' (' + String(e.title || e.code || '') + (det ? ': ' + det : '') + ')' : ''), r.status);
    }
    return j;
  }
  const idOf = j => j && j.data && (j.data.id || (j.data.attributes && j.data.attributes.id));
  const taskOf = j => [].concat((j && j.data) || []).map(x => x && x.type === 'task' ? x.id : null).filter(Boolean);
  // At most 18 price and availability calls a minute for one property (Channex's limit is 20), waiting for a free slot.
  const ari = new Map();
  async function ariSlot(prop) {
    for (;;) {
      const now = Date.now(); const list = (ari.get(prop) || []).filter(t => now - t < 60000);
      if (list.length < (C.ariPerMinute || 18)) { list.push(now); ari.set(prop, list); return; }
      await sleep(60000 - (now - list[0]) + 50);
    }
  }

  /* ---------- the gate: on only once it pays for itself ---------- */
  let gateCache = null;
  async function gate(fresh) {
    if (gateCache && !fresh && Date.now() - gateCache.at < 10 * 60e3) return gateCache;
    let paying = 0;
    try { for (const r of await payingRows.all()) { try { if (JSON.parse(r.state).account.addon) paying++; } catch (_) {} } } catch (e) { log('channex gate', e.message); }
    const need = Math.max(0, +C.minHosts || 0);
    gateCache = { at: Date.now(), ready: ready(), paying, need, live: ready() && (C.always || paying >= need) };
    return gateCache;
  }
  const pub = () => { const g = gateCache || { ready: ready(), paying: 0, need: +C.minHosts || 0, live: false }; return { sale: !!C.onSale, ready: g.ready, live: g.live, paying: g.paying, need: g.need, provider: 'Channex.io' }; }; // provider: the name Booking.com and Expedia list us under

  /* ---------- property index: Channex property id -> workspace and home ---------- */
  const idx = async pid => { const r = await kvGet.get('channex:prop:' + pid); return r ? JSON.parse(r.v) : null; };
  const setIdx = (cid, wid, pid) => kvSet.run('channex:prop:' + cid, JSON.stringify({ wid, pid }));

  /* ---------- provision ---------- */
  const save = (wid, fn) => ws.withWs(wid, BB => { const i = BB.q.integration('hub'); if (!i) return; fn(i, BB.store.get()); BB.store.commit({ quiet: true }); }, { quiet: true });
  async function provision(w) {
    const s = w.state; const i0 = s.integrations.find(x => x.id === 'hub'); if (!i0) return;
    let group = i0.cxGroup;
    if (!group) {
      group = idOf(await api('POST', '/groups', { body: { group: { title: String(s.account.business || 'Bookingbooster host').slice(0, 200) + ' (' + w.id + ')' } } }));
      await save(w.id, i => { i.cxGroup = group; });
    }
    const map = Object.assign({}, i0.map || {});
    for (const p of s.properties) {
      const m = Object.assign({}, map[p.id] || {});
      if (m.property && m.room && m.rate) continue;
      if (!m.property) {
        const area = String(p.area || '').split(',').map(x => x.trim()).filter(Boolean);
        m.property = idOf(await api('POST', '/properties', { body: { property: { title: String(p.name).slice(0, 250), currency: 'GBP', timezone: 'Europe/London', property_type: 'apartment', country: 'GB', city: area[0] || undefined, group_id: group, settings: { min_stay_type: 'arrival' } } } }));
        await setIdx(m.property, w.id, p.id);
      }
      if (!m.room) m.room = idOf(await api('POST', '/room_types', { body: { room_type: { property_id: m.property, title: String(p.short || p.name).slice(0, 200), count_of_rooms: 1, occ_adults: Math.max(1, +p.maxGuests || 2), occ_children: 0, occ_infants: 0, room_kind: 'room' } } }));
      if (!m.rate) m.rate = idOf(await api('POST', '/rate_plans', { body: { rate_plan: { property_id: m.property, room_type_id: m.room, title: 'Standard', sell_mode: 'per_room', rate_mode: 'manual', currency: 'GBP', meal_type: 'none', options: [{ occupancy: Math.max(1, +p.maxGuests || 2), is_primary: true, rate: String((+p.nightly || 100).toFixed(2)) }] } } }));
      map[p.id] = m;
      await save(w.id, i => { i.map = i.map || {}; i.map[p.id] = m; });
      log('hub', w.id, 'set up', p.id, m.property);
    }
  }

  /* ---------- push: open nights, prices, minimum stays ---------- */
  // What each home should look like everywhere, as ranges of equal values.
  function plan(w) {
    const out = {}; const s = w.state; const BB = w.BB; const prices = s.account.tier === 'all';
    const i = s.integrations.find(x => x.id === 'hub'); const today = s.today;
    for (const p of s.properties) {
      const m = (i.map || {})[p.id]; if (!m || !m.rate) continue;
      const bl = BB.q.blocked(p.id); const avail = [], price = [], min = [];
      for (let k = 0; k < DAYS; k++) {
        const d = ical.addDay(today, k);
        avail.push([d, bl.has(d) ? 0 : 1]);
        if (prices) { price.push([d, (+BB.nightPrice(p, d) || 0).toFixed(2)]); min.push([d, String(BB.nightMin(p, d))]); }
      }
      const runs = list => { const r = []; for (const [d, v] of list) { const last = r[r.length - 1]; if (last && last.v === v && ical.addDay(last.to, 1) === d) last.to = d; else r.push({ from: d, to: d, v }); } return r; };
      out[p.id] = { m, avail: runs(avail), price: prices ? runs(price) : null, min: prices ? runs(min) : null };
    }
    return out;
  }
  // Only what changed goes to Channex. The last values sent are kept per home as date ranges; a change is compared night
  // by night and only the nights that differ are sent, grouped into ranges, in one call for open nights and one for
  // prices. A new day entering the 500 day window is just one more changed night. A full send happens when a home is
  // first set up, or when asked for (force), never on a timer.
  const expand = runs => { const m = new Map(); for (const r of runs || []) for (let d = r.from; d <= r.to; d = ical.addDay(d, 1)) m.set(d, r.v); return m; };
  const changed = (prev, next) => { if (!prev) return next; const old = expand(prev); const out = []; for (const r of next) for (let d = r.from; d <= r.to; d = ical.addDay(d, 1)) if (old.get(d) !== r.v) { const last = out[out.length - 1]; if (last && last.v === r.v && ical.addDay(last.to, 1) === d) last.to = d; else out.push({ from: d, to: d, v: r.v }); } return out; };
  // Price and minimum stay are compared on their own, so a price change sends only the rate and a minimum stay change
  // only min_stay_arrival (Channex reads a restriction carrying both as a snapshot, not a delta).
  const split = (runs, k) => runs && runs.map(r => ({ from: r.from, to: r.to, v: String(r.v).split('/')[k] })); // homes saved before the split
  function restrictionRuns(dp, dm) {
    const night = new Map();
    for (const r of dp) for (let d = r.from; d <= r.to; d = ical.addDay(d, 1)) night.set(d, Object.assign(night.get(d) || {}, { rate: r.v }));
    for (const r of dm) for (let d = r.from; d <= r.to; d = ical.addDay(d, 1)) night.set(d, Object.assign(night.get(d) || {}, { min_stay_arrival: +r.v }));
    const out = [];
    for (const d of [...night.keys()].sort()) {
      const v = night.get(d), key = JSON.stringify(v), last = out[out.length - 1];
      if (last && last.key === key && ical.addDay(last.to, 1) === d) last.to = d; else out.push({ from: d, to: d, key, v });
    }
    return out;
  }
  // All homes' changes go in one call for open nights and one for prices and minimum stays, as Channex asks.
  async function push(w, { force } = {}) {
    const i = w.state.integrations.find(x => x.id === 'hub'); const last = Object.assign({}, i.last || {}); const status = {}; const tasks = [];
    const av = [], rs = [], props = new Set(), next = {}; const now = new Date().toISOString();
    for (const [pid, P] of Object.entries(plan(w))) {
      const was = force ? {} : (last[pid] || {});
      const da = changed(was.avail, P.avail);
      const dp = P.price ? changed(was.price || split(was.rates, 0), P.price).filter(r => +r.v > 0) : [];
      const dm = P.min ? changed(was.min || split(was.rates, 1), P.min) : [];
      const dr = restrictionRuns(dp, dm);
      for (const r of da) av.push({ property_id: P.m.property, room_type_id: P.m.room, date_from: r.from, date_to: r.to, availability: r.v });
      for (const r of dr) rs.push(Object.assign({ property_id: P.m.property, rate_plan_id: P.m.rate, date_from: r.from, date_to: r.to }, r.v));
      if (da.length || dr.length) props.add(P.m.property);
      next[pid] = { avail: P.avail, price: P.price || null, min: P.min || null, at: (da.length || dr.length) ? Date.now() : (was.at || Date.now()), n: [da.length, dr.length] };
    }
    let err = null;
    try {
      if (av.length) { for (const pr of props) await ariSlot(pr); tasks.push(...taskOf(await api('POST', '/availability', { body: { values: av } }))); }
      if (rs.length) { for (const pr of props) await ariSlot(pr); tasks.push(...taskOf(await api('POST', '/restrictions', { body: { values: rs } }))); }
    } catch (e) { err = 'The channel connection ' + e.message; log('channex push', w.id, e.message); }
    for (const [pid, n] of Object.entries(next)) {
      const st = { checked: now };
      if (err) st.error = err; else { st.ok = now; if (n.n[0] || n.n[1]) st.sent = { nights: n.n[0], prices: n.n[1] }; delete n.n; last[pid] = n; }
      status[pid] = st;
    }
    if (tasks.length) log('channex tasks', w.id, tasks.join(','));
    await save(w.id, x => {
      x.last = last; delete x.sent; x.status = Object.assign({}, x.status || {}, status);
      if (tasks.length) x.tasks = [{ at: now, ids: tasks, nights: av.length, prices: rs.length }].concat(x.tasks || []).slice(0, 30);
      const e2 = Object.values(x.status).map(v => v.error).find(Boolean) || null;
      x.error = e2; const s = w.state; if (!e2) x.lastSync = s.today + 'T' + s.clock;
    });
    return { tasks };
  }

  /* ---------- pull: bookings from every site ---------- */
  const short = c => { if (!c) return ''; const n = String(c.name || '').trim(), sn = String(c.surname || '').trim(); const real = x => x && x !== '***'; return [real(n) ? n : '', real(sn) ? sn[0] + '.' : ''].filter(Boolean).join(' '); };
  let pulling = null;
  // Bookings come in two ways. The webhook names the revision, which we read by its id: bookings made in Channex itself
  // (Booking CRS) are acknowledged on creation and never reach the feed, so this is the only way to see them. The feed
  // then picks up anything a missed webhook left behind. Each revision is saved, then acknowledged.
  function pull(hint) {
    const rev = hint && ((hint.payload && hint.payload.revision_id) || hint.revision_id);
    if (rev) return pullOne(String(rev)).then(() => pull());
    if (!pulling) pulling = pullNow().finally(() => { pulling = null; }); return pulling;
  }
  async function take(it) {
    const a = Object.assign({ id: it.id }, it.attributes || {});
    const at = await idx(a.property_id);
    if (!at) { log('hub', 'booking for a property we do not know', a.property_id); return false; } // left in the feed; someone must look
    const room = (a.rooms || [])[0] || {};
    const r = { ref: String(a.booking_id || a.id), status: a.status, from: a.arrival_date || room.checkin_date, to: a.departure_date || room.checkout_date, ota: a.ota_name, guest: short(a.customer), code: a.ota_reservation_code || a.unique_id || '', amount: a.amount ? String(a.amount) : null, currency: a.currency || '' };
    try {
      await ws.withWs(at.wid, BB => BB.act.applyHubBooking(at.pid, r), { action: 'channexBooking' });
      if (a.acknowledge_status !== 'acknowledged') await api('POST', '/booking_revisions/' + encodeURIComponent(a.id) + '/ack');
      return true;
    } catch (e) { log('channex pull', at.wid, a.id, e.message); return false; }
  }
  async function pullOne(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id) || !ready() || !(await gate()).live) return { read: 0 };
    try { const j = await api('GET', '/booking_revisions/' + id); return { read: j && j.data && (await take(j.data)) ? 1 : 0 }; } catch (e) { log('channex revision', id, e.message); return { read: 0 }; }
  }
  async function pullNow() {
    if (!ready() || !(await gate()).live) return { read: 0 };
    let read = 0;
    for (let page = 0; page < 10; page++) {
      const j = await api('GET', '/booking_revisions/feed', { query: { 'order[inserted_at]': 'asc', 'pagination[limit]': '100' } });
      const list = (j && j.data) || []; if (!list.length) break;
      let done = 0;
      for (const it of list) if (await take(it)) { read++; done++; }
      if (!done) break; // nothing could be saved; try again on the next tick rather than spin
    }
    return { read };
  }

  /* ---------- webhook: a nudge, then we read the feed ---------- */
  // Where Channex sends booking webhooks. On Supabase that is the function's own address: the web host's bot check
  // answers Channex with a "Security Verification" page (401), and supabase/adapter.js lets this one path in directly.
  // The secret travels in x-cx-hook, because the pass-through drops any x-bb-* header a caller sends.
  const hookUrl = () => C.hookUrl || require('./hook-base')(cfg) + '/webhooks/channex';
  // Registers the webhook once, and repairs it when the address or the secret header changes (a changed secret meant
  // every delivery was refused). The secret itself is never stored, only a short fingerprint of it.
  async function ensureHook() {
    if (!ready() || !cfg.baseUrl || /localhost|127\.0\.0\.1/.test(cfg.baseUrl)) return;
    const url = hookUrl(), fp = crypto.createHash('sha256').update('x-cx-hook:' + hookSecret()).digest('hex').slice(0, 12);
    const r = await kvGet.get('channex:hook'), old = r ? JSON.parse(r.v) : null;
    if (old && old.base === base() && old.url === url && old.fp === fp) return;
    const body = { webhook: { callback_url: url, event_mask: 'booking_new;booking_modification;booking_cancellation', is_global: true, is_active: true, send_data: false, headers: { 'x-cx-hook': hookSecret() } } };
    try {
      let j = null;
      if (old && old.base === base() && old.id) j = await api('PUT', '/webhooks/' + old.id, { body }).catch(e => { if (e.status === 404) return null; throw e; });
      if (!j) j = await api('POST', '/webhooks', { body });
      await kvSet.run('channex:hook', JSON.stringify({ base: base(), id: idOf(j) || (old && old.id) || null, url, fp }));
    } catch (e) { log('channex hook', e.message); if (e.status === 422) await kvSet.run('channex:hook', JSON.stringify({ base: base(), id: null, url, fp, note: e.message })); }
  }
  const hookOk = h => { const a = Buffer.from(String(h || '')), b = Buffer.from(hookSecret()); return a.length === b.length && crypto.timingSafeEqual(a, b); };

  /* ---------- the Channex screen where the host links Airbnb, Booking.com, Vrbo ---------- */
  async function connectUrl(w, pid) {
    const i = w.state.integrations.find(x => x.id === 'hub'); const m = i && i.map && i.map[pid];
    if (!m || !m.property) throw new ApiError('is still setting up this home. Try again in a minute.', 409);
    const j = await api('POST', '/auth/one_time_token', { body: { one_time_token: { property_id: m.property, group_id: i.cxGroup || undefined, username: 'bb-' + w.id } } });
    const t = j && j.data && j.data.token; if (!t) throw new ApiError('did not give us a sign-in link.');
    const q = new URLSearchParams({ oauth_session_key: t, app_mode: 'headless', redirect_to: '/channels', property_id: m.property, lng: 'en' }); if (i.cxGroup) q.set('group_id', i.cxGroup);
    // CHANNEX_FRAME_BASE: our own white-label domain for the screen (set up with Channex support), so hosts see our address.
    return String(C.frameBase || base()).replace(/\/+$/, '') + '/auth/exchange?' + q.toString();
  }

  /* ---------- one workspace, from a change or the scheduled tick ---------- */
  // Changes made close together (a host saving several prices in a row) wait a few seconds and go as one update.
  // One run per workspace at a time; a run that has not started yet takes in every change made before it starts.
  // The wait restarts with each new change, up to a minute in all, so a host editing several nights goes as one update.
  const running = new Map(), waiting = new Map(), due = new Map();
  function run(w, opts = {}) {
    const ms = +C.batchMs > 0 ? +C.batchMs : 0;
    if (!opts.force && waiting.has(w.id)) { const d = due.get(w.id); if (d) d.at = Math.min(d.first + 60000, Date.now() + ms); return waiting.get(w.id); }
    const prev = running.get(w.id) || Promise.resolve();
    const d = { first: Date.now(), at: Date.now() + ms }; if (!opts.force) due.set(w.id, d);
    // On Supabase, saves can land on different copies of the server, so the wait is also written down: each change
    // claims the run, and after the quiet spell only the newest claim sends; older ones step aside.
    const me = crypto.randomBytes(6).toString('hex'); const key = 'channex:due:' + w.id;
    const claim = async () => { if (!ms || opts.force) return; const r = await kvGet.get(key).catch(() => null), o = r ? JSON.parse(r.v) : null; const first = o && o.at > Date.now() - 1000 ? o.first : Date.now(); d.first = Math.min(d.first, first); d.at = Math.min(first + 60000, d.at); await kvSet.run(key, JSON.stringify({ id: me, first, at: d.at })); };
    const mine = async () => { if (!ms || opts.force) return true; const r = await kvGet.get(key).catch(() => null), o = r ? JSON.parse(r.v) : null; return !o || o.id === me; };
    const settle = async () => { while (ms && Date.now() < d.at) await sleep(Math.max(50, d.at - Date.now())); };
    const next = prev.then(claim).then(settle).then(async () => { if (waiting.get(w.id) === next) { waiting.delete(w.id); due.delete(w.id); } if (!(await mine())) return; return runNow(w.id, opts); }).catch(e => log('hub', w.id, e.message));
    if (!opts.force) waiting.set(w.id, next);
    running.set(w.id, next); next.finally(() => { if (running.get(w.id) === next) running.delete(w.id); if (waiting.get(w.id) === next) waiting.delete(w.id); });
    return next;
  }
  async function runNow(wid, opts) {
    let w = await ws.open(wid); if (!w || w.kind !== 'live') return;
    const i = w.state.integrations.find(x => x.id === 'hub'); if (!i || !i.connected) return;
    const g = await gate();
    if (!g.live) { if (!i.waiting) await save(wid, x => { x.waiting = true; }); return; }
    try { await provision(w); } catch (e) { log('channex provision', wid, e.message); await save(wid, x => { x.error = 'The channel connection ' + e.message; }); return; }
    if (i.waiting) await save(wid, x => { x.waiting = false; });
    w = await ws.open(wid);
    await push(w, opts);
  }

  return { ready, gate, pub, api, provision, push, pull, run, connectUrl, ensureHook, hookOk, hookSecret, plan };
};
module.exports.ApiError = ApiError;

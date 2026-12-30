// Email sending health, /admin/sending: connecting Resend from the team page, the sending domains and their DNS
// records, Resend's delivery webhook (bounces, spam complaints, deliveries), the do-not-email list, held emails and
// the numbers mailbox providers judge us on.
//
// - The Resend key can be pasted on the team page when it cannot go into the server's environment (RESEND_API_KEY,
//   when set, always wins). It is checked with Resend, kept encrypted with a key derived from the server secret, and
//   the app then adds our two sending domains to Resend and creates the webhook itself, so nothing is copied by hand
//   except the DNS records, which go into 20i.
// - The webhook (/webhooks/resend) is signed (Svix). Hard bounces and Resend's own suppressions stop every email to
//   that address; spam complaints stop marketing and take the person off the lead series. messaging.js checks the list
//   before each send.
// - Held emails are the ones made while sending was off (status 'test'). The team can pick which to send once
//   sending works, for example a new host's welcome email. Nothing is released by itself.
'use strict';
const crypto = require('crypto');

const EVENTS = ['email.sent', 'email.delivered', 'email.delivery_delayed', 'email.bounced', 'email.complained', 'email.failed', 'email.suppressed', 'email.opened', 'email.clicked'];
const DAY = 864e5;

module.exports = function ({ db, cfg, msg, log, env }) {
  env = env || process.env;
  const get = db.prepare('SELECT v FROM kv WHERE k = ?'), set = db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)'), del = db.prepare('DELETE FROM kv WHERE k = ?');
  const KEY = 'config:resend_key', STATE = 'config:resend';
  const envKey = !!cfg.email.resendKey, postmark = !cfg.email.resendKey && !!cfg.email.postmarkToken;
  const api = () => cfg.email.apiBase || 'https://api.resend.com';
  const box = crypto.createHash('sha256').update('bb-resend-key:' + cfg.secret).digest();
  const seal = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', box, iv); const e = Buffer.concat([c.update(t, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); };
  const unseal = b64 => { const b = Buffer.from(b64, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', box, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); };
  const fp = () => crypto.createHash('sha256').update(String(cfg.email.resendKey || '')).digest('hex').slice(0, 16);
  const readState = async () => { const r = await get.get(STATE); try { return r ? JSON.parse(r.v) : {}; } catch (_) { return {}; } };
  const saveState = s => set.run(STATE, JSON.stringify(s));

  /* ---------- the key ---------- */
  let loaded = null;
  async function loadKey() {
    if (envKey || postmark) return;
    const r = await get.get(KEY); let k = '';
    try { k = r ? unseal(r.v) : ''; } catch (_) { log('email config', 'saved Resend key could not be read'); }
    cfg.email.resendKey = k || undefined; cfg.email.provider = k ? 'resend' : null;
  }
  function load() { if (!loaded) loaded = loadKey().catch(e => { loaded = null; log('email config', e.message); }); return loaded; }

  async function resend(method, p, body, key) {
    const res = await fetch(api() + p, { method, headers: { authorization: 'Bearer ' + (key || cfg.email.resendKey), 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.message || 'Resend error ' + res.status), { status: res.status, name2: j.name });
    return j;
  }
  const restricted = e => e && (e.name2 === 'restricted_api_key' || /restricted/i.test(e.message || ''));

  async function saveKey(k) {
    k = String(k || '').trim();
    if (envKey) return { error: 'This server already has RESEND_API_KEY in its settings, which wins over a saved key.' };
    if (postmark) return { error: 'This server sends through Postmark (POSTMARK_TOKEN is set).' };
    if (!/^re_[A-Za-z0-9_]{10,}$/.test(k)) return { error: 'That does not look like a Resend API key. It starts with re_.' };
    let sendOnly = false;
    try { await resend('GET', '/domains', null, k); } catch (e) {
      if (restricted(e)) sendOnly = true; else return { error: 'Resend did not accept that key: ' + e.message };
    }
    await set.run(KEY, seal(k));
    cfg.email.resendKey = k; cfg.email.provider = 'resend'; loaded = Promise.resolve();
    const s = { fp: fp(), sendOnly, at: Date.now() }; await saveState(s);
    if (sendOnly) return { ok: true, sendOnly: true };
    const r = await ensure(Date.now(), true);
    return { ok: true, setup: r };
  }
  async function removeKey() {
    if (envKey || postmark) return { error: 'The key is set in the server settings, so it cannot be removed here.' };
    await del.run(KEY); await del.run(STATE); cfg.email.resendKey = undefined; cfg.email.provider = null; loaded = Promise.resolve();
    return { ok: true };
  }

  /* ---------- sending domains and the webhook ---------- */
  const domainOf = a => (String(a || '').match(/@([^>\s]+)>?\s*$/) || [])[1] || '';
  const sendingDomains = () => [...new Set([domainOf(cfg.email.from), domainOf(cfg.leads && cfg.leads.from), cfg.email.guestFromDomain].filter(Boolean).map(x => x.toLowerCase()))];
  const hookUrl = () => require('./hook-base')(cfg) + '/webhooks/resend'; // straight to the function on Supabase (see hook-base.js)

  // Adds missing domains and the webhook, and refreshes each domain's status. From the tick at most every 30 minutes
  // (every 6 hours once everything is verified), or straight away from the team page.
  async function ensure(t = Date.now(), force) {
    await load();
    if (cfg.email.provider !== 'resend') return null;
    const s = await readState();
    if (s.fp !== fp()) { for (const k of Object.keys(s)) delete s[k]; s.fp = fp(); }
    if (s.sendOnly) return s;
    // A webhook made for the old address (through the website) moves to the new one; its signing secret stays the same.
    if (s.webhookId && s.webhookSecret && s.hookUrl !== hookUrl()) {
      try { await resend('PATCH', '/webhooks/' + s.webhookId, { endpoint: hookUrl() }); s.hookUrl = hookUrl(); await saveState(s); log('email', 'Resend webhook now goes to ' + hookUrl()); }
      catch (e) { log('email webhook url', e.message); }
    }
    const allGood = s.domains && sendingDomains().every(d => s.domains[d] && s.domains[d].status === 'verified') && s.webhookId;
    if (!force && s.at && t - s.at < (allGood ? 6 * 3600e3 : 30 * 60e3)) return s;
    s.at = t; s.error = '';
    try {
      const list = (await resend('GET', '/domains')).data || [];
      s.domains = s.domains || {};
      for (const name of sendingDomains()) {
        let d = list.find(x => String(x.name).toLowerCase() === name);
        if (!d) { d = await resend('POST', '/domains', { name, region: 'eu-west-1' }); log('email', 'Added ' + name + ' to Resend'); }
        const full = d.records ? d : await resend('GET', '/domains/' + d.id);
        if (full.status !== 'verified' && (force || (s.domains[name] && s.domains[name].status !== full.status) || !s.domains[name])) await resend('POST', '/domains/' + d.id + '/verify').catch(() => {});
        s.domains[name] = { id: d.id, status: full.status, region: full.region, records: (full.records || []).map(r => ({ record: r.record, type: r.type, name: r.name, value: r.value, priority: r.priority, ttl: r.ttl, status: r.status })) };
      }
      if (!s.webhookId || !s.webhookSecret) {
        const hooks = (await resend('GET', '/webhooks').catch(() => ({ data: [] }))).data || [];
        let h = hooks.find(x => x.endpoint === hookUrl() || x.endpoint === cfg.baseUrl + '/webhooks/resend');
        if (h) h = await resend('GET', '/webhooks/' + h.id);
        else { h = await resend('POST', '/webhooks', { endpoint: hookUrl(), events: EVENTS }); log('email', 'Resend webhook created'); }
        if (h && h.signing_secret) { s.webhookId = h.id; s.webhookSecret = seal(h.signing_secret); s.hookUrl = h.endpoint || hookUrl(); }
      }
    } catch (e) {
      if (restricted(e)) s.sendOnly = true; else { s.error = e.message; log('email setup', e.message); }
    }
    await saveState(s);
    return s;
  }

  /* ---------- the webhook ---------- */
  async function hookSecret() {
    if (env.RESEND_WEBHOOK_SECRET) return env.RESEND_WEBHOOK_SECRET;
    const s = await readState(); try { return s.webhookSecret ? unseal(s.webhookSecret) : ''; } catch (_) { return ''; }
  }
  // Svix signatures: base64 HMAC-SHA256 of "id.timestamp.body" with the base64 part of whsec_…, five minutes' leeway.
  function verify(secret, headers, raw, now) {
    const id = headers['svix-id'], ts = headers['svix-timestamp'], sig = String(headers['svix-signature'] || '');
    if (!secret || !id || !ts || !sig) return false;
    if (Math.abs((now || Date.now()) / 1000 - Number(ts)) > 300) return false;
    const key = Buffer.from(String(secret).replace(/^whsec_/, ''), 'base64');
    const want = Buffer.from(crypto.createHmac('sha256', key).update(id + '.' + ts + '.' + raw).digest('base64'));
    return sig.split(' ').some(p => { const v = Buffer.from(p.split(',')[1] || ''); return v.length === want.length && crypto.timingSafeEqual(v, want); });
  }
  const byPid = db.prepare('SELECT id, status, meta FROM outbox WHERE provider_id = ? ORDER BY id DESC LIMIT 1');
  const setRow = db.prepare('UPDATE outbox SET status = ?, error = ?, meta = ? WHERE id = ?');
  const supSet = db.prepare('INSERT OR REPLACE INTO email_suppress (email, reason, detail, source, at) VALUES (?, ?, ?, ?, ?)');
  const supOne = db.prepare('SELECT reason FROM email_suppress WHERE email = ?');
  const optOut = db.prepare('INSERT OR IGNORE INTO lead_optout (email, at) VALUES (?, ?)');
  async function suppress(email, reason, detail, source) {
    email = String(email || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return false;
    const was = await supOne.get(email);
    if (was && was.reason === 'bounce' && reason === 'complaint') reason = 'bounce'; // a bounce already stops everything
    await supSet.run(email, reason, String(detail || '').slice(0, 300), source || 'resend', Date.now());
    if (reason !== 'bounce') await optOut.run(email, Date.now()); // complaints and manual removals end the lead series too
    return true;
  }

  async function webhook(raw, headers) {
    const secret = await hookSecret();
    if (!verify(secret, headers, raw)) return { status: 401 };
    let ev; try { ev = JSON.parse(raw); } catch (_) { return { status: 400 }; }
    const d = ev.data || {}, type = String(ev.type || ''), to = [].concat(d.to || [])[0];
    const row = d.email_id ? await byPid.get(d.email_id) : null;
    let m = {}; if (row) try { m = JSON.parse(row.meta || '{}') || {}; } catch (_) {}
    const at = Date.parse(ev.created_at || '') || Date.now();
    const put = (status, error) => row && setRow.run(status, error == null ? null : String(error).slice(0, 300), JSON.stringify(m), row.id);
    if (type === 'email.delivered') { if (row && ['sent', 'sending', 'retry'].includes(row.status)) { m.delivered = at; await put('delivered'); } }
    else if (type === 'email.delivery_delayed') { if (row) { m.delayed = at; await put(row.status); } }
    else if (type === 'email.bounced') {
      const b = d.bounce || {}, hard = /permanent/i.test(b.type || '') || !b.type;
      m.bounce = { type: b.type || '', sub: b.subType || '', at }; await put('bounced', b.message || 'Bounced');
      if (hard) await suppress(to, 'bounce', b.message || b.subType || 'Hard bounce');
    } else if (type === 'email.complained') { m.complained = at; await put('complained', 'Marked as spam by the recipient'); await suppress(to, 'complaint', 'Marked an email as spam'); }
    else if (type === 'email.suppressed') { await put('suppressed', (d.suppressed && d.suppressed.message) || 'On Resend\'s suppression list'); await suppress(to, 'bounce', 'On Resend\'s suppression list'); }
    else if (type === 'email.failed') { await put('failed', (d.failed && d.failed.reason) || 'Resend could not send it'); }
    else if (type === 'email.opened') { if (row) { m.opened = m.opened || at; m.opens = (m.opens || 0) + 1; await put(row.status); } }
    else if (type === 'email.clicked') { if (row) { m.clicked = m.clicked || at; m.clicks = (m.clicks || 0) + 1; await put(row.status); } }
    return { status: 200 };
  }

  /* ---------- DNS checks (DMARC, and whether Resend's records are visible yet) ---------- */
  const dnsCache = new Map();
  async function txt(name) {
    const c = dnsCache.get(name); if (c && Date.now() - c.at < 5 * 60e3) return c.v;
    let v = null;
    try {
      const r = await fetch('https://dns.google/resolve?type=TXT&name=' + encodeURIComponent(name), { signal: AbortSignal.timeout(4000) });
      const j = await r.json(); v = (j.Answer || []).filter(a => a.type === 16).map(a => String(a.data).replace(/^"|"$/g, '').replace(/"\s*"/g, ''));
    } catch (_) { v = null; }
    dnsCache.set(name, { at: Date.now(), v }); return v;
  }
  const orgDomain = d => { const p = d.split('.'); return p.slice(/^(co|org|ac|gov|ltd|plc|me|net)$/.test(p[p.length - 2]) && p.length > 2 ? -3 : -2).join('.'); };
  async function dmarc(domain) {
    for (const n of [domain, orgDomain(domain)]) {
      const r = await txt('_dmarc.' + n); if (r === null) return { unknown: true };
      const rec = r.find(x => /^v=DMARC1/i.test(x)); if (rec) return { on: n, record: rec, policy: ((rec.match(/;\s*p=(\w+)/i) || [])[1] || '').toLowerCase() };
    }
    return { missing: true };
  }

  /* ---------- numbers ---------- */
  async function stats(days) {
    const since = Date.now() - (days || 30) * DAY;
    const rows = await db.prepare("SELECT status, count(*) AS n FROM outbox WHERE channel = 'email' AND created_at > ? GROUP BY status").all(since);
    const n = {}; for (const r of rows) n[r.status] = Number(r.n);
    const out = (n.sent || 0) + (n.delivered || 0) + (n.bounced || 0) + (n.complained || 0);
    return { n, out, delivered: n.delivered || 0, bounced: n.bounced || 0, complained: n.complained || 0, failed: n.failed || 0, retry: n.retry || 0, suppressed: n.suppressed || 0,
      bounceRate: out ? (n.bounced || 0) / out : 0, complaintRate: out ? (n.complained || 0) / out : 0 };
  }

  /* ---------- the team page ---------- */
  function admin({ ui, E, send, formParams, email }) {
    const pct = x => (Math.round(x * 1000) / 10).toFixed(1) + '%';
    const when = t => new Date(Number(t)).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const PILL = { verified: 'good', pending: 'warn', not_started: 'muted', failed: 'bad', temporary_failure: 'warn' };
    const LABEL = { verified: 'Verified', pending: 'Checking', not_started: 'Waiting for DNS', failed: 'Failed', temporary_failure: 'Retrying' };
    const btn = (action, label, hidden, cls) => '<form method="post" action="/admin/sending/' + action + '" style="display:inline">' + (hidden || '') + '<button class="btn ' + (cls || 'ghost') + ' sm" type="submit">' + E(label) + '</button></form>';

    async function page(req, res, note, err) {
      await load();
      const s = await readState(), st = await stats(30), me = await email();
      const on = cfg.email.provider, keyFrom = envKey ? 'server settings' : postmark ? 'Postmark' : 'team page';
      const held = await db.prepare("SELECT id, recipient, subject, meta, created_at FROM outbox WHERE channel = 'email' AND status = 'test' ORDER BY id DESC LIMIT 60").all();
      const problems = await db.prepare("SELECT id, recipient, subject, status, error, created_at FROM outbox WHERE channel = 'email' AND status IN ('failed', 'bounced', 'complained', 'retry') ORDER BY id DESC LIMIT 25").all();
      const sup = await db.prepare('SELECT email, reason, detail, source, at FROM email_suppress ORDER BY at DESC LIMIT 200').all().catch(() => null);
      const recent = await db.prepare("SELECT id, recipient, subject, status, meta, created_at FROM outbox WHERE channel = 'email' AND status <> 'test' ORDER BY id DESC LIMIT 50").all();

      const kpis = '<div class="adm-kpis">' +
        ui.kpi('Emails sent, 30 days', st.out + st.failed, '', st.delivered + ' confirmed delivered') +
        ui.kpi('Bounce rate', pct(st.bounceRate), '', st.bounceRate > 0.04 ? 'Too high: clean the list now' : st.bounceRate > 0.02 ? 'Watch this: keep it under 2%' : 'Healthy: under 2%') +
        ui.kpi('Spam complaints', pct(st.complaintRate), '', st.complaintRate >= 0.003 ? 'Over Gmail\'s 0.3% limit' : st.complaintRate > 0.001 ? 'Keep it under 0.1%' : 'Healthy: under 0.1%') +
        ui.kpi('Waiting to retry', st.retry, '', st.failed + ' failed for good') +
        ui.kpi('Held, not sent', held.length, '', on ? 'made before sending was on' : 'sending is off') + '</div>';

      const conn = ui.card('Connection', on ? ui.pill('good', 'Sending') : ui.pill('bad', 'Off'),
        (on ? '<p class="adm-help" style="margin:0 0 12px">Sending through <b>' + E(on === 'resend' ? 'Resend' : 'Postmark') + '</b>, key from the ' + E(keyFrom) + (on === 'resend' && cfg.email.resendKey ? ' (ending ' + E(String(cfg.email.resendKey).slice(-4)) + ')' : '') + '. From address: <code>' + E(cfg.email.from) + '</code>. Guest emails: <code>bookings@' + E(cfg.email.guestFromDomain) + '</code>.</p>' +
          (s.sendOnly ? '<p class="adm-help" style="margin:0 0 12px"><b>This key can only send.</b> To see domain status and switch on bounce handling automatically, paste a Full access key instead.</p>' : '') +
          (s.error ? '<p class="adm-help" style="margin:0 0 12px;color:var(--bad)">Last setup check: ' + E(s.error) + '</p>' : '') +
          '<div class="adm-inline">' + btn('test', 'Send a test to ' + me, '', 'primary') + (on === 'resend' && !s.sendOnly ? ' ' + btn('verify', 'Check domains again') : '') + (!envKey && !postmark && on ? ' ' + btn('forget', 'Remove key') : '') + '</div>'
          : '<p class="adm-help" style="margin:0 0 12px">No email goes out until this is connected. Booking confirmations, door codes, password resets and host emails are kept as held emails instead.</p>' +
            '<ol class="adm-help" style="margin:0 0 12px;padding-left:18px"><li>Sign in at <a href="https://resend.com/api-keys" target="_blank" rel="noopener">resend.com/api-keys</a> (the free plan is enough to start).</li><li>Create an API key with <b>Full access</b>, so the app can add the domains and webhook for you.</li><li>Paste it here. The app adds ' + sendingDomains().map(d => '<code>' + E(d) + '</code>').join(' and ') + ' to Resend and shows the DNS records to add in 20i.</li></ol>') +
        (!envKey && !postmark ? '<form method="post" action="/admin/sending/key" class="adm-form" style="margin-top:12px">' + ui.field('key', '', on ? 'Replace the Resend API key' : 'Resend API key', { ph: 're_…', type: 'password', req: true, extra: ' autocomplete="off"' }) + '<div class="row"><button class="btn primary" type="submit">Save and set up</button></div></form>' : ''));

      // domains
      let doms = '';
      for (const name of sendingDomains()) {
        const d = (s.domains || {})[name], dm = await dmarc(name);
        const recs = d && d.records && d.records.length ? ui.table(['Type', 'Name (host) in 20i', 'Value', 'Priority', 'Status'], d.records.map(r => '<tr><td>' + E(r.type) + '</td><td><code>' + E(r.name) + '</code></td><td style="max-width:360px;word-break:break-all"><code>' + E(r.value) + '</code></td><td>' + E(r.priority == null ? '' : r.priority) + '</td><td>' + ui.pill(PILL[r.status] || 'muted', LABEL[r.status] || r.status || '') + '</td></tr>')) : '';
        const dmTxt = dm.unknown ? 'Could not check DMARC just now.' : dm.missing ? '<b>No DMARC record.</b> Gmail and Yahoo expect one from anyone sending in bulk. In 20i add a TXT record with the name <code>_dmarc</code> and the value <code>v=DMARC1; p=none; rua=mailto:' + E(cfg.company.support || ('hello@' + orgDomain(name))) + '</code>. Move to <code>p=quarantine</code> after a month of clean reports.'
          : 'DMARC is set on <code>' + E(dm.on) + '</code> with policy <b>' + E(dm.policy || 'none') + '</b>.' + (dm.policy === 'none' ? ' That is fine to start. Tighten it to quarantine once a month of reports look clean.' : '');
        doms += ui.card(name, d ? ui.pill(PILL[d.status] || 'muted', LABEL[d.status] || d.status) : ui.pill('muted', on === 'resend' && !s.sendOnly ? 'Not added yet' : 'Not checked'),
          (recs ? '<p class="adm-help" style="margin:0 0 10px">Add these in 20i: <b>Manage Hosting → booking-booster.co.uk → Manage DNS</b>. Type the name exactly as shown (20i adds the domain itself). The SPF record goes on the <code>send</code> name, not the bare domain, so it does not clash with your existing mailbox SPF. DNS can take up to an hour; the app checks every 30 minutes.</p>' + recs : '') +
          '<p class="adm-help" style="margin:10px 0 0">' + dmTxt + '</p>');
      }

      const heldCard = ui.card('Held emails', held.length ? held.length + (held.length === 60 ? '+' : '') : '',
        held.length ? '<form method="post" action="/admin/sending/release"><p class="adm-help" style="margin:0 0 10px">These were made while sending was off and were never delivered. Tick the ones that still make sense to send now (a welcome email, a password reset from minutes ago is probably stale). They go exactly as written.</p>' +
          ui.table(['', 'To', 'Subject', 'Made'], held.map(h => '<tr><td><input type="checkbox" name="id" value="' + h.id + '"' + (on ? '' : ' disabled') + '></td><td>' + E(h.recipient) + '</td><td>' + E(h.subject || '') + '</td><td class="num">' + when(h.created_at) + '</td></tr>')) +
          '<div class="row" style="margin-top:12px">' + (on ? '<button class="btn primary sm" type="submit">Send the ticked emails</button>' : '<span class="adm-help">Connect sending first.</span>') + '</div></form>'
          : '<p class="adm-help" style="margin:0">Nothing held.</p>');

      const probCard = ui.card('Problems', problems.length ? 'latest ' + problems.length : '',
        ui.table(['To', 'Subject', 'What happened', 'When'], problems.map(r => '<tr><td>' + E(r.recipient) + '</td><td>' + E(r.subject || '') + '</td><td>' + ui.pill(r.status === 'retry' ? 'warn' : 'bad', { retry: 'Retrying', failed: 'Failed', bounced: 'Bounced', complained: 'Spam complaint' }[r.status] || r.status) + ' <small class="adm-help">' + E(r.error || '') + '</small></td><td class="num">' + when(r.created_at) + '</td></tr>'), 'No failed, bounced or complained emails.'), 'a-flush');

      // every email actually handed to the provider, newest first, with what Resend has told us since
      const RS = { sending: ['muted', 'Sending'], sent: ['muted', 'Sent'], delivered: ['good', 'Delivered'], retry: ['warn', 'Retrying'], failed: ['bad', 'Failed'], bounced: ['bad', 'Bounced'], complained: ['bad', 'Spam complaint'], suppressed: ['muted', 'Not sent: do-not-email list'] };
      const recentCard = ui.card('Recent emails', recent.length ? 'latest ' + recent.length : '',
        ui.table(['To', 'Subject', 'Status', 'Opened', 'Clicked', 'When'], recent.map(r => {
          let m = {}; try { m = JSON.parse(r.meta || '{}') || {}; } catch (_) {}
          const st = RS[r.status] || ['muted', r.status];
          return '<tr><td>' + E(r.recipient) + '</td><td>' + E(r.subject || '') + '</td><td>' + ui.pill(st[0], st[1]) + (m.delayed && r.status !== 'delivered' ? ' <small class="adm-help">delayed</small>' : '') + '</td><td>' + (m.opened ? when(m.opened) + (m.opens > 1 ? ' <small class="adm-help">(' + m.opens + ')</small>' : '') : '') + '</td><td>' + (m.clicked ? when(m.clicked) + (m.clicks > 1 ? ' <small class="adm-help">(' + m.clicks + ')</small>' : '') : '') + '</td><td class="num">' + when(r.created_at) + '</td></tr>';
        }), 'No emails sent yet.') + '<p class="adm-help" style="margin:10px 0 0">Delivered, opened and clicked come from Resend\'s webhook, usually within a minute. Opens and clicks only show if tracking is on for the domain in Resend.</p>', 'a-flush');

      const supCard = ui.card('Do-not-email list', sup ? sup.length + ' address' + (sup.length === 1 ? '' : 'es') : 'needs a database update',
        sup === null ? '<p class="adm-help" style="margin:0">Run <code>supabase/email.sql</code> once in Supabase to switch this on.</p>' :
          '<p class="adm-help" style="margin:0 0 10px">Bounced addresses get nothing. People who marked us as spam, or who you add here, get no marketing or sales emails, but still get booking and security emails.</p>' +
          ui.table(['Email', 'Why', 'Since', ''], sup.map(x => '<tr><td>' + E(x.email) + '</td><td>' + E({ bounce: 'Bounced', complaint: 'Marked as spam', manual: 'Asked us to stop' }[x.reason] || x.reason) + ' <small class="adm-help">' + E(x.detail || '') + '</small></td><td class="num">' + when(x.at) + '</td><td>' + btn('unsuppress', 'Remove', '<input type="hidden" name="email" value="' + E(x.email) + '">') + '</td></tr>'), 'Nobody yet.') +
          '<form method="post" action="/admin/sending/suppress" class="adm-form" style="margin-top:12px"><div class="row">' + ui.field('email', '', 'Add someone who asked us to stop', { ph: 'name@example.com', type: 'email', req: true }) + '<button class="btn ghost sm" type="submit" style="align-self:flex-end">Add</button></div></form>');

      send(res, 200, ui.shell({ title: 'Email sending', active: 'sending', email: me, note, err,
        sub: 'Whether email is going out, whether it is landing, and who must not be emailed.',
        body: kpis + '<div class="a-grid adm-top"><div class="a-s8 adm-stack">' + conn + doms + '</div><div class="a-s4 adm-stack">' + heldCard + '</div></div><div class="adm-stack" style="margin-top:16px">' + recentCard + probCard + supCard + '</div>' }), 'text/html; charset=utf-8', { 'cache-control': 'no-store' });
    }

    return async function (req, res, p, m) {
      if (m === 'GET' && p === '/admin/sending') return page(req, res);
      if (m !== 'POST') return false;
      const fp2 = await formParams(req), f = Object.fromEntries(fp2);
      if (p === '/admin/sending/key') { const r = await saveKey(f.key); if (r.error) return page(req, res, '', r.error); return page(req, res, r.sendOnly ? 'Key saved. Emails will now go out. It is a sending-only key, so add the domains and webhook in Resend yourself, or paste a Full access key.' : 'Key saved and Resend set up. Add the DNS records below in 20i.' + (r.setup && r.setup.error ? ' Setup said: ' + r.setup.error : '')); }
      if (p === '/admin/sending/forget') { const r = await removeKey(); return r.error ? page(req, res, '', r.error) : page(req, res, 'Key removed. Emails are held again until a key is saved.'); }
      if (p === '/admin/sending/verify') { const r = await ensure(Date.now(), true); return page(req, res, r && !r.error ? 'Checked with Resend.' : '', r && r.error ? r.error : ''); }
      if (p === '/admin/sending/test') {
        const to = await email(); if (!cfg.email.provider) return page(req, res, '', 'Sending is not connected yet.');
        const r = await msg.sendEmail({ to, subject: 'Test email from Bookingbooster', text: 'This is a test from the team page. If you can read it, sending works.\n\nSent ' + new Date().toUTCString(), html: '<p>This is a test from the team page. If you can read it, sending works.</p><p style="color:#666">Sent ' + E(new Date().toUTCString()) + '</p>', meta: { test: true } });
        return r.ok ? page(req, res, 'Test sent to ' + to + (r.queued ? '. Resend was busy, so it will be retried in a few minutes.' : '. Check your inbox and spam folder.')) : page(req, res, '', 'The test did not send: ' + r.error);
      }
      if (p === '/admin/sending/release') {
        const list = [...new Set(fp2.getAll('id').map(Number).filter(Boolean))].slice(0, 100);
        if (!list.length) return page(req, res, '', 'Tick at least one email.');
        let ok = 0, bad = 0; for (const id of list) { const r = await msg.resend(id, 'release'); if (r.ok) ok++; else bad++; }
        return page(req, res, ok + ' sent' + (bad ? ', ' + bad + ' could not be sent (see Problems)' : '') + '.');
      }
      if (p === '/admin/sending/unsuppress') { await db.prepare('DELETE FROM email_suppress WHERE email = ?').run(String(f.email || '').toLowerCase()); return page(req, res, 'Removed ' + f.email + ' from the do-not-email list. Lead series stay stopped.'); }
      if (p === '/admin/sending/suppress') { return (await suppress(f.email, 'manual', 'Added by the team', 'team')) ? page(req, res, 'Added ' + f.email + '.') : page(req, res, '', 'That is not an email address.'); }
      return false;
    };
  }

  return { load, ensure, saveKey, webhook, verify, suppress, stats, admin, sendingDomains, EVENTS };
};

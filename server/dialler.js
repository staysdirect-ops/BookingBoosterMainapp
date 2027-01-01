// The team's power dialler, /admin/dialler: one host at a time from the outreach list, a call button, the call result,
// notes and a follow-up, then straight on to the next host. Every call is saved in dial_calls with the agent, outcome,
// notes, duration and follow-up, and /admin/dialler/stats shows each agent's numbers. Team only: index.js checks
// ADMIN_EMAILS before calling this, except the two Twilio callbacks, which carry a signed key instead.
//
// Two ways to call:
//  - Phone (the default, costs nothing): the Call button opens tel: on the agent's own phone or softphone and starts a timer.
//  - Twilio (when TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and DIALLER_CALLER_ID are set and the agent has saved their phone):
//    Twilio rings the agent's phone, then connects the host showing our UK number, and reports the real talk time.
//
// UK rules kept here: no call until the number was screened against TPS/CTPS in the last 28 days, nobody marked
// "Do not contact" is ever offered, calls only in sensible hours (Mon to Fri 9am to 8pm, Sat 10am to 4pm, UK time),
// the number shown is always one that can be rung back, and recording (off unless DIALLER_RECORD=1) is announced.
'use strict';
const crypto = require('node:crypto');
const O = require('./outreach-admin');

// key, label, outreach status it sets, whether the agent spoke to someone, whether it needs a follow-up date
const OUTCOMES = [
  ['no_answer', 'No answer', 'Called, no answer', false],
  ['voicemail', 'Left voicemail', 'Left a message', false],
  ['callback', 'Call back later', 'Call back later', true, true],
  ['interested', 'Interested', 'Spoke, interested', true],
  ['demo', 'Demo booked', 'Demo booked', true],
  ['not_interested', 'Not interested', 'Spoke, not interested', true],
  ['wrong_number', 'Wrong number', 'Wrong number', false],
  ['dnc', 'Do not call again', 'Do not contact', true],
];
const OUT = Object.fromEntries(OUTCOMES.map(o => [o[0], { key: o[0], label: o[1], status: o[2], spoke: o[3], needsDate: !!o[4] }]));
const CALLABLE = ['Not contacted', 'Called, no answer', 'Left a message'];
const MAX_TRIES = 4, RETRY_GAP = 20 * 3600e3, TPS_DAYS = 28, LOCK_MS = 15 * 60e3, DAY = 86400e3;

// UK clock helpers
function uk(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { dow: p.weekday, day: p.year + '-' + p.month + '-' + p.day, h: +p.hour % 24, min: +p.minute };
}
// "2026-12-08T14:30" typed in UK time -> milliseconds
function ukLocal(s) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(s || ''))) return null;
  const t = Date.parse(s + ':00Z'); if (isNaN(t)) return null;
  const off = x => Date.parse(new Date(x).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T') + 'Z') - x;
  return t - off(t - off(t));
}
const ukInput = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).replace(' ', 'T').slice(0, 16);
// Calling hours. Not a legal limit in the UK, but the ICO and Ofcom expect calls at reasonable times.
function inHours(ms) {
  const t = uk(ms), m = t.h * 60 + t.min;
  if (t.dow === 'Sun') return false;
  if (t.dow === 'Sat') return m >= 600 && m < 960;
  return m >= 540 && m < 1200;
}
const HOURS_TEXT = 'Monday to Friday 9am to 8pm and Saturday 10am to 4pm, UK time';

// UK numbers to +44 form, so a screened list matches the stored numbers however they were typed.
function e164(v) {
  let d = String(v || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return /^\+\d{9,15}$/.test(d) ? d : '';
  if (d.startsWith('0044')) d = d.slice(4); else if (d.startsWith('44')) d = d.slice(2); else if (d.startsWith('0')) d = d.slice(1); else return '';
  return /^\d{9,10}$/.test(d) ? '+44' + d : '';
}
const local = v => String(v || '').replace(/^\+44/, '0');
const mmss = s => { s = Math.max(0, Math.round(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + 'h ' + String(m).padStart(2, '0') + 'm' : m + 'm ') + (h ? '' : String(s % 60).padStart(2, '0') + 's'); };
const secs = v => { const s = String(v || '').trim(); let m; if ((m = s.match(/^(\d{1,3}):(\d{1,2})$/))) return +m[1] * 60 + +m[2]; if (/^\d{1,5}$/.test(s)) return +s; return null; };
const tpsOk = (d, now) => !!(d.tps && d.tps.state === 'clear' && now - d.tps.at < TPS_DAYS * DAY);

module.exports = function ({ db, cfg, E, ui, email, send, redirect, formBody, json, log, now, fetch: fx }) {
  now = now || (() => Date.now());
  fx = fx || ((...a) => fetch(...a));
  log = log || (() => {});
  const dc = cfg.dialler || {};
  const twilioOn = () => !!(cfg.sms && cfg.sms.sid && cfg.sms.token && dc.callerId);
  const key = id => crypto.createHmac('sha256', cfg.secret).update('dial:' + id).digest('hex').slice(0, 32);
  // The owner can switch the TPS/CTPS screening requirement off for this business (kv config:tps_off, with who and when).
  // A number known to be on TPS/CTPS is still never offered, and "Do not call again" still always holds.
  async function tpsOff() { const r = await db.prepare('SELECT v FROM kv WHERE k = ?').get('config:tps_off'); try { const o = r ? JSON.parse(r.v) : null; return o && o.off ? o : null; } catch (_) { return null; } }
  const page = async (res, o) => send(res, 200, ui.shell(Object.assign({ email: await email(), active: 'dialler' }, o)), 'text/html; charset=utf-8', { 'cache-control': 'no-store' });

  /* ---------- data ---------- */
  async function leads() {
    // Scraped hosts (kind import), plus people who gave us their number in an Instagram or Facebook DM (ManyChat): those asked us, so they go first.
    const rows = await db.prepare("SELECT id, name, phone, email, data, source FROM leads WHERE kind = 'import' OR (source = 'manychat' AND phone IS NOT NULL AND phone <> '') ORDER BY id").all();
    return rows.map(r => { let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) {}
      if (r.source === 'manychat') { d.Town = d.Town || d.town || ''; d['Pitch angle'] = d['Pitch angle'] || ('they messaged us on ' + (d.channel === 'facebook' || d.channel === 'messenger' ? 'Facebook' : 'Instagram') + (d.topic === 'book-call' ? ' and asked for a call' : d.guide ? ' for the free ' + d.guide + ' guide' : '')); }
      return Object.assign(r, { d, inbound: r.source === 'manychat', status: O.STATUSES.includes(d['Outreach status']) ? d['Outreach status'] : 'Not contacted' }); });
  }
  async function lead(id) { return (await leads()).find(x => x.id === +id); }
  const saveLead = r => db.prepare("UPDATE leads SET data = ? WHERE id = ? AND (kind = 'import' OR source = 'manychat')").run(JSON.stringify(r.d), r.id);
  async function agentInfo(em) { const r = await db.prepare('SELECT v FROM kv WHERE k = ?').get('dialler:agent:' + em); let o = {}; try { o = JSON.parse(r ? r.v : '{}') || {}; } catch (_) {} return { email: em, name: o.name || nameOf(em), phone: o.phone || '' }; }
  const nameOf = em => { const n = String(em || '').split('@')[0].replace(/[._\d-]+/g, ' ').trim().split(' ')[0] || em; return n.charAt(0).toUpperCase() + n.slice(1); };
  async function names() { const rows = await db.prepare("SELECT k, v FROM kv WHERE k LIKE 'dialler:agent:%'").all(); const o = {}; rows.forEach(r => { try { o[r.k.slice(14)] = JSON.parse(r.v).name; } catch (_) {} }); return em => o[em] || nameOf(em); }
  async function callStats() { // per lead: tries, last call
    const rows = await db.prepare("SELECT lead_id, COUNT(*) AS n, MAX(started_at) AS last FROM dial_calls WHERE mode <> 'note' GROUP BY lead_id").all();
    return new Map(rows.map(r => [Number(r.lead_id), { n: Number(r.n), last: Number(r.last) }]));
  }
  const openFollowUps = () => db.prepare('SELECT * FROM dial_calls WHERE follow_up_at IS NOT NULL AND follow_up_done = 0 ORDER BY follow_up_at').all();
  async function locks() { const rows = await db.prepare('SELECT lead_id, agent, until FROM dial_locks WHERE until > ?').all(now()); return new Map(rows.map(r => [Number(r.lead_id), r.agent])); }
  const lock = (id, me) => db.prepare('INSERT OR REPLACE INTO dial_locks (lead_id, agent, until) VALUES (?, ?, ?)').run(id, me, now() + LOCK_MS);
  const unlock = id => db.prepare('DELETE FROM dial_locks WHERE lead_id = ?').run(id);

  // The next host for this agent: their follow-ups that are due, then this week's batch, then the rest of the list,
  // screened numbers before unscreened ones, priority A first.
  async function next(me) {
    const t = now(), all = await leads(), st = await callStats(), lk = await locks(), fu = await openFollowUps(), today = uk(t).day, wk = O.weekOf(t), off = await tpsOff();
    const pending = new Set(fu.map(f => Number(f.lead_id)));
    const free = r => !lk.has(r.id) || lk.get(r.id) === me;
    const mine = fu.filter(f => f.agent === me && Number(f.follow_up_at) <= t).map(f => all.find(r => r.id === Number(f.lead_id)))
      .filter(r => r && r.status !== 'Do not contact' && !r.d.outreach_hold && free(r));
    if (mine.length) return { lead: mine[0], why: 'Follow-up due' };
    const ok = r => r.phone && !r.d.outreach_hold && CALLABLE.includes(r.status) && !pending.has(r.id) && free(r) && r.d.dial_skip !== today && !(r.d.tps && r.d.tps.state === 'listed') &&
      (!st.get(r.id) || (st.get(r.id).n < MAX_TRIES && t - st.get(r.id).last > RETRY_GAP));
    const rank = r => r.inbound ? -1 : (r.d.week === wk ? 0 : 2) + (off || tpsOk(r.d, t) ? 0 : 4); // a DM lead asked us, so TPS screening does not hold them back
    const PRI = { A: 0, B: 1, C: 2 };
    const pool = all.filter(ok).sort((a, b) => rank(a) - rank(b) || ((PRI[a.d.Priority] ?? 9) - (PRI[b.d.Priority] ?? 9)) || ((+a.d.import_row || 0) - (+b.d.import_row || 0)) || a.id - b.id);
    return pool.length ? { lead: pool[0], why: pool[0].inbound ? 'Messaged us in a DM' : pool[0].d.week === wk ? 'This week\'s list' : 'From the full list' } : null;
  }

  /* ---------- pages ---------- */
  const CSS = '<style>.x-app .dl-grid{display:grid;gap:16px;align-items:start}@container xapp (min-width:1000px){.x-app .dl-grid{grid-template-columns:minmax(0,1.15fr) minmax(0,1fr)}}' +
    '.x-app .dl-num{font:600 26px var(--mono);letter-spacing:.01em;margin:6px 0 2px}.x-app .dl-meta{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0 0}' +
    '.x-app .dl-call{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:16px 0 4px}.x-app .dl-call .btn.big{font-size:16px;padding:12px 22px}' +
    '.x-app .dl-timer{font:600 20px var(--mono);min-width:80px}.x-app .dl-timer.on{color:var(--good)}' +
    '.x-app .dl-outs{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.x-app .dl-outs label{display:flex;gap:8px;align-items:center;border:1px solid var(--line);border-radius:10px;padding:10px 12px;cursor:pointer;font-weight:600;font-size:14px}' +
    '.x-app .dl-outs input{accent-color:var(--primary)}.x-app .dl-outs label:has(input:checked){border-color:var(--primary);box-shadow:inset 0 0 0 1px var(--primary)}' +
    '.x-app .dl-hist{display:grid;gap:0}.x-app .dl-hist>div{padding:10px 0;border-bottom:1px solid var(--line);font-size:13.5px}.x-app .dl-hist>div:last-child{border:0}.x-app .dl-hist small{color:var(--muted);display:block}' +
    '.x-app .dl-warn{background:var(--warn-soft,#FFF4D6);color:#7a5200;border-radius:12px;padding:11px 14px;font-size:14px;margin:0 0 16px}.x-app .dl-warn b{font-weight:700}' +
    '.x-app .dl-script{font-size:14px;line-height:1.6;margin:0;padding-left:18px}.x-app .dl-script li{margin:0 0 6px}' +
    '.x-app .dl-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 16px}.x-app .dl-tabs a{text-decoration:none}</style>';
  const tabs = cur => '<div class="dl-tabs">' + [['call', '/admin/dialler', 'Dialler'], ['stats', '/admin/dialler/stats', 'Team dashboard'], ['settings', '/admin/dialler/settings', 'Settings and TPS']]
    .map(([k, h, l]) => '<a class="btn sm' + (k === cur ? ' primary' : '') + '" href="' + h + '">' + l + '</a>').join('') + '</div>';

  async function mySummary(me) {
    const from = startOf('today'), rows = await db.prepare('SELECT outcome, duration FROM dial_calls WHERE agent = ? AND started_at >= ? AND outcome IS NOT NULL').all(me, from);
    const spoke = rows.filter(r => OUT[r.outcome] && OUT[r.outcome].spoke).length, wins = rows.filter(r => ['interested', 'demo'].includes(r.outcome)).length;
    const due = (await openFollowUps()).filter(f => f.agent === me && Number(f.follow_up_at) <= now()).length;
    return '<div class="adm-kpis">' + ui.kpi('Dials today', rows.length, '', 'calls you logged') + ui.kpi('Spoke to', spoke, '', rows.length ? Math.round(100 * spoke / rows.length) + '% of dials' : '') +
      ui.kpi('Interested or demo', wins, '', 'today', true) + ui.kpi('Talk time', mmss(rows.reduce((a, r) => a + (+r.duration || 0), 0)), '', 'today') + ui.kpi('Follow-ups due', due, '', 'yours, now or overdue') + '</div>';
  }

  async function dialPage(res, u, note, err) {
    const me = await email(), t = now(), q = u.searchParams, agent = await agentInfo(me), nm = await names();
    let pick = null;
    if (q.get('lead')) { const r = await lead(q.get('lead')); if (r) pick = { lead: r, why: 'Opened by you' }; }
    if (!pick) pick = await next(me);
    const tw = twilioOn() && !!agent.phone, hours = dc.anyHour || inHours(t);
    const warn = (!hours ? '<div class="dl-warn"><b>Outside calling hours.</b> Calls are allowed ' + HOURS_TEXT + '. You can still update notes and follow-ups.</div>' : '') +
      (dc.record ? '<div class="dl-warn"><b>Calls are recorded.</b> Say so at the start of every call: “Just so you know, this call is recorded for training.”</div>' : '');
    const mode = tw ? 'Twilio rings your phone (' + E(local(agent.phone)) + ') first, then connects the host. They see our number, ' + E(local(dc.callerId)) + '.'
      : 'Calls go from your own phone or softphone. Never withhold your number: the host must be able to ring it back.' + (twilioOn() ? ' <a href="/admin/dialler/settings">Add your phone</a> to call through Twilio.' : '');
    const lockedBy = pick ? (await locks()).get(pick.lead.id) : null;
    if (pick && (!lockedBy || lockedBy === me)) await lock(pick.lead.id, me);
    let body;
    if (!pick) body = ui.card('Nobody left to call right now', '', '<div class="a-empty"><p>Everyone callable has been rung recently, is waiting for a follow-up, or is marked not to call. Hosts are offered again ' + (RETRY_GAP / 3600e3) + ' hours after the last try, up to ' + MAX_TRIES + ' tries. Import more hosts on the <a href="/admin/leads">Leads</a> page.</div>');
    else {
      const r = pick.lead, d = r.d, history = await db.prepare('SELECT * FROM dial_calls WHERE lead_id = ? ORDER BY started_at DESC LIMIT 20').all(r.id);
      const site = /^https?:\/\/[^\s"<>]+$/i.test(d.Website || '') ? d.Website : '', src = /^https?:\/\/[^\s"<>]+$/i.test(d['Source URL'] || '') ? d['Source URL'] : '';
      const off = await tpsOff(), screened = tpsOk(d, t), listed = d.tps && d.tps.state === 'listed', dnc = r.status === 'Do not contact', held = !!d.outreach_hold;
      const canCall = (screened || (off && !listed)) && !dnc && !held && hours && !(lockedBy && lockedBy !== me);
      const why = dnc ? 'Marked do not contact.' : held ? 'On hold: ' + String(d.outreach_hold) : listed ? 'This number is on TPS or CTPS. Do not call it.' : !screened && !off ? 'Screen this number against TPS and CTPS before calling.' : !hours ? 'Outside calling hours.' : lockedBy && lockedBy !== me ? nm(lockedBy) + ' has this host open.' : '';
      const callId = q.get('call') && /^\d+$/.test(q.get('call')) ? q.get('call') : '';
      const tpsForm = '<form method="post" action="/admin/dialler/tps" class="adm-inline" style="margin-top:8px"><input type="hidden" name="lead" value="' + r.id + '">' +
        '<button class="btn sm" name="state" value="clear">Screened: not on TPS or CTPS</button><button class="btn sm ghost" name="state" value="listed">On TPS or CTPS</button></form>';
      const callBtn = !canCall ? '<button class="btn primary big" disabled>' + ui.icon('phone') + 'Call</button><span class="adm-help">' + E(why) + '</span>'
        : tw ? '<form method="post" action="/admin/dialler/start" style="display:inline"><input type="hidden" name="lead" value="' + r.id + '"><button class="btn primary big">' + ui.icon('phone') + 'Call ' + E(local(r.phone)) + '</button></form>'
          : '<a class="btn primary big" id="dl-call" href="tel:' + E(r.phone) + '" data-lead="' + r.id + '">' + ui.icon('phone') + 'Call ' + E(local(r.phone)) + '</a>';
      const hostCard = ui.card(r.name || d['Business / property name'] || 'Host', ui.pill('info', pick.why),
        '<p class="adm-help" style="margin:0">' + E([d['Accommodation type'], d.Town, d.County, d.Region].filter(Boolean).join(' · ')) + '</p>' +
        '<div class="dl-num">' + E(local(r.phone)) + '</div>' +
        '<div class="dl-meta">' + ui.pill(d.Priority === 'A' ? 'good' : d.Priority === 'B' ? 'info' : 'muted', 'Priority ' + (d.Priority || '?')) + ui.pill(r.status === 'Not contacted' ? 'muted' : 'info', r.status) +
        (listed ? ui.pill('bad', 'On TPS/CTPS') : screened ? ui.pill('good', 'TPS screened ' + uk(d.tps.at).day) : off ? ui.pill('muted', 'Not screened (screening off)') : ui.pill('bad', 'Not TPS screened')) +
        (site ? '<a href="' + E(site) + '" target="_blank" rel="noopener">Website</a>' : '<span class="adm-help">No website</span>') + (src ? '<a href="' + E(src) + '" target="_blank" rel="noopener">Listing</a>' : '') + '</div>' +
        (r.email ? '<p style="margin:8px 0 0"><b>Email:</b> <a href="mailto:' + E(r.email) + '">' + E(r.email) + '</a> <span class="adm-help">(from their website; follow-ups only)</span></p>' : '') +
        (d['Pitch angle'] ? '<p style="margin:12px 0 0"><b>Pitch:</b> ' + E(d['Pitch angle']) + '</p>' : '') +
        (/sole trader/i.test(d['Entity type (PECR)'] || '') ? '<p class="adm-help" style="margin:4px 0 0">Sole trader: phone only, no cold email.</p>' : '') +
        (!screened && !listed && !off ? tpsForm : '') +
        '<div class="dl-call">' + callBtn + '<span class="dl-timer" id="dl-timer" aria-live="polite">' + (callId ? '…' : '0m 00s') + '</span>' +
        (tw && callId ? '<span class="adm-help" id="dl-status">Ringing your phone…</span>' : '') + '</div>' +
        '<p class="adm-help" style="margin:6px 0 0">' + mode + '</p>' +
        '<p style="margin:12px 0 0"><a href="/admin/sales/lead/' + r.id + '">Deal details</a>' + (d.Stage ? ' · stage: ' + E(d.Stage) : '') + (d.Problem ? ' · ' + E(String(d.Problem).slice(0, 120)) : '') + '</p>' +
        '<form method="post" action="/admin/dialler/skip" style="margin-top:12px"><input type="hidden" name="lead" value="' + r.id + '"><button class="btn sm ghost">Skip for today</button></form>');
      const hist = ui.card('Call history', history.length + ' call' + (history.length === 1 ? '' : 's'), '<div class="dl-hist">' + (history.length ? history.map(h =>
        '<div><b>' + E(OUT[h.outcome] ? OUT[h.outcome].label : h.mode === 'note' ? 'Note' : 'Not finished') + '</b> · ' + E(nm(h.agent)) + ' · ' + E(when(h.started_at)) + (h.duration ? ' · ' + mmss(h.duration) : '') +
        (h.notes ? '<small>' + E(h.notes) + '</small>' : '') + (h.follow_up_at ? '<small>Follow-up ' + E(when(h.follow_up_at)) + (+h.follow_up_done ? ' (done)' : '') + '</small>' : '') + '</div>').join('') : '<div><small>No calls yet.' + (d.Response ? ' Earlier note: ' + E(d.Response) : '') + '</small></div>') + '</div>');
      const fu = q.get('fu') || ukInput(t + DAY).slice(0, 11) + '10:00';
      const outForm = ui.card('How did it go?', '', '<form method="post" action="/admin/dialler/save" class="adm-form" id="dl-form"><input type="hidden" name="lead" value="' + r.id + '"><input type="hidden" name="call" id="dl-callid" value="' + E(callId) + '">' +
        '<div class="dl-outs" role="radiogroup" aria-label="Call result">' + OUTCOMES.map(o => '<label><input type="radio" name="outcome" value="' + o[0] + '" required>' + E(o[1]) + '</label>').join('') + '</div>' +
        ui.field('notes', '', 'Notes', { area: true, ph: 'What they said, who to ask for, best time…' }) +
        '<div class="adm-two">' + ui.field('follow_up', '', 'Follow-up (UK time)', { type: 'datetime-local', extra: ' id="dl-fu" data-default="' + E(fu) + '"', help: 'Needed for “Call back later”. It comes back to you when it is due.' }) +
        ui.field('duration', '', 'Talk time (m:ss)', { ph: 'Filled in by the timer', extra: ' id="dl-dur" inputmode="numeric"' }) + '</div>' +
        '<div class="adm-inline"><button class="btn primary" name="go" value="next">Save and next host</button><button class="btn ghost" name="go" value="stop">Save and stop</button></div></form>');
      const script = ui.card('Call guide', '', '<ol class="dl-script"><li>“Hi, is that ' + E(d['Contact name'] || 'the owner') + '? It\'s ' + E(agent.name) + ' from Bookingbooster. Have you got two minutes?”</li>' +
        (dc.record ? '<li>“Just so you know, this call is recorded for training.”</li>' : '') +
        '<li>Why we called: ' + E(d['Pitch angle'] || 'direct bookings without the OTA fees') + '.</li><li>Ask: how many of your bookings come direct today? What do Airbnb and Booking.com fees cost you a year?</li>' +
        (cfg.founding && cfg.founding.on && Date.now() <= Date.parse(cfg.founding.until + 'T23:59:59Z') ? '<li>Founding offer (first ' + cfg.founding.spots + ' hosts): first month £' + cfg.founding.price + ', then £197 a month, cancel anytime. Send them <b>' + E(cfg.baseUrl.replace(/^https?:\/\//, '')) + '/founding</b> by text while you are on the call.</li>' : '') +
        '<li>Or offer a 15-minute demo. Book it while you are on the call.</li><li>Never end without a next step. “Interested” with no date gets the next cadence follow-up by itself.</li><li>If they ask not to be called again, choose <b>Do not call again</b>. That is final.</li></ol><p class="adm-help" style="margin:8px 0 0"><a href="/admin/sales/scripts">Full scripts: voicemail, discovery, close, payment, referrals</a></p>');
      body = '<div class="dl-grid"><div class="adm-stack">' + hostCard + hist + '</div><div class="adm-stack">' + outForm + script + '</div></div>' + JS(tw, callId);
    }
    const fu = (await openFollowUps()).filter(f => f.agent === me), all = fu.length ? await leads() : [];
    const fuCard = fu.length ? '<div style="margin-top:16px">' + ui.card('Your follow-ups', fu.length + ' open', '<div class="adm-list">' + fu.slice(0, 30).map(f => { const l = all.find(x => x.id === Number(f.lead_id)) || {}; const late = Number(f.follow_up_at) <= t;
      return '<div><span><b>' + E(l.name || 'Host ' + f.lead_id) + '</b><small>' + E(when(f.follow_up_at)) + (f.notes ? ' · ' + E(f.notes.slice(0, 90)) : '') + '</small></span>' + ui.pill(late ? 'bad' : 'muted', late ? 'Due' : 'Later') + '<a class="btn sm" href="/admin/dialler?lead=' + f.lead_id + '">Open</a></div>'; }).join('') + '</div>') + '</div>' : '';
    return page(res, { title: 'Dialler', heading: 'Power dialler', sub: 'One host at a time, priority A and this week\'s list first. Call, record how it went, and the next host comes up. Every call is logged against you.', note, err,
      body: CSS + tabs('call') + warn + await mySummary(me) + body + fuCard });
  }
  const when = ms => new Date(+ms).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  // The page's own script: the timer, the tel: call log, and in Twilio mode, the live status of the call.
  const JS = (tw, callId) => '<script>(function(){var t0=0,iv=0,el=document.getElementById("dl-timer"),dur=document.getElementById("dl-dur"),cid=document.getElementById("dl-callid"),fu=document.getElementById("dl-fu");' +
    'function f(s){s=Math.max(0,Math.round(s));return Math.floor(s/60)+"m "+String(s%60).padStart(2,"0")+"s"}' +
    'function go(){t0=Date.now();el.classList.add("on");iv=setInterval(function(){var s=(Date.now()-t0)/1000;el.textContent=f(s);dur.value=Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0")},1000)}' +
    'document.querySelectorAll("input[name=outcome]").forEach(function(r){r.addEventListener("change",function(){if(iv){clearInterval(iv);iv=0;el.classList.remove("on")}if(r.value==="callback"&&!fu.value)fu.value=fu.dataset.default;fu.required=r.value==="callback"})});' +
    'var a=document.getElementById("dl-call");if(a)a.addEventListener("click",function(){var b=new URLSearchParams({lead:a.dataset.lead});fetch("/admin/dialler/start",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded",accept:"application/json"},body:b}).then(function(r){return r.json()}).then(function(j){if(j.call)cid.value=j.call;if(j.error)alert(j.error)}).catch(function(){});go()});' +
    (tw && callId ? 'var st=document.getElementById("dl-status");function poll(){fetch("/admin/dialler/call/' + callId + '.json").then(function(r){return r.json()}).then(function(j){st.textContent=j.text;if(j.answered&&!iv){t0=j.answered;go()}if(j.ended){clearInterval(iv);iv=0;el.classList.remove("on");el.textContent=f(j.duration);dur.value=Math.floor(j.duration/60)+":"+String(j.duration%60).padStart(2,"0")}else setTimeout(poll,2000)}).catch(function(){setTimeout(poll,4000)})}poll();' : '') +
    '})();</script>';

  /* ---------- the team dashboard ---------- */
  function startOf(range) {
    const t = now(), d = uk(t), mid = ukLocal(d.day + 'T00:00');
    if (range === 'today') return mid;
    if (range === 'week') return ukLocal(O.weekOf(t) + 'T00:00') > t ? ukLocal(O.weekOf(t) + 'T00:00') - 7 * DAY : ukLocal(O.weekOf(t) + 'T00:00');
    if (range === 'month') return ukLocal(d.day.slice(0, 8) + '01T00:00');
    return 0;
  }
  async function statsPage(res, u) {
    const q = u.searchParams, range = ['today', 'week', 'month', 'all'].includes(q.get('range')) ? q.get('range') : 'week', from = startOf(range), nm = await names(), t = now();
    const agentF = String(q.get('agent') || '').toLowerCase();
    const rows = await db.prepare('SELECT * FROM dial_calls WHERE started_at >= ? ORDER BY started_at DESC').all(from);
    const done = rows.filter(r => r.outcome), fu = await openFollowUps();
    const agents = [...new Set(done.map(r => r.agent).concat(fu.map(f => f.agent)))].sort();
    const costMin = +dc.costPerMin || 0;
    const line = (label, list, em) => {
      const spoke = list.filter(r => OUT[r.outcome].spoke).length, wins = list.filter(r => ['interested', 'demo'].includes(r.outcome)).length, demos = list.filter(r => r.outcome === 'demo').length;
      const talk = list.reduce((a, r) => a + (+r.duration || 0), 0), tw = list.filter(r => r.mode === 'twilio'), cost = tw.reduce((a, r) => a + Math.ceil((+r.duration || 0) / 60), 0) * costMin * 2;
      const myFu = em ? fu.filter(f => f.agent === em) : fu, late = myFu.filter(f => Number(f.follow_up_at) <= t).length;
      return '<tr><td><b>' + E(label) + '</b>' + (em ? '<small>' + E(em) + '</small>' : '') + '</td><td class="num">' + list.length + '</td><td class="num">' + spoke + '<small>' + (list.length ? Math.round(100 * spoke / list.length) : 0) + '%</small></td>' +
        '<td class="num">' + wins + '</td><td class="num">' + demos + '</td><td class="num">' + mmss(talk) + '</td><td class="num">' + (spoke ? mmss(list.filter(r => OUT[r.outcome].spoke).reduce((a, r) => a + (+r.duration || 0), 0) / spoke) : '–') + '</td>' +
        '<td class="num">' + myFu.length + (late ? '<small style="color:var(--bad)">' + late + ' overdue</small>' : '') + '</td><td class="num">' + (tw.length ? '£' + cost.toFixed(2) + (demos ? '<small>£' + (cost / demos).toFixed(2) + ' a demo</small>' : '') : '–') + '</td></tr>';
    };
    const per = agents.map(a => line(nm(a), done.filter(r => r.agent === a), a));
    const table = ui.table(['Agent', '>Dials', '>Spoke to', '>Interested', '>Demos', '>Talk time', '>Avg call', '>Follow-ups', '>Call cost'], per.concat(agents.length > 1 ? [line('Whole team', done)] : []), 'No calls logged in this period.');
    const chips = '<div class="adm-chips" style="margin:0 0 16px">' + [['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['all', 'All time']].map(([k, l]) => '<a class="chip' + (k === range ? ' on' : '') + '" href="/admin/dialler/stats?range=' + k + '">' + l + '</a>').join('') +
      '<a class="btn sm ghost" style="margin-left:auto" href="/admin/dialler/calls.csv?range=' + range + '">' + ui.icon('down') + 'Download calls (CSV)</a></div>';
    const all = await leads(), byId = new Map(all.map(l => [l.id, l]));
    const log = done.filter(r => !agentF || r.agent === agentF).slice(0, 200).map(r => { const l = byId.get(Number(r.lead_id)) || {};
      return '<tr><td>' + E(when(r.started_at)) + '</td><td>' + E(nm(r.agent)) + '</td><td><a href="/admin/dialler?lead=' + r.lead_id + '">' + E(l.name || 'Host ' + r.lead_id) + '</a><small>' + E(local(r.phone || l.phone)) + '</small></td>' +
        '<td>' + ui.pill(['interested', 'demo'].includes(r.outcome) ? 'good' : ['dnc', 'not_interested', 'wrong_number'].includes(r.outcome) ? 'bad' : 'muted', OUT[r.outcome].label) + '</td><td class="num">' + (r.duration ? mmss(r.duration) : '–') + '<small>' + (r.mode === 'twilio' ? 'Twilio' : 'Own phone') + '</small></td>' +
        '<td class="wrap">' + E(r.notes || '') + (r.follow_up_at ? '<small>Follow-up ' + E(when(r.follow_up_at)) + '</small>' : '') + (r.recording ? '<small>Recorded</small>' : '') + '</td></tr>'; });
    const agentChips = agents.length > 1 ? '<div class="adm-chips" style="margin:0 0 12px"><a class="chip' + (!agentF ? ' on' : '') + '" href="/admin/dialler/stats?range=' + range + '">Everyone</a>' + agents.map(a => '<a class="chip' + (a === agentF ? ' on' : '') + '" href="/admin/dialler/stats?range=' + range + '&agent=' + encodeURIComponent(a) + '">' + E(nm(a)) + '</a>').join('') + '</div>' : '';
    const overdue = fu.filter(f => Number(f.follow_up_at) <= t);
    const fuCard = overdue.length ? ui.card('Follow-ups due across the team', overdue.length + '', '<div class="adm-list">' + overdue.slice(0, 40).map(f => { const l = byId.get(Number(f.lead_id)) || {};
      return '<div><span><b>' + E(l.name || 'Host ' + f.lead_id) + '</b><small>' + E(nm(f.agent)) + ' · due ' + E(when(f.follow_up_at)) + '</small></span><a class="btn sm" href="/admin/dialler?lead=' + f.lead_id + '">Open</a></div>'; }).join('') + '</div>') : '';
    return page(res, { title: 'Dialler dashboard', heading: 'Calls by agent', sub: 'Every call logged in the dialler, by agent. “Spoke to” counts calls where someone answered (call back, interested, demo, not interested, do not call). Call cost is only for calls through Twilio, both legs, at £' + costMin.toFixed(2) + ' a minute each.',
      body: CSS + tabs('stats') + chips + '<section class="a-card a-flush">' + table + '</section>' + (fuCard ? '<div style="margin-top:16px">' + fuCard + '</div>' : '') +
        '<div style="margin-top:16px">' + ui.card('Call log', done.length + ' in this period', agentChips + '</section><section class="a-card a-flush">' + ui.table(['When', 'Agent', 'Host', 'Result', '>Talk time', 'Notes'], log, 'No calls yet.')) + '</div>' });
  }
  async function csv(res, u) {
    const range = ['today', 'week', 'month', 'all'].includes(u.searchParams.get('range')) ? u.searchParams.get('range') : 'all', nm = await names();
    const rows = await db.prepare('SELECT * FROM dial_calls WHERE started_at >= ? AND outcome IS NOT NULL ORDER BY started_at').all(startOf(range)), byId = new Map((await leads()).map(l => [l.id, l]));
    const c = v => { v = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const out = [['When (UK)', 'Agent', 'Agent email', 'Host', 'Phone', 'Result', 'Talk time (seconds)', 'How', 'Notes', 'Follow-up (UK)']].concat(rows.map(r => [ukInput(+r.started_at).replace('T', ' '), nm(r.agent), r.agent, (byId.get(Number(r.lead_id)) || {}).name || '', local(r.phone), OUT[r.outcome].label, r.duration || 0, r.mode, r.notes || '', r.follow_up_at ? ukInput(+r.follow_up_at).replace('T', ' ') : '']));
    return send(res, 200, out.map(r => r.map(c).join(',')).join('\r\n') + '\r\n', 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="calls-' + range + '.csv"', 'cache-control': 'no-store' });
  }

  /* ---------- settings: my details, TPS results ---------- */
  async function settingsPage(res, note, err) {
    const me = await email(), a = await agentInfo(me), all = await leads(), t = now();
    const clear = all.filter(r => tpsOk(r.d, t)).length, listed = all.filter(r => r.d.tps && r.d.tps.state === 'listed').length, stale = all.filter(r => r.d.tps && r.d.tps.state === 'clear' && !tpsOk(r.d, t)).length;
    const mine = ui.card('You', '', '<form method="post" action="/admin/dialler/settings" class="adm-form">' + ui.field('name', a.name, 'Your first name', { help: 'Used in the call guide and on the dashboard.' }) +
      ui.field('phone', a.phone ? local(a.phone) : '', 'Your phone for Twilio calls', { ph: '07700 900123', help: twilioOn() ? 'Twilio rings this phone first, then connects the host.' : 'Only used once Twilio is switched on. Until then you call from your own phone.' }) + '<button class="btn primary sm">Save</button></form>');
    const tps = ui.card('TPS and CTPS screening', clear + ' clear · ' + listed + ' listed', '<p class="adm-help" style="margin:0 0 12px">Screen every number before it is called, and again every ' + TPS_DAYS + ' days. Download the list, run it through a TPS/CTPS checker, then paste the results back here. ' +
      'Numbers on TPS or CTPS are never offered in the dialler. ' + (stale ? '<b>' + stale + ' screenings are older than ' + TPS_DAYS + ' days</b> and need checking again.' : '') + '</p>' +
      '<p style="margin:0 0 12px"><a class="btn sm" href="/admin/dialler/numbers.csv">' + ui.icon('down') + 'Numbers to screen (CSV)</a></p>' +
      '<form method="post" action="/admin/dialler/tps/bulk" class="adm-form">' + ui.field('clear', '', 'Numbers that came back clear', { area: true, ph: 'One per line, any format' }) + ui.field('listed', '', 'Numbers on TPS or CTPS', { area: true, ph: 'One per line, any format' }) +
      '<button class="btn primary sm">Save the screening results</button></form>');
    const offInfo = await tpsOff(), offCard = ui.card('Screening requirement', offInfo ? ui.pill('bad', 'Off') : ui.pill('good', 'On'), '<p class="adm-help" style="margin:0 0 12px">' + (offInfo
      ? '<b>Switched off by ' + E(offInfo.by || 'the owner') + ' on ' + E(uk(+offInfo.at || 0).day) + '.</b> Unscreened numbers can be called. Under PECR, sales calls to numbers registered on TPS or CTPS are unlawful and the ICO can fine for them; that risk is the business\'s. Numbers known to be on TPS/CTPS and anyone marked “Do not call again” are still never offered.'
      : 'On: a number can only be called once it has been screened against TPS and CTPS in the last ' + TPS_DAYS + ' days.') + '</p>' +
      '<form method="post" action="/admin/dialler/tps/required" class="adm-inline">' + (offInfo ? '<button class="btn sm primary" name="off" value="0">Turn screening back on</button>' : '<button class="btn sm ghost" name="off" value="1">Switch screening off (owner decision)</button>') + '</form>');
    const c = await tpsConf(), auto = ui.card('Automatic screening', c.key ? ui.pill('good', 'On') : ui.pill('muted', 'Off'), '<p class="adm-help" style="margin:0 0 12px">' + (c.key
      ? 'Numbers are screened against TPS and CTPS by themselves, priority A first, up to 25 every 10 minutes, and again after ' + TPS_DAYS + ' days. <b>' + c.used + ' of ' + c.cap + '</b> checks used in ' + E(c.mon) + '. It stops at the cap, so it never uses more checks than were paid for.' + (c.err ? ' <b>Last problem: ' + E(c.err) + '</b>' : '')
      : 'Off. Add a TPSCheck API key (tpscheck.uk: free account, 50 checks a month, then about £4 per 1,000) and every number is screened before it is offered.') + '</p>' +
      '<form method="post" action="/admin/dialler/tps/auto" class="adm-form"><div class="adm-two">' + (c.fromEnv ? '<p class="adm-help">The key is set in the server settings.</p>' : ui.field('key', '', c.key ? 'API key (saved: ••••' + E(c.key.slice(-4)) + ')' : 'TPSCheck API key', { ph: c.key ? 'Leave blank to keep it' : 'Paste the key', extra: ' autocomplete="off"' })) +
      ui.field('cap', c.cap, 'Most checks a month', { extra: ' inputmode="numeric"', help: '50 is the free plan. Raise it only after buying more checks.' }) + '</div><div class="adm-inline"><button class="btn primary sm" name="go" value="save">Save</button>' + (c.key ? '<button class="btn sm" name="go" value="now">Screen 25 now</button>' : '') + '</div></form>');
    const tw = ui.card('Calling through Twilio', twilioOn() ? ui.pill('good', 'On') : ui.pill('muted', 'Off'), '<p class="adm-help" style="margin:0">' + (twilioOn()
      ? 'Calls show ' + E(local(dc.callerId)) + '. ' + (dc.record ? 'Calls are recorded and agents must say so.' : 'Calls are not recorded.')
      : 'Off until TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and DIALLER_CALLER_ID (a UK number on the Twilio account) are set in the server settings. Until then agents call from their own phones and log the call here.') + '</p>');
    return page(res, { title: 'Dialler settings', heading: 'Dialler settings', sub: 'Your details, and the TPS and CTPS screening that every number needs before it is called.', note, err, body: CSS + tabs('settings') + '<div class="adm-cols"><div class="adm-stack">' + mine + tw + '</div><div class="adm-stack">' + offCard + auto + tps + '</div></div>' });
  }

  /* ---------- Twilio ---------- */
  async function twilioStart(call, agentPhone, to) {
    const base = cfg.baseUrl, k = key(call), auth = 'Basic ' + Buffer.from(cfg.sms.sid + ':' + cfg.sms.token).toString('base64');
    const body = new URLSearchParams({ To: agentPhone, From: dc.callerId, Url: base + '/webhooks/twilio-voice/bridge?call=' + call + '&k=' + k, Timeout: '25',
      StatusCallback: base + '/webhooks/twilio-voice/agent?call=' + call + '&k=' + k, StatusCallbackEvent: 'completed' });
    const r = await fx((cfg.sms.apiBase || 'https://api.twilio.com') + '/2010-04-01/Accounts/' + cfg.sms.sid + '/Calls.json', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.message || 'Twilio error ' + r.status);
    return j.sid;
  }
  const xml = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
  const twiml = (res, inner) => send(res, 200, '<?xml version="1.0" encoding="UTF-8"?><Response>' + inner + '</Response>', 'text/xml; charset=utf-8', { 'cache-control': 'no-store' });
  async function webhook(req, res, p, u) {
    const id = u.searchParams.get('call'), k = String(u.searchParams.get('k') || ''), want = /^\d+$/.test(id || '') ? key(id) : '';
    if (!want || k.length !== want.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(want))) return send(res, 404, '', 'text/plain');
    const f = await formBody(req), c = await db.prepare('SELECT * FROM dial_calls WHERE id = ?').get(+id);
    if (!c) return twiml(res, '<Hangup/>');
    const base = cfg.baseUrl + '/webhooks/twilio-voice/', qs = '?call=' + id + '&amp;k=' + k;
    if (p.endsWith('/bridge')) { // the agent picked up: connect the host
      await db.prepare('UPDATE dial_calls SET status = ? WHERE id = ?').run('connecting', +id);
      return twiml(res, '<Say voice="Polly.Amy">Connecting you now.</Say><Dial callerId="' + xml(dc.callerId) + '" timeout="30" answerOnBridge="true" action="' + base + 'done' + qs + '"' +
        (dc.record ? ' record="record-from-answer-dual"' : '') + '><Number statusCallbackEvent="answered" statusCallback="' + base + 'answered' + qs + '">' + xml(c.phone) + '</Number></Dial>');
    }
    if (p.endsWith('/answered')) { await db.prepare('UPDATE dial_calls SET answered_at = ?, status = ? WHERE id = ? AND answered_at IS NULL').run(now(), 'live', +id); return twiml(res, ''); }
    if (p.endsWith('/done')) { // the host leg ended: the real talk time and the result Twilio saw
      const dur = Math.max(0, parseInt(f.DialCallDuration, 10) || 0);
      await db.prepare('UPDATE dial_calls SET ended_at = ?, duration = ?, status = ?, provider_id = ?, recording = ? WHERE id = ?').run(now(), dur, 'ended:' + String(f.DialCallStatus || '').slice(0, 20), String(f.DialCallSid || '').slice(0, 64), f.RecordingUrl ? String(f.RecordingUrl).slice(0, 300) : null, +id);
      return twiml(res, '<Hangup/>');
    }
    if (p.endsWith('/agent')) { // the agent's leg ended; if they never answered, say so
      if (!/^ended/.test(c.status || '')) await db.prepare('UPDATE dial_calls SET ended_at = ?, status = ? WHERE id = ?').run(now(), 'ended:' + String(f.CallStatus || 'agent').slice(0, 20), +id);
      return twiml(res, '');
    }
    return send(res, 404, '', 'text/plain');
  }

  /* ---------- automatic TPS and CTPS screening ---------- */
  // With a TPSCheck API key (tpscheck.uk: TPS_API_KEY, or saved on the settings page), numbers are screened by
  // themselves before anyone calls them: priority order, up to 25 every 10 minutes, and again after 28 days. A monthly
  // cap (default 50, the free plan) means it never uses more checks than were paid for.
  const TPS_BASE = () => (dc.tpsApiBase || 'https://api.tpscheck.uk').replace(/\/$/, '');
  async function tpsConf() {
    const rows = await db.prepare("SELECT k, v FROM kv WHERE k IN ('config:tps_key', 'config:tps_cap')").all(), o = Object.fromEntries(rows.map(r => [r.k, r.v]));
    const mon = uk(now()).day.slice(0, 7), used = await db.prepare('SELECT v FROM kv WHERE k = ?').get('tps:used:' + mon);
    let u = {}; try { u = JSON.parse(used ? used.v : '{}') || {}; } catch (_) {}
    return { key: dc.tpsKey || o['config:tps_key'] || '', fromEnv: !!dc.tpsKey, cap: Math.max(0, parseInt(o['config:tps_cap'], 10) || 50), used: +u.n || 0, err: u.err || '', mon };
  }
  // What the API said about one number: 'listed', 'clear', or null when the answer is not clear enough to call on.
  function tpsVerdict(j) {
    if (!j || typeof j !== 'object') return null;
    const r = j.result && typeof j.result === 'object' ? j.result : j.data && typeof j.data === 'object' ? j.data : j;
    const flags = ['tps', 'ctps', 'on_tps', 'on_ctps', 'is_tps', 'is_ctps', 'tps_registered', 'ctps_registered'].filter(k => k in r).map(k => r[k]);
    const yes = v => v === true || v === 1 || /^(true|yes|y|1|registered|listed)$/i.test(String(v));
    const no = v => v === false || v === 0 || /^(false|no|n|0|not registered|clear)$/i.test(String(v));
    if (flags.some(yes)) return 'listed';
    if ('tps' in r && 'ctps' in r && no(r.tps) && no(r.ctps)) return 'clear';
    if (/^(registered|listed|on_tps|on_ctps)$/i.test(String(r.status || ''))) return 'listed';
    return null;
  }
  async function screen(limit) {
    const c = await tpsConf(); if (!c.key) return { done: 0, why: 'no key' }; if (await tpsOff()) return { done: 0, why: 'screening switched off by the owner' };
    let room = Math.min(limit || 25, c.cap - c.used); if (room <= 0) return { done: 0, why: 'monthly cap reached' };
    const t = now(), PRI = { A: 0, B: 1, C: 2 }, wk = O.weekOf(t);
    const due = (await leads()).filter(r => r.phone && e164(r.phone) && r.status !== 'Do not contact' && CALLABLE.includes(r.status) && !(r.d.tps && r.d.tps.state === 'listed') && !tpsOk(r.d, t))
      .sort((a, b) => ((a.d.week === wk ? 0 : 1) - (b.d.week === wk ? 0 : 1)) || ((PRI[a.d.Priority] ?? 9) - (PRI[b.d.Priority] ?? 9)) || ((+a.d.import_row || 0) - (+b.d.import_row || 0)) || a.id - b.id);
    let done = 0, used = c.used, err = '';
    for (const r of due.slice(0, room)) {
      let res, j; used++;
      try { res = await fx(TPS_BASE() + '/check', { method: 'POST', headers: { authorization: 'Token ' + c.key, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ phone: e164(r.phone) }) }); j = await res.json().catch(() => null); }
      catch (e) { err = 'Could not reach the TPS service: ' + e.message; used--; break; }
      if (res.status === 401 || res.status === 403) { err = 'The TPS API key was refused.'; used--; break; }
      if (res.status === 402 || res.status === 429) { err = res.status === 402 ? 'Out of TPS credits.' : 'The TPS service asked us to slow down.'; used--; break; }
      const v = res.ok ? tpsVerdict(j) : null;
      if (!v) { err = 'Unexpected answer from the TPS service (' + res.status + ').'; log('tps', r.id, res.status, JSON.stringify(j).slice(0, 200)); continue; }
      r.d.tps = { state: v, at: now(), by: 'tpscheck' }; await saveLead(r); if (v === 'listed') await unlock(r.id); done++;
    }
    await db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run('tps:used:' + c.mon, JSON.stringify({ n: used, err, at: now() }));
    return { done, err, left: due.length - done };
  }

  /* ---------- actions ---------- */
  const backLead = id => '/admin/dialler?lead=' + (+id || '');
  async function start(req, res, me, f, wantsJson) {
    const r = await lead(f.lead), t = now(), out = (code, msg) => wantsJson ? json(res, { error: msg }, code) : dialPage(res, new URL('http://x' + backLead(f.lead)), '', msg);
    if (!r || !r.phone) return out(404, 'That host has no phone number.');
    if (r.status === 'Do not contact') return out(409, 'This host asked not to be called.');
    if (r.d.outreach_hold) return out(409, 'This host is on hold: not cleared for outreach yet.');
    if (r.d.tps && r.d.tps.state === 'listed') return out(409, 'This number is on TPS or CTPS. Do not call it.');
    if (!tpsOk(r.d, t) && !await tpsOff()) return out(409, 'Screen this number against TPS and CTPS first.');
    if (!dc.anyHour && !inHours(t)) return out(409, 'Calls are allowed ' + HOURS_TEXT + '.');
    const lk = (await locks()).get(r.id); if (lk && lk !== me) return out(409, 'Someone else has this host open.');
    const a = await agentInfo(me), tw = twilioOn() && !!a.phone;
    const ins = await db.prepare('INSERT INTO dial_calls (lead_id, agent, mode, phone, status, started_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(r.id, me, tw ? 'twilio' : 'phone', r.phone, tw ? 'ringing-agent' : 'open', t, t);
    const id = ins.lastInsertRowid; await lock(r.id, me);
    if (tw) {
      try { const sid = await twilioStart(id, a.phone, r.phone); await db.prepare('UPDATE dial_calls SET provider_id = ? WHERE id = ?').run(sid, id); }
      catch (e) { log('dialler', 'twilio', e.message); await db.prepare('DELETE FROM dial_calls WHERE id = ?').run(id); return out(502, 'Twilio could not place the call: ' + e.message); }
      return wantsJson ? json(res, { call: id }) : redirect(res, backLead(r.id) + '&call=' + id);
    }
    return wantsJson ? json(res, { call: id }) : redirect(res, backLead(r.id) + '&call=' + id);
  }
  async function save(req, res, me, f) {
    const r = await lead(f.lead), t = now(); if (!r) return redirect(res, '/admin/dialler');
    const o = OUT[f.outcome], back = backLead(r.id) + (f.call ? '&call=' + encodeURIComponent(f.call) : '');
    const fail = msg => dialPage(res, new URL('http://x' + back), '', msg);
    if (!o) return fail('Choose how the call went.');
    const fu = f.follow_up ? ukLocal(f.follow_up) : null;
    if (f.follow_up && !fu) return fail('That follow-up date is not valid.');
    if (o.needsDate && !fu) return fail('Add a date and time to call them back.');
    if (fu && fu < t - 60e3) return fail('The follow-up must be in the future.');
    if (o.key === 'dnc' && fu) return fail('Nobody who asked not to be called gets a follow-up.');
    const S = require('./sales'); // loaded here: sales.js loads this file too
    // SOP 03: someone interested always has a next step. Without a date, it goes on the follow-up cadence.
    const firstAt = +r.d['First contact'] || t;
    const autoFu = !fu && ['interested', 'demo'].includes(o.key) ? S.nextCadence(firstAt, t) : null;
    const typed = secs(f.duration), notes = String(f.notes || '').trim().slice(0, 2000);
    let c = /^\d+$/.test(f.call || '') ? await db.prepare('SELECT * FROM dial_calls WHERE id = ? AND lead_id = ?').get(+f.call, r.id) : null;
    if (c && c.agent !== me) c = null;
    if (c && c.outcome) return redirect(res, f.go === 'stop' ? '/admin/dialler/stats' : '/admin/dialler'); // saved already (double click)
    await db.prepare('UPDATE dial_calls SET follow_up_done = 1 WHERE lead_id = ? AND follow_up_done = 0').run(r.id);
    const fuAt = fu || autoFu;
    if (c) {
      const dur = c.mode === 'twilio' && /^ended/.test(c.status || '') ? +c.duration || 0 : typed != null ? typed : Math.round((t - Number(c.started_at)) / 1000);
      await db.prepare('UPDATE dial_calls SET outcome = ?, notes = ?, follow_up_at = ?, follow_up_done = 0, duration = ?, ended_at = COALESCE(ended_at, ?) WHERE id = ?').run(o.key, notes, fuAt, dur, t, c.id);
    } else {
      await db.prepare('INSERT INTO dial_calls (lead_id, agent, mode, phone, status, outcome, notes, follow_up_at, duration, started_at, ended_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(r.id, me, 'phone', r.phone, 'logged', o.key, notes, fuAt, typed || 0, t - (typed || 0) * 1000, t, t);
    }
    r.d['Outreach status'] = o.status; if (notes) r.d.Response = notes; r.d['Date contacted'] = uk(t).day; delete r.d.dial_skip;
    await S.afterCall(db, r, o.key, me, t);
    await saveLead(r); await unlock(r.id);
    return redirect(res, f.go === 'stop' ? '/admin/dialler/stats?range=today' : '/admin/dialler');
  }

  const handler = async function (req, res, p, m, u) {
    if (p.startsWith('/webhooks/twilio-voice/') && m === 'POST') return webhook(req, res, p, u);
    if (p.startsWith('/webhooks/')) return false;
    const me = await email();
    if (m === 'GET') {
      if (p === '/admin/dialler') return dialPage(res, u);
      if (p === '/admin/dialler/stats') return statsPage(res, u);
      if (p === '/admin/dialler/calls.csv') return csv(res, u);
      if (p === '/admin/dialler/settings') return settingsPage(res);
      if (p === '/admin/dialler/numbers.csv') {
        const t = now(), rows = (await leads()).filter(r => r.phone && r.status !== 'Do not contact' && !tpsOk(r.d, t));
        return send(res, 200, 'phone,host\r\n' + rows.map(r => local(r.phone) + ',"' + String(r.name || '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"').join('\r\n') + '\r\n', 'text/csv; charset=utf-8', { 'content-disposition': 'attachment; filename="numbers-to-screen.csv"', 'cache-control': 'no-store' });
      }
      const cm = p.match(/^\/admin\/dialler\/call\/(\d+)\.json$/);
      if (cm) {
        const c = await db.prepare('SELECT * FROM dial_calls WHERE id = ? AND agent = ?').get(+cm[1], me); if (!c) return json(res, { error: 'Not found' }, 404);
        const ended = /^ended/.test(c.status || ''), st = String(c.status || '');
        const text = ended ? (st === 'ended:completed' ? 'Call ended.' : st === 'ended:no-answer' || st === 'ended:busy' ? 'The host did not answer.' : 'Call ended (' + st.slice(6) + ').') : st === 'live' ? 'Connected.' : st === 'connecting' ? 'Ringing the host…' : 'Ringing your phone…';
        return json(res, { status: st, text, answered: c.answered_at ? Number(c.answered_at) : null, ended, duration: +c.duration || 0 });
      }
      return false;
    }
    if (m !== 'POST') return false;
    const wantsJson = /application\/json/.test(String(req.headers.accept || ''));
    const f = await formBody(req);
    if (p === '/admin/dialler/start') return start(req, res, me, f, wantsJson);
    if (p === '/admin/dialler/save') return save(req, res, me, f);
    if (p === '/admin/dialler/skip') { const r = await lead(f.lead); if (r) { r.d.dial_skip = uk(now()).day; await saveLead(r); await unlock(r.id); } return redirect(res, '/admin/dialler'); }
    if (p === '/admin/dialler/tps') {
      const r = await lead(f.lead); if (r && ['clear', 'listed'].includes(f.state)) { r.d.tps = { state: f.state, at: now(), by: me }; await saveLead(r); if (f.state === 'listed') await unlock(r.id); }
      return redirect(res, f.state === 'listed' ? '/admin/dialler' : backLead(f.lead));
    }
    if (p === '/admin/dialler/tps/required') {
      const off = f.off === '1';
      await db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run('config:tps_off', JSON.stringify({ off, by: me, at: now() }));
      log('dialler', 'TPS screening requirement', off ? 'switched off' : 'switched on', 'by', me);
      return settingsPage(res, off ? 'Screening is off. Unscreened numbers can now be called.' : 'Screening is back on.');
    }
    if (p === '/admin/dialler/tps/auto') {
      const key = String(f.key || '').trim(), cap = parseInt(f.cap, 10);
      if (key) { if (!/^[\w.-]{8,200}$/.test(key)) return settingsPage(res, '', 'That does not look like an API key.'); await db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run('config:tps_key', key); }
      if (!isNaN(cap) && cap >= 0) await db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run('config:tps_cap', String(Math.min(cap, 100000)));
      if (f.go === 'now') { const r = await screen(25); return settingsPage(res, 'Screened ' + r.done + ' number' + (r.done === 1 ? '' : 's') + '.' + (r.why ? ' (' + r.why + ')' : ''), r.err || ''); }
      return settingsPage(res, 'Saved.');
    }
    if (p === '/admin/dialler/tps/bulk') {
      const want = { clear: new Set(), listed: new Set() };
      for (const k of ['clear', 'listed']) String(f[k] || '').split(/[\n,;]+/).map(e164).filter(Boolean).forEach(n => want[k].add(n));
      let n = 0; const t = now();
      for (const r of await leads()) { const ph = e164(r.phone); const st = want.listed.has(ph) ? 'listed' : want.clear.has(ph) ? 'clear' : null; if (st) { r.d.tps = { state: st, at: t, by: me }; await saveLead(r); n++; } }
      return settingsPage(res, 'Saved screening results for ' + n + ' host' + (n === 1 ? '' : 's') + '.' + (want.clear.size + want.listed.size > n ? ' ' + (want.clear.size + want.listed.size - n) + ' numbers did not match anyone on the list.' : ''));
    }
    if (p === '/admin/dialler/settings') {
      const ph = String(f.phone || '').trim(), n = e164(ph); if (ph && !n) return settingsPage(res, '', 'That phone number does not look like a UK number.');
      await db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run('dialler:agent:' + me, JSON.stringify({ name: String(f.name || '').trim().slice(0, 40), phone: n }));
      return settingsPage(res, 'Saved.');
    }
    return false;
  };
  handler.screen = screen;
  handler.tpsVerdict = tpsVerdict;
  return handler;
};
Object.assign(module.exports, { inHours, ukLocal, ukInput, uk, e164, secs, OUTCOMES });

// Lead follow-up: picks the right email series for each marketing form, sends each step when it is due,
// and stops for good when the person unsubscribes or signs up for an account.
'use strict';
const { esc } = require('./pages');

// UK clock helpers (Europe/London, so 8am stays 8am across the clock change).
function ukOffsetMin(ms) {
  const z = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', timeZoneName: 'shortOffset' }).formatToParts(new Date(ms)).find(p => p.type === 'timeZoneName');
  const m = z && z.value.match(/GMT([+-]\d+)(?::(\d+))?/); return m ? (+m[1]) * 60 + (m[2] ? Math.sign(+m[1]) * +m[2] : 0) : 0;
}
const ukDay = ms => new Date(ms + ukOffsetMin(ms) * 6e4).toISOString().slice(0, 10);
function ukAt(day, hhmm) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return 0;
  const [h, m] = String(hhmm || '08:00').split(':').map(Number); if (isNaN(h)) return 0;
  const guess = Date.parse(day + 'T' + String(h).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0') + ':00Z');
  return guess - ukOffsetMin(guess) * 6e4;
}
const dayAt = (base, n, hh = 8) => ukAt(new Date(Date.parse(ukDay(base) + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), hh + ':00');
const fmt = (ms, o) => new Date(ms).toLocaleString('en-GB', Object.assign({ timeZone: 'Europe/London' }, o));
const date = ms => fmt(ms, { weekday: 'long', day: 'numeric', month: 'long' });
const time = ms => fmt(ms, { hour: '2-digit', minute: '2-digit', hour12: false });

// Which series a form starts. A form can also name one with a hidden input: <input type="hidden" name="sequence" value="fee">
function pick(kind, d) {
  const k = String(d.sequence || '').toLowerCase(); if (['fee', 'audit', 'call', 'webinar', 'site', 'apply', 'guide'].includes(k)) return k;
  const s = (String(d.page || '') + ' ' + String(kind || '')).toLowerCase();
  if (/book-call|walkthrough/.test(s)) return 'call';
  if (/fee-leak|optin/.test(s)) return 'fee';
  if (/ai-audit|audit-request|\/02-request/.test(s)) return 'audit';
  if (/direct-in-7|register|webinar/.test(s)) return 'webinar';
  if (/done-for-you|apply/.test(s)) return 'apply';
  if (/ledger|booking-site|get-my-site/.test(s)) return 'site';
  return null;
}

module.exports = function ({ db, cfg, msg, auth, log }) {
  const q = {
    ins: db.prepare('INSERT OR IGNORE INTO lead_seq (lead_id, seq, idx, status, next_at, sent, vars, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?)'),
    get: db.prepare('SELECT s.*, l.email, l.name, l.created_at AS start, l.kind, l.data FROM lead_seq s JOIN leads l ON l.id = s.lead_id WHERE s.lead_id = ?'),
    due: db.prepare("SELECT lead_id FROM lead_seq WHERE status = 'active' AND (next_at IS NULL OR next_at <= ?) ORDER BY next_at LIMIT 200"),
    waiting: db.prepare("SELECT lead_id FROM lead_seq WHERE status = 'waiting'"),
    save: db.prepare('UPDATE lead_seq SET idx = ?, status = ?, next_at = ?, sent = ?, vars = ?, updated_at = ? WHERE lead_id = ?'),
    all: db.prepare('SELECT * FROM lead_seq'),
    optedOut: db.prepare('SELECT 1 FROM lead_optout WHERE email = lower(?)'),
    leadOnly: db.prepare('SELECT id, email FROM leads WHERE id = ?'),
    optOut: db.prepare('INSERT OR IGNORE INTO lead_optout (email, at) VALUES (?, ?)'),
    stopFor: db.prepare("UPDATE lead_seq SET status = ?, next_at = NULL, updated_at = ? WHERE status IN ('active', 'waiting') AND lead_id IN (SELECT id FROM leads WHERE email = ? COLLATE NOCASE)"),
    hasUser: db.prepare('SELECT 1 FROM users WHERE lower(email) = lower(?)'),
    callFor: db.prepare("SELECT 1 FROM lead_seq s JOIN leads l ON l.id = s.lead_id WHERE s.seq = 'call' AND l.email = ? COLLATE NOCASE"),
    kvGet: db.prepare('SELECT v FROM kv WHERE k = ?'),
    kvSet: db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v'),
  };
  const kv = async k => { const r = await q.kvGet.get(k); try { return r ? JSON.parse(r.v) : {}; } catch (_) { return {}; } };
  const setKv = (k, v) => q.kvSet.run(k, JSON.stringify(v));
  // Team settings (webinar date, links). Loaded fresh at the start of each job or request, then read synchronously by the email templates.
  const DEFAULTS = { webinar_at: 0, join_url: '', replay_url: '', meeting_url: '', book_call_url: '', sample_report_url: '' };
  let current = Object.assign({}, DEFAULTS);
  const settings = () => current;
  async function loadSettings() { current = Object.assign({}, DEFAULTS, await kv('lead-settings')); return current; }

  const app = p => cfg.baseUrl + p;
  const links = { bookCall: () => settings().book_call_url, meeting: () => settings().meeting_url, sampleReport: () => settings().sample_report_url };
  const SEQ = require('./lead-emails')({ dayAt, ukAt, date, time, app, guide: f => app('/guides/' + f), link: n => (links[n] ? links[n]() : '') });

  /* ---------- outreach sequences for imported leads (server/outreach-emails.js) ----------
     Inactive drafts: nobody is enrolled and nothing is sent while a series is not active. */
  const OUT = require('./outreach-emails');
  const outActive = k => !!(OUT.series[k] && (OUT.series[k].active === true || (cfg.testClock && (cfg.outreachTestOn || []).includes(k))));
  // England and Wales bank holidays (gov.uk). Listed one-off series never send on these days.
  const UK_BANK_HOLIDAYS = ['2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'];
  // Cold email to companies must name the sender's registered company number and office (Companies Act trading disclosures).
  const companyReady = () => !!(cfg.company.number && cfg.company.address && !/to be confirmed/i.test(cfg.company.address));
  const companyLine = () => companyReady() ? 'Registered in England and Wales, company number ' + cfg.company.number + '. Registered office: ' + cfg.company.address + '.' : '';
  // A lead imported with outreach_hold set (a list whose consent is not yet confirmed) is never enrolled or offered for calls.
  const held = lead => { try { return !!(JSON.parse(lead.data || '{}') || {}).outreach_hold; } catch (_) { return false; } };
  const OUT_DEFAULTS = { link: '', sender_name: '', company_footer: '' };
  const BUSINESS_NAME = /\b(ltd|limited|llp|plc|propert(y|ies)|accommodations?|stays|estates?|group|apartments|hosts|lets|lettings?|homes|management|services|capital|investments?|living|retreats|rooms|partners)\b/i;
  // A listed one-off series (company-test-a/b): enrols exactly its lead ids, spaced from startAt. Returns how many were added.
  async function outEnrollListed(now) {
    now = now || Date.now(); let n = 0;
    for (const [seq, S] of Object.entries(OUT.series)) {
      if (!S.leads || !outActive(seq) || now < S.startAt - 36e5) continue;
      for (let i = 0; i < S.leads.length; i++) {
        const lead = await oq.lead.get(S.leads[i]); if (!lead || !lead.email || lead.kind !== 'import' || held(lead)) continue;
        if (await q.optedOut.get(lead.email) || await q.hasUser.get(lead.email)) continue;
        const r = await q.ins.run(lead.id, seq, 'active', S.startAt + i * (S.spacingMin || 0) * 6e4, '{}', JSON.stringify({ enrolled_at: S.startAt + i * (S.spacingMin || 0) * 6e4 }), now);
        if (r.changes) n++;
      }
    }
    return n;
  }
  const outSettings = async () => Object.assign({}, OUT_DEFAULTS, await kv('outreach-settings'));
  const oq = {
    lead: db.prepare('SELECT * FROM leads WHERE id = ?'),
    lead2: db.prepare('SELECT * FROM leads WHERE id = ?'),
  };
  const fieldsIn = s => [...new Set((String(s).match(/\{([a-z_]+)\}/g) || []).map(x => x.slice(1, -1)))];
  const fillRaw = (s, v) => String(s).replace(/\{([a-z_]+)\}/g, (m, k) => (v[k] == null || v[k] === '' ? m : String(v[k])));
  // The merge fields for one lead: what the import kept, plus the team's outreach settings.
  function outVars(lead, st) {
    let d = {}; try { d = JSON.parse(lead.data || '{}'); } catch (_) {}
    const key = re => { const k = Object.keys(d).find(x => re.test(x)); return k ? String(d[k]).trim() : ''; };
    const named = key(/(business|property).*name|^property$|^business$/i), person = String(lead.name || '').trim(), property = named || person;
    // Host lists (Stays Direct, Contractor Stop) carry the host's own name and no property name. Use their first name,
    // unless the name is a business ("Kinara Properties", "Northsnow Ltd"), which gets "Hello" instead of "Hi Kinara".
    const hostList = !!OUT.BRANDS[lead.source] && !named, business = BUSINESS_NAME.test(person);
    const fn = person && !business && (hostList || person !== property) ? person.split(/\s+/)[0] : '';
    const first_name = fn ? fn.charAt(0).toUpperCase() + fn.slice(1) : '';
    return { first_name, greeting: first_name ? 'Hi ' + first_name : (hostList && person ? 'Hello' : ''), property_name: property, town: key(/^(town|city)$/i),
      brand: OUT.BRANDS[lead.source] || '', link: st.link, sender_name: st.sender_name, company_footer: st.company_footer };
  }
  // One outreach email. With no lead (the team's template gallery) the merge fields stay in curly brackets.
  function outRender(seqKey, step, v, leadId) {
    const unsub = leadId == null ? cfg.baseUrl + '/u/lead/{lead_id}/{signature}' : cfg.baseUrl + '/u/lead/' + leadId + '/' + auth.sign('lead', leadId);
    const subject = fillRaw(step.subject, v), body = fillRaw(step.body, v), footer = fillRaw('{company_footer}', v);
    const link = t => esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,)]/g, u => '<a href="' + u + '">' + u + '</a>');
    const paras = body.split(/\n{2,}/).map(b => {
      const lines = b.split('\n');
      if (lines.every(l => /^- /.test(l))) return '<ul style="margin:0 0 16px;padding-left:20px">' + lines.map(l => '<li style="margin:0 0 6px">' + link(l.slice(2)) + '</li>').join('') + '</ul>';
      return '<p style="margin:0 0 16px">' + lines.map(link).join('<br>') + '</p>';
    }).join('');
    const footShown = footer === '{company_footer}' && OUT.series[seqKey] && OUT.series[seqKey].leads ? '' : footer;
    const listed = !!(OUT.series[seqKey] && OUT.series[seqKey].leads), reg = listed ? companyLine() : '', privacy = cfg.baseUrl + '/privacy';
    const foot = '<p style="margin:0 0 6px">Sent by ' + esc(OUT.SENDER) + '.' + (reg ? ' ' + esc(reg) : '') + '</p>' + (listed ? '<p style="margin:0 0 6px">How we use your details: <a href="' + esc(privacy) + '" style="color:#8A90A6">' + esc(privacy) + '</a></p>' : '') + (footShown ? '<p style="margin:0 0 6px">' + link(footShown) + '</p>' : '') + '<p style="margin:0"><a href="' + esc(unsub) + '" style="color:#8A90A6">Unsubscribe in one click</a> and we will not email you again.</p>';
    const html = '<!doctype html><html><body style="margin:0;background:#ffffff;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#141A33">' +
      '<div style="max-width:560px;margin:0 auto;padding:24px 16px;font-size:16px;line-height:1.55">' + paras +
      '<div style="margin-top:24px;padding-top:16px;border-top:1px solid #E6E8F0;color:#8A90A6;font-size:12px;line-height:1.5">' + foot + '</div></div></body></html>';
    const text = body + '\n\n--\nSent by ' + OUT.SENDER + '.' + (reg ? ' ' + reg : '') + '\n' + (listed ? 'How we use your details: ' + privacy + '\n' : '') + (footShown ? footShown + '\n' : '') + '\nUnsubscribe: ' + unsub;
    return { subject, html, text, unsub, missing: fieldsIn(subject + '\n' + body + (OUT.series[seqKey] && OUT.series[seqKey].leads && footer === '{company_footer}' ? '' : '\n' + footer)) };
  }
  // Puts an imported lead on the outreach series for its source tag. Refused while that series is inactive.
  async function outEnroll(leadId, now) {
    now = now || Date.now();
    const lead = await oq.lead.get(leadId); if (!lead) return { error: 'No such lead' };
    const seq = OUT.forSource(lead.source); if (!seq) return { error: 'No outreach series for this source' };
    if (!outActive(seq)) return { error: 'This outreach series is an inactive draft', seq };
    if (held(lead)) return { error: 'On hold: not cleared for outreach', seq };
    if (!lead.email) return { error: 'No email address', seq };
    if (await q.optedOut.get(lead.email)) return { error: 'Unsubscribed', seq };
    if (await q.hasUser.get(lead.email)) return { error: 'Already a customer', seq };
    const r = await q.ins.run(leadId, seq, 'active', null, '{}', JSON.stringify({ enrolled_at: now }), now);
    if (!r.changes) return { error: 'Already on a series', seq };
    return { ok: true, seq };
  }
  async function outAdvance(row, now) {
    if (!outActive(row.seq)) return []; // inactive draft: never sends, never changes the row
    const stop = status => q.save.run(row.idx, status, null, row.sent, row.vars, now, row.lead_id);
    if (await q.optedOut.get(row.email)) { await stop('unsubscribed'); return []; }
    if (await q.hasUser.get(row.email)) { await stop('converted'); return []; }
    const S = OUT.series[row.seq], vars = JSON.parse(row.vars || '{}'), sent = JSON.parse(row.sent || '{}'), base = vars.enrolled_at || row.start;
    const v = outVars(await oq.lead2.get(row.lead_id), await outSettings()), out = [];
    if (S.leads) {
      if (!S.leads.includes(row.lead_id)) { await stop('not listed'); return []; }
      if (now < S.startAt) return [];
      const uk = new Date(new Date(now).toLocaleString('en-US', { timeZone: 'Europe/London' }));
      if (uk.getDay() === 0 || uk.getDay() === 6 || uk.getHours() < 8 || uk.getHours() >= 18) return []; // business hours only (UK, weekdays 8am to 6pm)
      if (UK_BANK_HOLIDAYS.includes(uk.getFullYear() + '-' + String(uk.getMonth() + 1).padStart(2, '0') + '-' + String(uk.getDate()).padStart(2, '0'))) return []; // no cold email on a bank holiday
      if (!companyReady()) { await q.save.run(row.idx, 'waiting', null, row.sent, JSON.stringify(Object.assign(vars, { missing: ['company details'] })), now, row.lead_id); return []; } // the footer must carry the registered number and office
      if (!(S.via === 'sales' ? msg.sales.configured() : cfg.email.provider || cfg.testClock)) { await q.save.run(row.idx, 'waiting', null, row.sent, JSON.stringify(Object.assign(vars, { missing: [S.via === 'sales' ? 'sales mailboxes' : 'email provider'] })), now, row.lead_id); return []; } // no real sender: hold, never mark as sent
      v.sender_name = v.sender_name || 'The Booking Booster team';
    }
    let idx = row.idx, nextAt = null, status = 'active';
    while (idx < S.steps.length) {
      const step = S.steps[idx], due = step.day <= 1 ? base : dayAt(base, step.day - 1);
      if (due > now) { nextAt = due; break; }
      const r = outRender(row.seq, step, v, row.lead_id);
      if (r.missing.length) { status = 'waiting'; vars.missing = r.missing; break; } // never send with a gap: hold until the fields are filled in
      const res = await msg.sendEmail({ to: row.email, subject: r.subject, text: r.text, html: r.html, from: cfg.leads.from || undefined, replyTo: cfg.company.support, unsubscribeUrl: r.unsub,
        meta: { lead: row.lead_id, seq: row.seq, step: step.key, broadcast: true }, via: S.via, at: now });
      if (!res.ok && !res.test) { nextAt = now + (res.deferred ? 5 : 30) * 6e4; break; } // deferred: a sales mailbox is at its limit, spacing sends or outside hours
      sent[step.key] = now; out.push(step.key); idx++; delete vars.missing;
    }
    if (idx >= S.steps.length) status = 'done';
    await q.save.run(idx, status, status === 'active' ? nextAt : null, JSON.stringify(sent), JSON.stringify(vars), now, row.lead_id);
    return out;
  }
  const outreach = {
    series: OUT.series, active: outActive, enroll: outEnroll, enrollListed: outEnrollListed, settings: outSettings,
    saveSettings: async s => setKv('outreach-settings', Object.assign(await outSettings(), s)),
    sample: (seq, key) => { const S = OUT.series[seq], step = S && S.steps.find(x => x.key === key); return step ? outRender(seq, step, {}, null) : null; },
  };

  // Start the right series for a new lead. Returns the series key or null.
  async function start(leadId, kind, email, d) {
    const seq = pick(kind, d || {}); if (!seq || !SEQ[seq]) return null;
    await loadSettings();
    const vars = SEQ[seq].vars(d || {}) || {};
    if (seq === 'webinar') { const st = settings(); if (st.webinar_at > Date.now()) vars.session_at = st.webinar_at; }
    await q.ins.run(leadId, seq, 'active', null, '{}', JSON.stringify(vars), Date.now());
    return seq;
  }

  function context(row, now, callBooked) {
    const v = JSON.parse(row.vars || '{}'), sent = JSON.parse(row.sent || '{}');
    if (row.seq === 'webinar') {
      const st = settings();
      if (!v.session_at && st.webinar_at > row.start) v.session_at = st.webinar_at; // first session after they registered
      if (v.session_at === st.webinar_at) { v.join_url = st.join_url; v.replay_url = st.replay_url; }
      if (v.session_at) { v.session_day = date(v.session_at); v.session_time = time(v.session_at); }
    }
    if (v.call_at) { v.call_when = date(v.call_at) + ' at ' + time(v.call_at); v.call_time = time(v.call_at); }
    v.first_name = (String(row.name || '').trim().split(/\s+/)[0]) || 'there';
    v.month = fmt(now, { month: 'long' });
    return { start: row.start, sent, v, now, callBooked: row.seq === 'audit' && !!callBooked };
  }

  const fill = (s, v) => String(typeof s === 'function' ? s(v) : s || '').replace(/\{([a-z_]+)\}/g, (m, k) => (v[k] == null ? m : esc(String(v[k]))));
  const plain = h => h.replace(/<a href="([^"]+)">([^<]+)<\/a>/g, '$2 ($1)').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

  function render(row, step, c) {
    const v = c.v, unsub = cfg.baseUrl + '/u/lead/' + row.lead_id + '/' + auth.sign('lead', row.lead_id);
    const blocks = [].concat(step.body(v) || []).filter(Boolean);
    const after = [].concat(typeof step.after === 'function' ? step.after(v) : step.after || []).filter(Boolean);
    const cta = step.cta && step.cta(v);
    const subject = plain(fill(step.subject, v));
    const P = b => (b && b.list ? '<ul style="margin:0 0 16px;padding-left:20px">' + b.list.map(x => '<li style="margin:0 0 6px">' + fill(x, v) + '</li>').join('') + '</ul>' : '<p style="margin:0 0 16px">' + fill(b, v) + '</p>');
    const btn = cta && cta.href ? '<p style="margin:8px 0 24px"><a href="' + esc(cta.href) + '" style="display:inline-block;background:#3355FF;color:#fff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px">' + fill(cta.label, v) + '</a></p>' : '';
    const sign = '<p style="margin:0 0 4px">' + esc(step.signoff || 'Thanks,') + '</p><p style="margin:0 0 24px">' + esc(cfg.leads.signoff) + '</p>';
    const tm = step.ai ? '<p style="margin:8px 0 0;color:#8A90A6;font-size:11px">ChatGPT, Gemini, Perplexity, Google, Claude and Copilot are trademarks of their owners. Bookingbooster is not affiliated with or endorsed by them.</p>' : '';
    const foot = '<p style="margin:0;color:#8A90A6;font-size:12px;line-height:1.5">' + esc(cfg.company.name) + ' · United Kingdom · You are getting this because you asked for it on our website. <a href="' + esc(unsub) + '" style="color:#8A90A6">Unsubscribe in one click</a></p>' + tm;
    const html = '<!doctype html><html><body style="margin:0;background:#F4F5F9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#141A33">' +
      '<span style="display:none;max-height:0;overflow:hidden">' + fill(step.preview, v) + '</span>' +
      '<div style="max-width:560px;margin:0 auto;padding:24px 16px"><p style="margin:0 0 16px;font-weight:700;font-size:18px;color:#141A33"><span style="display:inline-block;width:22px;height:22px;border-radius:6px;background:#3355FF;vertical-align:-4px;margin-right:8px"></span>bookingbooster</p>' +
      '<div style="background:#fff;border-radius:16px;padding:28px 24px;font-size:16px;line-height:1.55">' +
      '<p style="margin:0 0 16px">Hi ' + esc(v.first_name) + ',</p>' + blocks.map(P).join('') + btn + after.map(P).join('') + sign + '</div>' +
      '<div style="padding:16px 8px">' + foot + '</div></div></body></html>';
    const text = ['Hi ' + v.first_name + ','].concat(blocks.map(b => (b.list ? b.list.map(x => '- ' + plain(fill(x, v))).join('\n') : plain(fill(b, v)))),
      cta && cta.href ? [plain(fill(cta.label, v)) + ': ' + cta.href] : [], after.map(b => plain(fill(b, v))), [step.signoff || 'Thanks,', cfg.leads.signoff, '', 'Unsubscribe: ' + unsub]).join('\n\n');
    return { subject, html, text, unsub };
  }

  function invite(row, step, c) {
    const v = c.v, at = row.seq === 'call' ? v.call_at : v.session_at; if (!at) return null;
    const mins = row.seq === 'call' ? 15 : 45, z = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const title = row.seq === 'call' ? 'Bookingbooster walkthrough (15 minutes)' : 'Live demo: launch your direct booking site in 7 days';
    const where = row.seq === 'call' ? settings().meeting_url : v.join_url;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bookingbooster//Leads//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:lead-' + row.lead_id + '-' + at + '@' + new URL(cfg.baseUrl).hostname, 'DTSTAMP:' + z(Date.now()), 'DTSTART:' + z(at), 'DTEND:' + z(at + mins * 6e4),
      'SUMMARY:' + title, where ? 'LOCATION:' + where : '', where ? 'URL:' + where : '', 'DESCRIPTION:' + (where ? 'Join here: ' + where : 'We will email the joining link before it starts.'),
      'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
    return { filename: 'invite.ics', content: ics, type: 'text/calendar' };
  }

  // Send everything that is due for one lead. Returns the keys sent.
  async function advance(leadId, now) {
    now = now || Date.now();
    const row = await q.get.get(leadId); if (!row || !['active', 'waiting'].includes(row.status)) return [];
    if (OUT.series[row.seq]) return outAdvance(row, now);
    await loadSettings();
    const steps = SEQ[row.seq] ? SEQ[row.seq].steps : [];
    const stop = status => q.save.run(row.idx, status, null, row.sent, row.vars, now, leadId);
    if (await q.optedOut.get(row.email)) { await stop('unsubscribed'); return []; }
    if (await q.hasUser.get(row.email) && !['site', 'apply'].includes(row.seq)) { await stop('converted'); return []; } // they signed up: onboarding emails take over
    const c = context(row, now, row.seq === 'audit' && await q.callFor.get(row.email)); const out = []; let idx = row.idx, nextAt = null, status = 'active';
    while (idx < steps.length) {
      const step = steps[idx]; const due = step.when(c);
      if (due === false) { idx++; continue; }
      if (due === null || due === undefined) { status = 'waiting'; break; }
      if (due > now) { nextAt = due; break; }
      if (now - due > 3 * 864e5 && idx > 0) { idx++; continue; } // missed by days (server was off): skip rather than send late
      const r = render(row, step, c);
      const att = (typeof step.invite === 'function' ? step.invite(c.v) : step.invite) ? invite(row, step, c) : null;
      const res = await msg.sendEmail({ to: row.email, subject: r.subject, text: r.text, html: r.html, from: cfg.leads.from || undefined, replyTo: cfg.company.support, unsubscribeUrl: r.unsub,
        meta: { lead: row.lead_id, seq: row.seq, step: step.key, broadcast: true }, attachments: att ? [att] : undefined });
      if (!res.ok && !res.test) { nextAt = now + 30 * 6e4; break; } // provider error: try again in 30 minutes
      c.sent[step.key] = now; out.push(step.key); idx++;
    }
    if (idx >= steps.length) status = 'done';
    // keep idx and sent in step with what was really sent
    await q.save.run(idx, status, status === 'active' ? nextAt : null, JSON.stringify(c.sent), row.vars, now, leadId);
    return out;
  }

  async function run(now) {
    now = now || Date.now();
    const ids = (await q.due.all(now)).map(r => r.lead_id).concat((await q.waiting.all()).map(r => r.lead_id));
    let n = 0;
    for (const id of ids) { try { n += (await advance(id, now)).length; } catch (e) { log('leads', id, e.message); } }
    return n;
  }

  // The team fills in a waiting step from /admin (audit results, proposal link).
  async function setVars(leadId, patch) {
    const row = await q.get.get(leadId); if (!row) return false;
    const v = Object.assign(JSON.parse(row.vars || '{}'), patch);
    await q.save.run(row.idx, row.status === 'waiting' ? 'active' : row.status, row.next_at, row.sent, JSON.stringify(v), Date.now(), leadId);
    return true;
  }
  async function unsubscribe(leadId) {
    // any lead, with or without a follow-up series (imported hosts and campaign recipients often have none)
    const row = await q.get.get(leadId) || await q.leadOnly.get(leadId); if (!row || !row.email) return false;
    await q.optOut.run(String(row.email).toLowerCase(), Date.now()); await q.stopFor.run('unsubscribed', Date.now(), row.email); return true;
  }
  async function stop(leadId) { const row = await q.get.get(leadId); if (!row) return false; await q.save.run(row.idx, 'stopped', null, row.sent, row.vars, Date.now(), leadId); return true; }
  async function info(leadId) {
    const row = await q.get.get(leadId); if (!row) return null;
    const S = SEQ[row.seq] || OUT.series[row.seq], steps = S ? S.steps : []; const v = JSON.parse(row.vars || '{}');
    return { seq: row.seq, name: S ? S.name : row.seq, status: row.status, next_at: row.next_at, sent: Object.keys(JSON.parse(row.sent || '{}')), total: steps.length, next: steps[row.idx] ? steps[row.idx].key : null, vars: v };
  }

  // The team admin's template gallery: one step of a series, rendered exactly as it goes out, for a made-up lead.
  async function sample(seq, key) {
    const S = SEQ[seq], step = S && S.steps.find(x => x.key === key); if (!step) return null;
    await loadSettings();
    const now = Date.now(), d = { rate: 210, nights: 16, homes: 1, fee: 15.5, town: 'Keswick', listing: 'https://www.airbnb.co.uk/rooms/1', page: 'sample' };
    const v = Object.assign({ score: 42, competitor_count: 3, top_question: 'dog friendly cottage near Keswick with a hot tub', audit_url: cfg.baseUrl + '/admin/emails', proposal_url: cfg.baseUrl + '/admin/emails',
      session_at: settings().webinar_at > now ? settings().webinar_at : now + 3 * 864e5, call_at: now + 2 * 864e5 }, S.vars(d) || {});
    const row = { lead_id: 0, seq, name: 'Hannah Lees', vars: JSON.stringify(v), sent: '{}', start: now };
    return render(row, step, context(row, now, false));
  }

  return { series: SEQ, outreach, sample, start, advance, run, setVars, unsubscribe, stop, info, settings, loadSettings, saveSettings: async s => { await loadSettings(); await setKv('lead-settings', Object.assign({}, current, s)); await loadSettings(); }, ukAt, pick };
};

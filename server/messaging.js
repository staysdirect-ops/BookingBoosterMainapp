// Email and text sending. Uses Resend or Postmark for email and Twilio for texts when their keys are set.
// Every message is written to the outbox table first, so nothing is lost and the host can see what went out.
'use strict';
const fs = require('fs');
const path = require('path');
const { esc } = require('./pages');
const salesMail = require('./sales-mail');

module.exports = function (db, cfg) {
  const ins = db.prepare('INSERT INTO outbox (workspace_id, channel, recipient, subject, body, html, status, provider, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const upd = db.prepare('UPDATE outbox SET status = ?, provider_id = ?, error = ? WHERE id = ?');
  const list = db.prepare('SELECT id, channel, recipient, subject, body, status, provider, error, created_at FROM outbox WHERE workspace_id = ? ORDER BY id DESC LIMIT ?');
  const TPL = path.join(__dirname, 'emails');
  const cache = {};
  function template(name, vars) {
    let html = cache[name] || (cache[name] = fs.readFileSync(path.join(TPL, name + '.html'), 'utf8'));
    if (!vars.what3words) html = html.replace(/<p[^>]*>what3words \/\/\/\{\{what3words\}\}<\/p>/g, '');
    html = html.replace(/(src|href)="guest-img\//g, '$1="' + cfg.baseUrl + '/email-img/').replace(/(src|href)="\.\.\/assets\//g, '$1="' + cfg.baseUrl + '/email-img/brand/');
    vars = Object.assign({ company_name: cfg.company.name }, vars, { company_number: vars.company_number || 'to be confirmed', vat_number: vars.vat_number || 'not registered' });
    html = html.replace(/\{\{\{\s*([a-z0-9_]+)\s*\}\}\}/g, (m, k) => vars[k] == null ? '' : String(vars[k])); // {{{x}}}: markup we built ourselves, already escaped
    html = html.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (m, k) => esc(vars[k] == null ? '' : vars[k]));
    return html;
  }

  // Addresses we must not email (server/email-ops.js fills this from Resend's bounce and complaint events):
  // a hard bounce stops every email to that address; a spam complaint stops marketing (anything with an unsubscribe
  // link or marked broadcast) but still lets booking and security emails through. If the table is missing (the live
  // database has not had supabase/email.sql yet) sending carries on as before.
  const supGet = db.prepare('SELECT reason FROM email_suppress WHERE email = ?');
  async function suppressed(to, marketing) {
    try { const r = await supGet.get(String(to).toLowerCase()); return r && (r.reason !== 'complaint' || marketing) ? r.reason : null; } catch (_) { return null; }
  }
  const metaUpd = db.prepare('UPDATE outbox SET status = ?, provider_id = ?, error = ?, meta = ? WHERE id = ?');
  // Temporary problems (rate limits, provider outages, network) are tried again by the background job: after 5 minutes,
  // 30 minutes and 2 hours, then the email is marked failed. Callers are told it was accepted, so they never send twice.
  const RETRY = [5 * 60e3, 30 * 60e3, 2 * 3600e3];
  const transient = e => !e.status || e.status === 429 || e.status >= 500;

  async function deliver(provider, m, att, headers) {
    let res, j;
    if (provider === 'resend') {
      res = await fetch((cfg.email.apiBase || 'https://api.resend.com') + '/emails', { method: 'POST', headers: { authorization: 'Bearer ' + cfg.email.resendKey, 'content-type': 'application/json' },
        body: JSON.stringify({ from: m.from || cfg.email.from, to: [m.to], subject: m.subject, text: m.text, html: m.html || undefined, reply_to: m.replyTo || undefined, headers, attachments: att.length ? att.map(a => ({ filename: a.filename, content: a.b64, content_type: a.type })) : undefined }) });
      j = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(j.message || 'Resend error ' + res.status), { status: res.status });
      return j.id || null;
    }
    res = await fetch((cfg.email.apiBase || 'https://api.postmarkapp.com') + '/email', { method: 'POST', headers: { 'X-Postmark-Server-Token': cfg.email.postmarkToken, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ From: m.from || cfg.email.from, To: m.to, Subject: m.subject, TextBody: m.text, HtmlBody: m.html || undefined, ReplyTo: m.replyTo || undefined, Headers: Object.entries(headers).map(([Name, Value]) => ({ Name, Value })), Attachments: att.length ? att.map(a => ({ Name: a.filename, Content: a.b64, ContentType: a.type })) : undefined, MessageStream: m.broadcast ? 'broadcast' : 'outbound' }) });
    j = await res.json().catch(() => ({}));
    if (!res.ok || j.ErrorCode) throw Object.assign(new Error(j.Message || 'Postmark error ' + res.status), { status: res.ok ? 422 : res.status });
    return j.MessageID || null;
  }
  // Outreach to hosts goes from the sales mailboxes (server/sales-mail.js), never through Resend or Postmark.
  const sales = salesMail(db, cfg);
  async function sendSales({ to, subject, text, html, from, unsubscribeUrl, meta, at, m, marketing }) {
    const now = at || Date.now();
    const sup = await suppressed(to, true);
    if (sup) {
      const r = await ins.run(null, 'email', to, subject, text || '', html || null, 'suppressed', 'sales-smtp', JSON.stringify(m), Date.now());
      await upd.run('suppressed', null, sup === 'complaint' ? 'Not sent: this person marked an earlier email as spam' : 'Not sent: this address bounced before', Number(r.lastInsertRowid));
      return { ok: true, id: Number(r.lastInsertRowid), suppressed: sup };
    }
    const sl = await sales.slot(to, now);
    if (sl.wait) return { ok: false, deferred: true, error: sl.wait, mailbox: sl.box ? sl.box.user : null }; // no mailbox: nothing can go right now
    m.sales = { mailbox: sl.box.user, at: now };
    const r = await ins.run(null, 'email', to, subject, text || '', html || null, 'sending', 'sales-smtp', JSON.stringify(m), Date.now());
    const id = Number(r.lastInsertRowid);
    try {
      // replies come back to the same mailbox, so no Reply-To
      const pid = await sales.deliver(sl.box, { to, subject, text, html, from, headers: unsubHeaders(unsubscribeUrl) });
      await upd.run('sent', String(pid).slice(0, 200), null, id);
      return { ok: true, id, mailbox: sl.box.user };
    } catch (e) {
      // not retried automatically: the caller sees a failure and its own schedule decides what happens next
      await upd.run('failed', null, String(e.message).slice(0, 300), id);
      return { ok: false, id, error: e.message, temporary: !e.status || (e.status >= 400 && e.status < 500) };
    }
  }
  const unsubHeaders = u => u ? { 'List-Unsubscribe': '<' + u + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : {};

  async function sendEmail({ workspaceId, to, subject, text, html, from, replyTo, meta, unsubscribeUrl, attachments, via, at }) {
    // attachments: [{ filename, content (Buffer or string), type }]
    const att = (attachments || []).map(a => ({ filename: a.filename, type: a.type || 'application/octet-stream', b64: Buffer.from(a.content).toString('base64') }));
    if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { ok: false, error: 'No valid email address' };
    const provider = cfg.email.provider;
    const marketing = !!(unsubscribeUrl || (meta && meta.broadcast));
    // what is needed to send it again later (a retry, or a held email released by the team)
    const m = Object.assign({}, meta, att.length ? { attachments: att.map(a => a.filename) } : {}, { send: { from: from || undefined, replyTo: replyTo || undefined, unsub: unsubscribeUrl || undefined } });
    if (via === 'sales') return att.length ? { ok: false, error: 'Sales emails cannot carry attachments' } : sendSales({ to, subject, text, html, from, unsubscribeUrl, meta, at, m, marketing });
    const sup = await suppressed(to, marketing);
    if (sup) {
      const r = await ins.run(workspaceId || null, 'email', to, subject, text || '', html || null, 'suppressed', provider || 'test-outbox', JSON.stringify(m), Date.now());
      await upd.run('suppressed', null, sup === 'complaint' ? 'Not sent: this person marked an earlier email as spam' : 'Not sent: this address bounced before', Number(r.lastInsertRowid));
      return { ok: true, id: Number(r.lastInsertRowid), suppressed: sup };
    }
    const r = await ins.run(workspaceId || null, 'email', to, subject, text || '', html || null, provider ? 'sending' : 'test', provider || 'test-outbox', JSON.stringify(m), Date.now());
    const id = Number(r.lastInsertRowid);
    if (!provider) return { ok: true, id, test: true };
    try {
      const pid = await deliver(provider, { to, subject, text, html, from, replyTo, broadcast: meta && meta.broadcast }, att, unsubHeaders(unsubscribeUrl));
      await upd.run('sent', pid, null, id);
      return { ok: true, id };
    } catch (e) {
      if (transient(e) && !att.length) {
        m.tries = 1; m.next = Date.now() + RETRY[0];
        await metaUpd.run('retry', null, String(e.message).slice(0, 300), JSON.stringify(m), id);
        return { ok: true, id, queued: true };
      }
      await upd.run('failed', null, String(e.message).slice(0, 300), id); return { ok: false, id, error: e.message };
    }
  }

  // Sends one saved outbox row again: a retry, or a held (test-outbox) email the team chose to release.
  const rowGet = db.prepare('SELECT * FROM outbox WHERE id = ?');
  async function resend(id, why) {
    const row = await rowGet.get(id); if (!row || row.channel !== 'email') return { ok: false, error: 'Not found' };
    if (why === 'release' ? row.status !== 'test' : row.status !== 'retry') return { ok: false, error: 'Already handled' };
    const provider = cfg.email.provider; if (!provider) return { ok: false, error: 'Email sending is not connected' };
    let m = {}; try { m = JSON.parse(row.meta || '{}') || {}; } catch (_) {}
    if (m.attachments) return { ok: false, error: 'Has attachments, which are not kept' };
    const sd = m.send || {}, marketing = !!(sd.unsub || m.broadcast);
    const sup = await suppressed(row.recipient, marketing);
    if (sup) { await upd.run('suppressed', null, 'Not sent: on the do-not-email list (' + sup + ')', id); return { ok: false, error: 'suppressed' }; }
    if (why === 'release') { m.released = Date.now(); delete m.tries; delete m.next; }
    try {
      const pid = await deliver(provider, { to: row.recipient, subject: row.subject, text: row.body, html: row.html, from: sd.from, replyTo: sd.replyTo, broadcast: m.broadcast }, [], unsubHeaders(sd.unsub));
      delete m.next; await metaUpd.run('sent', pid, null, JSON.stringify(m), id); return { ok: true, id };
    } catch (e) {
      const tries = (m.tries || 0) + 1;
      if (why !== 'release' && transient(e) && tries <= RETRY.length) { m.tries = tries; m.next = Date.now() + RETRY[tries - 1]; await metaUpd.run('retry', null, String(e.message).slice(0, 300), JSON.stringify(m), id); }
      else { m.tries = tries; delete m.next; await metaUpd.run('failed', null, String(e.message).slice(0, 300), JSON.stringify(m), id); }
      return { ok: false, id, error: e.message };
    }
  }
  // Background job: send the retries that are due.
  const retryRows = db.prepare("SELECT id, meta FROM outbox WHERE status = 'retry' ORDER BY id LIMIT 200");
  async function retryDue(t) {
    if (!cfg.email.provider) return 0;
    let n = 0;
    for (const r of await retryRows.all()) {
      let m = {}; try { m = JSON.parse(r.meta || '{}') || {}; } catch (_) {}
      if ((m.next || 0) > (t || Date.now())) continue;
      if ((await resend(r.id)).ok) n++;
    }
    return n;
  }

  // UK mobiles: 07… becomes +447…
  const e164 = n => { let x = String(n || '').replace(/[^\d+]/g, ''); if (x.startsWith('07')) x = '+44' + x.slice(1); else if (x.startsWith('44')) x = '+' + x; return /^\+\d{9,15}$/.test(x) ? x : null; };
  async function sendSms({ workspaceId, to, text, meta }) {
    const num = e164(to); if (!num) return { ok: false, error: 'No valid mobile number' };
    const live = cfg.sms.sid && cfg.sms.token && cfg.sms.from;
    const r = await ins.run(workspaceId || null, 'sms', num, null, text, null, live ? 'sending' : 'test', live ? 'twilio' : 'test-outbox', JSON.stringify(meta || {}), Date.now());
    const id = Number(r.lastInsertRowid);
    if (!live) return { ok: true, id, test: true };
    try {
      const res = await fetch((cfg.sms.apiBase || 'https://api.twilio.com') + '/2010-04-01/Accounts/' + cfg.sms.sid + '/Messages.json', { method: 'POST',
        headers: { authorization: 'Basic ' + Buffer.from(cfg.sms.sid + ':' + cfg.sms.token).toString('base64'), 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: num, From: cfg.sms.from, Body: text.slice(0, 900) }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.message || 'Twilio error ' + res.status);
      await upd.run('sent', j.sid || null, null, id); return { ok: true, id };
    } catch (e) { await upd.run('failed', null, String(e.message).slice(0, 300), id); return { ok: false, id, error: e.message }; }
  }
  return { sendEmail, sales, sendSms, template, outbox: (wid, n) => list.all(wid, n || 50), e164, resend, retryDue, suppressed };
};

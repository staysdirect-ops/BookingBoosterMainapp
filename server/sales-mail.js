// Sales mailboxes: outreach to hosts goes from ordinary mailboxes on separate sales domains (for example
// name@getbookingbooster.co.uk), never through Resend, whose acceptable use policy bans outreach and would put the
// booking and guest emails at risk. messaging.sendEmail({ via: 'sales' }) comes here.
//
// Settings (Supabase function secrets):
//   SALES_MAILBOXES     JSON list: [{"user":"sam@getbookingbooster.co.uk","pass":"...","name":"Sam at Booking Booster"}]
//   SALES_SMTP_HOST     default smtp.stackmail.com (20i). SALES_SMTP_PORT default 465 (TLS)
//   SALES_RAMP_START    YYYY-MM-DD, the first day host emails may go. Nothing sends before it, or if it is not set.
//   SALES_DAILY_MAX     the most any one mailbox sends in a UK day (default 30)
//   SALES_GAP_MIN       minutes between two sends from the same mailbox (default 3)
//
// Pace per mailbox: 10 a day in the first week from SALES_RAMP_START, 20 in the second, then SALES_DAILY_MAX.
// Sends only on UK weekdays, 8am to 6pm, not on bank holidays. Each recipient always gets the same mailbox, so
// follow-ups stay in one thread. When a send must wait (cap, gap or hours) nothing is written and the caller is told
// { deferred: true } so it can try again later.
'use strict';
const smtp = require('./smtp');

const UK_BANK_HOLIDAYS = ['2026-12-25', '2026-12-28', '2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'];
const ukParts = t => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(t)).map(x => [x.type, x.value]));
  return { day: p.year + '-' + p.month + '-' + p.day, hour: +p.hour, weekday: p.weekday };
};
const dayNo = d => Math.floor(Date.parse(d + 'T00:00:00Z') / 864e5);

function parseMailboxes(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return (Array.isArray(list) ? list : []).filter(m => m && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(m.user || '').trim()) && m.pass).map(m => ({ user: String(m.user).trim().toLowerCase(), pass: String(m.pass), name: m.name ? String(m.name) : '' }));
  } catch (_) { return []; }
}

module.exports = function (db, cfg) {
  const S = cfg.sales || {};
  const boxes = S.mailboxes || [];
  const recent = db.prepare("SELECT meta FROM outbox WHERE provider = 'sales-smtp' AND status IN ('sent', 'sending') ORDER BY id DESC LIMIT 1000");

  const configured = () => boxes.length > 0;
  // the same recipient always gets the same mailbox
  const pick = to => { let h = 0; for (const c of String(to).toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0; return boxes[h % boxes.length]; };
  // today's cap per mailbox under the warm-up ramp
  function capFor(now) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(S.rampStart || '')) return 0;
    const d = dayNo(ukParts(now).day) - dayNo(S.rampStart); if (d < 0) return 0;
    const max = S.dailyMax || 30;
    return Math.min(max, d < 7 ? 10 : d < 14 ? 20 : max);
  }
  function openNow(now) {
    if (S.anyHour) return true;
    const u = ukParts(now);
    return u.weekday !== 'Sat' && u.weekday !== 'Sun' && u.hour >= 8 && u.hour < 18 && !UK_BANK_HOLIDAYS.includes(u.day);
  }
  // how many this mailbox has sent today (UK day), and when it last sent, from the outbox
  async function usage(box, now) {
    const today = ukParts(now).day; let n = 0, last = 0;
    for (const r of await recent.all()) {
      let m = {}; try { m = JSON.parse(r.meta || '{}') || {}; } catch (_) {}
      if (!m.sales || m.sales.mailbox !== box.user) continue;
      if (ukParts(m.sales.at).day === today) n++;
      if (m.sales.at > last) last = m.sales.at;
    }
    return { n, last };
  }
  // Can `to` be sent to now? Returns { box } or { wait: reason }.
  async function slot(to, now) {
    if (!configured()) return { wait: 'Sales mailboxes are not set up' };
    if (!openNow(now)) return { wait: 'Outside sending hours (UK weekdays, 8am to 6pm)' };
    const box = pick(to), cap = capFor(now);
    if (!cap) return { wait: 'Sales sending has not started (SALES_RAMP_START)', box };
    const u = await usage(box, now);
    if (u.n >= cap) return { wait: 'Daily limit reached for ' + box.user + ' (' + cap + ')', box };
    const gap = (S.gapMin == null ? 3 : S.gapMin) * 6e4;
    if (u.last && gap && now >= u.last && now - u.last < gap) return { wait: 'Spacing sends from ' + box.user, box };
    return { box };
  }
  async function deliver(box, m) {
    const from = m.from && smtp.addrOf(m.from) === box.user ? m.from : (box.name ? box.name + ' <' + box.user + '>' : box.user);
    return smtp.send({ host: S.host, port: S.port, secure: S.secure, user: box.user, pass: box.pass, timeoutMs: S.timeoutMs }, Object.assign({}, m, { from }));
  }
  return { configured, pick, capFor, openNow, usage, slot, deliver, mailboxes: () => boxes.map(b => b.user) };
};
module.exports.parseMailboxes = parseMailboxes;
module.exports.UK_BANK_HOLIDAYS = UK_BANK_HOLIDAYS;

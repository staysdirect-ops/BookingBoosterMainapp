// The daily sales operation, /admin/sales: the cash flow sales SOP built into the admin.
//  - Today: the day's time blocks (customer-facing work only 8am to 6pm UK, prep at night), targets against what
//    actually happened, the 12-line scoreboard, and cash collected kept apart from revenue booked.
//  - Pipeline: every host in a live sales stage, with decision-maker, problem, deal value, last contact and next
//    follow-up, and flags for stalled deals, missing next steps and unpaid payment links.
//  - Scripts: cold call, voicemail, follow-up, discovery, close, payment and referral scripts written for hosts.
//  - Settings: the daily targets, the monthly cash target and this month's sales spend (for cost per customer).
// Everything that happens is a row in sales_events (stage changes, cash, refunds, tallies), so the scoreboard and the
// scheduled reports can read one table. Team only: index.js checks ADMIN_EMAILS before calling this.
'use strict';
const D = require('./dialler');

const STAGES = ['New', 'Contacted', 'Conversation', 'Qualified', 'Demo booked', 'Demo done', 'Proposal sent', 'Payment link sent', 'Won', 'Lost'];
const ACTIVE = ['Conversation', 'Qualified', 'Demo booked', 'Demo done', 'Proposal sent', 'Payment link sent'];
// what a dialler result moves the deal to (only ever forwards, except Lost)
const FROM_OUTCOME = { no_answer: 'Contacted', voicemail: 'Contacted', callback: 'Conversation', interested: 'Qualified', demo: 'Demo booked', not_interested: 'Lost', wrong_number: 'Lost', dnc: 'Lost' };
// SOP 03: follow up on day 2, 4, 7, 14 and 21 after first contact, then stop
const CADENCE = [2, 4, 7, 14, 21];
const STALL_DAYS = 5, PRICE = 197, DAY = 86400e3;
const TALLIES = [['message', 'Email or DM sent'], ['meeting', 'Demo or meeting held'], ['collect', 'Payment chased'], ['referral', 'Referral asked'], ['partner', 'Partner approached'], ['prospect', 'Prospect researched']];
const DEFAULT_TARGETS = { prospects: 50, calls: 100, messages: 30, conversations: 15, qualified: 5, meetings: 3, proposals: 2, followups: 30, deals: 1, invoices: 1, collect: 2, referrals: 3, cash: PRICE };
const DEFAULT_PLAN = { monthlyCash: 1970, workingDays: 22 };
// SOP benchmark funnel (2,000 attempts, 300 conversations, 100 qualified, 10 deals), used until we have 14 days of our own numbers
const BENCH = { talk: 0.15, qualify: 1 / 3, close: 0.1 };

const ukDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const pounds = p => '£' + (Math.round(+p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const stageOf = d => (STAGES.includes(d.Stage) ? d.Stage : null);
function forward(cur, next) {
  if (!next) return cur;
  if (next === 'Lost') return cur === 'Won' ? cur : 'Lost';
  if (!cur || cur === 'Lost') return next;
  return STAGES.indexOf(next) > STAGES.indexOf(cur) ? next : cur;
}
// The next follow-up on the cadence after `t`, at 10am UK, counted from the first contact. null after day 21.
function nextCadence(first, t) {
  for (const n of CADENCE) {
    const at = D.ukLocal(ukDay(first + n * DAY) + 'T10:00');
    if (at > t) return at;
  }
  return null;
}
// One event. ref makes Stripe events safe to receive twice.
async function logEvent(db, e) {
  const t = e.at || Date.now();
  await db.prepare('INSERT OR IGNORE INTO sales_events (at, day, agent, lead_id, kind, stage, amount, ref, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(t, ukDay(t), e.agent || null, e.lead || null, e.kind, e.stage || null, Math.round(+e.amount || 0), e.ref || null, e.note ? String(e.note).slice(0, 300) : null);
}
// Called by the dialler after a call is saved: move the stage on and log it.
async function afterCall(db, r, outcome, me, t) {
  const cur = stageOf(r.d), nxt = forward(cur, FROM_OUTCOME[outcome]);
  if (nxt && nxt !== cur) { r.d.Stage = nxt; r.d['Stage changed'] = t; await logEvent(db, { at: t, agent: me, lead: r.id, kind: 'stage', stage: nxt, amount: nxt === 'Won' ? dealPence(r.d) : 0 }); }
  if (!r.d['First contact']) r.d['First contact'] = t;
  r.d['Last contact'] = t;
  return r;
}
const dealPence = d => Math.round((+d['Deal value'] || PRICE) * 100);

// Stripe (platform account): host plan payments, refunds, failed payments and disputes become cash events.
async function stripeEvent(db, ev, wsFor) {
  const o = (ev.data && ev.data.object) || {}, t = ev.created ? ev.created * 1000 : Date.now();
  if (ev.type === 'invoice.paid' && o.amount_paid > 0) {
    const wid = o.customer ? await wsFor(o.customer) : null, first = o.billing_reason === 'subscription_create';
    await logEvent(db, { at: t, kind: 'cash', amount: o.amount_paid, ref: 'inv:' + o.id, note: (first ? 'new customer' : 'renewal') + (wid ? ' ' + wid : '') });
    if (first && wid) await markWon(db, wid, o.amount_paid, t);
  }
  if (ev.type === 'invoice.payment_failed') await logEvent(db, { at: t, kind: 'failed', amount: o.amount_due || 0, ref: 'fail:' + o.id, note: o.customer_email || o.customer || '' });
  if (ev.type === 'charge.refunded') await logEvent(db, { at: t, kind: 'refund', amount: o.amount_refunded || 0, ref: 'refund:' + o.id + ':' + (o.amount_refunded || 0) });
  if (ev.type === 'charge.dispute.closed' && o.status === 'lost') await logEvent(db, { at: t, kind: 'refund', amount: o.amount || 0, ref: 'dispute:' + o.id, note: 'chargeback lost' });
}
// A host who started paying: find them on the call list by email and close the deal there.
async function markWon(db, wid, amount, t) {
  const u = await db.prepare('SELECT email FROM users WHERE workspace_id = ? ORDER BY created_at LIMIT 1').get(wid); if (!u || !u.email) return;
  return markWonEmail(db, u.email, amount, t, 'paid through Stripe', wid);
}
// The same by email, for a sale paid before there is an account (a checkout link sent in a DM).
async function markWonEmail(db, email, amount, t, note, wid) {
  if (!email) return;
  const l = await db.prepare('SELECT id, data FROM leads WHERE lower(email) = lower(?) ORDER BY id DESC LIMIT 1').get(email); if (!l) return;
  let d = {}; try { d = JSON.parse(l.data || '{}') || {}; } catch (_) {}
  if (d.Stage === 'Won') return;
  d.Stage = 'Won'; d['Stage changed'] = t; if (wid) d.workspace = wid; d['Last contact'] = d['Last contact'] || t;
  await db.prepare('UPDATE leads SET data = ? WHERE id = ?').run(JSON.stringify(d), l.id);
  await logEvent(db, { at: t, lead: l.id, kind: 'stage', stage: 'Won', amount, ref: 'won:' + (wid || 'lead' + l.id), note });
  await db.prepare('UPDATE dial_calls SET follow_up_done = 1 WHERE lead_id = ? AND follow_up_done = 0').run(l.id);
}

module.exports = function ({ db, cfg, E, ui, email, send, redirect, formBody, json, now }) {
  now = now || (() => Date.now());
  const page = async (res, o) => send(res, 200, ui.shell(Object.assign({ email: await email(), active: 'sales' }, o)), 'text/html; charset=utf-8', { 'cache-control': 'no-store' });
  const kv = async (k, def) => { const r = await db.prepare('SELECT v FROM kv WHERE k = ?').get(k); try { return Object.assign({}, def, r ? JSON.parse(r.v) : {}); } catch (_) { return Object.assign({}, def); } };
  const kvSet = (k, v) => db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run(k, JSON.stringify(v));
  const month = t => ukDay(t).slice(0, 7);
  const dayStart = t => D.ukLocal(ukDay(t) + 'T00:00');
  const monthStart = t => D.ukLocal(month(t) + '-01T00:00');
  const when = ms => ms ? new Date(+ms).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '–';
  const ago = (ms, t) => { if (!ms) return 'never'; const d = Math.floor((t - ms) / DAY); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };

  async function deals() {
    const rows = await db.prepare("SELECT id, name, phone, email, data, source, kind, created_at FROM leads WHERE data LIKE '%\"Stage\"%' ORDER BY id").all();
    const fu = await db.prepare('SELECT lead_id, agent, MIN(follow_up_at) AS at FROM dial_calls WHERE follow_up_at IS NOT NULL AND follow_up_done = 0 GROUP BY lead_id, agent').all();
    const last = await db.prepare("SELECT lead_id, MAX(started_at) AS at FROM dial_calls WHERE mode <> 'note' GROUP BY lead_id").all();
    const fuBy = new Map(), lastBy = new Map(last.map(r => [Number(r.lead_id), Number(r.at)]));
    fu.forEach(r => { const k = Number(r.lead_id), v = fuBy.get(k); if (!v || Number(r.at) < v.at) fuBy.set(k, { at: Number(r.at), agent: r.agent }); });
    return rows.map(r => { let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) {}
      const lc = Math.max(+d['Last contact'] || 0, lastBy.get(Number(r.id)) || 0) || null;
      return Object.assign(r, { id: Number(r.id), d, stage: stageOf(d) || 'New', last: lc, next: fuBy.get(Number(r.id)) || null }); });
  }
  function flags(x, t) {
    const f = [];
    if (!ACTIVE.includes(x.stage)) return f;
    if (!x.next) f.push(['bad', 'No next step']);
    else if (x.next.at < t) f.push(['bad', 'Follow-up overdue']);
    if (x.last && t - x.last > STALL_DAYS * DAY) f.push(['bad', 'Stalled ' + Math.floor((t - x.last) / DAY) + ' days']);
    if (x.stage === 'Payment link sent' && t - (+x.d['Stage changed'] || t) > 2 * DAY) f.push(['bad', 'Unpaid ' + Math.floor((t - (+x.d['Stage changed'] || t)) / DAY) + ' days']);
    return f;
  }

  // Every number on the scoreboard for one UK day (from, to), plus month-to-date money.
  async function score(t) {
    const from = dayStart(t), to = from + DAY + 3600e3, day = ukDay(t);
    const calls = (await db.prepare("SELECT lead_id, outcome, started_at FROM dial_calls WHERE started_at >= ? AND started_at < ? AND outcome IS NOT NULL AND mode <> 'note'").all(from, to)).filter(c => ukDay(Number(c.started_at)) === day);
    const earlier = calls.length ? new Set((await db.prepare('SELECT DISTINCT lead_id FROM dial_calls WHERE started_at < ? AND outcome IS NOT NULL').all(from)).map(r => Number(r.lead_id))) : new Set();
    const ev = await db.prepare('SELECT kind, stage, amount FROM sales_events WHERE day = ?').all(day);
    const n = (k, s) => ev.filter(e => e.kind === k && (!s || e.stage === s)).length, sum = k => ev.filter(e => e.kind === k).reduce((a, e) => a + Number(e.amount), 0);
    const spoke = calls.filter(c => (D.OUTCOMES.find(o => o[0] === c.outcome) || [])[3]).length;
    const newLeads = Number((await db.prepare('SELECT COUNT(*) AS n FROM leads WHERE created_at >= ? AND created_at < ?').get(from, from + DAY)).n);
    const s = {
      prospects: newLeads + n('prospect'), calls: calls.length, messages: n('message'), conversations: spoke, qualified: n('stage', 'Qualified'), meetings: n('stage', 'Demo done') + n('meeting'),
      proposals: n('stage', 'Proposal sent'), followups: calls.filter(c => earlier.has(Number(c.lead_id))).length, deals: n('stage', 'Won'), invoices: n('stage', 'Payment link sent'),
      collect: n('collect'), referrals: n('referral') + n('partner'), cash: sum('cash') / 100, refunds: sum('refund') / 100, booked: ev.filter(e => e.kind === 'stage' && e.stage === 'Won').reduce((a, e) => a + Number(e.amount), 0) / 100,
    };
    const mev = await db.prepare('SELECT kind, stage, amount, note FROM sales_events WHERE at >= ?').all(monthStart(t));
    const msum = k => mev.filter(e => e.kind === k).reduce((a, e) => a + Number(e.amount), 0) / 100;
    const wonN = mev.filter(e => e.kind === 'stage' && e.stage === 'Won').length, newPaid = mev.filter(e => e.kind === 'cash' && /^new customer/.test(e.note || '')).length;
    const pastDue = Number((await db.prepare("SELECT COUNT(*) AS n FROM workspaces WHERE billing_status = 'past_due'").get()).n);
    const all = await deals(), linkOut = all.filter(x => x.stage === 'Payment link sent');
    s.month = { cash: msum('cash'), refunds: msum('refund'), failed: msum('failed'), booked: mev.filter(e => e.kind === 'stage' && e.stage === 'Won').reduce((a, e) => a + Number(e.amount), 0) / 100,
      customers: Math.max(wonN, newPaid), outstanding: linkOut.reduce((a, x) => a + (+x.d['Deal value'] || PRICE), 0) + pastDue * PRICE, linkOut: linkOut.length, pastDue };
    return s;
  }
  // Conversion rates over the last 14 days, falling back to the SOP benchmark until there is enough data.
  async function rates(t) {
    const from = t - 14 * DAY, c = await db.prepare("SELECT outcome FROM dial_calls WHERE started_at >= ? AND outcome IS NOT NULL AND mode <> 'note'").all(from);
    const ev = await db.prepare("SELECT stage FROM sales_events WHERE at >= ? AND kind = 'stage'").all(from);
    const spoke = c.filter(x => (D.OUTCOMES.find(o => o[0] === x.outcome) || [])[3]).length, qual = ev.filter(e => ['Qualified', 'Demo booked'].includes(e.stage)).length, won = ev.filter(e => e.stage === 'Won').length;
    const own = c.length >= 200 && spoke >= 20 && qual >= 5;
    return own ? { talk: spoke / c.length, qualify: qual / spoke, close: Math.max(won, 0.5) / qual, own: true, dials: c.length } : Object.assign({ own: false, dials: c.length }, BENCH);
  }

  const BLOCKS = [
    ['18:00–08:00', 'Claude (night)', 'Prep only: research new hosts, clean the list, order tomorrow\'s calls, draft follow-ups for approval, post the scoreboard.', 'SOP 01'],
    ['08:00–09:00', 'Team', 'Messages first: reply to DM leads, send approved follow-up emails, chase payment links. No calls before 9am.', 'SOP 03, 06'],
    ['09:00–11:00', 'Team', 'Outbound blitz 1 in the dialler. Follow-ups due come up first, then this week\'s list.', 'SOP 02'],
    ['11:00–12:30', 'Team', 'Demos and closing. Book the demo on the call; ask for the business at the end of every demo.', 'SOP 04, 05'],
    ['12:30–13:00', 'Team', 'Break.', ''],
    ['13:00–15:00', 'Team', 'Outbound blitz 2: fresh hosts.', 'SOP 02'],
    ['15:00–16:30', 'Team', 'Demos and deal conversion: proposals, objections, payment links.', 'SOP 04, 05'],
    ['16:30–17:30', 'Team', 'Pipeline recovery: everything flagged below, stalled deals, unpaid links.', 'SOP 03, 06'],
    ['17:30–18:00', 'Team', 'Referrals and partners, then log the tallies so the 6pm scoreboard is right.', 'SOP 07'],
  ];
  const LINES = [['prospects', 'New prospects added'], ['calls', 'Outbound calls made'], ['messages', 'Emails and DMs sent'], ['conversations', 'Meaningful conversations'], ['qualified', 'Qualified opportunities'], ['meetings', 'Demos held'],
    ['proposals', 'Proposals sent'], ['followups', 'Follow-up calls'], ['deals', 'Deals closed'], ['invoices', 'Payment links sent'], ['collect', 'Unpaid links chased'], ['referrals', 'Referrals and partners asked']];

  const CSS = '<style>.x-app .sl-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 16px}.x-app .sl-tabs a{text-decoration:none}' +
    '.x-app .sl-bar{height:6px;border-radius:3px;background:var(--surface-2,#eef);overflow:hidden;margin-top:4px}.x-app .sl-bar i{display:block;height:100%;background:var(--primary)}.x-app .sl-bar i.ok{background:var(--good)}' +
    '.x-app .sl-tally{display:flex;gap:8px;flex-wrap:wrap}.x-app .sl-script p{margin:0 0 10px;line-height:1.6}.x-app .sl-script h4{margin:16px 0 6px}.x-app .sl-flags{display:flex;gap:6px;flex-wrap:wrap}</style>';
  const tabs = cur => '<div class="sl-tabs">' + [['today', '/admin/sales', 'Today'], ['pipeline', '/admin/sales/pipeline', 'Pipeline'], ['scripts', '/admin/sales/scripts', 'Scripts'], ['settings', '/admin/sales/settings', 'Targets and spend'], ['dialler', '/admin/dialler', 'Open the dialler']]
    .map(([k, h, l]) => '<a class="btn sm' + (k === cur ? ' primary' : '') + '" href="' + h + '">' + l + '</a>').join('') + '</div>';

  async function todayPage(res, note, err) {
    const t = now(), s = await score(t), tg = await kv('sales:targets', DEFAULT_TARGETS), plan = await kv('sales:plan', DEFAULT_PLAN), r = await rates(t), spend = await kv('sales:spend:' + month(t), { pounds: 0 });
    const bar = (v, g) => { const pc = g ? Math.min(100, Math.round(100 * v / g)) : 0; return '<div class="sl-bar"><i class="' + (pc >= 100 ? 'ok' : '') + '" style="width:' + pc + '%"></i></div>'; };
    const done = LINES.filter(([k]) => s[k] >= (+tg[k] || 0)).length;
    const rows = LINES.map(([k, l]) => '<tr><td>' + E(l) + bar(s[k], +tg[k]) + '</td><td class="num"><b>' + s[k] + '</b></td><td class="num">' + (+tg[k] || 0) + '</td><td>' + (s[k] >= (+tg[k] || 0) ? ui.pill('good', 'Done') : ui.pill('muted', (+tg[k] - s[k]) + ' to go')) + '</td></tr>');
    const board = ui.card('Daily scoreboard', done + '/' + LINES.length + ' targets hit', '</section><section class="a-card a-flush">' + ui.table(['Activity', '>Today', '>Target', ''], rows));
    const cac = s.month.customers ? (+spend.pounds || 0) / s.month.customers : null;
    const money = '<div class="adm-kpis">' + ui.kpi('Cash collected today', pounds(s.cash * 100), '', 'Stripe and bank, target ' + pounds((+tg.cash || 0) * 100), s.cash >= (+tg.cash || 0) && s.cash > 0) +
      ui.kpi('Cash this month', pounds(s.month.cash * 100), '', 'of ' + pounds(plan.monthlyCash * 100) + ' target' + (s.month.refunds ? ' · ' + pounds(s.month.refunds * 100) + ' refunded' : '')) +
      ui.kpi('Revenue booked this month', pounds(s.month.booked * 100), '', 'deals won, a month each. Not cash until paid') +
      ui.kpi('Outstanding', pounds(s.month.outstanding * 100), '', s.month.linkOut + ' payment links open · ' + s.month.pastDue + ' hosts past due') +
      ui.kpi('Cost per customer', cac == null ? '–' : pounds(cac * 100), '', cac == null ? 'no customers won yet this month' : cac > 50 ? 'over the £50 cap: cut spend' : cac > 25 ? 'under £50 cap, above £25 target' : 'on target (£25 or under)') + '</div>';
    // SOP 4: the activity the cash target needs, at our real rates when we have them
    const need = Math.ceil(plan.monthlyCash / PRICE), rest = Math.max(0, need - s.month.customers), perDay = need / plan.workingDays, overall = r.talk * r.qualify * r.close;
    const dials = Math.ceil(perDay / overall);
    const mathCard = ui.card('What the cash target needs', r.own ? 'Our last 14 days' : 'SOP benchmark until we have 200+ dials', '<p class="adm-help" style="margin:0 0 10px">' + pounds(plan.monthlyCash * 100) + ' a month at £' + PRICE + ' is <b>' + need + ' new hosts</b> (' + rest + ' still to win this month), about ' + perDay.toFixed(2) + ' a working day.</p>' +
      '<p class="adm-help" style="margin:0">At ' + Math.round(r.talk * 100) + '% of dials reaching someone, ' + Math.round(r.qualify * 100) + '% of conversations qualifying and ' + Math.round(r.close * 100) + '% of qualified hosts buying, that is about <b>' + dials + ' dials a day</b> across the team, ' + Math.ceil(dials * r.talk) + ' conversations and ' + Math.ceil(dials * r.talk * r.qualify) + ' qualified hosts.</p>');
    const all = await deals(), flagged = all.filter(x => flags(x, t).length);
    const flagCard = ui.card('Needs action today', flagged.length + '', flagged.length ? '<div class="adm-list">' + flagged.slice(0, 25).map(x => '<div><span><b>' + E(x.name || 'Host ' + x.id) + '</b><small>' + E(x.stage) + ' · last contact ' + E(ago(x.last, t)) + '</small></span><span class="sl-flags">' + flags(x, t).map(f => ui.pill(f[0], f[1])).join('') + '</span><a class="btn sm" href="/admin/sales/lead/' + x.id + '">Open</a></div>').join('') + '</div>' : '<div class="a-empty"><p>Nothing stalled, overdue or unpaid.</p></div>');
    const tally = ui.card('Log what the dialler cannot see', '', '<form method="post" action="/admin/sales/tally" class="sl-tally">' + TALLIES.map(([k, l]) => '<button class="btn sm" name="kind" value="' + k + '">+1 ' + E(l) + '</button>').join('') + '</form>' +
      '<form method="post" action="/admin/sales/cash" class="adm-form" style="margin-top:14px"><div class="adm-two">' + ui.field('amount', '', 'Cash received outside Stripe (£)', { ph: '197', extra: ' inputmode="decimal"', help: 'Only money that has landed in the bank. Stripe payments are added by themselves.' }) + ui.field('note', '', 'From', { ph: 'Host name, bank reference' }) + '</div><button class="btn sm primary">Record cash</button></form>');
    const sched = ui.card('Today\'s blocks (UK time)', ['Sat', 'Sun'].includes(new Date(t).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'short' })) ? 'Weekend: calls Sat 10am to 4pm only' : 'Customer-facing 8am to 6pm',
      '</section><section class="a-card a-flush">' + ui.table(['When', 'Who', 'What', 'SOP'], BLOCKS.map(b => '<tr><td><b>' + E(b[0]) + '</b></td><td>' + E(b[1]) + '</td><td class="wrap">' + E(b[2]) + '</td><td>' + E(b[3]) + '</td></tr>')));
    const ef = await require('./email-finder')({ db }).stats();
    const efCard = ui.card('Emails for the call list', ef.emails + ' found', '<p class="adm-help" style="margin:0">' + ef.scanned + ' of ' + ef.sites + ' host websites read so far; ' + ef.emails + ' public contact emails found. Research only: nothing is emailed. Most hosts are sole traders, so use these for follow-ups after a call, not cold emails.</p>');
    return page(res, { title: 'Sales today', heading: 'Sales today', sub: 'Priority order: new customers, follow-ups, sales conversations, closing, cash collection, referrals, then admin. Unpaid links are never counted as cash.', note, err,
      body: CSS + tabs('today') + money + '<div class="adm-cols"><div class="adm-stack">' + board + mathCard + '</div><div class="adm-stack">' + flagCard + tally + efCard + '</div></div><div style="margin-top:16px">' + sched + '</div>' });
  }

  async function pipelinePage(res, u) {
    const t = now(), q = u.searchParams, st = STAGES.includes(q.get('stage')) ? q.get('stage') : '', all = await deals();
    const list = all.filter(x => st ? x.stage === st : ACTIVE.includes(x.stage)).sort((a, b) => flags(b, t).length - flags(a, t).length || STAGES.indexOf(b.stage) - STAGES.indexOf(a.stage) || (a.next ? a.next.at : 9e15) - (b.next ? b.next.at : 9e15));
    const count = s => all.filter(x => x.stage === s).length;
    const chips = '<div class="adm-chips" style="margin:0 0 16px"><a class="chip' + (!st ? ' on' : '') + '" href="/admin/sales/pipeline">Open deals (' + all.filter(x => ACTIVE.includes(x.stage)).length + ')</a>' +
      STAGES.filter(s => s !== 'New').map(s => '<a class="chip' + (s === st ? ' on' : '') + '" href="/admin/sales/pipeline?stage=' + encodeURIComponent(s) + '">' + E(s) + ' (' + count(s) + ')</a>').join('') + '</div>';
    const value = list.filter(x => ACTIVE.includes(x.stage)).reduce((a, x) => a + (+x.d['Deal value'] || PRICE), 0);
    const rows = list.slice(0, 300).map(x => '<tr><td><a href="/admin/sales/lead/' + x.id + '"><b>' + E(x.name || 'Host ' + x.id) + '</b></a><small>' + E([x.d.Town, x.phone ? String(x.phone).replace(/^\+44/, '0') : ''].filter(Boolean).join(' · ')) + '</small></td>' +
      '<td>' + E(x.d['Decision maker'] || x.d['Contact name'] || '–') + '</td><td class="wrap">' + E(x.d.Problem || x.d['Pitch angle'] || '–') + '</td><td class="num">£' + (+x.d['Deal value'] || PRICE) + '</td>' +
      '<td>' + ui.pill(x.stage === 'Won' ? 'good' : x.stage === 'Lost' ? 'muted' : 'info', x.stage) + '</td><td>' + E(ago(x.last, t)) + '</td><td>' + (x.next ? E(when(x.next.at)) : '–') + '</td><td><span class="sl-flags">' + flags(x, t).map(f => ui.pill(f[0], f[1])).join('') + '</span></td></tr>');
    return page(res, { title: 'Pipeline', heading: 'Sales pipeline', sub: 'Every deal has a stage and a next step. A follow-up is added by itself on day 2, 4, 7, 14 and 21 after first contact when nobody set one. Deals with no contact for ' + STALL_DAYS + ' days are flagged as stalled.',
      body: CSS + tabs('pipeline') + chips + '<div class="adm-kpis">' + ui.kpi('Open deals', all.filter(x => ACTIVE.includes(x.stage)).length) + ui.kpi('Open deal value', '£' + value.toLocaleString('en-GB'), '', 'a month, if all close') + ui.kpi('Need action', all.filter(x => flags(x, t).length).length, '', 'stalled, overdue, no next step or unpaid') + '</div>' +
        '<section class="a-card a-flush">' + ui.table(['Host', 'Decision maker', 'Problem', '>Deal / month', 'Stage', 'Last contact', 'Next follow-up', 'Flags'], rows, 'No deals in this stage. Deals appear here once a host has been spoken to in the dialler.') + '</section>' });
  }

  async function leadPage(res, id, note, err) {
    const t = now(), r = await db.prepare('SELECT id, name, phone, email, data, created_at FROM leads WHERE id = ?').get(+id);
    if (!r) return false;
    let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) {}
    const x = (await deals()).find(y => y.id === Number(r.id)) || { stage: stageOf(d) || 'New', next: null, last: null, d };
    const ev = await db.prepare('SELECT * FROM sales_events WHERE lead_id = ? ORDER BY at DESC LIMIT 30').all(r.id);
    const calls = await db.prepare('SELECT * FROM dial_calls WHERE lead_id = ? ORDER BY started_at DESC LIMIT 30').all(r.id);
    const first = +d['First contact'] || (calls.length ? Number(calls[calls.length - 1].started_at) : t), cad = nextCadence(first, t);
    const def = x.next ? D.ukInput(x.next.at) : cad ? D.ukInput(cad) : '';
    const form = ui.card('Deal details', ui.pill('info', x.stage), '<form method="post" action="/admin/sales/lead/' + r.id + '" class="adm-form">' +
      '<div class="adm-two">' + ui.field('stage', x.stage, 'Sales stage', { options: STAGES.map(s => [s, s]) }) + ui.field('value', d['Deal value'] || PRICE, 'Deal value (£ a month)', { extra: ' inputmode="decimal"', help: '£197 a month, or £1,970 a year paid up front.' }) + '</div>' +
      '<div class="adm-two">' + ui.field('dm', d['Decision maker'] || d['Contact name'] || '', 'Decision maker', { ph: 'Name and role' }) + ui.field('contact', d['Best contact'] || '', 'Best way to reach them', { ph: 'Mobile, email, Instagram…' }) + '</div>' +
      ui.field('problem', d.Problem || '', 'Problem identified', { area: true, ph: 'What it costs them today: OTA fees, empty weeks, no repeat guests, not found on Google or ChatGPT…' }) +
      '<div class="adm-two">' + ui.field('follow_up', def, 'Next follow-up (UK time)', { type: 'datetime-local', help: cad ? 'Next step on the cadence: ' + E(when(cad)) + '.' : 'Past day 21 of the cadence: decide, or mark Lost.' }) + ui.field('note', '', 'Note', { ph: 'What happened, what was agreed' }) + '</div>' +
      '<div class="adm-inline"><button class="btn primary">Save</button><a class="btn ghost" href="/admin/dialler?lead=' + r.id + '">Call in the dialler</a></div></form>');
    const hist = ui.card('History', '', '<div class="adm-list">' + ev.map(e => '<div><span><b>' + E(e.kind === 'stage' ? 'Stage: ' + e.stage : e.kind) + '</b><small>' + E(when(e.at)) + (e.agent ? ' · ' + E(e.agent) : '') + (e.note ? ' · ' + E(e.note) : '') + '</small></span></div>').join('') +
      calls.map(c => '<div><span><b>' + E(c.mode === 'note' ? 'Note' : ((D.OUTCOMES.find(o => o[0] === c.outcome) || [])[1] || 'Call')) + '</b><small>' + E(when(c.started_at)) + ' · ' + E(c.agent) + (c.notes ? ' · ' + E(String(c.notes).slice(0, 160)) : '') + '</small></span></div>').join('') + '</div>');
    return page(res, { title: r.name || 'Deal', heading: r.name || 'Host ' + r.id, sub: [d.Town, r.phone ? String(r.phone).replace(/^\+44/, '0') : '', r.email].filter(Boolean).join(' · '), note, err,
      body: CSS + tabs('pipeline') + '<div class="adm-cols"><div class="adm-stack">' + form + '</div><div class="adm-stack">' + hist + '</div></div>' });
  }
  async function saveLead(res, id, me, f) {
    const t = now(), r = await db.prepare('SELECT id, data FROM leads WHERE id = ?').get(+id); if (!r) return false;
    let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) {}
    const stage = STAGES.includes(f.stage) ? f.stage : (stageOf(d) || 'New'), val = parseFloat(String(f.value || '').replace(/[£,\s]/g, ''));
    const fu = f.follow_up ? D.ukLocal(f.follow_up) : null;
    if (f.follow_up && !fu) return leadPage(res, id, '', 'That follow-up date is not valid.');
    if (ACTIVE.includes(stage) && !fu) return leadPage(res, id, '', 'Every open deal needs a next follow-up date.');
    if (!isNaN(val) && val > 0) d['Deal value'] = Math.round(val * 100) / 100;
    d['Decision maker'] = String(f.dm || '').trim().slice(0, 120); d['Best contact'] = String(f.contact || '').trim().slice(0, 120); d.Problem = String(f.problem || '').trim().slice(0, 1000);
    const was = stageOf(d) || 'New';
    if (stage !== was) { d.Stage = stage; d['Stage changed'] = t; await logEvent(db, { at: t, agent: me, lead: r.id, kind: 'stage', stage, amount: stage === 'Won' ? dealPence(d) : 0, note: f.note }); }
    else if (!d.Stage) d.Stage = stage;
    if (stage === 'Lost' || stage === 'Won') d['Outreach status'] = stage === 'Lost' ? (d['Outreach status'] === 'Do not contact' ? 'Do not contact' : 'Spoke, not interested') : d['Outreach status'];
    await db.prepare('UPDATE leads SET data = ? WHERE id = ?').run(JSON.stringify(d), r.id);
    // the next step lives with the dialler's follow-ups, so it comes up in the agent's queue when due
    const open = await db.prepare('SELECT id, follow_up_at FROM dial_calls WHERE lead_id = ? AND follow_up_done = 0 AND follow_up_at IS NOT NULL').all(r.id);
    const same = fu && open.length === 1 && Number(open[0].follow_up_at) === fu;
    if (!same || f.note) {
      await db.prepare('UPDATE dial_calls SET follow_up_done = 1 WHERE lead_id = ? AND follow_up_done = 0').run(r.id);
      if (fu && !['Won', 'Lost'].includes(stage) || f.note) await db.prepare('INSERT INTO dial_calls (lead_id, agent, mode, status, notes, follow_up_at, follow_up_done, started_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(r.id, me, 'note', 'note', String(f.note || '').trim().slice(0, 2000) || null, ['Won', 'Lost'].includes(stage) ? null : fu, 0, t, t);
    }
    return redirect(res, '/admin/sales/lead/' + r.id + '?saved=1');
  }

  async function settingsPage(res, note, err) {
    const t = now(), tg = await kv('sales:targets', DEFAULT_TARGETS), plan = await kv('sales:plan', DEFAULT_PLAN), spend = await kv('sales:spend:' + month(t), { pounds: 0, note: '' });
    const lab = Object.fromEntries(LINES.concat([['cash', 'Cash collected (£)']]));
    const f = ui.card('Daily targets (whole team)', 'Adjust after two weeks of real numbers', '<form method="post" action="/admin/sales/settings" class="adm-form"><div class="adm-two">' +
      Object.keys(DEFAULT_TARGETS).map(k => ui.field('t_' + k, tg[k], lab[k] || k, { extra: ' inputmode="numeric"' })).join('') + '</div>' +
      '<div class="adm-two">' + ui.field('monthlyCash', plan.monthlyCash, 'Monthly cash target (£)', { extra: ' inputmode="numeric"' }) + ui.field('workingDays', plan.workingDays, 'Working days a month', { extra: ' inputmode="numeric"' }) + '</div>' +
      '<div class="adm-two">' + ui.field('spend', spend.pounds, 'Sales spend this month (£)', { extra: ' inputmode="decimal"', help: 'Everything spent to win customers this month: TPS checks, ads, ManyChat, call costs. Used for cost per customer (cap £50, target £25).' }) + ui.field('spendNote', spend.note, 'What the spend was') + '</div>' +
      '<button class="btn primary sm">Save</button></form>');
    return page(res, { title: 'Sales targets', heading: 'Targets and spend', note, err, body: CSS + tabs('settings') + f });
  }

  function scriptsPage(res) {
    const S = (h, ps) => '<h4>' + E(h) + '</h4>' + ps.map(p => '<p>' + p + '</p>').join('');
    const body = '<div class="sl-script">' +
      S('Cold call (SOP 02). Lead with their problem, not our features', ['“Hi, is that [name]? It\'s [your name] from Booking Booster. I\'ll keep this brief.”',
        '“We work with UK holiday let owners who want more of their bookings direct, so they stop handing 15 to 20% to Airbnb and Booking.com.”',
        '“I noticed [observation: no website of your own / your site has no instant booking / you don\'t show up when I ask ChatGPT for stays in [town]]. Is getting more direct bookings something you\'re looking at?”',
        '“If it is, can I ask you a couple of quick questions and see whether we could help?” Then book a 15-minute demo while you\'re on the call.']) +
      S('Voicemail (20 seconds)', ['“Hi [name], it\'s [your name] from Booking Booster, on [your number]. I was looking at [property] and had an idea for winning more bookings direct without the Airbnb fees. I\'ll drop you a short note too. Thanks.” Then log <b>Left voicemail</b>; the follow-up comes up by itself.']) +
      S('Follow-up message (SOP 03). Always give a reason to reply, never “just checking in”', ['“Hi [name], following up on our chat about [their problem, e.g. the fees on your summer bookings]. I worked out roughly what direct bookings could save you on [property]: [figure]. Worth 15 minutes to show you? Would [day] at [time] work?”',
        'Cadence: day 2, 4, 7 (send something useful: a free guide or their AI search check), 14, then a last check-in on day 21. Stop straight away if they say no or opt out.']) +
      S('Discovery questions (SOP 04). Listen more than you speak', ['How do guests book with you today, and how many come direct?', 'What do Airbnb and Booking.com fees cost you a year, roughly?', 'What\'s working well? What isn\'t: empty weeks, repeat guests, reviews?',
        'Have you tried your own website before? What happened?', 'If nothing changes, what does next year look like?', 'What would a good result look like for you in six months?', 'How soon do you want that in place?', 'Is anyone else involved in the decision (partner, co-owner)?', 'Is there anything that would stop you going ahead?']) +
      S('Close (SOP 05). Make the decision clear, no pressure', ['Recap: “So you\'re paying about [fees] a year to the platforms, and you\'d like [outcome].”',
        '“Based on that, the right fit is Booking Booster: your own booking site on your own domain, instant booking with card payment straight to you, SEO and AI search setup, guest emails and repeat-guest marketing, all in one.”',
        '“It\'s £197 a month including VAT, no setup fee and no contract. Or £1,970 for the year, which is two months free. One extra direct booking a month usually covers it.”',
        '“Would you like to go ahead?” If yes, send the link while you\'re still on the call: <b>booking-booster.co.uk/start</b>, then set the deal to <b>Payment link sent</b>.']) +
      S('Payment and onboarding (SOP 06)', ['Stay on the line while they sign up if you can. Payment shows up on the scoreboard by itself and the deal moves to Won.', 'Not paid within 2 days: the deal is flagged <b>Unpaid</b>. Call first, then a short message with the link again. Log <b>+1 Payment chased</b>.', 'Never count a promised payment as cash. Only money in Stripe or the bank counts.']) +
      S('Referrals and partners (SOP 07)', ['To a happy host: “Really glad it\'s working for you. Do you know one or two other owners who\'d like more direct bookings? An introduction would mean a lot.” Their referral link is in their console under Partners.',
        'Partners to approach: cleaning and changeover companies, holiday let accountants, interior stagers, local tourism groups. Offer: they earn commission through our partner programme for every host who joins.']) +
      S('Rules', ['Calls only to TPS-screened numbers, Monday to Friday 9am to 8pm and Saturday 10am to 4pm. Never withhold your number.', 'Sole traders: phone only, no cold email. Anyone who says stop is marked Do not call again, and that is final.', 'No ending a call without agreeing the next step, and no promises we can\'t keep (no guaranteed bookings).']) + '</div>';
    return page(res, { title: 'Sales scripts', heading: 'Sales scripts', sub: 'For Booking Booster, written for UK holiday let hosts.', body: CSS + tabs('scripts') + ui.card('Scripts', '', body) });
  }

  // Every open deal gets a next step: when none is set, the next one on the cadence goes to whoever last worked it.
  async function nextSteps(t) {
    t = t || now(); let n = 0;
    const admins = (cfg.admins || []);
    for (const x of await deals()) {
      if (!ACTIVE.includes(x.stage) || x.next) continue;
      const lastCall = await db.prepare('SELECT agent, started_at FROM dial_calls WHERE lead_id = ? ORDER BY started_at DESC LIMIT 1').get(x.id);
      const first = +x.d['First contact'] || (lastCall ? Number(lastCall.started_at) : x.last || t);
      const at = nextCadence(first, t) || (t + DAY); // past day 21 with a live deal: one more nudge tomorrow, then the team decides
      const agent = (lastCall && lastCall.agent) || admins[0]; if (!agent) continue;
      await db.prepare('INSERT INTO dial_calls (lead_id, agent, mode, status, notes, follow_up_at, follow_up_done, started_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(x.id, agent, 'note', 'auto', 'Next step on the follow-up cadence', at, 0, t, t);
      n++;
    }
    return n;
  }

  async function route(req, res, p, m, u) {
    const me = await email();
    if (m === 'GET') {
      if (p === '/admin/sales') return todayPage(res);
      if (p === '/admin/sales/pipeline') return pipelinePage(res, u);
      if (p === '/admin/sales/scripts') return scriptsPage(res);
      if (p === '/admin/sales/settings') return settingsPage(res);
      if (p === '/admin/sales/today.json') return json(res, Object.assign(await score(now()), { day: ukDay(now()), targets: await kv('sales:targets', DEFAULT_TARGETS) }));
      const lm = p.match(/^\/admin\/sales\/lead\/(\d+)$/); if (lm) return leadPage(res, lm[1], u.searchParams.get('saved') ? 'Saved.' : '');
      return false;
    }
    if (m !== 'POST') return false;
    const f = await formBody(req);
    if (p === '/admin/sales/tally') { const k = TALLIES.find(x => x[0] === f.kind); if (k) await logEvent(db, { agent: me, kind: k[0], at: now() }); return todayPage(res, k ? 'Logged: ' + k[1] + '.' : ''); }
    if (p === '/admin/sales/cash') {
      const v = parseFloat(String(f.amount || '').replace(/[£,\s]/g, ''));
      if (isNaN(v) || v <= 0 || v > 100000) return todayPage(res, '', 'Enter the amount received in pounds.');
      await logEvent(db, { agent: me, kind: 'cash', amount: Math.round(v * 100), note: 'manual: ' + String(f.note || '').trim(), at: now() });
      return todayPage(res, 'Recorded ' + pounds(v * 100) + ' cash received.');
    }
    if (p === '/admin/sales/settings') {
      const tg = {}; for (const k of Object.keys(DEFAULT_TARGETS)) { const v = parseFloat(f['t_' + k]); tg[k] = isNaN(v) || v < 0 ? DEFAULT_TARGETS[k] : v; }
      const plan = { monthlyCash: Math.max(PRICE, parseFloat(f.monthlyCash) || DEFAULT_PLAN.monthlyCash), workingDays: Math.min(31, Math.max(1, parseInt(f.workingDays, 10) || DEFAULT_PLAN.workingDays)) };
      const sp = parseFloat(String(f.spend || '').replace(/[£,\s]/g, ''));
      await kvSet('sales:targets', tg); await kvSet('sales:plan', plan); await kvSet('sales:spend:' + month(now()), { pounds: isNaN(sp) || sp < 0 ? 0 : sp, note: String(f.spendNote || '').slice(0, 200) });
      return settingsPage(res, 'Saved.');
    }
    const lm = p.match(/^\/admin\/sales\/lead\/(\d+)$/); if (lm) return saveLead(res, lm[1], me, f);
    return false;
  }
  return { route, score, nextSteps, deals };
};
Object.assign(module.exports, { STAGES, ACTIVE, CADENCE, FROM_OUTCOME, forward, nextCadence, logEvent, afterCall, stripeEvent, markWonEmail });

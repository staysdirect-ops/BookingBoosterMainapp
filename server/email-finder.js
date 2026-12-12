// Finds a public contact email for hosts on the call list (leads of kind 'import') from their own website:
// the home page first, then up to two contact or about pages it links to. Research only: nothing is ever sent from
// here, and nobody is enrolled in anything. Runs a few sites at a time from the background job, and each host is
// scanned once (the result is kept in data.email_scan). It reads robots.txt and skips a site that blocks everyone.
'use strict';

const UA = 'Mozilla/5.0 (compatible; Bookingbooster/1.0; +https://booking-booster.co.uk/bot)';
const JUNK = /(example\.|sentry|wixpress|wix\.com|godaddy|domain\.com|yourdomain|email\.com$|sentry\.io|\.png$|\.jpe?g$|\.gif$|\.webp$|\.svg$|noreply|no-reply|donotreply|privacy@|gdpr@|abuse@|postmaster@|webmaster@|hostmaster@|@\d|cloudflare|placeholder|user@|name@|test@|bootstrap|jquery|w3\.org|schema\.org)/i;
const GOOD = /^(info|hello|enquir|inquir|book|stay|reserv|contact|holiday|cottage|admin|office|mail|sales)/i;

function decode(html) {
  return String(html || '').replace(/&#(\d{2,4});/g, (m, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]{2,4});/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&commat;/gi, '@').replace(/&period;/gi, '.').replace(/%40/g, '@')
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@').replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
}
const TLDS = new Set('uk com net org co info biz io me eu scot wales cymru london online site holiday holidays cottage travel group ltd plc ie de fr es it nl be ch at us ca au nz email live studio farm house rentals'.split(' '));
const FREE = /@(gmail|googlemail|hotmail|outlook|live|yahoo|ymail|aol|btinternet|btopenworld|icloud|me|mac|sky|talktalk|virginmedia|ntlworld|tiscali|blueyonder|protonmail|zoho)\./i;
// Visible text and mailto links only: scripts, styles and comments carry font and plugin credits, not the host's email.
const visible = html => String(html || '').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ');
function clean(raw) {
  let e = raw.toLowerCase().replace(/^[._%+-]+/, '').replace(/\.$/, '');
  const parts = e.split('.'), last = parts[parts.length - 1];
  if (!TLDS.has(last)) { // "...co.ukVisit": text glued on after the address
    const t = [...TLDS].filter(x => last.startsWith(x)).sort((a, b) => b.length - a.length)[0];
    if (!t) return null;
    e = parts.slice(0, -1).concat(t).join('.');
  }
  return JUNK.test(e) || e.length > 120 ? null : e;
}
// Every email on the page, mailto links first, each marked with where it came from.
function scan(html) {
  const s = decode(visible(html)), out = new Map();
  for (const m of s.matchAll(/mailto:([^"'?\s>]+)/gi)) { const e = clean(decodeURIComponent(m[1]).trim()); if (e && /@/.test(e) && !out.has(e)) out.set(e, 'mailto'); }
  for (const m of s.matchAll(/[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi)) { const e = clean(m[0]); if (e && !out.has(e)) out.set(e, 'text'); }
  return out;
}
const emailsIn = html => [...scan(html).keys()];
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; } };
const base = h => h.split('.').slice(-3).join('.').replace(/^(co|org|me|ltd)\./, '');
// The best address: one on the site's own domain first, then a sensible inbox name, then the first one.
function pick(list, site, from) {
  if (!list.length) return null;
  const h = hostOf(site), own = list.filter(e => { const d = e.split('@')[1]; return d === h || h.endsWith('.' + d) || d.endsWith('.' + h) || base(d) === base(h); });
  // someone else's domain (a web designer, a font, a booking agency) only counts when it is a mailto link on the page
  const pool = own.length ? own : list.filter(e => FREE.test(e) || (from && from.get(e) === 'mailto'));
  return pool.find(e => GOOD.test(e)) || pool[0] || null;
}
// Links on the page that look like a contact, about or booking page on the same site.
function contactLinks(html, site) {
  const h = hostOf(site), out = [];
  for (const m of String(html || '').matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1], text = m[2].replace(/<[^>]+>/g, ' ');
    if (!/contact|about|enquir|get-in-touch|find-us|book/i.test(href + ' ' + text)) continue;
    let u; try { u = new URL(href, site); } catch (_) { continue; }
    if (!/^https?:$/.test(u.protocol) || hostOf(u.href) !== h) continue;
    u.hash = ''; if (!out.includes(u.href) && u.href.replace(/\/$/, '') !== site.replace(/\/$/, '')) out.push(u.href);
  }
  return out.sort((a, b) => (/contact/i.test(b) ? 1 : 0) - (/contact/i.test(a) ? 1 : 0)).slice(0, 2);
}
function robotsBlocks(txt) {
  let all = false, block = false;
  for (const line of String(txt || '').split(/\r?\n/)) {
    const l = line.replace(/#.*/, '').trim(); if (!l) continue;
    const [k, ...v] = l.split(':'), val = v.join(':').trim();
    if (/^user-agent$/i.test(k)) all = val === '*' || /bookingbooster/i.test(val);
    else if (all && /^disallow$/i.test(k) && val === '/') block = true;
  }
  return block;
}

// Proof on the host's own site that the business is a limited company or LLP, which PECR allows us to email with an
// opt-out (sole traders need consent first). Strong: a company number or "registered in England". Otherwise a
// "<name> Ltd" that shares a word with the property or domain, so a web designer's "Site by Foo Ltd" doesn't count.
// An online booking system already on the host's site (so a pitch about "enquire and wait" wouldn't fit).
const ENGINES = /(supercontrol|freetobook|bookalet|lodgify|eviivo|beds24|smoobu|hostfully|guesty|ownerrez|bookingsync|checkfront|sirvoy|littlehotelier|siteminder|cottage-?manager|anytimebooking|bookingcenter|holidayfuture|ubookb|bookingbutton|cloudbeds|newbook|hostaway|uplisting|kigo|rentalsunited|avantio|planyo|elinaholidays|bookinglayer)/i;
const engineIn = html => { const m = String(html || '').match(ENGINES); return m ? m[1].toLowerCase() : null; };
const STOP = new Set('the and holiday holidays cottage cottages lets let farm house barn self catering uk co com www ltd limited llp'.split(' '));
const words = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w));
function companyIn(html, name, site) {
  const t = decode(visible(html)).replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&amp;/g, ' ').replace(/\s+/g, ' ');
  const num = t.match(/(?:company|registration|reg\.?|registered)\s*(?:registration\s*)?(?:no\.?|number|num\.?)\s*[:.#-]?\s*((?:SC|NI|OC|SO|NC)?\d{6,8})\b/i);
  if (num && !/designed|website by|powered by|site by|built by/i.test(t.slice(Math.max(0, num.index - 80), num.index))) return { state: 'company', strength: 'number', number: num[1].toUpperCase(), evidence: t.slice(Math.max(0, num.index - 60), num.index + num[0].length).trim() };
  const reg = t.match(/registered (?:company )?in (?:england|wales|scotland|northern ireland)/i);
  if (reg) return { state: 'company', strength: 'registered', evidence: t.slice(Math.max(0, reg.index - 80), reg.index + reg[0].length).trim() };
  const own = new Set(words(name).concat(words(hostOf(site).split('.')[0].replace(/-/g, ' ')), [hostOf(site).split('.')[0]]));
  for (const m of t.matchAll(/((?:[A-Z][\w'&-]*\s+){1,5})(Ltd\.?|Limited|LLP)\b/g)) {
    const before = t.slice(Math.max(0, m.index - 30), m.index);
    if (/designed|website by|powered by|site by|built by|hosted by|copyright of/i.test(before)) continue;
    const ws = words(m[1]); if (ws.some(w => own.has(w)) || own.has(m[1].toLowerCase().replace(/[^a-z0-9]/g, ''))) return { state: 'company', strength: 'name', evidence: (m[1] + m[2]).trim() };
  }
  return { state: 'unknown' };
}

module.exports = function ({ db, log, fetch: fx, now }) {
  fx = fx || ((...a) => fetch(...a));
  now = now || (() => Date.now());
  log = log || (() => {});
  async function get(url, ms) {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), ms || 6000);
    try {
      const r = await fx(url, { headers: { 'user-agent': UA, accept: 'text/html,text/plain;q=0.9,*/*;q=0.5' }, redirect: 'follow', signal: ac.signal });
      if (!r.ok) return { status: r.status, text: '' };
      const type = r.headers.get('content-type') || ''; if (type && !/text|html|xml/i.test(type)) return { status: r.status, text: '' };
      const text = (await r.text()).slice(0, 400000);
      return { status: r.status, text, url: r.url || url };
    } catch (e) { return { status: 0, text: '', err: e.name === 'AbortError' ? 'timeout' : e.message }; }
    finally { clearTimeout(timer); }
  }
  async function scanOne(site) {
    const origin = (() => { try { return new URL(site).origin; } catch (_) { return null; } })(); if (!origin) return { state: 'bad url' };
    const rb = await get(origin + '/robots.txt', 4000);
    if (rb.status === 200 && robotsBlocks(rb.text)) return { state: 'robots' };
    const home = await get(site); if (!home.text) return { state: home.err || 'no page (' + home.status + ')' };
    const seen = scan(home.text); let pages = 1, from = home.url || site;
    if (!pick([...seen.keys()], site, seen)) for (const u of contactLinks(home.text, home.url || site)) {
      const p = await get(u); pages++;
      const more = scan(p.text); for (const [e, k] of more) if (!seen.has(e)) seen.set(e, k);
      if (pick([...seen.keys()], site, seen)) { from = u; break; }
    }
    const email = pick([...seen.keys()], site, seen);
    return email ? { state: 'found', email, from, pages } : { state: 'none', pages };
  }
  // Scans up to `limit` hosts that have a website, no email and no scan yet, `conc` at a time.
  async function run(limit, conc) {
    limit = limit || 15; conc = conc || 5;
    const rows = await db.prepare("SELECT id, data FROM leads WHERE kind = 'import' AND COALESCE(email, '') = '' AND data LIKE '%\"Website\":\"http%' AND data NOT LIKE '%\"email_scan\"%' ORDER BY id LIMIT ?").all(limit);
    let found = 0, done = 0;
    const work = rows.map(r => async () => {
      let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) { return; }
      if (d['Outreach status'] === 'Do not contact' || !/^https?:\/\/[^\s"<>]+$/i.test(d.Website || '')) { d.email_scan = { at: now(), state: 'skipped' }; }
      else {
        const res = await scanOne(d.Website);
        d.email_scan = { at: now(), state: res.state, from: res.from || undefined, pages: res.pages || undefined };
        if (res.email) { d['Business email (to find)'] = res.email; d['Email source'] = res.from; found++; }
      }
      // re-read just before writing, so a call saved in the dialler meanwhile is not overwritten
      const cur = await db.prepare('SELECT data FROM leads WHERE id = ?').get(r.id); let c = {}; try { c = JSON.parse((cur && cur.data) || '{}') || {}; } catch (_) {}
      c.email_scan = d.email_scan;
      const email = d.email_scan.state === 'found' ? d['Business email (to find)'] : null;
      if (email) { c['Business email (to find)'] = email; c['Email source'] = d['Email source']; await db.prepare("UPDATE leads SET data = ?, email = ?, has_email = 1 WHERE id = ? AND COALESCE(email, '') = ''").run(JSON.stringify(c), email, r.id); }
      else await db.prepare('UPDATE leads SET data = ? WHERE id = ?').run(JSON.stringify(c), r.id);
      done++;
    });
    for (let i = 0; i < work.length; i += conc) await Promise.all(work.slice(i, i + conc).map(f => f().catch(e => log('email finder', e.message))));
    if (done) log('email finder', 'scanned', done, 'found', found);
    return { scanned: done, found };
  }
  async function stats() {
    const r = await db.prepare("SELECT COUNT(*) FILTER (WHERE data LIKE '%\"Website\":\"http%') AS sites, COUNT(*) FILTER (WHERE data LIKE '%\"email_scan\"%') AS scanned, COUNT(*) FILTER (WHERE COALESCE(email, '') <> '') AS emails FROM leads WHERE kind = 'import'").get();
    return { sites: Number(r.sites), scanned: Number(r.scanned), emails: Number(r.emails) };
  }
  // For hosts with an email on their own domain: look for proof of a limited company on the home page and the page
  // the email came from. Research only. Kept in data.company_check; the 'Entity type (PECR)' column is left alone.
  async function companies(limit, conc) {
    limit = limit || 15; conc = conc || 5;
    const rows = (await db.prepare("SELECT id, name, email, data FROM leads WHERE kind = 'import' AND COALESCE(email, '') <> '' AND data NOT LIKE '%\"company_check\"%' ORDER BY id LIMIT ?").all(limit));
    let done = 0, found = 0;
    const work = rows.map(r => async () => {
      let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) { return; }
      const site = d.Website, name = d['Business / property name'] || r.name;
      let res = { state: 'no site' };
      // a personal address (Gmail, BT...) is marked without a visit, so it can't hold up the queue
      if (FREE.test(r.email)) res = { state: 'personal address' };
      else if (/^https?:\/\//i.test(site || '')) {
        const pages = [site]; if (d['Email source'] && d['Email source'] !== site) pages.push(d['Email source']);
        res = { state: 'unknown' };
        for (const u of pages) { const p = await get(u); if (u === site && p.text) res.booking = engineIn(p.text); if (!p.text) { if (u === site) res = { state: p.err || 'no page (' + p.status + ')' }; continue; } const c = companyIn(p.text, name, site); if (c.state === 'company') { res = Object.assign(c, { from: u, booking: res.booking }); break; } }
      }
      if (res.state === 'company') found++;
      const cur = await db.prepare('SELECT data FROM leads WHERE id = ?').get(r.id); let c = {}; try { c = JSON.parse((cur && cur.data) || '{}') || {}; } catch (_) {}
      c.company_check = Object.assign({ at: now() }, res);
      await db.prepare('UPDATE leads SET data = ? WHERE id = ?').run(JSON.stringify(c), r.id); done++;
    });
    for (let i = 0; i < work.length; i += conc) await Promise.all(work.slice(i, i + conc).map(f => f().catch(e => log('company check', e.message))));
    if (done) log('company check', 'checked', done, 'company', found);
    return { checked: done, found };
  }
  return { run, stats, scanOne, companies };
};
Object.assign(module.exports, { emailsIn, pick, contactLinks, robotsBlocks, decode, companyIn, engineIn });

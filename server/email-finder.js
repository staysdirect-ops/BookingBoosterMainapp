// Finds a public contact email for hosts on the call list (leads of kind 'import') from their own website:
// the home page first, then up to two contact or about pages it links to. Research only: nothing is ever sent from
// here, and nobody is enrolled in anything. Runs a few sites at a time from the background job, and each host is
// scanned once (the result is kept in data.email_scan). It reads robots.txt and skips a site that blocks everyone.
'use strict';

const UA = 'Mozilla/5.0 (compatible; Bookingbooster/1.0; +https://booking-booster.co.uk/bot)';
const JUNK = /(example\.|sentry|wixpress|wix\.com|godaddy|domain\.com|yourdomain|email\.com$|sentry\.io|\.png$|\.jpe?g$|\.gif$|\.webp$|\.svg$|noreply|no-reply|donotreply|privacy@|gdpr@|abuse@|postmaster@|webmaster@|hostmaster@|@\d|cloudflare|placeholder|user@|name@|test@|bootstrap|jquery|w3\.org|schema\.org)/i;
const GOOD = /^(info|hello|enquir|inquir|book|stay|reserv|contact|holiday|cottage|admin|office|mail|sales)/i;

function decode(html) {
  return String(html || '').replace(/&#64;|&#x40;|&commat;/gi, '@').replace(/&#46;|&#x2e;/gi, '.').replace(/%40/g, '@')
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@').replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
}
function emailsIn(html) {
  const s = decode(html), out = new Set();
  for (const m of s.matchAll(/[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,24}/gi)) {
    const e = m[0].toLowerCase().replace(/^[._%+-]+/, '').replace(/\.$/, '');
    if (!JUNK.test(e) && e.length <= 120) out.add(e);
  }
  return [...out];
}
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; } };
const base = h => h.split('.').slice(-3).join('.').replace(/^(co|org|me|ltd)\./, '');
// The best address: one on the site's own domain first, then a sensible inbox name, then the first one.
function pick(list, site) {
  if (!list.length) return null;
  const h = hostOf(site), own = list.filter(e => { const d = e.split('@')[1]; return d === h || h.endsWith('.' + d) || d.endsWith('.' + h) || base(d) === base(h); });
  const pool = own.length ? own : list;
  return pool.find(e => GOOD.test(e)) || pool[0];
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
    let found = emailsIn(home.text), pages = 1, from = home.url || site;
    if (!pick(found, site)) for (const u of contactLinks(home.text, home.url || site)) {
      const p = await get(u); pages++;
      const e = emailsIn(p.text); if (e.length) { found = found.concat(e); from = u; break; }
    }
    const email = pick(found, site);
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
  return { run, stats, scanOne };
};
Object.assign(module.exports, { emailsIn, pick, contactLinks, robotsBlocks, decode });

// The host finder, /admin/finder: finds more UK holiday-let hosts from free, open sources and adds the new ones to the
// outreach list (leads of kind 'import'), without duplicates. Team only: index.js checks ADMIN_EMAILS first.
//
// Sources, both free and used within their terms:
//  - OpenStreetMap, through the public Overpass API (ODbL: we credit OpenStreetMap contributors on every found host).
//    Self-catering apartments, chalets and guest houses in an area, with the phone, website and email the map holds.
//  - Companies House, through its official API (free key from developer.company-information.service.gov.uk).
//    Active limited companies whose business is holiday lets (SIC 55209 and 55201), with their directors.
//
// Finding a host never sends anything. Found hosts have not agreed to marketing, so each one is stored with
// outreach_hold set: the dialler, the weekly outreach pick and the email series all skip held hosts (see dialler.js,
// outreach-admin.js and leads.js). Each keeps its source, and limited companies are marked apart from sole traders.
'use strict';

const { cleanPhone, cleanEmail } = require('./lead-import');

const GB_BOX = '(49.8,-8.7,60.9,1.8)';
const TYPES = { apartment: 'Holiday apartment', chalet: 'Chalet / lodge', guest_house: 'Guest house / B&B' };
const HOLD = 'Found by the host finder: no marketing consent yet';
const CH_SIC = ['55209', '55201'];
// Big booking sites and letting agencies: a host whose only web address is one of these pays commission on every stay.
const AGENCY = /(^|\.)(airbnb\.[a-z.]+|booking\.com|vrbo\.com|homeaway\.[a-z.]+|expedia\.[a-z.]+|tripadvisor\.[a-z.]+|sykescottages\.co\.uk|sykesholidaycottages\.co\.uk|hoseasons\.co\.uk|cottages\.com|holidaycottages\.co\.uk|originalcottages\.co\.uk|independent-cottages\.co\.uk|helpfulholidays\.co\.uk|uniquehomestays\.com|coastandcountry\.co\.uk|menaiholidays\.co\.uk|classic\.co\.uk|luxurycoastal\.co\.uk|canaryholidays\.co\.uk|cottageandcastle\.co\.uk|lakelandcottages\.co\.uk|dalesholcot\.com|stayinwales\.co\.uk|visitcornwall\.com|facebook\.com|instagram\.com)$/i;
const SEVERAL = /\b(cottages|lets|lettings|holidays|apartments|properties|stays|homes|lodges|retreats|escapes)\b/i;

// The areas the automatic finder works through, one an hour: holiday-let counties first, then the cities.
const AREAS = ['Cornwall', 'Devon', 'Dorset', 'Somerset', 'Cumberland', 'Westmorland and Furness', 'North Yorkshire', 'Northumberland', 'Norfolk', 'Suffolk',
  'Isle of Wight', 'Gwynedd', 'Isle of Anglesey', 'Pembrokeshire', 'Ceredigion', 'Conwy', 'Powys', 'Highland', 'Argyll and Bute', 'Fife',
  'Scottish Borders', 'Dumfries and Galloway', 'Perth and Kinross', 'Derbyshire', 'Lincolnshire', 'Kent', 'East Sussex', 'West Sussex', 'Herefordshire', 'Shropshire',
  'Gloucestershire', 'Wiltshire', 'Hampshire', 'Lancashire', 'East Riding of Yorkshire', 'County Durham', 'Moray', 'Aberdeenshire', 'Orkney Islands', 'Shetland Islands',
  'Na h-Eileanan an Iar', 'Carmarthenshire', 'Monmouthshire', 'Denbighshire', 'Causeway Coast and Glens', 'Newry, Mourne and Down', 'Fermanagh and Omagh', 'Stirling', 'Angus', 'East Lothian',
  'City of Edinburgh', 'Glasgow City', 'Bath and North East Somerset', 'City of York', 'Brighton and Hove', 'City of Bristol', 'Cardiff', 'Liverpool', 'Manchester', 'Birmingham',
  'Leeds', 'Greater London', 'Belfast', 'Oxfordshire', 'Cambridgeshire', 'Warwickshire', 'Worcestershire', 'Staffordshire', 'Cheshire East', 'North Somerset'];

const slug = s => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/\b(ltd|limited|llp|plc)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const title = s => String(s || '').toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase()).replace(/\b(Ltd|Llp|Plc)\b/g, w => w === 'Ltd' ? 'Ltd' : w.toUpperCase()).replace(/'S\b/g, "'s");
const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch (_) { return ''; } };
const webUrl = v => { let s = String(v || '').split(';')[0].trim(); if (!s) return ''; if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, ''); return /^https?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(\/[^\s"<>]*)?$/i.test(s) ? s : ''; };
const cleanArea = a => String(a || '').replace(/[^\p{L}\p{N} ,.'()-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
const areaKey = a => cleanArea(a).toLowerCase();

// One OpenStreetMap element to a candidate host. Returns null when the map holds no way to reach them.
function fromOsm(el, area) {
  const t = el.tags || {}, first = v => String(v || '').split(';')[0].trim();
  const name = String(t.name || t.operator || '').trim(); if (!name) return null;
  const phone = cleanPhone(first(t.phone || t['contact:phone'] || t['contact:mobile'] || t.mobile)) || '';
  const email = cleanEmail(first(t.email || t['contact:email'])) || '';
  const site = webUrl(t.website || t['contact:website'] || t.url);
  if (!phone && !email && !site) return null;
  const town = t['addr:city'] || t['addr:town'] || t['addr:village'] || t['addr:suburb'] || '';
  const ltd = /\b(ltd|limited|llp)\b/i.test(name + ' ' + (t.operator || ''));
  return { ref: 'osm:' + el.type + '/' + el.id, source: 'osm', name, type: TYPES[t.tourism] || 'Holiday let', phone, email, site,
    operator: String(t.operator || '').trim(), town, postcode: t['addr:postcode'] || '', street: [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '),
    area, url: 'https://www.openstreetmap.org/' + el.type + '/' + el.id, company: ltd };
}

// Priority and the reasons for it. Best-fit buyers: hosts with several homes, hosts paying an agency, and hosts with no site.
function rank(c) {
  const why = []; let pri = 'B';
  const h = hostOf(c.site), agency = h && AGENCY.test(h);
  if (c.places > 1) { pri = 'A'; why.push('Runs ' + c.places + ' places'); }
  if (c.source === 'osm') {
    if (!c.site) { if (pri !== 'A') pri = 'A'; why.push('No website: pitch a direct booking site'); }
    else if (agency) { pri = 'A'; why.push('Only listed on ' + h + ': paying commission'); }
    else why.push('Has own site: pitch SEO, AI search and lower fees');
    if (!c.phone && !c.email) { pri = pri === 'A' ? 'B' : 'C'; why.push('Website only: find a phone or email'); }
  } else {
    if (SEVERAL.test(c.name)) { pri = 'A'; why.push('Name suggests several homes'); }
    if (c.sic && c.sic.some(s => /^68/.test(s))) { pri = 'A'; why.push('Also registered for property letting or management'); }
    if (!why.length) why.push('Holiday-let limited company');
    why.push('No phone or email on the register: find their website');
  }
  return Object.assign(c, { pri, why });
}

// Several map entries with the same phone, email or own website are one host with several places: merge them into one lead.
function mergeOperators(list) {
  const by = new Map(), out = [];
  for (const c of list) {
    const h = hostOf(c.site), keys = [c.phone && 'p:' + c.phone, c.email && 'e:' + c.email, h && !AGENCY.test(h) && 'w:' + h].filter(Boolean);
    const hit = keys.map(k => by.get(k)).find(Boolean);
    if (hit) { hit.places++; hit.names.push(c.name); hit.refs.push(c.ref); if (!hit.phone) hit.phone = c.phone; if (!hit.email) hit.email = c.email; if (!hit.site) hit.site = c.site; keys.forEach(k => by.set(k, hit)); continue; }
    const m = Object.assign({}, c, { places: 1, names: [c.name], refs: [c.ref] }); keys.forEach(k => by.set(k, m)); out.push(m);
  }
  for (const m of out) if (m.places > 1 && m.operator) m.name = m.operator;
  return out;
}

module.exports = function ({ db, cfg, log, now, fetchFn }) {
  now = now || (() => Date.now()); log = log || (() => {}); const get = fetchFn || fetch;
  const env = process.env;
  const overpass = String(env.OVERPASS_URLS || 'https://overpass-api.de/api/interpreter,https://maps.mail.ru/osm/tools/overpass/api/interpreter,https://overpass.kumi.systems/api/interpreter').split(',').map(s => s.trim()).filter(Boolean);
  const chBase = String(env.COMPANIES_HOUSE_API_BASE || 'https://api.company-information.service.gov.uk').replace(/\/$/, '');
  const UA = 'Bookingbooster-host-finder/1.0 (+' + ((cfg && cfg.baseUrl) || 'https://booking-booster.co.uk') + ')';
  const kv = {
    get: async k => { const r = await db.prepare('SELECT v FROM kv WHERE k = ?').get(k); if (!r) return null; try { return JSON.parse(r.v); } catch (_) { return null; } },
    set: (k, v) => db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run(k, JSON.stringify(v)),
  };
  const chKey = async () => String(env.COMPANIES_HOUSE_API_KEY || (await kv.get('finder:ch_key')) || '').trim();

  async function osmSearch(area) {
    const a = cleanArea(area).replace(/"/g, ''), tour = '["tourism"~"^(apartment|chalet|guest_house)$"]';
    // bilingual areas carry both names ("Kernow / Cornwall", "Ynys Môn"), so match the English name too
    const q = '[out:json][timeout:120];(area["name"="' + a + '"]["boundary"="administrative"];area["name:en"="' + a + '"]["boundary"="administrative"];)->.a;' +
      'node["place"~"^(city|town|village|hamlet)$"]["name"="' + a + '"]' + GB_BOX + '->.p;' +
      '(nwr(area.a)' + tour + GB_BOX + ';nwr(around.p:3000)' + tour + ';);out center tags 2000;';
    let last = null;
    for (const [n, url] of [...overpass, ...overpass].entries()) { // each server twice: public Overpass servers turn work away when busy
      if (n >= overpass.length) await new Promise(r => setTimeout(r, +env.OVERPASS_RETRY_MS || 8000));
      try {
        const r = await get(url, { method: 'POST', signal: AbortSignal.timeout(150e3), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA }, body: new URLSearchParams({ data: q }).toString() });
        if (!r.ok) { last = new Error('OpenStreetMap answered ' + r.status); continue; }
        const j = await r.json();
        return (j.elements || []).map(el => fromOsm(el, a)).filter(Boolean);
      } catch (e) { last = e; }
    }
    throw new Error('OpenStreetMap is busy right now (' + (last ? last.message : 'no server') + '). Try again in a few minutes.');
  }

  async function chSearch(area, key) {
    const auth = 'Basic ' + Buffer.from(key + ':').toString('base64'), h = { authorization: auth, 'user-agent': UA };
    const call = async p => { const r = await get(chBase + p, { headers: h, signal: AbortSignal.timeout(30e3) }); if (r.status === 404) return {}; if (r.status === 401) throw new Error('Companies House did not accept the API key.'); if (r.status === 429) throw new Error('Companies House asked us to slow down. Try again in five minutes.'); if (!r.ok) throw new Error('Companies House answered ' + r.status); return r.json(); };
    const j = await call('/advanced-search/companies?' + new URLSearchParams({ sic_codes: CH_SIC.join(','), company_status: 'active', location: cleanArea(area), size: '500' }));
    const items = (j.items || []).filter(x => /^(ltd|llp|private-limited-guarant-nsc|private-limited-guarant-nsc-limited-exemption|plc)$/.test(x.company_type || 'ltd'));
    return items.map(x => {
      const ad = x.registered_office_address || {};
      return { ref: 'ch:' + x.company_number, source: 'companies-house', name: title(x.company_name), type: 'Holiday lets (limited company)', phone: '', email: '', site: '', company: true,
        number: x.company_number, companyType: x.company_type, sic: x.sic_codes || [], since: x.date_of_creation || '', town: ad.locality || '', postcode: ad.postal_code || '',
        street: [ad.address_line_1, ad.address_line_2].filter(Boolean).join(', '), area: cleanArea(area), url: 'https://find-and-update.company-information.service.gov.uk/company/' + x.company_number };
    });
    // directors are read only for the companies that get added (see add), to stay well inside the API's rate limit
  }
  async function directors(number) {
    const key = await chKey(); if (!key) return [];
    try {
      const r = await get(chBase + '/company/' + encodeURIComponent(number) + '/officers?items_per_page=20', { headers: { authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'), 'user-agent': UA }, signal: AbortSignal.timeout(20e3) });
      if (!r.ok) return [];
      const j = await r.json();
      return (j.items || []).filter(o => !o.resigned_on && /director|member/i.test(o.officer_role || '')).map(o => { const [last, rest] = String(o.name || '').split(','); return title(((rest || '') + ' ' + (last || '')).trim()); }).filter(Boolean).slice(0, 4);
    } catch (_) { return []; }
  }

  // What we already hold, so a search only offers hosts that are new.
  async function known() {
    const rows = await db.prepare('SELECT phone, email, name, data FROM leads').all();
    const k = { phone: new Set(), email: new Set(), ref: new Set(), name: new Set(), company: new Set() };
    for (const r of rows) {
      if (r.phone) k.phone.add(r.phone); if (r.email) k.email.add(String(r.email).toLowerCase());
      let d = {}; try { d = JSON.parse(r.data || '{}') || {}; } catch (_) {}
      (d.finder && d.finder.refs || []).forEach(x => k.ref.add(x));
      const nm = slug(r.name || d['Business / property name']); if (nm) { k.name.add(nm + '|' + slug(d.Town)); k.company.add(nm); }
      if (d['Company number']) k.ref.add('ch:' + d['Company number']);
      const em = d['Business email (to find)']; if (em) k.email.add(String(em).toLowerCase());
    }
    (await db.prepare('SELECT email FROM lead_optout').all()).forEach(r => k.email.add(String(r.email).toLowerCase()));
    return k;
  }
  function dupWhy(c, k) {
    if ((c.refs || [c.ref]).some(r => k.ref.has(r))) return 'Already found before';
    if (c.phone && k.phone.has(c.phone)) return 'Phone already on the list';
    if (c.email && k.email.has(c.email.toLowerCase())) return 'Email already on the list or unsubscribed';
    if (c.source === 'companies-house' ? k.company.has(slug(c.name)) : k.name.has(slug(c.name) + '|' + slug(c.town))) return 'Same name already on the list';
    return '';
  }

  // Runs one search and keeps the result for the team to review. Nothing is added yet.
  async function search(source, area) {
    area = cleanArea(area); if (!area) return { error: 'Type a county, council area or town.' };
    let list;
    if (source === 'companies-house') { const key = await chKey(); if (!key) return { error: 'Add a Companies House API key first (it is free).' }; list = await chSearch(area, key); }
    else { source = 'osm'; list = mergeOperators(await osmSearch(area)); }
    const k = await known(), at = now();
    const items = list.map(c => rank(c)).map(c => Object.assign(c, { dup: dupWhy(c, k) }))
      .sort((a, b) => (!!a.dup - !!b.dup) || a.pri.localeCompare(b.pri) || a.name.localeCompare(b.name));
    const run = { id: at.toString(36) + Math.random().toString(36).slice(2, 6), source, area, at, items, added: 0 };
    await kv.set('finder:run:' + run.id, run);
    const runs = ((await kv.get('finder:runs')) || []).filter(r => r.id !== run.id);
    runs.unshift({ id: run.id, source, area, at, found: items.length, fresh: items.filter(x => !x.dup).length, added: 0 });
    await kv.set('finder:runs', runs.slice(0, 30));
    for (const old of runs.slice(30)) await db.prepare('DELETE FROM kv WHERE k = ?').run('finder:run:' + old.id);
    return run;
  }

  // Adds the chosen new hosts from a search to the outreach list, on hold. picks: indexes into run.items, or 'all'.
  async function add(runId, picks) {
    const run = await kv.get('finder:run:' + runId); if (!run) return { error: 'That search has expired. Run it again.' };
    const k = await known(), at = now(), batch = 'find_' + new Date(at).toISOString().slice(0, 10) + '_' + slug(run.area).replace(/ /g, '-').slice(0, 30) + '_' + run.source;
    const chosen = run.items.map((c, i) => [c, i]).filter(([c, i]) => !c.added && (picks === 'all' || picks.includes(i)));
    let added = 0, skipped = 0;
    const rows = [];
    for (const [c, i] of chosen) {
      const why = dupWhy(c, k); if (why) { c.dup = why; skipped++; continue; }
      if (c.source === 'companies-house') c.directors = await directors(c.number);
      const d = {
        'Business / property name': c.name, 'Accommodation type': c.type, Priority: c.pri, Town: c.town || c.area, County: c.area, Region: '',
        Website: c.site || '', 'Source URL': c.url, 'Pitch angle': c.why.join('. '), 'Outreach status': 'Not contacted',
        'Entity type (PECR)': c.company ? 'Limited company: business email allowed with an opt-out (PECR)' : 'Assume sole trader: no cold email until checked',
        Notes: [c.street, c.postcode].filter(Boolean).join(', '), 'Found via': c.source === 'osm' ? 'OpenStreetMap (© OpenStreetMap contributors, ODbL)' : 'Companies House register',
        outreach_hold: HOLD, finder: { source: c.source, refs: c.refs || [c.ref], area: run.area, at },
      };
      if (c.places > 1) { d.Places = c.places; d['Place names'] = c.names.slice(0, 12).join('; '); }
      if (c.source === 'companies-house') { d['Company number'] = c.number; d['Company type'] = c.companyType; d['SIC codes'] = c.sic.join(', '); d['Incorporated'] = c.since; if (c.directors.length) d['Contact name'] = c.directors.join(', '); }
      rows.push(['import', c.email || null, c.name.slice(0, 120), JSON.stringify(d), at, c.phone || null, 'finder-' + c.source, null, c.email ? 1 : 0, batch]);
      (c.refs || [c.ref]).forEach(r => k.ref.add(r)); if (c.phone) k.phone.add(c.phone); if (c.email) k.email.add(c.email.toLowerCase()); k.name.add(slug(c.name) + '|' + slug(c.town)); k.company.add(slug(c.name));
      c.added = true; added++; run.items[i] = c;
    }
    if (rows.length) await db.tx(async t => { const ins = t.prepare('INSERT INTO leads (kind, email, name, data, created_at, phone, source, consent_at, has_email, import_batch) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'); for (const r of rows) await ins.run(...r); });
    run.added = (run.added || 0) + added; await kv.set('finder:run:' + run.id, run);
    const runs = (await kv.get('finder:runs')) || []; const r = runs.find(x => x.id === run.id); if (r) { r.added = run.added; await kv.set('finder:runs', runs); }
    return { added, skipped, batch };
  }

  // The automatic finder: when switched on, searches the next area on the list once an hour and adds every new host, on hold.
  async function auto(t) {
    t = t || now();
    const a = Object.assign({ on: false, idx: 0, last: 0 }, (await kv.get('finder:auto')) || {});
    if (!a.on || t - a.last < 55 * 60e3) return null;
    const area = AREAS[a.idx % AREAS.length], useCh = !!(await chKey()) && a.idx % 2 === 1;
    a.last = t; await kv.set('finder:auto', a); // claim the slot first, so two ticks never run the same area
    try {
      const run = await search(useCh ? 'companies-house' : 'osm', area);
      const res = run.error ? { added: 0 } : await add(run.id, 'all');
      a.idx++; a.lastResult = { area, source: useCh ? 'companies-house' : 'osm', added: res.added, found: run.items ? run.items.length : 0, at: t };
      a.fails = 0;
    } catch (e) { a.lastResult = { area, source: useCh ? 'companies-house' : 'osm', error: e.message, at: t }; log('host finder', area, e.message); a.fails = (a.fails || 0) + 1; if (a.fails >= 3) { a.idx++; a.fails = 0; } } // a busy server gets two more tries, then the area is skipped
    await kv.set('finder:auto', a);
    return a.lastResult;
  }

  async function stats() {
    const rows = await db.prepare("SELECT source, COUNT(*) AS n, COUNT(*) FILTER (WHERE phone IS NOT NULL) AS ph, COUNT(*) FILTER (WHERE COALESCE(email, '') <> '') AS em, COUNT(*) FILTER (WHERE data LIKE '%\"Priority\":\"A\"%') AS a FROM leads WHERE source LIKE 'finder-%' GROUP BY source").all();
    const by = Object.fromEntries(rows.map(r => [r.source, { n: +r.n, phone: +r.ph, email: +r.em, a: +r.a }]));
    return { osm: by['finder-osm'] || { n: 0, phone: 0, email: 0, a: 0 }, ch: by['finder-companies-house'] || { n: 0, phone: 0, email: 0, a: 0 } };
  }

  return { search, add, auto, stats, known, kv, chKey, AREAS };
};
Object.assign(module.exports, { fromOsm, rank, mergeOperators, slug, AREAS, HOLD, AGENCY });

// The admin page. Same calling shape as outreach-admin.js.
module.exports.admin = function (finder, { E, ui, email, send, redirect, formBody }) {
  const page = async (res, o) => send(res, 200, ui.shell(Object.assign({ email: await email(), active: 'finder' }, o)), 'text/html; charset=utf-8', { 'cache-control': 'no-store' });
  const when = t => new Date(t).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const srcName = s => s === 'companies-house' ? 'Companies House' : 'OpenStreetMap';
  const CSS = '<style>.x-app .hf-form{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}.x-app .hf-form .field{margin:0;min-width:200px}.x-app .hf-rules{font-size:13.5px;line-height:1.55;margin:0;padding-left:18px}.x-app .hf-rules li{margin:0 0 4px}.x-app .hf-muted{opacity:.55}</style>';

  async function home(res, u, note, err) {
    const s = await finder.stats(), runs = (await finder.kv.get('finder:runs')) || [], a = Object.assign({ on: false, idx: 0 }, (await finder.kv.get('finder:auto')) || {}), key = await finder.chKey();
    const kpis = '<div class="adm-kpis">' + ui.kpi('Found from the map', s.osm.n, '', s.osm.phone + ' with a phone, ' + s.osm.a + ' priority A') + ui.kpi('Found at Companies House', s.ch.n, '', 'limited companies, ' + s.ch.a + ' priority A') +
      ui.kpi('Searches run', runs.length, '', runs.length ? 'last ' + when(runs[0].at) : 'none yet') + ui.kpi('Automatic finder', a.on ? 'On' : 'Off', '', a.on ? 'next: ' + E(finder.AREAS[a.idx % finder.AREAS.length]) : 'switch it on below', a.on) + '</div>';
    const srcOpts = [['osm', 'OpenStreetMap: holiday lets with phones and websites'], ['companies-house', 'Companies House: holiday-let limited companies' + (key ? '' : ' (needs a free key)')]];
    const searchCard = ui.card('Find hosts in an area', '', '<form method="post" action="/admin/finder/search" class="hf-form">' +
      ui.field('area', '', 'County, council area or town', { req: true, ph: 'e.g. Cornwall, Whitby, Highland', extra: ' list="hf-areas"' }) +
      '<datalist id="hf-areas">' + finder.AREAS.map(x => '<option value="' + E(x) + '">').join('') + '</datalist>' +
      ui.field('source', 'osm', 'Where to look', { options: srcOpts }) + '<button class="btn primary">Find hosts</button></form>' +
      '<p class="adm-help" style="margin:10px 0 0">You see the results first, with the hosts we already have greyed out. Nothing is added until you press Add. A big county can take a minute.</p>');
    const autoCard = ui.card('Keep finding automatically', a.on ? ui.pill('good', 'On') : ui.pill('muted', 'Off'),
      '<p class="adm-help" style="margin:0 0 10px">Once an hour it searches the next area on a list of ' + finder.AREAS.length + ' holiday-let counties and cities' + (key ? ', taking turns between the map and Companies House' : '') + ', and adds every new host to the outreach list, on hold. It never contacts anyone and costs nothing.</p>' +
      (a.lastResult ? '<p class="adm-help" style="margin:0 0 10px">Last run: ' + E(a.lastResult.area) + ' (' + srcName(a.lastResult.source) + '), ' + when(a.lastResult.at) + ': ' + (a.lastResult.error ? 'failed, ' + E(a.lastResult.error) : a.lastResult.added + ' new of ' + a.lastResult.found + ' found') + '.</p>' : '') +
      '<form method="post" action="/admin/finder/auto"><input type="hidden" name="on" value="' + (a.on ? '0' : '1') + '"><button class="btn' + (a.on ? '' : ' primary') + '">' + (a.on ? 'Switch off' : 'Switch on') + '</button></form>');
    const keyCard = ui.card('Companies House key', key ? ui.pill('good', 'Connected') : ui.pill('muted', 'Not set'),
      '<p class="adm-help" style="margin:0 0 10px">' + (key ? 'The key works for searches and directors\' names. Paste a new one to replace it.' : 'Free, takes two minutes: register at <a href="https://developer.company-information.service.gov.uk/" target="_blank" rel="noopener">developer.company-information.service.gov.uk</a>, create an application, add a <b>REST</b> API key, and paste it here.') + '</p>' +
      '<form method="post" action="/admin/finder/key" class="hf-form">' + ui.field('key', '', 'API key', { type: 'password', ph: key ? '••••••••' : 'Paste the key' }) + '<button class="btn sm">Save key</button></form>');
    const runRows = runs.map(r => '<tr><td><a href="/admin/finder?run=' + E(r.id) + '"><b>' + E(r.area) + '</b></a><small>' + srcName(r.source) + '</small></td><td>' + when(r.at) + '</td><td class="r num">' + r.found + '</td><td class="r num">' + r.fresh + '</td><td class="r num">' + r.added + '</td></tr>');
    const rules = ui.card('The rules for found hosts', '', '<ul class="hf-rules"><li>Finding a host sends nothing. Every found host goes onto the outreach list <b>on hold</b>, because they haven\'t agreed to marketing. They stay out of the dialler, the weekly pick and every email series until cleared.</li>' +
      '<li>Sole traders: phone only, after a TPS check. Limited companies (Companies House, or Ltd in the name): a business email is allowed, with an opt-out.</li>' +
      '<li>Each host keeps where it came from. Map data is © OpenStreetMap contributors, used under the ODbL.</li></ul>');
    return page(res, { title: 'Host finder', heading: 'Host finder', sub: 'Finds more UK holiday-let hosts from free, open sources and adds the new ones to the outreach list, with no duplicates.', note, err,
      body: CSS + kpis + searchCard + '<div class="adm-grid2" style="display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));margin:16px 0">' + autoCard + keyCard + '</div>' +
        '<section class="a-card a-flush"><div class="a-card-h"><h3>Recent searches</h3></div>' + ui.table(['Area', 'When', '>Found', '>New', '>Added'], runRows, 'No searches yet. Try your first area above.') + '</section><div style="margin-top:16px">' + rules + '</div>' });
  }

  async function review(res, id, note, err) {
    const run = await finder.kv.get('finder:run:' + id); if (!run) return home(res, null, '', 'That search has expired. Run it again.');
    const fresh = run.items.filter(c => !c.dup && !c.added).length;
    const rows = run.items.map((c, i) => {
      const off = c.dup || c.added, site = c.site ? '<a href="' + E(c.site) + '" target="_blank" rel="noopener">' + E(c.site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').slice(0, 40)) + '</a>' : 'No website';
      return '<tr class="' + (off ? 'hf-muted' : '') + '"><td>' + (off ? '' : '<input type="checkbox" name="p' + i + '" value="1" checked aria-label="Add ' + E(c.name) + '">') + '</td>' +
        '<td><b>' + E(c.name) + '</b><small>' + E(c.type) + (c.places > 1 ? ' · ' + c.places + ' places' : '') + ' · <a href="' + E(c.url) + '" target="_blank" rel="noopener">Source</a></small></td>' +
        '<td>' + E(c.town || c.area) + '<small>' + E(c.postcode || '') + '</small></td>' +
        '<td>' + (c.phone ? '<span class="num">' + E(c.phone.replace(/^\+44/, '0')) + '</span>' : '') + (c.email ? '<small>' + E(c.email) + '</small>' : '') + '<small>' + site + '</small></td>' +
        '<td>' + ui.pill(c.pri === 'A' ? 'good' : c.pri === 'B' ? 'info' : 'muted', 'Priority ' + c.pri) + (c.company ? ' ' + ui.pill('info', 'Ltd company') : ' ' + ui.pill('muted', 'Sole trader?')) + '</td>' +
        '<td class="wrap">' + E(c.why.join('. ')) + '</td>' +
        '<td>' + (c.added ? ui.pill('good', 'Added') : c.dup ? '<small>' + E(c.dup) + '</small>' : ui.pill('info', 'New')) + '</td></tr>';
    });
    const form = '<form method="post" action="/admin/finder/add"><input type="hidden" name="run" value="' + E(run.id) + '">' +
      (fresh ? '<div class="adm-inline" style="margin:0 0 12px"><button class="btn primary">Add the ticked hosts (on hold)</button><span class="adm-help">' + fresh + ' new of ' + run.items.length + ' found</span></div>' : '<p class="adm-help">No new hosts in this search: everyone here is already on the list.</p>') +
      '<section class="a-card a-flush">' + ui.table(['', 'Host', 'Where', 'Contact', 'Fit', 'Why', 'Status'], rows, 'The search found no holiday lets with contact details here. Try a nearby town or the county name.') + '</section></form>';
    return page(res, { title: 'Host finder', heading: run.area + ': ' + run.items.length + ' found', back: ['/admin/finder', 'Host finder'], sub: srcName(run.source) + ', ' + when(run.at) + '. Priority A first: several homes, paying an agency, or no website.', note, err, body: CSS + form });
  }

  return async function (req, res, p, m, u) {
    if (p === '/admin/finder' && m === 'GET') return u.searchParams.get('run') ? review(res, u.searchParams.get('run')) : home(res, u);
    if (m !== 'POST') return false;
    const f = await formBody(req);
    if (p === '/admin/finder/search') {
      let r; try { r = await finder.search(f.source, f.area); } catch (e) { return home(res, u, '', e.message); }
      if (r.error) return home(res, u, '', r.error);
      return redirect(res, '/admin/finder?run=' + encodeURIComponent(r.id));
    }
    if (p === '/admin/finder/add') {
      const picks = Object.keys(f).filter(k => /^p\d+$/.test(k) && f[k]).map(k => +k.slice(1));
      const r = await finder.add(String(f.run || ''), picks);
      if (r.error) return home(res, u, '', r.error);
      return review(res, String(f.run), 'Added ' + r.added + ' host' + (r.added === 1 ? '' : 's') + ' to the outreach list, on hold.' + (r.skipped ? ' ' + r.skipped + ' were already there.' : ''));
    }
    if (p === '/admin/finder/auto') {
      const a = Object.assign({ idx: 0, last: 0 }, (await finder.kv.get('finder:auto')) || {}); a.on = f.on === '1'; if (a.on) a.last = 0;
      await finder.kv.set('finder:auto', a);
      return home(res, u, a.on ? 'The automatic finder is on. Its first area runs within the next few minutes.' : 'The automatic finder is off.');
    }
    if (p === '/admin/finder/key') {
      const k = String(f.key || '').trim(); if (!/^[A-Za-z0-9-]{20,60}$/.test(k)) return home(res, u, '', 'That doesn\'t look like a Companies House API key.');
      await finder.kv.set('finder:ch_key', k);
      return home(res, u, 'Companies House key saved.');
    }
    return false;
  };
};

// Visitor and ad tracking: Meta Pixel and Google Analytics 4 tags on the pages people land on from ads and search.
//
// Two sets of IDs:
// - Ours, for booking-booster.co.uk (marketing pages, sign-up, answer pages, partner pages, the lead forms on our
//   other marketing sites through /embed/forms.js). Set in /admin/settings, or with META_PIXEL_ID and
//   GA_MEASUREMENT_ID. The admin setting wins.
// - Each host's own, for their booking sites and funnels, set per home in Search health (seo.metaPixel, seo.ga4).
//   Host sites never carry our tags, and our pages never carry a host's.
//
// UK PECR: analytics and ad cookies need consent. Nothing loads until the visitor presses Accept on the small
// banner. The choice is kept in localStorage on that site (bb_consent), and "Cookie settings" links reopen it.
// Conversions (Lead, Schedule, CompleteRegistration, InitiateCheckout, Purchase) go through window.bbTrack, which queues
// them until consent and drops them if the visitor said no.
'use strict';

const PIXEL = /^\d{8,20}$/, GA = /^G-[A-Z0-9]{4,16}$/;
const cleanPixel = v => { const x = String(v || '').replace(/\s+/g, ''); return PIXEL.test(x) ? x : ''; };
const cleanGa = v => { const x = String(v || '').trim().toUpperCase(); return GA.test(x) ? x : ''; };
const clean = o => ({ pixel: cleanPixel(o && o.pixel), ga: cleanGa(o && o.ga) });
const has = ids => !!(ids && (ids.pixel || ids.ga));

// Standard event names (Meta's) and their GA4 equivalents.
const GA_NAME = { Lead: 'generate_lead', CompleteRegistration: 'sign_up', InitiateCheckout: 'begin_checkout', Purchase: 'purchase', Contact: 'contact', Subscribe: 'sign_up', Schedule: 'book_call' };
const EVENTS = Object.keys(GA_NAME);
const cleanEvents = list => (Array.isArray(list) ? list : []).filter(e => Array.isArray(e) && EVENTS.includes(e[0])).map(([n, d]) => {
  const o = {}; d = d || {};
  if (Number.isFinite(+d.value) && +d.value >= 0) o.value = Math.round(+d.value * 100) / 100;
  if (o.value !== undefined) o.currency = /^[A-Z]{3}$/.test(d.currency || '') ? d.currency : 'GBP';
  if (d.id) o.id = String(d.id).replace(/[^\w-]/g, '').slice(0, 60);
  return [n, o];
});

const json = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

// The runtime, minified by hand. C = { p: pixel, g: GA id, e: events to fire on this page view }.
const RUNTIME = `(function(C){var K='bb_consent',w=window,d=document,q=[],on=false;
function get(){try{return localStorage.getItem(K)}catch(_){return null}}
function put(v){try{localStorage.setItem(K,v)}catch(_){}}
function GA(n){return ${json(GA_NAME)}[n]||n}
function fire(n,o){o=o||{};try{if(C.p&&w.fbq)w.fbq('track',n,o.value!==undefined?{value:o.value,currency:o.currency}:{},o.id?{eventID:n+'-'+o.id}:undefined)}catch(_){}
try{if(C.g&&w.gtag){var g={};if(o.value!==undefined){g.value=o.value;g.currency=o.currency}if(o.id)g.transaction_id=o.id;w.gtag('event',GA(n),g)}}catch(_){}}
function load(){if(on)return;on=true;
if(C.p){!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(w,d,'script','https://connect.facebook.net/en_US/fbevents.js');w.fbq('init',C.p);w.fbq('track','PageView')}
if(C.g){var s=d.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+C.g;d.head.appendChild(s);w.dataLayer=w.dataLayer||[];w.gtag=function(){w.dataLayer.push(arguments)};w.gtag('js',new Date());w.gtag('config',C.g)}
(C.e||[]).forEach(function(x){fire(x[0],x[1])});while(q.length){var x=q.shift();fire(x[0],x[1])}}
w.bbTrack=function(n,o){if(on)fire(n,o);else if(get()!=='n')q.push([n,o])};
function bar(){if(d.getElementById('bb-ck'))return;var b=d.createElement('div');b.id='bb-ck';b.setAttribute('role','dialog');b.setAttribute('aria-label','Cookies');
b.style.cssText='position:fixed;z-index:2147483646;left:12px;right:12px;bottom:12px;max-width:560px;margin:0 auto;background:#0F1630;color:#fff;border-radius:14px;padding:14px 16px;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.25);display:flex;flex-wrap:wrap;gap:10px;align-items:center';
b.innerHTML='<span style="flex:1 1 260px">We use cookies to see how people find this site and which ads work. Nothing is set unless you accept.</span><span style="display:flex;gap:8px"><button type="button" data-v="n" style="font:inherit;font-weight:600;padding:9px 14px;border-radius:9px;border:1px solid rgba(255,255,255,.4);background:transparent;color:#fff;cursor:pointer">No thanks</button><button type="button" data-v="y" style="font:inherit;font-weight:600;padding:9px 14px;border-radius:9px;border:0;background:#fff;color:#0F1630;cursor:pointer">Accept</button></span>';
b.addEventListener('click',function(e){var v=e.target&&e.target.getAttribute&&e.target.getAttribute('data-v');if(!v)return;put(v);b.remove();if(v==='y')load();else{q.length=0;if(on)location.reload()}});
(d.body||d.documentElement).appendChild(b)}
w.bbCookies=function(){var x=d.getElementById('bb-ck');if(x)x.remove();bar()};
d.addEventListener('click',function(e){var a=e.target&&e.target.closest&&e.target.closest('a[href="#cookies"],[data-cookies]');if(a){e.preventDefault();w.bbCookies()}});
var c=get();if(c==='y')load();else if(c!=='n'){if(d.body)bar();else d.addEventListener('DOMContentLoaded',bar)}
})(`;

// The <script> to put in a page's <head>. Empty when there are no IDs.
function tags(ids, events) {
  ids = clean(ids); if (!has(ids)) return '';
  return '<script data-bb-track>' + RUNTIME + json({ p: ids.pixel, g: ids.ga, e: cleanEvents(events) }) + ')</script>';
}
// A no-op bbTrack for pages with no IDs, so page code can always call it.
const STUB = '<script>window.bbTrack=window.bbTrack||function(){}</script>';

function inject(html, snippet) {
  if (!snippet || typeof html !== 'string' || html.includes('data-bb-track')) return html;
  const i = html.search(/<\/head>/i);
  return i < 0 ? snippet + html : html.slice(0, i) + snippet + html.slice(i);
}

// A home's own IDs, from Search health.
const hostIds = p => clean({ pixel: ((p && p.seo) || {}).metaPixel, ga: ((p && p.seo) || {}).ga4 });

// Our own IDs: admin setting in kv (config:tracking), else env. Cached for a minute.
function platform({ db, env }) {
  const get = db.prepare('SELECT v FROM kv WHERE k = ?'), set = db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)');
  let memo = null, at = 0;
  const fromEnv = () => clean({ pixel: env.META_PIXEL_ID, ga: env.GA_MEASUREMENT_ID });
  async function ids() {
    if (memo && Date.now() - at < 60e3) return memo;
    let saved = null; try { const r = await get.get('config:tracking'); saved = r ? JSON.parse(r.v) : null; } catch (_) {}
    const e = fromEnv();
    memo = saved ? { pixel: saved.pixel || e.pixel, ga: saved.ga || e.ga } : e; at = Date.now();
    return memo;
  }
  async function save(o) {
    const raw = { pixel: String(o.pixel || '').trim(), ga: String(o.ga || '').trim() }, c = clean(raw);
    if (raw.pixel && !c.pixel) return { error: 'The Meta Pixel ID is the long number in Events Manager, for example 1234567890123456.' };
    if (raw.ga && !c.ga) return { error: 'The Google Analytics ID starts with G-, for example G-AB12CD34EF.' };
    await set.run('config:tracking', JSON.stringify(c)); memo = null;
    return { ok: true, ids: await ids() };
  }
  return { ids, save, env: fromEnv };
}

module.exports = { tags, inject, hostIds, platform, clean, cleanPixel, cleanGa, has, STUB, EVENTS };

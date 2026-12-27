// Campaign tags (utm_source, utm_medium, utm_campaign, utm_term, utm_content) from the link a visitor first arrived on,
// kept until they sign up or send a form, so the record says which post or ad brought them.
//
// Two ways, so it respects the cookie choice (UK PECR):
// - Always, with nothing stored on the device: while the tags are in the page address, links to other pages on the
//   same site carry them along, so they reach /start or the form page even after a few clicks.
// - Only after the visitor pressed Accept on the cookie banner (bb_consent = 'y'): the first visit's tags are kept in
//   localStorage (bb_utm) for 90 days, so they still count if the visitor comes back later without them. Pressing
//   "No thanks" deletes them.
// window.bbUtm() returns the tags to send: the stored first visit, else the ones in the current address.
'use strict';

const KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

const JS = `(function(){var w=window,d=document,K=${JSON.stringify(KEYS)},S='bb_utm',DAY=864e5;
function ok(){try{return localStorage.getItem('bb_consent')==='y'}catch(_){return false}}
function cur(){var q=new URLSearchParams(location.search),o=null;K.forEach(function(k){var v=q.get(k);if(v){o=o||{};o[k]=v.slice(0,120)}});return o}
function saved(){try{var o=JSON.parse(localStorage.getItem(S)||'null');if(o&&o.at&&Date.now()-o.at<90*DAY)return o}catch(_){}return null}
function keep(){var c=cur();if(!c||!ok()||saved())return;c.landing=location.pathname.slice(0,120);c.at=Date.now();try{localStorage.setItem(S,JSON.stringify(c))}catch(_){}}
w.bbUtm=function(){var o=ok()&&saved(),c=cur(),r={};if(!o&&!c)return null;K.forEach(function(k){var v=(o||c)[k];if(v)r[k]=v});if(o&&o.landing)r.landing=o.landing;return r};
keep();
d.addEventListener('click',function(e){
var b=e.target&&e.target.closest&&e.target.closest('#bb-ck [data-v]');
if(b){setTimeout(function(){if(ok())keep();else try{localStorage.removeItem(S)}catch(_){}},0);return}
var a=e.target&&e.target.closest&&e.target.closest('a[href]'),c=cur();if(!a||!c)return;
try{var u=new URL(a.href,location.href);if(u.origin!==location.origin||u.hash&&u.pathname===location.pathname)return;var ch=false;K.forEach(function(k){if(c[k]&&!u.searchParams.has(k)){u.searchParams.set(k,c[k]);ch=true}});if(ch)a.href=u.href}catch(_){}
},true);
})();`;
const RUNTIME = '<script data-bb-utm>' + JS + '</script>';

// The tags from a sign-up or form body, cleaned for storing.
function clean(o) {
  const r = {}; if (!o || typeof o !== 'object') return null;
  for (const k of KEYS.concat('landing')) { const v = String(o[k] == null ? '' : o[k]).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 120); if (v) r[k] = v; }
  return Object.keys(r).some(k => k !== 'landing') ? r : null;
}

module.exports = { KEYS, JS, RUNTIME, clean };

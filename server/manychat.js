// ManyChat (Instagram, Facebook Messenger and WhatsApp DMs) into the leads list.
// A ManyChat "External Request" action posts the email it collected here, with the guide the person asked for.
// We save the lead, start the guide follow-up emails, and answer with the guide's link so the DM can show it too.
// Setup steps and the flows themselves: docs/manychat/README.md
'use strict';
const crypto = require('node:crypto');

// The free guides. key = what ManyChat sends (also the DM keyword, in capitals), file = web/guides/<file>
const GUIDES = {
  playbook: { file: 'direct-booking-playbook.pdf', title: 'The Direct Booking Playbook', intro: "The Direct Booking Playbook: the 4 things that move bookings direct, for UK holiday let hosts.", chat: "It's the 4 things that actually move bookings away from the big platforms and onto your own site. Short, practical, no fluff." },
  leak: { file: 'fee-leak-worksheet.pdf', title: 'Fee Leak Worksheet', intro: "The Fee Leak Worksheet: 5 minutes with last year's payout report shows what platform fees really cost you.", chat: "Grab last year's payout report and a cuppa. In about 5 minutes you'll see what the platforms really took from you, and it's usually more than people think." },
  templates: { file: 'guest-message-template-pack.pdf', title: 'Guest Message Template Pack', intro: "The Guest Message Template Pack: 8 messages from booking to come-back offer, each with an email and a text version.", chat: "It's the 8 messages I'd send a guest, from the moment they book right through to the come-back offer. Each one comes as an email and a text, so you can just copy, tweak and send." },
  audit: { file: 'ai-search-self-audit.pdf', title: 'AI Search Self-Audit', intro: "The AI Search Self-Audit: 20 minutes to see if ChatGPT, Gemini and Google's AI know your place exists.", chat: "Give it 20 minutes and you'll know whether ChatGPT, Gemini and Google's AI actually know your place exists. Most hosts are a bit surprised by the answer." },
  aiguide: { file: 'get-found-in-ai-search.pdf', title: 'Get Recommended by AI', intro: "Get Recommended by AI: how hosts show up in ChatGPT, Google and AI search, with local pages, reviews and FAQs.", chat: "It walks you through how hosts get suggested by ChatGPT and Google's AI, using local pages, reviews and FAQs. Plain English, no tech skills needed." },
  checklist: { file: 'direct-booking-launch-checklist.pdf', title: '7-Day Direct Booking Launch Checklist', intro: "The 7-Day Launch Checklist: launch your direct booking site in a week, one day at a time.", chat: "It breaks launching your own booking site into one small job a day for a week, so it never feels like a big project." },
  website: { file: 'direct-booking-website-must-haves.pdf', title: 'Direct Booking Website Scorecard', intro: "The Direct Booking Website Scorecard: does your site have the 20 must-haves?", chat: "It's a quick scorecard of the 20 things a good direct booking site needs. Tick them off and you'll see exactly where yours is losing bookings." },
  repeat: { file: 'repeat-guest-engine.pdf', title: 'The Repeat Guest Engine', intro: "The Repeat Guest Engine: consent-first email and text plays that bring past guests back direct.", chat: "It's all about getting past guests to come back and book with you direct, with emails and texts that are friendly and consent-first, never spammy." },
  swipe: { file: 'repeat-guest-swipe-file.pdf', title: 'Repeat Guest Swipe File', intro: "The Repeat Guest Swipe File: 12 ready-to-send campaigns that bring guests back direct.", chat: "It's 12 ready-made campaigns for bringing past guests back direct. Pick one, pop your details in and send." },
};
const CHANNELS = ['instagram', 'facebook', 'messenger', 'whatsapp', 'tiktok'];
const yes = v => v === true || /^(1|y|yes|true|on|ok|sure)$/i.test(String(v == null ? '' : v).trim());

module.exports = function ({ cfg, kv }) {
  // ManyChat sends the shared secret in a header we choose in the request settings: X-BB-Key
  // The key comes from the MANYCHAT_SECRET setting, or from config:manychat_secret in the kv table, so it can be set without a redeploy.
  const keys = async () => [String(cfg.manychat.secret || ''), kv ? String(((await kv.get('config:manychat_secret')) || {}).v || '') : ''].filter(k => k.length >= 16);
  async function allowed(req) {
    // The website's 20i forwarder drops every x-bb-* header a caller sends, so ManyChat sends X-ManyChat-Key (or Authorization: Bearer). X-BB-Key still works on direct calls.
    const got = String(req.headers['x-manychat-key'] || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.headers['x-bb-key'] || '').trim();
    return (await keys()).some(want => got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)));
  }
  // Optional ManyChat API key (MANYCHAT_API_KEY, or config:manychat_api_key in the kv table), used to tell ManyChat a DM sale is paid.
  const apiKey = async () => String(cfg.manychat.apiKey || (kv ? (((await kv.get('config:manychat_api_key')) || {}).v || '') : '')).trim();
  async function mcApi(path, body) {
    const k = await apiKey(); if (!k) return { skipped: 'no ManyChat API key' };
    const r = await fetch((cfg.manychat.apiBase || 'https://api.manychat.com') + path, body === undefined ? { method: 'GET', headers: { authorization: 'Bearer ' + k } } : { method: 'POST', headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.status === 'error') throw new Error('ManyChat ' + r.status + ' ' + (j.message || ''));
    return j;
  }
  // A DM sale is paid: bb_paid = yes and the "customer" tag, so a ManyChat automation can welcome them in the chat.
  async function markPaid(subscriber) {
    if (!/^\d{3,20}$/.test(String(subscriber || ''))) return { skipped: 'no subscriber' };
    const r = await mcApi('/fb/subscriber/setCustomFieldByName', { subscriber_id: Number(subscriber), field_name: 'bb_paid', field_value: 'yes' });
    if (r.skipped) return r;
    return mcApi('/fb/subscriber/addTagByName', { subscriber_id: Number(subscriber), tag_name: 'customer' });
  }
  // One DM message, from an External Request with ManyChat's "Full Contact Data" body (or a plain { subscriber_id, channel, text } body).
  // ManyChat sends the contact as it is now, so the words are last_input_text: what the person last typed or tapped.
  // Returns { error } or { sub, channel, name, handle, email, phone, text, dir }.
  function message(d) {
    d = d || {};
    const cf = d.custom_fields && typeof d.custom_fields === 'object' ? d.custom_fields : {};
    const sub = String(d.subscriber_id || d.id || '').trim();
    if (!/^\d{3,24}$/.test(sub)) return { error: 'No ManyChat contact id' };
    let channel = String(d.channel || cf.bb_channel || '').toLowerCase();
    if (!['instagram', 'messenger', 'whatsapp', 'facebook'].includes(channel)) channel = d.ig_id || d.ig_username ? 'instagram' : d.whatsapp_phone ? 'whatsapp' : 'messenger';
    if (channel === 'facebook') channel = 'messenger';
    const text = String(d.text != null ? d.text : d.last_input_text || '').trim().slice(0, 4000);
    const dir = d.direction === 'out' ? 'out' : d.direction === 'bot' ? 'bot' : 'in';
    const name = String(d.name || [d.first_name, d.last_name].filter(Boolean).join(' ') || '').trim().slice(0, 120);
    return { sub, channel, name, handle: String(d.ig_username || '').trim().slice(0, 60), email: String(d.email || '').trim().slice(0, 160), phone: String(d.phone || d.whatsapp_phone || '').trim().slice(0, 30), text, dir };
  }
  // Sends a reply typed in our inbox to the person through ManyChat (needs the ManyChat API key). Instagram and Messenger
  // only let a business reply within 24 hours of the person's last message, or 7 days with the HUMAN_AGENT tag for a person replying.
  async function sendText(sub, channel, text) {
    if (!/^\d{3,24}$/.test(String(sub || ''))) throw new Error('This contact has no ManyChat id');
    const type = channel === 'instagram' ? 'instagram' : channel === 'whatsapp' ? 'whatsapp' : 'messenger';
    const r = await mcApi('/fb/sending/sendContent', { subscriber_id: Number(sub), data: { version: 'v2', content: { type, messages: [{ type: 'text', text: String(text).slice(0, 2000) }] } }, message_tag: 'HUMAN_AGENT' });
    if (r.skipped) throw new Error('Add the ManyChat API key first (ManyChat page in admin)');
    return r;
  }
  // Turns ManyChat's body into what /api/leads stores. Returns { error } or { lead, guide }.
  // ManyChat's "Full Contact Data" body: { id, name, email, phone, ig_username, custom_fields: { bb_guide, bb_consent, ... } }.
  // Flattened into the plain shape below, so one External Request with no hand-typed JSON works for every flow.
  function flatten(d) {
    const cf = d && d.custom_fields && typeof d.custom_fields === 'object' ? d.custom_fields : null;
    if (!cf) return d || {};
    const o = { email: d.email, name: d.name || [d.first_name, d.last_name].filter(Boolean).join(' '), phone: d.phone || d.whatsapp_phone, subscriber_id: d.id, instagram: d.ig_username };
    ['guide', 'consent', 'topic', 'homes', 'town', 'channel', 'techy', 'callback'].forEach(k => { if (cf['bb_' + k] != null && String(cf['bb_' + k]).trim()) o[k] = cf['bb_' + k]; });
    if (!o.channel) o.channel = d.ig_id || d.ig_username ? 'instagram' : 'facebook';
    Object.keys(o).forEach(k => { if (o[k] == null || o[k] === '') delete o[k]; });
    return o;
  }
  function parse(d) {
    d = flatten(d);
    const email = String(d.email || '').trim().slice(0, 160);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'Enter a valid email.' };
    const key = String(d.guide || '').trim().toLowerCase().replace(/[^a-z]/g, '');
    const guide = GUIDES[key] ? Object.assign({ key, url: cfg.baseUrl + '/guides/' + key }, GUIDES[key]) : null;
    const channel = CHANNELS.includes(String(d.channel || '').toLowerCase()) ? String(d.channel).toLowerCase() : 'dm';
    const data = { page: 'manychat-' + channel, channel, consent: yes(d.consent) ? 'yes' : 'no' };
    if (guide) { data.sequence = 'guide'; data.guide = guide.key; }
    ['topic', 'homes', 'town', 'subscriber_id', 'instagram', 'phone', 'techy', 'callback'].forEach(k => { if (d[k] != null && String(d[k]).trim()) data[k] = String(d[k]).trim().slice(0, 300); });
    return { lead: { email, name: String(d.name || '').trim().slice(0, 120), kind: guide ? 'manychat-guide' : 'manychat-' + (data.topic ? 'sales' : 'contact'), data }, guide };
  }
  // Which guide a DM or comment asked for. One Instagram flow serves all 9 keywords: it asks /webhooks/manychat/guide,
  // which reads the words the person sent (ManyChat's last_input_text, or any text in the body) and answers with the guide.
  // Only public guide links come back, so it needs no secret. Nothing matched: the Playbook.
  function lookup(d) {
    d = d || {};
    const cf = d.custom_fields && typeof d.custom_fields === 'object' ? d.custom_fields : {};
    const words = [d.text, d.keyword, d.last_input_text, d.guide, cf.bb_guide];
    (function walk(v, n) { if (n > 3 || v == null) return; if (typeof v === 'string') words.push(v); else if (typeof v === 'object') Object.values(v).forEach(x => walk(x, n + 1)); })(d, 0);
    let key = 'playbook';
    for (const w of words) {
      const found = String(w || '').toLowerCase().match(new RegExp('\\b(' + Object.keys(GUIDES).join('|') + ')\\b'));
      if (found) { key = found[1]; break; }
    }
    const g = GUIDES[key];
    return { guide: key, guide_title: g.title, guide_url: cfg.baseUrl + '/guides/' + key, guide_image: cfg.baseUrl + '/media/guide-' + key + '.jpg', intro: g.intro };
  }
  // The same answer as a ManyChat Dynamic Block (v2): sends the cover and the intro line (the flow's own Data Collection step asks for the email next) and saves bb_guide and bb_guide_url on the contact,
  // so later steps can use {{bb_guide_url}} without response mapping.
  function dynamic(g, d) {
    const type = d && (d.ig_id || d.ig_username) ? 'instagram' : 'messenger';
    // The flow's own first message already says hi by name, so this is just the cover and a friendly line about the guide.
    const G = GUIDES[g.guide] || {};
    return { version: 'v2', content: { type, messages: [{ type: 'image', url: g.guide_image }, { type: 'text', text: g.guide_title + ' 👆 ' + (G.chat || g.intro) }], actions: [
      { action: 'set_field_value', field_name: 'bb_guide', value: g.guide },
      { action: 'set_field_value', field_name: 'bb_guide_url', value: g.guide_url },
    ], quick_replies: [] } };
  }
  // With the API key saved, the site fills ManyChat's bb_webhook_key bot field with its own key, so nobody has to copy it by hand.
  // Returns { page } (the ManyChat page name) on success, { skipped } with no API key, or throws with ManyChat's error.
  async function pushKey() {
    const info = await mcApi('/fb/page/getInfo'); if (info.skipped) return info;
    const key = (await keys())[0]; if (!key) return { skipped: 'no site key' };
    await mcApi('/fb/page/setBotFieldByName', { field_name: 'bb_webhook_key', field_value: key });
    return { page: String(((info.data || {}).name) || 'ManyChat') };
  }
  return { GUIDES, allowed, pushKey, markPaid, message, sendText, hasApiKey: async () => !!(await apiKey()), parse, lookup, dynamic, enabled: async () => (await keys()).length > 0 };
};
module.exports.GUIDES = GUIDES;

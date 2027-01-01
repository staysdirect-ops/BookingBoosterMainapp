// The team's two communication screens, drawn to the owner's design (Dec 2026):
//   /admin/inbox  Unified Inbox: every conversation from every channel in one list, the thread, a reply box and the
//                 contact's details. Conversations are the real leads (website forms and ManyChat DMs), with every
//                 email we have sent them. Replies go out by email; the other channels show their true connection state.
//   /admin/mail   Mail workspace: write a one-to-one email from a designed template, see it as the recipient will,
//                 send a test, send, schedule or save a draft. Sent, drafts and scheduled are real.
// Team only: index.js checks the team list before calling this. Its own frame (dark top bar and sidebar), not the
// console's, because the design calls for it. State per conversation lives in kv (inbox:c:<lead id>).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { GUIDES } = require('./manychat');

// Brand marks: Airbnb and WhatsApp from the console's Simple Icons copy (web/src/logos.js); the rest drawn here.
let LOGO = {};
try { const t = fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'logos.js'), 'utf8'); LOGO = JSON.parse(t.slice(t.indexOf('BB.LOGO = ') + 10, t.indexOf('};', t.indexOf('BB.LOGO = ')) + 1)); } catch (_) { /* plain tiles */ }

const CH = {
  email: { label: 'Email', side: 'Email', long: 'Email (send email)', verb: 'Email' },
  airbnb: { label: 'Airbnb', side: 'Airbnb', long: 'Airbnb (message guest)', verb: 'Airbnb' },
  booking: { label: 'Booking.com', side: 'Booking.com', long: 'Booking.com (message guest)', verb: 'Booking.com' },
  chat: { label: 'Website Chat', side: 'Website Chat', long: 'Website Chat (reply in chat)', verb: 'Website Chat' },
  instagram: { label: 'Instagram', side: 'Instagram', long: 'Instagram (DM)', verb: 'Instagram' },
  messenger: { label: 'Messenger', side: 'Facebook Messenger', long: 'Facebook Messenger (DM)', verb: 'Messenger' },
  whatsapp: { label: 'WhatsApp', side: 'WhatsApp', long: 'WhatsApp (message)', verb: 'WhatsApp' },
  linkedin: { label: 'LinkedIn', side: 'LinkedIn', long: 'LinkedIn (message)', verb: 'LinkedIn' },
};
const KEYS = Object.keys(CH);

// Line icons (24px, stroke currentColor)
const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  down: '<path d="M6 9l6 6 6-6"/>', up: '<path d="M6 15l6-6 6 6"/>', left: '<path d="M15 6l-6 6 6 6"/>', right: '<path d="M9 6l6 6-6 6"/>',
  overview: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v5"/>', inbox: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M16 4.8a3.5 3.5 0 010 6.4M18 14.5c1.8.7 3 2.6 3.5 5.5"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>', tpl: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11"/>',
  auto: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9L7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  camp: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>', reports: '<path d="M5 20V10M10 20V4M15 20v-7M20 20v-11"/>',
  filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>', sliders: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>', star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8-4.2-4.1 5.9-.9z"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.2"/>', assign: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5 1.6 0 3 .5 4.1 1.3M18 13v6M15 16h6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>', dots: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.2-6.5 8-6.5s7 2 8 6.5"/>', unresolved: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  snooze: '<path d="M5 13a7 7 0 0013.2 3.2M19 11A7 7 0 005.8 7.8"/><path d="M4 4v4h4M20 20v-4h-4"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  at: '<circle cx="12" cy="12" r="4"/><path d="M16 12v1.5a2.5 2.5 0 005 0V12a9 9 0 10-3.5 7.1"/>', bars: '<path d="M6 20V10M12 20V4M18 20v-7"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  doc: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>', building: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M8 7h2M14 7h2M8 11h2M14 11h2M8 15h2M14 15h2M10 21v-3h4v3"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 010 7H7zM7 12h7a3.5 3.5 0 010 7H7z"/>', italic: '<path d="M14 5h-4M14 19h-4M14 5l-4 14"/>', underline: '<path d="M7 4v7a5 5 0 0010 0V4M5 20h14"/>',
  strike: '<path d="M5 12h14M16 7a4 3 0 00-8 0c0 4 8 2 8 6a4 3 0 01-8 0"/>', ul: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="18" r="1" fill="currentColor"/>',
  ol: '<path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 14h3l-3 4h3"/>', link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>', clip: '<path d="M20 11l-8 8a5 5 0 01-7-7l8-8a3.5 3.5 0 015 5l-8 8a2 2 0 01-3-3l7-7"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>', undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/>',
  spam: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>', sent: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
  drafts: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/>', team: '<path d="M3 8l9-5 9 5-9 5z"/><path d="M3 13l9 5 9-5"/>', box: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 13h5l1 2h6l1-2h5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  desktop: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>', mobile: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>', tablet: '<rect x="4" y="3" width="16" height="18" rx="2"/>',
  expand: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>', ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', braces: '<path d="M8 4H7a2 2 0 00-2 2v3a2 2 0 01-2 2 2 2 0 012 2v3a2 2 0 002 2h1M16 4h1a2 2 0 012 2v3a2 2 0 002 2 2 2 0 00-2 2v3a2 2 0 01-2 2h-1"/>',
  textA: '<path d="M5 20l7-16 7 16M8 14h8"/><path d="M4 22h16"/>', drive: '<path d="M8 3h8l6 11-4 7H6l-4-7z"/><path d="M8 3l6 11H2M16 3l-6 11 4 7"/>',
  sched: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v3l2 1"/>', sig: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 15c2-3 3 1 5-1s2 1 4 0"/>',
  approve: '<rect x="4" y="4" width="16" height="16" rx="3"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  sort: '<path d="M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3"/>', note: '<path d="M5 4h14v12l-4 4H5z"/><path d="M15 20v-4h4"/>',
};
const ic = (k, cls) => '<svg class="i ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (P[k] || P.spark) + '</svg>';

// Channel marks in brand colour. size in px.
function mark(k, size) {
  const s = size || 22, v = 'viewBox="0 0 24 24" width="' + s + '" height="' + s + '" aria-hidden="true"';
  if (k === 'airbnb' && LOGO.airbnb) return '<svg ' + v + '><path fill="#FF5A5F" d="' + LOGO.airbnb.d + '"/></svg>';
  if (k === 'whatsapp' && LOGO.whatsapp) return '<svg ' + v + '><path fill="#25D366" d="' + LOGO.whatsapp.d + '"/></svg>';
  if (k === 'booking') return '<svg ' + v + '><rect width="24" height="24" rx="5" fill="#003580"/><text x="5" y="17.5" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="14" fill="#fff">B</text><circle cx="18" cy="16" r="1.8" fill="#00A3E0"/></svg>';
  if (k === 'linkedin') return '<svg ' + v + '><rect width="24" height="24" rx="4" fill="#0A66C2"/><rect x="5" y="9.5" width="3" height="9" fill="#fff"/><circle cx="6.5" cy="6.4" r="1.8" fill="#fff"/><path d="M10.5 9.5h2.9v1.3c.5-.9 1.6-1.5 3-1.5 2.4 0 3.1 1.5 3.1 3.8v5.4h-3v-4.8c0-1.1-.3-1.9-1.4-1.9s-1.6.8-1.6 1.9v4.8h-3z" fill="#fff"/></svg>';
  if (k === 'instagram') return '<svg ' + v + '><defs><radialGradient id="igg" cx="30%" cy="107%" r="150%"><stop offset="0" stop-color="#FDF497"/><stop offset=".05" stop-color="#FDF497"/><stop offset=".45" stop-color="#FD5949"/><stop offset=".6" stop-color="#D6249F"/><stop offset=".9" stop-color="#285AEB"/></radialGradient></defs><rect width="24" height="24" rx="6.5" fill="url(#igg)"/><rect x="5" y="5" width="14" height="14" rx="4.2" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="12" cy="12" r="3.3" fill="none" stroke="#fff" stroke-width="1.9"/><circle cx="16.4" cy="7.6" r="1.1" fill="#fff"/></svg>';
  if (k === 'messenger') return '<svg ' + v + '><defs><linearGradient id="msg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0866FF"/><stop offset=".6" stop-color="#A033FF"/><stop offset="1" stop-color="#FF5C87"/></linearGradient></defs><path fill="url(#msg)" d="M12 2C6.4 2 2 6.1 2 11.6c0 2.9 1.2 5.4 3.1 7.1v3.3l3-1.7c1.2.4 2.5.6 3.9.6 5.6 0 10-4.1 10-9.6S17.6 2 12 2z"/><path fill="#fff" d="M6 14.6l2.9-4.6 3.1 2.3 3.3-2.3L18 14.6l-2.9-2.2-3.2 2.3-3-2.3z"/></svg>';
  if (k === 'chat') return '<svg ' + v + ' fill="none" stroke="#1B2440" stroke-width="1.8" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>';
  return '<svg ' + v + ' fill="none" stroke="#1B2440" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>';
}
const BBMARK = '<svg class="bbm" viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" rx="24" fill="#2B5CF6"/><path d="M22 54 L50 28 L78 54" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><path d="M32 74 L50 57 L68 74" fill="none" stroke="#FFC42E" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// The free guides are the team's shareable assets (web/guides). Sizes as built; linked, not attached.
const ASSETS = [
  ['playbook', 'direct-booking-playbook.pdf', 4288282], ['leak', 'fee-leak-worksheet.pdf', 1479544], ['checklist', 'direct-booking-launch-checklist.pdf', 2263092],
  ['website', 'direct-booking-website-must-haves.pdf', 1708560], ['aiguide', 'get-found-in-ai-search.pdf', 2361955], ['audit', 'ai-search-self-audit.pdf', 923072],
  ['templates', 'guest-message-template-pack.pdf', 1484975], ['repeat', 'repeat-guest-engine.pdf', 2581006], ['swipe', 'repeat-guest-swipe-file.pdf', 1392924],
].map(([key, file, bytes]) => ({ key, file, bytes, title: (GUIDES[key] || {}).title || file }));

// One-to-one email templates for the Mail workspace. {{first_name}}, {{name}}, {{business}} and {{email}} are filled per person.
const TEMPLATES = [
  { key: 'intro', name: 'Product introduction (host)', cat: 'Sales', subject: 'A better way to take direct bookings with BookingBooster', heading: 'Take more direct bookings with BookingBooster',
    body: '<p>Hi {{first_name}},</p><p>Thanks for your interest in BookingBooster.</p><p>Our platform gives you everything you need to take more direct bookings, reduce commission and deliver a better guest experience — all in one place.</p><ul><li>Your own booking website, live in about a week</li><li>Found on Google and in AI answers like ChatGPT</li><li>A guest app with online check-in and door codes</li><li>Guest emails that bring past guests back direct</li></ul><p>It is one plan at £197 a month including VAT, and we never take a cut of your bookings.</p>',
    button: 'Book a demo', url: '{{book_call_url}}' },
  { key: 'welcome', name: 'Welcome to BookingBooster', cat: 'Onboarding', subject: 'Welcome to BookingBooster, {{first_name}}', heading: 'Welcome to BookingBooster',
    body: '<p>Hi {{first_name}},</p><p>Welcome aboard. Here is what happens next so your direct booking site is live as soon as possible.</p><ol><li>Add your home’s details and at least 10 photos</li><li>Connect Stripe so guests pay you directly</li><li>Paste your Airbnb or channel manager calendar link so nobody double books</li></ol><p>Reply to this email if you get stuck on anything. A real person reads every reply.</p>',
    button: 'Open your console', url: '{{dashboard_url}}' },
  { key: 'feature', name: 'Feature announcement', cat: 'Product updates', subject: 'New in BookingBooster: {{feature}}', heading: 'Something new in your console',
    body: '<p>Hi {{first_name}},</p><p>We have just added something we think you will like.</p><p><b>What it does:</b> write it here in a sentence or two.</p><p><b>Where to find it:</b> say where it is in the console.</p><p>As always, tell us what you think. We read every reply.</p>',
    button: 'Try it now', url: '{{dashboard_url}}' },
  { key: 'renewal', name: 'Subscription renewal', cat: 'Support', subject: 'Your BookingBooster plan renews soon', heading: 'Your plan renews soon',
    body: '<p>Hi {{first_name}},</p><p>Just a heads-up that your BookingBooster plan renews soon. Nothing for you to do: it renews by itself on the card you have with us.</p><p>You can see your invoices, change your card or switch to yearly billing (two months free) at any time from Plan and billing.</p>',
    button: 'Plan and billing', url: '{{dashboard_url}}' },
  { key: 'partnership', name: 'Partnership proposal', cat: 'Sales', subject: 'Working together: BookingBooster for your hosts', heading: 'Let’s work together',
    body: '<p>Hi {{first_name}},</p><p>Thanks for reaching out about a partnership. We help UK holiday let owners take more bookings direct, with their own website, search and AI visibility and a guest app.</p><p>Our partner programme pays a one-off bonus for every host who joins through your link, and we are happy to talk about something bigger for a network of homes.</p><p>Would a short call next week work? Pick a time that suits you below.</p>',
    button: 'Book a call', url: '{{book_call_url}}' },
  { key: 'demo', name: 'Demo follow-up', cat: 'Sales', subject: 'Thanks for your time today, {{first_name}}', heading: 'Thanks for your time today',
    body: '<p>Hi {{first_name}},</p><p>Thanks for joining the demo. As promised, here is a quick recap of what we covered:</p><ul><li>Your own direct booking site, built for you</li><li>Getting found on Google and in AI answers</li><li>The guest app, check-in and door codes</li></ul><p>When you are ready, you can start straight away below. Any questions, just reply.</p>',
    button: 'Get started', url: '{{signup_url}}' },
  { key: 'support', name: 'Support reply', cat: 'Support', subject: 'Re: your question', heading: 'Here to help',
    body: '<p>Hi {{first_name}},</p><p>Thanks for getting in touch.</p><p>Write your answer here.</p><p>If anything else comes up, just reply to this email.</p>', button: '', url: '' },
  { key: 'guide', name: 'Free guide follow-up', cat: 'Marketing', subject: 'Did the guide help, {{first_name}}?', heading: 'Did the guide help?',
    body: '<p>Hi {{first_name}},</p><p>A few days ago you picked up one of our free guides. I hope it was useful.</p><p>If you would like a hand putting it into practice, we can look at your listing and show you where direct bookings could come from, free and with no obligation.</p>',
    button: 'Book a free call', url: '{{book_call_url}}' },
];
const CATS = ['My templates', 'Onboarding', 'Sales', 'Support', 'Marketing', 'Product updates'];
// Team inboxes in the Mail workspace, by what the lead asked for
const TEAMS = [['support', 'Support', /contact|help|support|question/], ['sales', 'Sales', /sales|demo|call|audit|fee|calc|quote|pricing|start/], ['onboarding', 'Onboarding', /onboard|setup|signup|sign-up|welcome/],
  ['accounts', 'Accounts', /account|billing|invoice|renew/], ['partnerships', 'Partnerships', /partner|affiliate|agency/], ['marketing', 'Marketing', /guide|newsletter|webinar|checklist|playbook/]];

module.exports = function ({ db, cfg, msg, leads, auth, E, send, redirect, formBody, json, jsonBody, me, log, channex, manychat }) {
  const q = {
    leads: db.prepare("SELECT id, kind, email, name, phone, data, created_at, source FROM leads WHERE coalesce(kind, '') <> 'import' AND coalesce(source, '') <> 'import' ORDER BY id DESC LIMIT 1000"),
    lead: db.prepare('SELECT id, kind, email, name, phone, data, created_at, source FROM leads WHERE id = ?'),
    leadByEmail: db.prepare('SELECT id, kind, email, name, phone, data, created_at, source FROM leads WHERE lower(email) = lower(?) ORDER BY id DESC LIMIT 1'),
    leadsByEmail: db.prepare('SELECT id, kind, email, name, phone, data, created_at, source FROM leads WHERE lower(email) = lower(?) ORDER BY id DESC LIMIT 20'),
    contacts: db.prepare("SELECT email, name FROM leads WHERE email IS NOT NULL AND email <> '' ORDER BY id DESC LIMIT 3000"),
    optedOut: db.prepare('SELECT at FROM lead_optout WHERE email = lower(?)'),
    suppress: db.prepare('SELECT reason FROM email_suppress WHERE email = lower(?)'),
    mails: db.prepare('SELECT id, recipient, subject, body, html, status, meta, created_at FROM outbox WHERE lower(recipient) = lower(?) AND channel = ? ORDER BY id ASC LIMIT 60'),
    lastMail: db.prepare("SELECT lower(recipient) AS r, max(created_at) AS at FROM outbox WHERE channel = 'email' GROUP BY lower(recipient)"),
    teamSent: db.prepare("SELECT id, recipient, subject, body, html, status, meta, created_at FROM outbox WHERE channel = 'email' AND meta LIKE '%\"team\":%' ORDER BY id DESC LIMIT 200"),
    sentOne: db.prepare('SELECT id, recipient, subject, body, html, status, meta, created_at FROM outbox WHERE id = ?'),
    kvGet: db.prepare('SELECT v FROM kv WHERE k = ?'), kvSet: db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)'), kvDel: db.prepare('DELETE FROM kv WHERE k = ?'),
    kvLike: db.prepare('SELECT k, v FROM kv WHERE k LIKE ?'),
    seq: db.prepare('SELECT seq, idx, status, next_at FROM lead_seq WHERE lead_id = ?'),
    user: db.prepare('SELECT u.name, u.workspace_id, w.billing_status FROM users u LEFT JOIN workspaces w ON w.id = u.workspace_id WHERE lower(u.email) = lower(?) LIMIT 1'),
    spam: db.prepare("SELECT email, reason, detail, at FROM email_suppress ORDER BY at DESC LIMIT 100"),
    dms: db.prepare('SELECT id, channel, dir, text, meta, created_at FROM dm_messages WHERE sub = ? ORDER BY id ASC LIMIT 300'),
    dmLast: db.prepare('SELECT sub, max(created_at) AS at FROM dm_messages GROUP BY sub'),
    dmLastIn: db.prepare("SELECT max(created_at) AS at FROM dm_messages WHERE sub = ? AND dir = 'in'"),
    dmChannels: db.prepare("SELECT channel, max(created_at) AS at FROM dm_messages WHERE dir = 'in' GROUP BY channel"),
    dmIns: db.prepare('INSERT INTO dm_messages (sub, channel, dir, text, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  };
  const P0 = x => { try { return x ? JSON.parse(x) : {}; } catch (_) { return {}; } };
  const now = () => Date.now();
  const TZ = 'Europe/London';
  const dayKey = t => new Date(t).toLocaleDateString('en-CA', { timeZone: TZ });
  function when(t, long) {
    const d = new Date(+t), today = dayKey(now()), k = dayKey(+t), yest = dayKey(now() - 864e5);
    const hm = d.toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
    if (k === today) return long ? 'Today, ' + hm : hm;
    if (k === yest) return long ? 'Yesterday, ' + hm : 'Yesterday';
    if (now() - t < 6 * 864e5) return d.toLocaleDateString('en-GB', { timeZone: TZ, weekday: 'short' }) + (long ? ', ' + hm : '');
    return d.toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: now() - t > 300 * 864e5 ? 'numeric' : undefined }) + (long ? ', ' + hm : '');
  }
  const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';
  const initials = (n, e) => (String(n || '').trim() ? String(n).trim().split(/\s+/).map(x => x[0]).join('').slice(0, 2) : String(e || '?').slice(0, 2)).toUpperCase();
  const hue = s => [...String(s || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
  const size = b => b > 1e6 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB';
  const human = k => String(k || 'Enquiry').replace(/^manychat-/, '').replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());

  /* ---------- state ---------- */
  const kvJ = async k => P0(((await q.kvGet.get(k)) || {}).v);
  const kvPut = (k, o) => q.kvSet.run(k, JSON.stringify(o));
  async function states() { const o = {}; for (const r of await q.kvLike.all('inbox:c:%')) o[r.k.slice(8)] = P0(r.v); return o; }

  /* ---------- channel status: what is really connected ---------- */
  async function status() {
    const mcKey = !!(cfg.manychat && cfg.manychat.secret) || String(((await q.kvGet.get('config:manychat_secret')) || {}).v || '').length >= 16;
    const mcOk = +(((await q.kvGet.get('manychat:last_ok')) || {}).v || 0);
    const api = manychat && manychat.hasApiKey ? await manychat.hasApiKey().catch(() => false) : false;
    const seen = {}; for (const r of await q.dmChannels.all().catch(() => [])) seen[r.channel] = +r.at;
    const cxKey = !!(cfg.channex && cfg.channex.key), cxLive = cxKey && /app\.channex\.io/.test(String(cfg.channex.base || ''));
    // A DM channel is "on" only once a real message from it has reached us; replies from here need the ManyChat API key too.
    const dm = k => seen[k] ? ['on', 'Synced through ManyChat. ' + (api ? 'Replies typed here go out through ManyChat.' : 'Add the ManyChat API key to reply from here; until then reply in ManyChat.')]
      : !mcKey ? ['off', 'Waiting on ManyChat and its key'] : mcOk ? ['wait', 'ManyChat is connected, waiting for the first ' + CH[k].label + ' message'] : ['wait', 'ManyChat key saved, waiting for the first message'];
    const mc = { instagram: dm('instagram'), messenger: dm('messenger'), whatsapp: seen.whatsapp ? dm('whatsapp') : ['off', 'WhatsApp is not connected in ManyChat'] };
    const em = cfg.email.provider ? ['on', 'Sending through ' + (cfg.email.provider === 'resend' ? 'Resend' : 'Postmark') + '. Replies land in the team mailbox.'] : ['off', 'Email sending is not switched on'];
    const cx = cxLive ? ['on', 'Connected through Channex'] : cxKey ? ['wait', 'Channex test account, waiting for certification'] : ['off', 'Not connected'];
    return { email: em, airbnb: cx, booking: cx, chat: ['on', 'Website forms come in here'], instagram: mc.instagram, messenger: mc.messenger, whatsapp: mc.whatsapp, linkedin: ['off', 'Not connected'], dmApi: api };
  }

  /* ---------- conversations (from leads) ---------- */
  function channelOf(l, d) {
    if (l.source === 'manychat') { const c = String(d.channel || '').toLowerCase(); return c === 'instagram' ? 'instagram' : c === 'whatsapp' ? 'whatsapp' : /facebook|messenger/.test(c) ? 'messenger' : 'instagram'; }
    if (/^email/.test(String(l.kind || ''))) return 'email';
    return 'chat';
  }
  const SKIP = new Set(['page', 'consent', 'sequence', 'subscriber_id', 'channel', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'gclid', 'fbclid', 'website_hp', 'hp', 'ts', 'kind', 'form']);
  function convo(l, st) {
    const d = P0(l.data), ch = channelOf(l, d), kind = String(l.kind || '');
    const guide = d.guide && GUIDES[d.guide] ? GUIDES[d.guide].title : '';
    const title = kind === 'manychat-chat' ? (d.message ? String(d.message).split('\n')[0].slice(0, 70) : 'Sent a DM') : kind === 'manychat-guide' ? 'Asked for ' + (guide || 'a free guide') : kind === 'manychat-sales' ? 'Wants to talk' + (d.topic ? ' about ' + d.topic : '') : kind === 'manychat-contact' ? 'Started a chat'
      : kind === 'signup' ? (d.finished === 'yes' ? 'Signed up' : 'Started signing up, not finished')
      : d.subject ? String(d.subject) : d.message ? String(d.message).split('\n')[0].slice(0, 70) : human(kind);
    const cat = kind === 'signup' ? 'Sign-up' : /guide|playbook|checklist/.test(kind) || guide ? 'Guide request' : /sales|demo|call|quote|pricing|start/.test(kind) ? 'Sales enquiry' : /partner|affiliate/.test(kind) ? 'Partnership' : /audit|fee|calc/.test(kind) ? 'Free check' : 'Enquiry';
    const fields = Object.entries(d).filter(([k, v]) => !SKIP.has(k) && k !== 'message' && v != null && String(v).trim() && String(v).length < 400);
    const text = d.message ? String(d.message) : kind === 'manychat-guide' ? 'Hi, I would like ' + (guide || 'the free guide') + ', please.' : fields.length ? fields.map(([k, v]) => human(k) + ': ' + v).join('\n') : 'Sent the ' + human(kind).toLowerCase() + ' form.';
    const s = st || {};
    const teams = TEAMS.filter(t => t[2].test(kind + ' ' + (d.page || '') + ' ' + (d.topic || ''))).map(t => t[0]);
    return { id: String(l.id), sub: l.source === 'manychat' && /^\d{3,24}$/.test(String(d.subscriber_id || '')) ? String(d.subscriber_id) : '', lead: l, d, ch, kind, title, cat, text, fields, name: l.name || (d.instagram ? '@' + d.instagram : '') || (l.email ? l.email.split('@')[0] : 'Visitor'), email: l.email || '', phone: l.phone || d.phone || '',
      at: +l.created_at, last: Math.max(+l.created_at, s.lastAt || 0), st: s, resolved: !!s.resolved, star: !!s.star, assignee: s.assignee || '', snoozed: s.snooze && s.snooze > now(), followUp: s.followUp || '', unread: !s.seen, teams: teams.length ? teams : ['support'] };
  }
  async function conversations() {
    const st = await states(), lm = {}, dl = {}; for (const r of await q.lastMail.all()) lm[r.r] = +r.at;
    for (const r of await q.dmLast.all().catch(() => [])) dl[r.sub] = +r.at;
    return (await q.leads.all()).map(l => { const c = convo(l, st[String(l.id)]); if (c.email && lm[c.email.toLowerCase()] > c.last) c.last = lm[c.email.toLowerCase()];
      if (c.sub && dl[c.sub] > c.last) { c.last = dl[c.sub]; if (!(+c.st.seen >= dl[c.sub])) c.unread = true; } return c; }).sort((a, b) => b.last - a.last);
  }
  // Any contact with this address, imported hosts included (they are not inbox conversations, but can be emailed).
  async function contactFor(email, list) {
    if (!email) return null; const e = String(email).toLowerCase();
    const c = (list || await conversations()).find(x => x.email.toLowerCase() === e); if (c) return c;
    const l = await q.leadByEmail.get(e); return l ? convo(l, await kvJ('inbox:c:' + l.id)) : null;
  }
  async function setState(id, patch, ev) {
    const k = 'inbox:c:' + id, s = await kvJ(k); Object.assign(s, patch);
    if (ev) { s.log = (s.log || []).concat([{ at: now(), by: ev.by, what: ev.what }]).slice(-60); }
    await kvPut(k, s); return s;
  }

  /* ---------- email rendering (the designed one-to-one email) ---------- */
  const app = p => cfg.baseUrl + p;
  function vars(c, extra) {
    const name = c ? c.name : '';
    return Object.assign({ first_name: firstName(c && c.lead.name ? c.lead.name : '') || 'there', name: (c && c.lead.name) || '', email: (c && c.email) || '', business: (c && (c.d.business || c.d.company)) || '',
      book_call_url: (leads && leads.settings && leads.settings().book_call_url) || app('/demo'), dashboard_url: app('/app'), signup_url: app('/start?plan=Growth'), site_url: cfg.baseUrl, feature: 'a new feature', _name: name }, extra || {});
  }
  const fillT = (t, v) => String(t || '').replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (m, k) => (v[k] == null ? m : String(v[k])));
  // Allow only simple formatting from the editor: paragraphs, line breaks, bold, italic, underline, strike, lists, links.
  function clean(html) {
    return String(html || '').slice(0, 60000).replace(/<(script|style|iframe|object|embed|head)[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (m, tag, attrs) => {
        tag = tag.toLowerCase(); const close = m[1] === '/';
        const map = { div: 'p', strong: 'b', em: 'i', h1: 'h3', h2: 'h3', h4: 'h3' }; const t = map[tag] || tag;
        if (!['p', 'br', 'b', 'i', 'u', 's', 'strike', 'ul', 'ol', 'li', 'a', 'h3', 'blockquote'].includes(t)) return '';
        if (close) return '</' + t + '>';
        if (t === 'a') { const h = /href\s*=\s*"([^"]*)"/i.exec(attrs) || /href\s*=\s*'([^']*)'/i.exec(attrs); const u = h ? h[1].replace(/&amp;/g, '&') : ''; return /^(https?:|mailto:|\{\{)/i.test(u) ? '<a href="' + E(u) + '">' : '<a>'; }
        return '<' + t + '>';
      });
  }
  function emailHtml(o, v, opt) {
    opt = opt || {};
    const s = { p: 'margin:0 0 16px', li: 'margin:0 0 8px', a: 'color:#2B5CF6' };
    const body = fillT(clean(o.body), Object.fromEntries(Object.entries(v).map(([k, x]) => [k, E(x)])))
      .replace(/<p>/g, '<p style="' + s.p + '">').replace(/<li>/g, '<li style="' + s.li + '">').replace(/<ul>/g, '<ul style="margin:0 0 16px;padding-left:22px">').replace(/<ol>/g, '<ol style="margin:0 0 16px;padding-left:22px">')
      .replace(/<a href=/g, '<a style="' + s.a + '" href=').replace(/<h3>/g, '<h3 style="margin:8px 0 10px;font-size:18px;color:#0E1A3B">').replace(/<blockquote>/g, '<blockquote style="margin:0 0 16px;padding:4px 0 4px 14px;border-left:3px solid #D5DBEA;color:#5B6478">');
    const heading = fillT(o.heading || '', v), btnUrl = fillT(o.url || '', v);
    const links = (o.attach || []).map(k => ASSETS.find(a => a.key === k)).filter(Boolean);
    const plain = o.style === 'plain';
    const head = plain ? '<tr><td style="padding:24px 32px 0"><img src="' + app('/email-img/brand/logo.png') + '" alt="bookingbooster" height="26" style="height:26px;border:0"></td></tr>'
      : '<tr><td style="padding:0;background:#0B1736;border-radius:14px 14px 0 0;overflow:hidden"><img src="' + app('/email-img/mail-header.jpg') + '" alt="bookingbooster" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:14px 14px 0 0"></td></tr>';
    const html = '<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + E(fillT(o.subject || '', v)) + '</title></head>' +
      '<body style="margin:0;padding:0;background:#EEF1F7;font-family:Inter,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1B2440">' +
      (o.preview ? '<div style="display:none;max-height:0;overflow:hidden">' + E(fillT(o.preview, v)) + '</div>' : '') +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF1F7"><tr><td align="center" style="padding:' + (opt.tight ? '0' : '24px 12px') + '">' +
      '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#fff;border-radius:14px;border:1px solid #E3E7F0">' + head +
      '<tr><td style="padding:' + (plain ? '20px' : '30px') + ' 32px 8px;font-size:15px;line-height:1.6">' +
      (heading && !plain ? '<h1 style="margin:0 0 14px;font-size:30px;line-height:1.15;letter-spacing:-.5px;color:#0E1A3B;font-weight:800">' + E(heading) + '</h1><div style="width:48px;height:4px;background:#2B5CF6;border-radius:2px;margin:0 0 22px"></div>' : '') +
      body +
      (links.length ? '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;width:100%">' + links.map(a => '<tr><td style="padding:10px 12px;border:1px solid #E3E7F0;border-radius:10px;font-size:14px"><b style="color:#E5484D">PDF</b> &nbsp;<a href="' + app('/guides/' + a.file) + '" style="color:#2B5CF6;font-weight:600">' + E(a.title) + '</a> <span style="color:#8A90A6">· ' + size(a.bytes) + '</span></td></tr><tr><td style="height:6px"></td></tr>').join('') + '</table>' : '') +
      (o.button && btnUrl ? '<p style="margin:6px 0 24px"><a href="' + E(btnUrl) + '" style="display:inline-block;background:#2B5CF6;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">' + E(fillT(o.button, v)) + '</a></p>' : '') +
      (o.signoff === 'none' ? '' : '<p style="margin:0 0 4px">Kind regards,</p><p style="margin:0 0 24px"><b>' + E(o.signoff || 'BookingBooster Team') + '</b></p>') + '</td></tr>' + // signoff 'none': the body carries its own sign-off
      '<tr><td style="padding:16px 32px 22px;border-top:1px solid #EEF1F7;font-size:12px;line-height:1.5;color:#8A90A6">' + E(cfg.company.name) + ' · United Kingdom · <a href="' + cfg.baseUrl + '" style="color:#8A90A6">booking-booster.co.uk</a><br>You are getting this email because you were in touch with us. Reply to this email to reach the team.</td></tr>' +
      '</table></td></tr></table></body></html>';
    const text = [heading, clean(o.body).replace(/<li>/g, '- ').replace(/<\/(p|li|h3)>|<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/\n{3,}/g, '\n\n').trim(), links.map(a => a.title + ': ' + app('/guides/' + a.file)).join('\n'),
      o.button && btnUrl ? fillT(o.button, v) + ': ' + btnUrl : '', o.signoff === 'none' ? '' : 'Kind regards,\n' + (o.signoff || 'BookingBooster Team')].filter(Boolean).join('\n\n');
    return { html, text: fillT(text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'"), v), subject: fillT(o.subject || '', v) };
  }
  // The from addresses the team can send as: our own sending domains only.
  function froms() {
    const list = [cfg.email.from, cfg.leads && cfg.leads.from, 'BookingBooster <' + cfg.company.support + '>'].filter(Boolean);
    return [...new Set(list)].filter(f => /booking-booster\.co\.uk>?$/i.test(f));
  }
  const fromOk = f => froms().includes(f) ? f : froms()[0] || cfg.email.from;

  /* ---------- who can be emailed by hand, and how ----------
     Every one-to-one email from the team (Mail, Inbox replies, scheduled mail) is checked here first:
     - never to anyone who unsubscribed, marked an email as spam, bounced, or is marked Do not contact;
     - never to an imported host whose list is on hold;
     - imported hosts (cold contacts) go from the sales mailboxes with an unsubscribe link, never through Resend;
     - everyone else (people who contacted us, customers) goes from the team address as before. */
  const isImport = l => String(l.kind || '') === 'import' || String(l.source || '') === 'import';
  async function reach(to) {
    const email = String(to || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: 'Add a valid email address to send to.' };
    const rows = await q.leadsByEmail.all(email), ds = rows.map(l => P0(l.data));
    const name = (rows.find(l => l.name) || {}).name || email;
    const opt = await q.optedOut.get(email).catch(() => null);
    if (opt) return { ok: false, blocked: true, error: name + ' unsubscribed' + (opt.at ? ' on ' + new Date(+opt.at).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }) : '') + ', so they cannot be emailed from here.' };
    const sup = await q.suppress.get(email).catch(() => null);
    if (sup) return { ok: false, blocked: true, error: sup.reason === 'bounce' ? 'Emails to ' + email + ' bounced before, so it is on the do-not-email list.' : sup.reason === 'complaint' ? name + ' marked one of our emails as spam, so they cannot be emailed.' : email + ' is on the do-not-email list.' };
    if (ds.some(d => String(d['Outreach status'] || '') === 'Do not contact' || d.dnc)) return { ok: false, blocked: true, error: name + ' is marked Do not contact.' };
    const lead = rows[0] || null, warm = rows.some(l => !isImport(l));
    if (!rows.length || warm) return { ok: true, via: 'team', lead };
    const imp = rows.find(isImport), d = P0(imp.data);
    if (d.outreach_hold) return { ok: false, blocked: true, error: name + ' is an imported host whose list is on hold (' + String(d.outreach_hold).slice(0, 120) + '), so they cannot be emailed yet.' };
    if (!msg.sales || !msg.sales.configured()) return { ok: false, blocked: true, error: name + ' is an imported host. Imported hosts can only be emailed from the sales mailboxes, which are not set up yet, so this cannot be sent yet.' };
    return { ok: true, via: 'sales', lead: imp, mailbox: msg.sales.pick(email).user };
  }
  // Cold emails carry who we are and a one-click unsubscribe that stops every email to them.
  function salesWrap(r, lead) {
    const unsub = cfg.baseUrl + '/u/lead/' + lead.id + '/' + auth.sign('lead', lead.id);
    const foot = '<tr><td style="padding:0 32px 22px;font-size:12px;line-height:1.5;color:#8A90A6">Do not want to hear from us? <a href="' + E(unsub) + '" style="color:#8A90A6">Unsubscribe</a> and we will not email you again.</td></tr>';
    const html = r.html.replace('You are getting this email because you were in touch with us. Reply to this email to reach the team.', 'We found your holiday let listed publicly and thought this might help. Reply to this email to reach us.').replace('</table></td></tr></table></body>', foot + '</table></td></tr></table></body>');
    return { html, text: r.text + '\n\n--\n' + cfg.company.name + ', United Kingdom.\nUnsubscribe: ' + unsub, unsub };
  }

  async function sendTeamEmail({ to, from, cc, subject, html, text, by, convoId, kind, self }) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to || ''))) return { ok: false, error: 'Add a valid email address to send to.' };
    if (!String(subject || '').trim()) return { ok: false, error: 'Add a subject.' };
    const rc = self ? { ok: true, via: 'team' } : await reach(to);
    if (!rc.ok) { log && log('team mail', to, 'refused:', rc.error); return rc; }
    if (rc.via === 'sales') {
      if (String(cc || '').trim()) return { ok: false, error: 'Cc is not available when emailing an imported host. Remove the Cc and send again.' };
      const w = salesWrap({ html, text }, rc.lead);
      const r = await msg.sendEmail({ to, subject, text: w.text, html: w.html, via: 'sales', unsubscribeUrl: w.unsub, meta: { team: by || 'team', inbox: convoId || undefined, kind: kind || 'mail', lead: rc.lead.id } });
      if (r.deferred) return { ok: false, deferred: true, error: 'Not sent yet: ' + r.error + '. Imported hosts are emailed from the sales mailboxes, which only send within their daily limits.' };
      log && log('team mail (sales)', to, r.ok ? 'sent' : r.error);
      return Object.assign(r, { via: 'sales', mailbox: rc.mailbox });
    }
    const r = await msg.sendEmail({ to, subject, text, html, from: fromOk(from), replyTo: cfg.company.support, meta: { team: by || 'team', inbox: convoId || undefined, kind: kind || 'mail' } });
    for (const c of String(cc || '').split(/[\s,;]+/).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).slice(0, 5)) if ((await reach(c)).via === 'team') await msg.sendEmail({ to: c, subject, text, html, from: fromOk(from), replyTo: cfg.company.support, meta: { team: by || 'team', cc: true } });
    if (convoId) await setState(convoId, { lastAt: now(), draft: '' }, { by, what: 'Replied by email' + (r.ok ? '' : ' (failed)') });
    log && log('team mail', to, r.ok ? 'sent' : r.error);
    return r;
  }

  /* ---------- the frame ---------- */
  function frame(o) {
    return '<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + E(o.title) + ' · BookingBooster</title><meta name="robots" content="noindex">' +
      '<link rel="icon" href="/assets/mark.svg" type="image/svg+xml"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"><style>' + CSS + '</style></head>' +
      '<body class="' + o.cls + '"><header class="top"><a class="brand" href="/admin">' + BBMARK + '<span>bookingbooster</span></a>' + o.topLeft +
      '<form class="tsearch" action="' + o.searchAction + '" method="get" role="search">' + (o.kFirst ? '<kbd>⌘K</kbd>' : ic('search')) + '<input name="q" value="' + E(o.q || '') + '" placeholder="' + E(o.searchPh) + '" aria-label="Search" id="tsq">' + (o.kFirst ? '' : '<kbd>⌘K</kbd>') + '</form>' +
      '<div class="tright">' + (o.topRight || '') + '<a class="tib" href="/admin/sales" title="Notifications">' + ic('bell') + (o.dot ? '<i class="dot"></i>' : '') + '</a><a class="tib" href="mailto:' + E(cfg.company.support) + '" title="Help">' + ic('help') + '</a>' +
      '<details class="me"><summary><span class="av">' + E(initials(o.meName, o.me)) + '</span><span class="who">Administrator</span>' + ic('down') + '</summary><div class="menu"><b>' + E(o.me) + '</b><a href="/admin">Team admin</a><a href="/app/account">Your account</a><a href="/app">Host console</a><a href="/logout">Sign out</a></div></details></div></header>' +
      '<div class="wrap"><aside class="side">' + o.side + '</aside><main class="main">' + (o.note ? '<div class="flash' + (o.bad ? ' bad' : '') + '" role="status">' + E(o.note) + '</div>' : '') + o.body + '</main></div>' +
      '<script>' + (o.js || '') + JS + '</script></body></html>';
  }
  const sideFoot = '<div class="sfoot"><img src="/email-img/night-cabin-side.jpg" alt=""><p>More direct bookings.<br>Less commission.</p></div>';

  /* ======================= Unified Inbox ======================= */
  async function inboxPage(req, res, u, note, bad) {
    const who = await me(req), myEmail = String(who.email || '').toLowerCase();
    const all = await conversations(), st = await status();
    const sp = u.searchParams, tab = sp.get('tab') || 'conversations', chs = sp.getAll('ch').filter(k => CH[k]), text = String(sp.get('q') || '').trim().toLowerCase(), catF = sp.get('cat') || '', starF = sp.get('star') === '1';
    const page = Math.max(1, +sp.get('page') || 1), PER = 8;
    const TABS = [['conversations', 'Conversations', 'chat', c => !c.resolved && !c.snoozed], ['assigned', 'Assigned to me', 'user', c => c.assignee === myEmail && !c.resolved], ['unresolved', 'Unresolved', 'unresolved', c => !c.resolved],
      ['snoozed', 'Snoozed', 'snooze', c => c.snoozed], ['followup', 'Follow-up', 'clock', c => !!c.followUp && !c.resolved], ['mentions', 'Mentions', 'at', c => (c.st.notes || []).some(n => n.text.toLowerCase().includes('@' + myEmail.split('@')[0]))], ['all', 'All', 'bars', () => true]];
    const tabF = (TABS.find(t => t[0] === tab) || TABS[0])[3];
    const base = all.filter(tabF).filter(c => !text || [c.name, c.email, c.title, c.text, c.phone].join(' ').toLowerCase().includes(text)).filter(c => !catF || c.cat === catF).filter(c => !starF || c.star);
    const counts = {}; KEYS.forEach(k => counts[k] = base.filter(c => c.ch === k).length);
    const list = chs.length ? base.filter(c => chs.includes(c.ch)) : base;
    const pages = Math.max(1, Math.ceil(list.length / PER)), pg = Math.min(page, pages), shown = list.slice((pg - 1) * PER, pg * PER);
    const sel = all.find(c => c.id === sp.get('c')) || shown[0] || null;
    if (sel && sel.unread && sp.get('c')) await setState(sel.id, { seen: now() });
    const qs = o => { const x = new URLSearchParams(sp); Object.entries(o).forEach(([k, v]) => { x.delete(k); if (Array.isArray(v)) v.forEach(i => x.append(k, i)); else if (v !== '' && v != null) x.set(k, v); }); const s = x.toString(); return '/admin/inbox' + (s ? '?' + s : ''); };
    const back = qs({});

    const totalOpen = all.filter(TABS[0][3]).length;
    const side = '<div class="sbiz">' + ic('inbox', 'big') + '<span><b>BookingBooster Connect</b><em>Unified Communications</em></span></div><nav class="snav">' +
      '<a href="/admin">' + ic('overview') + '<span>Overview</span></a><a href="/admin/inbox" class="on">' + ic('inbox') + '<span>Unified Inbox</span><i class="badge">' + totalOpen + '</i></a>' +
      '<a href="/admin/mail">' + ic('mail') + '<span>Email</span></a>' + KEYS.filter(k => k !== 'email').map(k => '<a href="/admin/inbox?ch=' + k + '" class="ch">' + (k === 'chat' ? ic('chat') : mark(k, 20)) + '<span>' + E(CH[k].side) + '</span></a>').join('') +
      '<hr><a href="/admin/contacts">' + ic('users') + '<span>Contacts &amp; Guests</span></a><a href="/admin/hosts">' + ic('cal') + '<span>Reservations</span></a><a href="/admin/mail?tab=template">' + ic('tpl') + '<span>Templates</span></a>' +
      '<a href="/admin/flows">' + ic('auto') + '<span>Automations</span></a><a href="/admin/campaigns">' + ic('camp') + '<span>Campaigns</span></a><a href="/admin/sending">' + ic('reports') + '<span>Reports</span></a></nav>' + sideFoot;

    const tiles = '<div class="tiles">' + KEYS.map(k => '<a class="tile' + (chs.length === 1 && chs[0] === k ? ' on' : '') + (st[k][0] === 'off' ? ' off' : '') + '" href="' + qs({ ch: chs.length === 1 && chs[0] === k ? '' : k, page: '', c: '' }) + '" title="' + E(CH[k].label + ': ' + st[k][1]) + '">' + mark(k, 30) + '<span><em>' + E(CH[k].label) + '</em><b>' + counts[k] + '</b></span></a>').join('') +
      '<a class="tile all' + (!chs.length ? ' on' : '') + '" href="' + qs({ ch: '', page: '', c: '' }) + '"><span><em>All Channels</em><b>' + base.length + '</b></span></a></div>';
    const tabsH = '<nav class="tabs">' + TABS.map(([k, label, i, f]) => { const n = ['assigned', 'unresolved'].includes(k) ? all.filter(f).length : null; return '<a href="' + qs({ tab: k === 'conversations' ? '' : k, page: '', c: '' }) + '"' + (k === tab ? ' class="on"' : '') + '>' + ic(i) + '<span>' + label + '</span>' + (n != null ? '<i class="chip">' + n + '</i>' : '') + '</a>'; }).join('') + '</nav>';

    const chPanel = '<section class="panel chp"><form method="get" action="/admin/inbox" id="chf">' + (tab !== 'conversations' ? '<input type="hidden" name="tab" value="' + E(tab) + '">' : '') + (text ? '<input type="hidden" name="q" value="' + E(text) + '">' : '') +
      '<details open class="grp"><summary><b>Channels</b>' + ic('up') + '</summary><label class="cb all"><input type="checkbox" ' + (!chs.length ? 'checked' : '') + ' data-all><span>All channels</span><i>' + base.length + '</i></label>' +
      KEYS.map(k => '<label class="cb"><input type="checkbox" name="ch" value="' + k + '"' + (chs.includes(k) ? ' checked' : '') + '>' + mark(k, 18) + '<span>' + E(CH[k].label) + '</span><i>' + counts[k] + '</i></label>').join('') + '</details>' +
      '<details class="grp"' + (catF || starF ? ' open' : '') + '><summary><b>Filters</b>' + ic('down') + '</summary><label class="fl"><span>Type</span><select name="cat"><option value="">Any type</option>' + ['Enquiry', 'Sales enquiry', 'Sign-up', 'Guide request', 'Free check', 'Partnership'].map(x => '<option' + (x === catF ? ' selected' : '') + '>' + x + '</option>').join('') + '</select></label>' +
      '<label class="cb"><input type="checkbox" name="star" value="1"' + (starF ? ' checked' : '') + '><span>Starred only</span></label><button class="btn sm">Apply</button></details></form></section>';

    const row = c => '<a class="crow' + (sel && c.id === sel.id ? ' on' : '') + (c.unread ? ' new' : '') + '" href="' + qs({ c: c.id }) + '"><i class="ud"></i><span class="cav c-' + c.ch + '">' + mark(c.ch, 22) + '</span><span class="cm"><span class="l1"><b>' + E(c.name) + '</b><time>' + E(when(c.last)) + '</time></span>' +
      '<span class="l2">' + E(c.title) + '</span><span class="l3"><span class="l3t">' + E(CH[c.ch] ? CH[c.ch].label : 'Message') + ' · ' + E(c.cat) + '</span>' + (c.unread && Date.now() - c.at < 864e5 ? '<em class="newp">New</em>' : '') + '</span></span>' +
      '<form method="post" action="/admin/inbox/c/' + c.id + '/star" class="stf"><input type="hidden" name="back" value="' + E(back) + '"><button class="star' + (c.star ? ' on' : '') + '" title="' + (c.star ? 'Unstar' : 'Star') + '">' + ic('star') + '</button></form></a>';
    const listH = '<section class="panel clist"><div class="ph"><b>Conversations (' + list.length + ')</b><span class="pha"><button type="button" class="ib" data-open="chf" title="Filter">' + ic('filter') + '</button><a class="ib" href="' + qs({ star: starF ? '' : '1', page: '' }) + '" title="Starred only">' + ic('sliders') + '</a></span></div>' +
      '<div class="ph2"><a class="ib" href="' + qs({ page: '', c: '' }) + '" title="Refresh">' + ic('swap') + '</a></div><div class="rows">' +
      (shown.map(row).join('') || '<div class="empty">' + ic('chat', 'big') + '<b>No conversations here</b><p>' + (text ? 'Nothing matches “' + E(text) + '”.' : 'New website enquiries and DMs show up here as they come in.') + '</p></div>') + '</div>' +
      '<div class="pager"><span>' + (list.length ? ((pg - 1) * PER + 1) + '–' + Math.min(pg * PER, list.length) + ' of ' + list.length : '0 of 0') + '</span><span>' + (pg > 1 ? '<a class="ib" href="' + qs({ page: pg - 1, c: '' }) + '">' + ic('left') + '</a>' : '<span class="ib dis">' + ic('left') + '</span>') + (pg < pages ? '<a class="ib" href="' + qs({ page: pg + 1, c: '' }) + '">' + ic('right') + '</a>' : '<span class="ib dis">' + ic('right') + '</span>') + '</span></div></section>';

    let thread = '<section class="panel thread"><div class="empty tall">' + ic('inbox', 'big') + '<b>Pick a conversation</b><p>Its messages and a reply box open here.</p></div></section>', right = '';
    if (sel) {
      const mails = sel.email ? await q.mails.all(sel.email, 'email') : [];
      const seq = await q.seq.get(+sel.id).catch(() => null);
      const dms = sel.sub ? await q.dms.all(sel.sub).catch(() => []) : [];
      // A ManyChat contact shows its real DM messages (both sides); a website lead shows what it sent us.
      const first = dms.length ? dms.map(x => ({ inbound: x.dir === 'in', dm: true, dch: x.channel, at: +x.created_at, text: x.text || '', bot: x.dir === 'bot', status: P0(x.meta).status, by: P0(x.meta).by }))
        : [{ inbound: true, at: sel.at, text: sel.text }];
      const msgs = first.concat(mails.map(m => { const mt = P0(m.meta); return { at: +m.created_at, subject: m.subject, text: m.body || '', status: m.status, team: mt.team, auto: !mt.team }; })).sort((a, b) => a.at - b.at);
      const bubble = m => m.inbound
        ? '<div class="msg"><span class="mav" style="--h:' + hue(sel.name) + '">' + E(initials(sel.lead.name, sel.email)) + '</span><div class="mb"><div class="mh"><b>' + E(sel.name) + '</b><span>· ' + E(when(m.at)) + ' · via ' + E(CH[sel.ch].label) + '</span><span class="mch">' + mark(sel.ch, 20) + '</span></div><div class="mt">' + E(m.text).replace(/\n/g, '<br>') + '</div></div></div>'
        : m.dm ? '<div class="msg out"><span class="mav bb">BB</span><div class="mb"><div class="mh"><b>' + (m.bot ? 'BookingBooster (automatic)' : 'You (BookingBooster)') + '</b><span>· ' + E(when(m.at)) + ' · ' + E(CH[m.dch] ? CH[m.dch].label : 'DM') + '</span>' + (m.status === 'failed' ? '<em class="pill bad">Not delivered</em>' : '') + '</div><div class="mt">' + E(m.text).replace(/\n/g, '<br>') + '</div></div></div>'
        : '<div class="msg out"><span class="mav bb">BB</span><div class="mb"><div class="mh"><b>' + (m.auto ? 'BookingBooster (automatic email)' : 'You (BookingBooster)') + '</b><span>· ' + E(when(m.at)) + ' · Email</span>' + (m.status && !['sent', 'delivered', 'opened', 'clicked'].includes(m.status) ? '<em class="pill ' + (m.status === 'failed' || m.status === 'bounced' ? 'bad' : 'warn') + '">' + E(m.status === 'test' ? 'Held, email is off' : m.status) + '</em>' : '') + '</div>' +
          (m.subject ? '<div class="msub">' + E(m.subject) + '</div>' : '') + '<div class="mt">' + E(String(m.text).slice(0, 1800)).replace(/\n/g, '<br>') + '</div></div></div>';
      const draft = sel.st.draft ? '<div class="msg out draft"><span class="mav bb">BB</span><div class="mb"><div class="mh"><b>You (BookingBooster)</b><em class="pill info">Draft</em></div><div class="mt">' + E(sel.st.draft).replace(/\n/g, '<br>') + '</div></div></div>' : '';
      const canEmail = !!sel.email && st.email[0] === 'on';
      const canDm = !!sel.sub && st.dmApi && ['instagram', 'messenger', 'whatsapp'].includes(sel.ch);
      const replyCh = sp.get('via') && CH[sp.get('via')] ? sp.get('via') : canDm && !canEmail ? sel.ch : 'email';
      const chMenu = '<details class="dd chsel"><summary>Reply on ' + mark(replyCh, 18) + '<b>' + E(CH[replyCh].label) + '</b>' + ic('down') + '</summary><div class="menu up">' + KEYS.map(k => {
        const ok = k === 'email' ? !!sel.email && st.email[0] === 'on' : canDm && k === sel.ch;
        return ok ? '<a href="' + qs({ via: k === 'email' ? '' : k }) + '"' + (k === replyCh ? ' class="on"' : '') + '>' + mark(k, 18) + '<span>' + E(CH[k].long) + '</span>' + (k === replyCh ? ic('check') : '') + '</a>'
          : '<span class="dis" title="' + E(k === 'email' && !sel.email ? 'No email address for this contact' : st[k][1]) + '">' + mark(k, 18) + '<span>' + E(CH[k].long) + '</span><small>' + E(k === 'email' && !sel.email ? 'No address' : st[k][0] === 'on' ? (k === 'chat' ? 'Reply by email' : 'Reply in ManyChat') : 'Not connected') + '</small></span>';
      }).join('') + '</div></details>';
      const tplOpts = TEMPLATES.map(t => '<a href="#" data-tpl="' + E(t.key) + '">' + E(t.name) + '</a>').join('');
      const composer = '<form class="composer" method="post" action="/admin/inbox/c/' + sel.id + '/reply" id="rf"><input type="hidden" name="back" value="' + E(back) + '"><input type="hidden" name="via" value="' + E(replyCh) + '"><div class="ctools">' + chMenu +
        '<details class="dd"><summary>' + ic('tpl') + '<span>Use template</span>' + ic('down') + '</summary><div class="menu up">' + tplOpts + '</div></details>' +
        '<details class="dd"><summary>' + ic('user') + '<span>Personalise</span>' + ic('down') + '</summary><div class="menu up">' + [['first_name', 'First name'], ['name', 'Full name'], ['email', 'Email'], ['business', 'Business']].map(([k, l]) => '<a href="#" data-ins="{{' + k + '}}">' + l + '</a>').join('') + '</div></details>' +
        '<span class="sp"></span><button type="button" class="ib" data-date title="Add a follow-up date">' + ic('cal') + '</button><a class="ib" href="/admin/inbox/c/' + sel.id + '/snooze?back=' + encodeURIComponent(back) + '" data-post title="Snooze until tomorrow 8am">' + ic('clock') + '</a></div>' +
        '<div class="fmt">' + ['bold', 'italic', 'underline', 'ul', 'ol', 'link'].map(k => '<button type="button" class="ib" data-md="' + k + '" title="' + k + '">' + ic(k) + '</button>').join('') + '<button type="button" class="ib" data-attach title="Link a free guide">' + ic('image') + '</button><span class="sp"></span></div>' +
        '<textarea name="text" id="rt" placeholder="' + (replyCh !== 'email' && canDm ? 'Write your ' + E(CH[replyCh].label) + ' reply to ' + E(firstName(sel.lead.name) || sel.name) + '…' : canEmail ? 'Write your reply to ' + E(firstName(sel.lead.name) || sel.email) + '…' : sel.email ? 'Email sending is not switched on yet. You can still save a draft.' : 'This contact has no email address. Reply in ManyChat.') + '">' + E(sel.st.draft || '') + '</textarea>' +
        '<div class="cfoot"><span class="sp"></span><button class="btn ghost ai" name="act" value="ai"' + (cfg.ai.anthropic ? '' : ' title="Add ANTHROPIC_API_KEY to switch on AI drafts"') + '>' + ic('spark') + '<span>AI improve</span>' + ic('down') + '</button>' +
        '<button class="btn ghost" name="act" value="draft">Save draft</button><span class="split"><button class="btn primary" name="act" value="send"' + ((canEmail && replyCh === 'email') || (canDm && replyCh === sel.ch) ? '' : ' disabled') + '>' + ic('send') + '<span>Send via ' + E(CH[replyCh].label) + '</span></button><button type="button" class="btn primary caret" data-open-menu="sendm">' + ic('down') + '</button><div class="menu up" id="sendm"><button name="act" value="send_resolve">Send and resolve</button><button name="act" value="draft">Save as draft</button></div></span></div></form>';
      thread = '<section class="panel thread"><div class="th"><span class="thm">' + mark(sel.ch, 30) + '</span><div><h2>' + E(sel.name) + '</h2><p>' + E(CH[sel.ch].label) + ' message · ' + E(sel.cat) + '</p></div><span class="sp"></span>' +
        '<details class="dd"><summary class="ib" title="Tag">' + ic('tag') + '</summary><div class="menu">' + ['Prospect', 'Customer', 'Partnership', 'Hot lead', 'Not a fit'].map(t => '<form method="post" action="/admin/inbox/c/' + sel.id + '/tag"><input type="hidden" name="back" value="' + E(back) + '"><button name="tag" value="' + t + '">' + ((sel.st.tags || []).includes(t) ? '✓ ' : '') + t + '</button></form>').join('') + '</div></details>' +
        '<form method="post" action="/admin/inbox/c/' + sel.id + '/assign"><input type="hidden" name="back" value="' + E(back) + '"><button class="ib" title="' + (sel.assignee === myEmail ? 'Unassign me' : sel.assignee ? 'Assigned to ' + E(sel.assignee) + '. Take it' : 'Assign to me') + '">' + ic('assign') + '</button></form>' +
        '<form method="post" action="/admin/inbox/c/' + sel.id + '/' + (sel.resolved ? 'reopen' : 'resolve') + '"><input type="hidden" name="back" value="' + E(back) + '"><button class="btn sm">' + ic('check') + '<span>' + (sel.resolved ? 'Reopen' : 'Resolve') + '</span></button></form>' +
        '<details class="dd"><summary class="ib" title="More">' + ic('dots') + '</summary><div class="menu right">' + (sel.email ? '<a href="/admin/mail?to=' + encodeURIComponent(sel.email) + '">Write a designed email</a>' : '') + '<a href="/admin/leads">Open in Leads</a>' +
        '<form method="post" action="/admin/inbox/c/' + sel.id + '/unread"><input type="hidden" name="back" value="' + E(qs({ c: '' })) + '"><button>Mark as unread</button></form><form method="post" action="/admin/inbox/c/' + sel.id + '/snooze"><input type="hidden" name="back" value="' + E(back) + '"><button>Snooze until tomorrow 8am</button></form></div></details></div>' +
        '<div class="msgs">' + msgs.map(bubble).join('') + draft + '</div>' + composer + '</section>';

      // right panel
      const user = sel.email ? await q.user.get(sel.email).catch(() => null) : null;
      const tags = [user ? (user.billing_status === 'active' ? 'Customer' : 'Signed up') : 'Prospect', sel.cat.replace(' enquiry', '')].concat(sel.st.tags || []).filter((x, i, a) => a.indexOf(x) === i);
      const site = sel.d.website || sel.d.site || sel.d.url || '';
      const rtab = sp.get('rt') || 'contact';
      const tl = [['chat', 'Initial message (' + CH[sel.ch].label + ')', when(sel.at, true) + ' · ' + sel.cat]]
        .concat(mails.slice(-3).map(m => ['mail', P0(m.meta).team ? 'Email sent' : 'Automatic email sent', when(+m.created_at, true) + ' · ' + String(m.subject || '').slice(0, 40)]))
        .concat(sel.followUp ? [['cal', 'Follow-up scheduled', new Date(sel.followUp + 'T09:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })]] : [])
        .concat(seq ? [['doc', 'Follow-up emails', seq.status === 'done' ? 'Finished' : seq.status === 'active' && seq.next_at ? 'Next ' + when(+seq.next_at, true) : seq.status]] : []);
      const about = [sel.d.business || sel.d.company, sel.d.homes ? sel.d.homes + ' home' + (+sel.d.homes === 1 ? '' : 's') : '', sel.d.town || sel.d.location || '', sel.d.platform ? 'Lists on ' + sel.d.platform : ''].filter(Boolean);
      const contact = '<div class="ct"><span class="bigav" style="--h:' + hue(sel.name) + '">' + E(initials(sel.lead.name, sel.email)) + '</span><div><b>' + E(sel.name) + '</b>' + (sel.d.role ? '<span>' + E(sel.d.role) + '</span>' : '') + '<span>' + E(sel.d.business || sel.d.company || (user && user.name) || human(sel.kind)) + '</span></div><span class="sp"></span><span class="cmk">' + mark(sel.ch, 18) + '<details class="dd"><summary class="ib">' + ic('dots') + '</summary><div class="menu right">' + (sel.email ? '<a href="/admin/mail?to=' + encodeURIComponent(sel.email) + '">Write a designed email</a>' : '') + '<a href="/admin/leads">Open in Leads</a></div></details></span></div>' +
        '<ul class="cinfo">' + (sel.email ? '<li>' + ic('mail') + '<a href="/admin/mail?to=' + encodeURIComponent(sel.email) + '">' + E(sel.email) + '</a></li>' : '') + (sel.phone ? '<li>' + ic('phone') + '<a href="tel:' + E(sel.phone) + '">' + E(sel.phone) + '</a></li>' : '') +
        (site ? '<li>' + ic('globe') + '<a href="' + E(/^https?:/.test(site) ? site : 'https://' + site) + '" target="_blank" rel="noopener" class="lnk">' + E(site.replace(/^https?:\/\//, '')) + '</a></li>' : '') + (sel.d.instagram ? '<li>' + mark('instagram', 16) + '<span>@' + E(sel.d.instagram) + '</span></li>' : '') + '</ul>' +
        '<div class="tagl">' + tags.map((t, i) => '<span class="tg t' + (i % 3) + '">' + E(t) + '</span>').join('') + '</div>' +
        '<h4>Relationship timeline</h4><ul class="tl step">' + tl.map(([i, a, b]) => '<li><span class="tli">' + (i === 'chat' ? mark(sel.ch, 18) : ic(i)) + '</span><span><b>' + E(a) + '</b><em>' + E(b) + '</em></span></li>').join('') + '</ul>' +
        '<h4>About ' + E(sel.d.business || sel.d.company || firstName(sel.lead.name) || 'this contact') + '</h4><div class="about">' + ic('building') + '<p>' + (about.length ? E(about.join(' · ')) : 'Nothing more on file yet. ' + E(sel.fields.length ? sel.fields.length + ' details from their form are in the first message.' : '')) + '</p></div>';
      const activity = '<ul class="tl step">' + ((sel.st.log || []).slice().reverse().map(e => '<li><span class="tli">' + ic('clock') + '</span><span><b>' + E(e.what) + '</b><em>' + E(when(e.at, true)) + ' · ' + E(e.by || '') + '</em></span></li>').join('') || '<li class="muted">No team activity yet.</li>') + '</ul>';
      const notes = '<form method="post" action="/admin/inbox/c/' + sel.id + '/note" class="nform"><input type="hidden" name="back" value="' + E(qs({ rt: 'notes' })) + '"><textarea name="text" placeholder="Add a private note for the team. Use @name to mention someone."></textarea><button class="btn sm primary">Add note</button></form>' +
        '<ul class="notes">' + ((sel.st.notes || []).slice().reverse().map(n => '<li><p>' + E(n.text) + '</p><em>' + E(n.by) + ' · ' + E(when(n.at, true)) + '</em></li>').join('') || '<li class="muted">No notes yet.</li>') + '</ul>';
      const ai = '<div class="aisum">' + (sel.st.summary ? '<p>' + E(sel.st.summary).replace(/\n/g, '<br>') + '</p><em>' + E(when(sel.st.summaryAt, true)) + '</em>' : '<p class="muted">' + (cfg.ai.anthropic ? 'A short summary of this conversation and a suggested next step.' : 'AI summaries switch on when ANTHROPIC_API_KEY is set on the server.') + '</p>') +
        (cfg.ai.anthropic ? '<form method="post" action="/admin/inbox/c/' + sel.id + '/summary"><input type="hidden" name="back" value="' + E(qs({ rt: 'ai' })) + '"><button class="btn sm">' + ic('spark') + '<span>' + (sel.st.summary ? 'Summarise again' : 'Summarise') + '</span></button></form>' : '') + '</div>';
      const RT = [['contact', 'Contact & Business', contact], ['activity', 'Activity', activity], ['notes', 'Notes', notes], ['ai', 'AI Summary', ai]];
      right = '<section class="panel rp"><nav class="rtabs">' + RT.map(([k, l]) => '<a href="' + qs({ rt: k === 'contact' ? '' : k }) + '"' + (k === rtab ? ' class="on"' : '') + '>' + E(l) + '</a>').join('') + '</nav><div class="rbody">' + (RT.find(r => r[0] === rtab) || RT[0])[2] + '</div></section>';
    }
    const onN = KEYS.filter(k => st[k][0] === 'on').length;
    const integ = '<section class="panel integ"><div class="ih"><b>Integration status</b><span class="pill ' + (onN === KEYS.length ? 'good' : 'warn') + '">' + (onN === KEYS.length ? ic('check') + 'Connected' : onN + ' of ' + KEYS.length + ' connected') + '</span></div>' +
      '<div class="ig">' + KEYS.map(k => '<span class="igc" title="' + E(CH[k].label + ': ' + st[k][1]) + '"><span class="igm">' + mark(k, 26) + '</span><i class="st ' + st[k][0] + '">' + (st[k][0] === 'on' ? ic('check') : st[k][0] === 'wait' ? '!' : ic('x')) + '</i></span>').join('') + '</div>' +
      '<p class="ip">' + (onN === KEYS.length ? 'All 8 channels connected and syncing.' : onN + ' of 8 channels connected. Hover a channel to see what it needs.') + '</p><a class="manage" href="/admin/manychat">Manage integrations ' + ic('arrow') + '</a></section>';

    const body = '<div class="ihead"><div><h1>Unified Inbox</h1><p>All your guest, host and customer conversations in one place.</p></div>' + tiles + '</div>' + tabsH +
      '<div class="cols">' + chPanel + listH + thread + '<div class="rcol">' + right + integ + '</div></div>';
    const html = frame({ title: 'Unified Inbox', cls: 'inbox', me: who.email, meName: who.name, q: sp.get('q') || '', searchAction: '/admin/inbox', searchPh: 'Search all conversations, contacts, bookings or messages...', dot: all.some(c => c.unread),
      topLeft: '<a class="connect" href="/admin/inbox">Connect</a>', topRight: '<a class="aia" href="' + (sel ? '/admin/inbox/c/' + sel.id + '/ai?back=' + encodeURIComponent(back) : '#') + '" data-post>' + ic('spark') + '<span>AI Assist</span></a>', side, body, note, bad,
      js: 'window.TPL=' + JSON.stringify(Object.fromEntries(TEMPLATES.map(t => [t.key, t.body.replace(/<li>/g, '• ').replace(/<\/(p|li)>/g, '\n').replace(/<[^>]+>/g, '').replace(/\n{2,}/g, '\n\n').trim()]))) + ';' });
    return send(res, 200, html, 'text/html; charset=utf-8', { 'cache-control': 'no-store' });
  }

  async function ai(system, user) {
    if (!cfg.ai.anthropic) return null;
    const r = await fetch((cfg.ai.anthropicBase || 'https://api.anthropic.com') + '/v1/messages', { method: 'POST', signal: AbortSignal.timeout(25000), headers: { 'x-api-key': cfg.ai.anthropic, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: cfg.ai.anthropicModel, max_tokens: 500, system, messages: [{ role: 'user', content: user }] }) });
    if (!r.ok) throw new Error('Claude answered ' + r.status);
    const j = await r.json(); return (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim();
  }
  const FACTS = 'BookingBooster helps UK holiday let hosts take direct bookings: their own booking website built for them, found on Google and AI search, a guest app with online check-in and door codes, guest emails and campaigns. One plan, £197 a month including VAT (or £1,970 a year), no commission on bookings. Calendar links with Airbnb, Vrbo and Booking.com keep dates in sync. Website: booking-booster.co.uk.';
  async function convoText(c) {
    const mails = c.email ? await q.mails.all(c.email, 'email') : [];
    return [c.name + ' (' + CH[c.ch].label + ', ' + c.cat + '): ' + c.text].concat(mails.slice(-6).map(m => 'BookingBooster email "' + (m.subject || '') + '": ' + String(m.body || '').slice(0, 800))).join('\n\n');
  }

  async function inboxPost(req, res, p, u) {
    const who = await me(req), by = String(who.email || '').toLowerCase();
    const m = p.match(/^\/admin\/inbox\/c\/(\d+)\/([a-z_]+)$/); if (!m) return false;
    const f = req.method === 'POST' ? await formBody(req) : Object.fromEntries(u.searchParams);
    const back = /^\/admin\/inbox(\?|$)/.test(String(f.back || '')) ? f.back : '/admin/inbox';
    const go = (note, bad) => redirect(res, back + (back.includes('?') ? '&' : '?') + (bad ? 'err=' : 'note=') + encodeURIComponent(note));
    const l = await q.lead.get(+m[1]); if (!l) return go('That conversation is gone.', true);
    const st = await kvJ('inbox:c:' + m[1]), c = convo(l, st), act = m[2];
    if (act === 'star') { await setState(c.id, { star: !c.star }); return redirect(res, back); }
    if (act === 'resolve') { await setState(c.id, { resolved: now(), snooze: 0 }, { by, what: 'Resolved' }); return go('Resolved.'); }
    if (act === 'reopen') { await setState(c.id, { resolved: 0 }, { by, what: 'Reopened' }); return go('Reopened.'); }
    if (act === 'unread') { await setState(c.id, { seen: 0 }); return redirect(res, back); }
    if (act === 'assign') { const mine = c.assignee === by; await setState(c.id, { assignee: mine ? '' : by }, { by, what: mine ? 'Unassigned' : 'Assigned to ' + by }); return go(mine ? 'Unassigned.' : 'Assigned to you.'); }
    if (act === 'snooze') { const t = new Date(); const tomorrow8 = Date.parse(dayKey(t.getTime() + 864e5) + 'T08:00:00Z'); await setState(c.id, { snooze: tomorrow8 }, { by, what: 'Snoozed until tomorrow 8am' }); return go('Snoozed until tomorrow 8am.'); }
    if (act === 'followup') { const d = /^\d{4}-\d{2}-\d{2}$/.test(f.date || '') ? f.date : ''; await setState(c.id, { followUp: d }, { by, what: d ? 'Follow-up set for ' + d : 'Follow-up cleared' }); return go(d ? 'Follow-up set.' : 'Follow-up cleared.'); }
    if (act === 'tag') { const t = String(f.tag || '').slice(0, 30); const tags = new Set(st.tags || []); tags.has(t) ? tags.delete(t) : tags.add(t); await setState(c.id, { tags: [...tags] }, { by, what: 'Tag ' + t }); return redirect(res, back); }
    if (act === 'note') { const t = String(f.text || '').trim().slice(0, 2000); if (!t) return go('Write a note first.', true); await setState(c.id, { notes: (st.notes || []).concat([{ at: now(), by, text: t }]) }, { by, what: 'Added a note' }); return go('Note added.'); }
    if (act === 'summary') {
      try { const s = await ai('Summarise this sales conversation for a busy team member in UK English: two or three short sentences on who they are and what they want, then "Next step:" with one action. No emoji.', FACTS + '\n\n' + await convoText(c)); if (!s) return go('AI is not switched on.', true); await setState(c.id, { summary: s, summaryAt: now() }); return go('Summary ready.'); } catch (e) { return go('AI could not answer: ' + e.message, true); }
    }
    if (act === 'ai') {
      if (!cfg.ai.anthropic) return go('AI drafts switch on when ANTHROPIC_API_KEY is set on the server.', true);
      try { const t = await ai('You draft short, warm, plain replies in UK English from the BookingBooster team to a person who contacted us. Only use facts given. Never invent prices, dates or features. Three to five sentences. Start with "Hi <first name>,". End with "Kind regards," on its own line and nothing after. No emoji.', FACTS + '\n\nConversation:\n' + await convoText(c) + (st.draft ? '\n\nImprove this draft, keeping its meaning:\n' + st.draft : '\n\nDraft our reply.'));
        await setState(c.id, { draft: (t || '').slice(0, 3000) }, { by, what: 'AI drafted a reply' }); return go('AI draft ready. Check it before sending.'); } catch (e) { return go('AI could not answer: ' + e.message, true); }
    }
    if (act === 'reply') {
      const text = String(f.text || '').replace(/\r/g, '').trim().slice(0, 10000);
      if (f.act === 'ai') { if (text) await setState(c.id, { draft: text }); return inboxPost(Object.assign(req, { method: 'GET' }), res, '/admin/inbox/c/' + c.id + '/ai', new URL('http://x/?back=' + encodeURIComponent(back))); }
      if (f.act === 'draft' || !f.act) { await setState(c.id, { draft: text }, { by, what: 'Saved a draft' }); return go('Draft saved.'); }
      if (!text) return go('Write a reply first.', true);
      if (f.via && f.via !== 'email' && c.sub) {
        // A DM reply goes back through ManyChat, on the channel the person wrote on.
        let ok = true, err = '';
        try { await manychat.sendText(c.sub, c.ch, fillT(text, vars(c))); } catch (e) { ok = false; err = e.message; }
        await q.dmIns.run(c.sub, c.ch, 'out', fillT(text, vars(c)), JSON.stringify({ by, status: ok ? 'sent' : 'failed', error: err }), now());
        await setState(c.id, Object.assign({ draft: '' }, f.act === 'send_resolve' && ok ? { resolved: now() } : {}), { by, what: ok ? 'Replied on ' + CH[c.ch].label : 'DM reply failed' });
        return go(ok ? 'Sent on ' + CH[c.ch].label + '.' : 'Not sent: ' + err + (/24|window|tag/i.test(err) ? ' Instagram and Messenger only allow replies within 7 days of their last message.' : ''), !ok);
      }
      if (!c.email) return go('This contact has no email address. Reply in ManyChat.', true);
      const v = vars(c), body = '<p>' + E(fillT(text, v)).split(/\n{2,}/).map(x => x.replace(/\n/g, '<br>')).join('</p><p>') + '</p>';
      const subj = 'Re: ' + (c.d.subject || (c.kind === 'manychat-guide' ? 'your free guide' : 'your message to BookingBooster'));
      const r0 = emailHtml({ subject: subj, body, style: 'plain', signoff: 'BookingBooster Team' }, v);
      const signedOff = /kind regards|thanks,|best,|cheers/i.test(text);
      const r = await sendTeamEmail({ to: c.email, subject: subj, html: signedOff ? r0.html.replace(/<p style="margin:0 0 4px">Kind regards,<\/p><p style="margin:0 0 24px"><b>BookingBooster Team<\/b><\/p>/, '') : r0.html, text: fillT(text, v) + (signedOff ? '' : '\n\nKind regards,\nBookingBooster Team'), by, convoId: c.id, kind: 'reply' });
      if (!r.ok) return go('Not sent: ' + (r.error || 'email failed'), true);
      if (f.act === 'send_resolve') await setState(c.id, { resolved: now() }, { by, what: 'Resolved' });
      return go(cfg.email.provider ? 'Sent to ' + c.email + '.' : 'Saved to the outbox. Email sending is off, so it was not delivered.');
    }
    return false;
  }

  /* ======================= Mail workspace ======================= */
  async function drafts() { return (await q.kvLike.all('mail:draft:%')).map(r => Object.assign({ id: r.k.slice(11) }, P0(r.v))).sort((a, b) => (b.updated || 0) - (a.updated || 0)); }
  async function myTemplates() { return (await q.kvLike.all('mail:tpl:%')).map(r => Object.assign({ key: 'my-' + r.k.slice(9), cat: 'My templates' }, P0(r.v))); }
  const newId = () => now().toString(36) + Math.random().toString(36).slice(2, 6);

  async function mailPage(req, res, u, note, bad) {
    const who = await me(req), myEmail = String(who.email || '').toLowerCase(), sp = u.searchParams;
    const all = (await conversations()).filter(c => c.email), dr = (await drafts()).filter(d => !d.trashed), trash = (await drafts()).filter(d => d.trashed), sent = await q.teamSent.all(), mine = await myTemplates();
    const TPLS = mine.concat(TEMPLATES);
    const f = sp.get('f') || 'inbox', text = String(sp.get('q') || '').trim().toLowerCase();
    const inboxL = all.filter(c => !c.resolved && !c.snoozed);
    const FOLD = { inbox: inboxL, assigned: all.filter(c => c.assignee === myEmail && !c.resolved), archive: all.filter(c => c.resolved) };
    TEAMS.forEach(([k]) => FOLD['team-' + k] = inboxL.filter(c => c.teams.includes(k)));
    const spam = await q.spam.all().catch(() => []);
    // the draft being edited
    let d = sp.get('d') ? dr.concat(trash).find(x => x.id === sp.get('d')) : null;
    const sentSel = sp.get('s') ? await q.sentOne.get(+sp.get('s')) : null;
    const toC = sp.get('to') ? await contactFor(sp.get('to'), all) : null;
    const tplKey = sp.get('tpl') || (d ? d.tpl : '') || 'intro', tpl = TPLS.find(t => t.key === tplKey) || TEMPLATES[0];
    if (!d) d = { id: '', from: froms()[0], to: sp.get('to') || '', toName: toC ? toC.lead.name || '' : '', subject: tpl.subject, heading: tpl.heading, body: tpl.body, button: tpl.button, url: tpl.url, tpl: tpl.key, style: 'designed', attach: [] };
    else if (sp.get('tpl')) Object.assign(d, { subject: tpl.subject, heading: tpl.heading, body: tpl.body, button: tpl.button, url: tpl.url, tpl: tpl.key });
    const recip = d.to ? await contactFor(d.to, all) : null;
    const rc = d.to ? await reach(d.to) : null;
    const reachH = !rc ? '' : !rc.ok ? '<div class="flash bad reach" role="status">' + E(rc.error) + '</div>'
      : rc.via === 'sales' ? '<div class="flash reach" role="status">Imported host: this goes from the sales mailbox ' + E(rc.mailbox) + ' with an unsubscribe link, never from the team address. It sends on UK weekdays, 8am to 6pm, within the mailbox’s daily limit. Replies land in that mailbox.</div>' : '';
    const rendered = emailHtml(d, vars(recip, { first_name: firstName(d.toName || (recip && recip.lead.name)) || 'there' }));
    const qs = o => { const x = new URLSearchParams(sp); Object.entries(o).forEach(([k, v]) => { x.delete(k); if (v !== '' && v != null) x.set(k, v); }); const s = x.toString(); return '/admin/mail' + (s ? '?' + s : ''); };
    const st = await status();

    const cnt = n => n ? '<i class="badge">' + n + '</i>' : '';
    const fl = (k, i, l, n) => '<a href="/admin/mail?f=' + k + '"' + (f === k ? ' class="on"' : '') + '>' + ic(i) + '<span>' + l + '</span>' + cnt(n) + '</a>';
    const side = '<div class="sbiz">' + ic('mail', 'big') + '<span><b>BookingBooster Mail</b><em>Platform administration</em></span></div><a class="newmsg" href="/admin/mail?new=1">' + ic('plus') + '<span>New message</span></a><nav class="snav">' +
      fl('inbox', 'inbox', 'Inbox', inboxL.length) + fl('assigned', 'user', 'Assigned to me', FOLD.assigned.length) +
      '<details class="tgrp" open><summary>' + ic('team') + '<span>Team inboxes</span>' + ic('down') + '</summary>' + TEAMS.map(([k, l]) => fl('team-' + k, 'mail', l, FOLD['team-' + k].length)).join('') + '</details>' +
      fl('sent', 'sent', 'Sent', 0) + fl('drafts', 'drafts', 'Drafts', dr.filter(x => !x.sendAt).length) + fl('scheduled', 'clock', 'Scheduled', dr.filter(x => x.sendAt).length) + fl('archive', 'archive', 'Archive', 0) + fl('spam', 'spam', 'Spam', 0) + fl('trash', 'trash', 'Trash', 0) +
      '<p class="sgrp">Workspaces</p><a href="/admin/contacts">' + ic('users') + '<span>Contacts &amp; Companies</span></a><a href="/admin/emails">' + ic('tpl') + '<span>Templates</span></a><a href="/admin/campaigns">' + ic('camp') + '<span>Campaigns</span></a>' +
      '<a href="/admin/flows">' + ic('auto') + '<span>Automations</span></a><a href="/admin/mail?f=attachments"' + (f === 'attachments' ? ' class="on"' : '') + '>' + ic('clip') + '<span>Attachments</span></a><a href="/admin/sending">' + ic('reports') + '<span>Reports</span></a><a href="/admin/settings">' + ic('settings') + '<span>Settings</span></a></nav>' + sideFoot;

    // the message list
    const groups = list => { const out = {}; list.forEach(x => { const age = now() - x.at, k = dayKey(x.at) === dayKey(now()) ? 'Today' : dayKey(x.at) === dayKey(now() - 864e5) ? 'Yesterday' : age < 7 * 864e5 ? 'This week' : 'Earlier'; (out[k] = out[k] || []).push(x); }); return out; };
    let items = [], title = 'Inbox', emptyMsg = 'No emails here.';
    const cItem = c => ({ at: c.last, href: qs({ to: c.email, d: '', s: '', tpl: '' }), on: recip && recip.id === c.id, av: initials(c.lead.name, c.email), h: hue(c.name), name: c.lead.name || c.email, org: c.d.business || c.d.company || '', sub: c.title, pre: c.text.replace(/\s+/g, ' ').slice(0, 90), unread: c.unread, star: c.star, id: c.id });
    if (FOLD[f]) { items = FOLD[f].map(cItem); title = f === 'inbox' ? 'Inbox' : f === 'assigned' ? 'Assigned to me' : f === 'archive' ? 'Archive' : TEAMS.find(t => 'team-' + t[0] === f)[1]; emptyMsg = f === 'inbox' ? 'New enquiries with an email address land here.' : 'Nothing here yet.'; }
    else if (f === 'sent') { title = 'Sent'; items = sent.map(m => ({ at: +m.created_at, href: qs({ s: m.id, d: '' }), on: sentSel && sentSel.id === m.id, av: initials('', m.recipient), h: hue(m.recipient), name: m.recipient, sub: m.subject || '(no subject)', pre: String(m.body || '').replace(/\s+/g, ' ').slice(0, 90), status: m.status })); emptyMsg = 'Emails the team sends from here and from the Unified Inbox show here.'; }
    else if (f === 'drafts' || f === 'scheduled' || f === 'trash') { const L = f === 'trash' ? trash : dr.filter(x => f === 'scheduled' ? x.sendAt : !x.sendAt); title = f[0].toUpperCase() + f.slice(1); items = L.map(x => ({ at: x.sendAt || x.updated, href: qs({ d: x.id, s: '', tpl: '' }), on: d.id === x.id, av: initials(x.toName, x.to || 'BB'), h: hue(x.to), name: x.to || '(no recipient)', sub: x.subject || '(no subject)', pre: x.sendAt ? (x.waiting ? 'Waiting for the sales mailbox: ' + x.waiting : 'Goes out ' + when(x.sendAt, true)) : x.approval ? 'Needs approval' : 'Draft', bb: !x.to })); emptyMsg = f === 'scheduled' ? 'Schedule an email and it waits here until it goes.' : f === 'trash' ? 'Deleted drafts land here.' : 'Save a draft and it waits here.'; }
    else if (f === 'spam') { title = 'Spam'; items = spam.filter(x => x.reason === 'complaint').map(x => ({ at: +x.at, href: qs({ to: x.email }), av: initials('', x.email), h: hue(x.email), name: x.email, sub: 'Marked our email as spam', pre: 'We no longer send marketing to this address.' })); emptyMsg = 'Nobody has marked our email as spam.'; }
    else if (f === 'attachments') { title = 'Attachments'; items = ASSETS.map(a => ({ at: 0, href: '/guides/' + a.file, name: a.title, sub: 'PDF · ' + size(a.bytes), pre: a.file, pdf: true })); }
    if (text) items = items.filter(x => [x.name, x.org, x.sub, x.pre].join(' ').toLowerCase().includes(text));
    const itemH = x => '<a class="mrow' + (x.on ? ' on' : '') + (x.unread ? ' new' : '') + '" href="' + x.href + '"' + (x.pdf ? ' target="_blank"' : '') + '><i class="ud"></i>' + (x.pdf ? '<span class="pdf">PDF</span>' : x.bb ? '<span class="mav bb">' + BBMARK + '</span>' : '<span class="mav lt">' + E(x.av) + '</span>') +
      '<span class="mm"><span class="l1"><b>' + E(x.name) + '</b>' + (x.org ? '<small> – ' + E(x.org) + '</small>' : '') + '<time>' + (x.at ? E(when(x.at)) : '') + '</time></span><span class="l2">' + E(x.sub) + (x.status && !['sent', 'delivered', 'opened', 'clicked'].includes(x.status) ? ' <em class="pill warn">' + E(x.status === 'test' ? 'held' : x.status) + '</em>' : '') + '</span><span class="l3">' + E(x.pre) + '</span></span>' +
      (x.id ? '<form method="post" action="/admin/inbox/c/' + x.id + '/star" class="stf"><input type="hidden" name="back" value="/admin/inbox"><button class="star' + (x.star ? ' on' : '') + '" formaction="/admin/mail/star/' + x.id + '">' + ic('star') + '</button></form>' : '<span class="star">' + ic('star') + '</span>') + '</a>';
    const grouped = f === 'attachments' ? { '': items } : groups(items);
    const listH = '<section class="panel mlist"><div class="ph"><label class="selall"><input type="checkbox" aria-label="Select all"></label><b>' + E(title) + ' (' + items.length + ')</b><span class="pha"><a class="ib" href="' + qs({ q: '' }) + '" title="Clear filter">' + ic('filter') + '</a><a class="ib" href="' + qs({}) + '" title="Sort">' + ic('sort') + '</a><details class="dd"><summary class="ib">' + ic('dots') + '</summary><div class="menu right"><a href="/admin/mail?f=archive">Archive</a><a href="/admin/inbox">Open Unified Inbox</a></div></details></span></div>' +
      '<div class="rows">' + (items.length ? Object.entries(grouped).map(([g, L]) => (g ? '<h5>' + g + '</h5>' : '') + L.map(itemH).join('')).join('') : '<div class="empty">' + ic('inbox', 'big') + '<b>Nothing here</b><p>' + E(emptyMsg) + '</p></div>') + '</div></section>';

    // browser-style tabs
    const tabs = '<div class="wtabs"><a href="/admin/mail?f=' + E(f) + '" class="wt' + (!sp.get('d') && !sp.get('s') ? ' on' : '') + '">' + ic('inbox') + '<span>' + E(title) + '</span><b class="x">' + ic('x') + '</b></a>' +
      dr.slice(0, 2).map(x => '<a href="/admin/mail?d=' + E(x.id) + '" class="wt' + (d.id === x.id ? ' on' : '') + '">' + ic('drafts') + '<span>' + E((x.subject || 'Draft').slice(0, 22)) + (String(x.subject || '').length > 22 ? '…' : '') + '</span><b class="x">' + ic('x') + '</b></a>').join('') + '<a class="wt add" href="/admin/mail?new=1" title="New message">' + ic('plus') + '</a></div>';

    // composer
    const mode = sp.get('tab') || 'template';
    const fromSel = '<select name="from">' + froms().map(x => '<option' + (x === d.from ? ' selected' : '') + '>' + E(x) + '</option>').join('') + '</select>';
    const catsH = CATS.map((c, i) => '<button type="button" class="' + (i === (mine.length ? 0 : 2) ? 'on' : '') + '" data-cat="' + E(c) + '">' + E(c) + '</button>').join('');
    const cards = TPLS.map(t => '<a class="tcard' + (t.key === d.tpl ? ' on' : '') + '" data-c="' + E(t.cat) + '" href="' + qs({ tpl: t.key }) + '"><span class="timg"></span><span>' + E(t.name) + '</span></a>').join('');
    const toolbar = '<div class="tb"><select id="blk" aria-label="Paragraph style"><option value="p">Paragraph</option><option value="h3">Heading</option><option value="blockquote">Quote</option></select>' +
      [['bold', 'bold'], ['italic', 'italic'], ['underline', 'underline'], ['strike', 'strikeThrough'], ['link', 'createLink'], ['image', 'img'], ['clip', 'attach'], ['table', 'button']].map(([i, c]) => '<button type="button" class="ib" data-cmd="' + c + '" title="' + c + '">' + ic(i) + '</button>').join('') +
      '<button type="button" class="ib" data-cmd="insertUnorderedList" title="Bulleted list">' + ic('ul') + '</button><button type="button" class="ib" data-cmd="insertOrderedList" title="Numbered list">' + ic('ol') + '</button><button type="button" class="ib" data-cmd="removeFormat" title="Clear formatting">' + ic('dots') + '</button><button type="button" class="ib" data-cmd="undo" title="Undo">' + ic('undo') + '</button></div>';
    const canvas = '<div class="canvas' + (d.style === 'plain' ? ' plain' : '') + '" id="cv"><div class="chead"><img src="/email-img/mail-header.jpg" alt="bookingbooster"></div><div class="cbody"><h1 contenteditable="true" id="ehd" spellcheck="true">' + E(d.heading || '') + '</h1><i class="bar"></i><div contenteditable="true" id="ebd" spellcheck="true">' + clean(d.body) + '</div>' +
      '<p class="cbtn"' + (d.button ? '' : ' hidden') + '><span id="ebt">' + E(d.button || '') + '</span></p></div></div>';
    const builder = '<div class="bld"><label class="fl"><span>Headline</span><input id="bh" value="' + E(d.heading || '') + '"></label><label class="fl"><span>Button label (leave empty for none)</span><input name="button" id="bbtn" value="' + E(d.button || '') + '"></label>' +
      '<label class="fl"><span>Button link</span><input name="url" value="' + E(d.url || '') + '" placeholder="https:// or {{book_call_url}}"></label><label class="fl"><span>Look</span><select name="style" id="bst"><option value="designed"' + (d.style !== 'plain' ? ' selected' : '') + '>Designed, with the header image</option><option value="plain"' + (d.style === 'plain' ? ' selected' : '') + '>Plain, like a personal email</option></select></label>' +
      '<label class="fl"><span>Preview text (shown after the subject in the inbox)</span><input name="preview" value="' + E(d.preview || '') + '"></label><p class="muted">Fill-ins: {{first_name}}, {{name}}, {{business}}, {{email}}, {{book_call_url}}, {{signup_url}}, {{dashboard_url}}</p></div>';
    const att = (d.attach || []).map(k => ASSETS.find(a => a.key === k)).filter(Boolean);
    const composer = '<section class="panel comp"><form method="post" action="/admin/mail/save" id="mf"><input type="hidden" name="id" value="' + E(d.id) + '"><input type="hidden" name="tpl" value="' + E(d.tpl || '') + '"><input type="hidden" name="heading" id="fh" value="' + E(d.heading || '') + '"><input type="hidden" name="body" id="fb" value="' + E(clean(d.body)) + '"><input type="hidden" name="attach" id="fa" value="' + E((d.attach || []).join(',')) + '">' +
      '<div class="ch2">' + ic('mail') + '<b>' + (d.id ? (d.sendAt ? 'Scheduled message' : 'Draft') : 'New message') + '</b><span class="sp"></span><button class="btn ghost sm" name="act" value="save">Save draft</button><details class="dd"><summary class="btn ghost sm">' + ic('clock') + '<span>Schedule</span></summary><div class="menu right pad"><label class="fl"><span>Send at (UK time)</span><input type="datetime-local" name="at" value="' + (d.sendAt ? new Date(d.sendAt).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', 'T') : '') + '"></label><button class="btn primary sm" name="act" value="schedule">Schedule</button>' + (d.sendAt ? '<button class="btn sm" name="act" value="unschedule">Cancel the schedule</button>' : '') + '</div></details>' +
      '<details class="dd"><summary class="ib">' + ic('dots') + '</summary><div class="menu right"><button name="act" value="savetpl">Save as my template</button>' + (d.id ? '<button name="act" value="' + (d.trashed ? 'restore' : 'trash') + '">' + (d.trashed ? 'Restore draft' : 'Delete draft') + '</button>' : '') + '<a href="/admin/emails">All system emails</a></div></details></div>' +
      '<div class="frow"><span>From</span>' + fromSel + '</div><div class="frow"><span>To</span><div class="tobox">' + (d.to ? '<span class="tochip" id="tochip">' + E(d.toName || (recip && recip.lead.name) || '') + ' <span>&lt;' + E(d.to) + '&gt;</span><a href="#" data-unto title="Remove">' + ic('x') + '</a></span>' : '') + '<input name="to" list="tolist" value="' + E(d.to || '') + '" placeholder="name@example.co.uk" autocomplete="off" id="toi"' + (d.to ? ' hidden' : '') + '><input type="hidden" name="toName" value="' + E(d.toName || (recip && recip.lead.name) || '') + '">' + '<a href="#" data-show="ccr">Cc</a><a href="#" data-show="ccr">Bcc</a></div></div>' +
      '<datalist id="tolist">' + [...new Map((await q.contacts.all()).map(r => [String(r.email).toLowerCase(), r])).values()].map(r => '<option value="' + E(r.email) + '">' + E(r.name || '') + '</option>').join('') + '</datalist>' +
      '<div class="frow" id="ccr"' + (d.cc ? '' : ' hidden') + '><span>Cc</span><input name="cc" value="' + E(d.cc || '') + '" placeholder="Copies, separated by commas"></div>' +
      reachH + '<div class="frow"><span>Subject</span><input name="subject" value="' + E(d.subject || '') + '" id="fs"></div>' +
      '<nav class="mtabs">' + [['write', 'Write'], ['template', 'Template'], ['builder', 'Builder']].map(([k, l]) => '<a href="#" data-mode="' + k + '"' + (k === mode ? ' class="on"' : '') + '>' + l + '</a>').join('') + '</nav>' +
      '<div class="mode-t"' + (mode === 'template' ? '' : ' hidden') + '><div class="trow"><span>Template</span><details class="dd tsel"><summary>' + E(tpl.name) + ic('down') + '</summary><div class="menu">' + TPLS.map(t => '<a href="' + qs({ tpl: t.key }) + '">' + E(t.name) + '<small>' + E(t.cat) + '</small></a>').join('') + '</div></details><span class="sp"></span>' +
      '<details class="dd"><summary class="btn ghost sm">' + ic('braces') + '<span>Personalise</span>' + ic('down') + '</summary><div class="menu right">' + [['first_name', 'First name'], ['name', 'Full name'], ['business', 'Business'], ['email', 'Email'], ['book_call_url', 'Book a call link']].map(([k, l]) => '<a href="#" data-ins="{{' + k + '}}">' + l + '</a>').join('') + '</div></details></div></div>' +
      '<div class="mode-b"' + (mode === 'builder' ? '' : ' hidden') + '>' + builder + '</div>' +
      '<div class="mode-e"' + (mode === 'builder' ? ' hidden' : '') + '>' + toolbar + '<div class="cwrap">' + canvas + '</div>' +
      (att.length ? '<div class="atts">' + att.map(a => '<span class="att"><b>PDF</b>' + E(a.title) + '<a href="#" data-unattach="' + a.key + '">' + ic('x') + '</a></span>').join('') + '</div>' : '') + '</div>' +
      '<div class="tpls"><nav>' + catsH + '<a class="va" href="/admin/emails">View all ' + ic('ext') + '</a></nav><div class="tcar"><button type="button" class="ib" data-scroll="-1">' + ic('left') + '</button><div class="tcards" id="tcards">' + cards + '</div><button type="button" class="ib" data-scroll="1">' + ic('right') + '</button></div></div>' +
      '<div class="mfoot">' + ['textA', 'clip', 'image', 'drive', 'cal', 'sched', 'sig'].map((i, n) => '<button type="button" class="ib" data-foot="' + ['format', 'attach', 'attach', 'attach', 'book', 'schedule', 'sig'][n] + '" title="' + ['Formatting', 'Link a guide', 'Image', 'Shared files', 'Insert book-a-call link', 'Schedule', 'Signature'][n] + '">' + ic(i) + '</button>').join('') +
      '<span class="sp"></span><label class="tog"><input type="checkbox" name="approval" value="1"' + (d.approval ? ' checked' : '') + '><i></i><span>Request approval</span></label><button type="button" class="ib" title="Copy the HTML" data-copyhtml>' + ic('approve') + '</button>' +
      '<button class="btn ghost" name="act" value="test" title="Sends to ' + E(who.email) + '">' + ic('mail') + '<span>Send test</span></button><span class="split"><button class="btn primary" name="act" value="send"' + (rc && !rc.ok ? ' disabled title="' + E(rc.error) + '"' : '') + '>' + ic('send') + '<span>Send</span></button><button type="button" class="btn primary caret" data-open-menu="msend">' + ic('down') + '</button><div class="menu up right" id="msend"><button name="act" value="save">Save draft</button><button name="act" value="savetpl">Save as my template</button></div></span></div>' +
      '<div class="menu assets-pop" id="apop" hidden>' + ASSETS.map(a => '<a href="#" data-attach-key="' + a.key + '"><b class="pdfi">PDF</b>' + E(a.title) + '<small>' + size(a.bytes) + '</small></a>').join('') + '</div></form></section>';

    // recipient preview
    const showHtml = sentSel ? (sentSel.html || '<pre style="font:14px Inter,sans-serif;white-space:pre-wrap;padding:16px">' + E(sentSel.body || '') + '</pre>') : rendered.html;
    const pvSubj = sentSel ? sentSel.subject : rendered.subject, pvTo = sentSel ? sentSel.recipient : (d.toName || (recip && recip.lead.name) || d.to || 'the recipient');
    const preview = '<section class="panel pv"><div class="ph"><b>Recipient preview</b><span class="sp"></span><a class="ib" href="#" data-full title="Open full size">' + ic('expand') + '</a></div>' +
      '<div class="pvt"><button type="button" class="dv on" data-w="100%">' + ic('desktop') + '</button><button type="button" class="dv" data-w="300px">' + ic('mobile') + '</button><button type="button" class="dv" data-w="80%">' + ic('tablet') + '</button><span class="sp"></span><select id="cl"><option>Gmail</option><option>Outlook</option><option>Apple Mail</option></select></div>' +
      '<div class="pvbox"><div class="pvc" id="pvc"><div class="gh"><span class="gl" id="gl"><svg viewBox="0 0 24 24" width="18" height="18"><path fill="#EA4335" d="M2 6l10 7 10-7v12H2z" opacity=".15"/><path fill="none" stroke="#EA4335" stroke-width="2.2" d="M2.5 18.5V6.5l9.5 7 9.5-7v12"/></svg><b>Gmail</b></span><span class="sp"></span>' + ic('cal') + ic('trash') + ic('menu') + '</div>' +
      '<div class="gs"><h3 id="pvs">' + E(pvSubj || '(no subject)') + '</h3>' + ic('star') + '</div><div class="gf"><span class="gav">' + BBMARK + '</span><span><b>BookingBooster</b><small>to ' + E(pvTo) + ' ' + ic('down', 'tiny') + '</small></span><span class="sp"></span><time>' + E(new Date(sentSel ? +sentSel.created_at : now()).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })) + '</time></div>' +
      '<div class="pvs"><iframe id="pvf" title="Email preview" sandbox="allow-popups" srcdoc="' + E(showHtml) + '"></iframe></div></div></div>' +
      (sentSel ? '<p class="muted pvn">Sent ' + E(when(+sentSel.created_at, true)) + ' · ' + E(sentSel.status) + '</p>' : '<p class="muted pvn">' + (st.email[0] === 'on' ? 'Live preview. Fill-ins use ' + E(recip ? 'this contact’s' : 'sample') + ' details.' : 'Email sending is off, so sends are saved to the outbox but not delivered.') + '</p>') + '</section>';

    // right panel
    const rt = sp.get('rt') || 'contact', c = recip;
    const mails = c ? await q.mails.all(c.email, 'email') : d.to ? await q.mails.all(d.to, 'email') : [];
    const tl = (c ? [isImport(c.lead) ? { i: 'user', a: 'Imported from ' + (c.lead.source && c.lead.source !== 'import' ? c.lead.source.replace(/-/g, ' ').replace(/^./, x => x.toUpperCase()) : 'a host list'), b: when(c.at, true) + ' · Not in touch with us yet', at: c.at } : { i: 'mail', a: c.title, b: when(c.at, true) + ' · ' + CH[c.ch].label + ' (inbound)', at: c.at }] : []).concat(mails.map(m => ({ i: 'sent', a: m.subject || 'Email', b: when(+m.created_at, true) + ' · Email (outbound)', at: +m.created_at })))
      .concat(c && c.followUp ? [{ i: 'cal', a: 'Follow-up', b: c.followUp + ' · Event', at: Date.parse(c.followUp) }] : []).concat(c && (c.st.tags || []).length ? [{ i: 'tag', a: 'Tagged ' + c.st.tags.join(', '), b: 'System', at: 0 }] : []).sort((a, b) => b.at - a.at);
    const ctab = c || d.to ? '<div class="ct"><span class="bigav" style="--h:' + hue(c ? c.name : d.to) + '">' + E(initials(c && c.lead.name, d.to)) + '</span><div><b>' + E(c ? c.lead.name || c.email : d.to) + '</b><span>' + E(c ? c.d.business || c.d.company || human(c.kind) : 'Not in your contacts yet') + '</span></div><span class="sp"></span>' + (c ? '<a class="ib" href="/admin/inbox?c=' + c.id + '" title="Open in Unified Inbox">' + ic('ext') + '</a>' : '') + '</div>' +
      '<ul class="cinfo">' + '<li>' + ic('mail') + '<span>' + E(c ? c.email : d.to) + '</span></li>' + (c && c.phone ? '<li>' + ic('phone') + '<span>' + E(c.phone) + '</span></li>' : '') + (c && (c.d.business || c.d.company) ? '<li>' + ic('building') + '<span>' + E(c.d.business || c.d.company) + '</span></li>' : '') +
      (c ? '<li>' + ic('tag') + '<span class="tg t1">' + E((c.st.tags || [])[0] || 'Prospect') + '</span></li>' : '') + '</ul>' +
      '<div class="h4r"><h4>Communication timeline</h4><span class="pill">All</span></div><ul class="tl step">' + (tl.slice(0, 5).map(x => '<li><span class="tli">' + ic(x.i) + '</span><span><b>' + E(x.a) + '</b><em>' + E(x.b) + '</em></span></li>').join('') || '<li class="muted">Nothing yet.</li>') + '</ul>' +
      (c ? '<a class="vft" href="/admin/inbox?c=' + c.id + '&rt=activity">View full timeline ' + ic('arrow') + '</a>' : '')
      : '<div class="empty">' + ic('user', 'big') + '<b>No recipient yet</b><p>Pick someone from the inbox or type an address in To.</p></div>';
    const atab = sp.get('at') || 'recent';
    const assetsL = atab === 'templates' ? TPLS.slice(0, 6).map(t => '<li><span class="ficon doc">TPL</span><span><b>' + E(t.name) + '</b><em>' + E(t.cat) + '</em></span><a class="ib" href="' + qs({ tpl: t.key }) + '">' + ic('dots') + '</a></li>').join('')
      : ASSETS.slice(atab === 'shared' ? 3 : 0, atab === 'shared' ? 9 : 3).map(a => '<li><span class="ficon">PDF</span><span><b>' + E(a.title) + '</b><em>' + size(a.bytes) + ' · free guide</em></span><details class="dd"><summary class="ib">' + ic('dots') + '</summary><div class="menu right"><a href="#" data-attach-key="' + a.key + '">Add to this email</a><a href="/guides/' + a.file + '" target="_blank">Open</a></div></details></li>').join('');
    const right = '<section class="panel rp mrp"><nav class="rtabs">' + [['contact', 'Contact'], ['timeline', 'Timeline'], ['notes', 'Notes']].map(([k, l]) => '<a href="' + qs({ rt: k === 'contact' ? '' : k }) + '"' + (k === rt ? ' class="on"' : '') + '>' + l + '</a>').join('') + '</nav><div class="rbody">' +
      (rt === 'notes' ? (c ? '<form method="post" action="/admin/inbox/c/' + c.id + '/note" class="nform"><input type="hidden" name="back" value="/admin/inbox?c=' + c.id + '&rt=notes"><textarea name="text" placeholder="A private note for the team"></textarea><button class="btn sm primary">Add note</button></form><ul class="notes">' + ((c.st.notes || []).slice().reverse().map(n => '<li><p>' + E(n.text) + '</p><em>' + E(n.by) + ' · ' + E(when(n.at, true)) + '</em></li>').join('') || '<li class="muted">No notes yet.</li>') + '</ul>' : '<p class="muted">Notes are kept on contacts. Pick one from the inbox.</p>')
        : rt === 'timeline' ? '<ul class="tl step">' + (tl.map(x => '<li><span class="tli">' + ic(x.i) + '</span><span><b>' + E(x.a) + '</b><em>' + E(x.b) + '</em></span></li>').join('') || '<li class="muted">Nothing yet.</li>') + '</ul>' : ctab) +
      '</div><div class="assets"><div class="h4r"><h4>Attachments &amp; assets</h4><a class="btn sm ghost" href="#" data-attach>' + ic('plus') + '<span>Add</span></a></div><nav class="atabs">' + [['recent', 'Recent'], ['shared', 'Shared'], ['templates', 'Templates']].map(([k, l]) => '<a href="' + qs({ at: k === 'recent' ? '' : k }) + '"' + (k === atab ? ' class="on"' : '') + '>' + l + '</a>').join('') + '</nav><ul class="files">' + assetsL + '</ul></div></section>';

    const menus = [['Mail', [['New message', '/admin/mail?new=1'], ['Inbox', '/admin/mail'], ['Unified Inbox', '/admin/inbox']]], ['File', [['New message', '/admin/mail?new=1'], ['Drafts', '/admin/mail?f=drafts'], ['Download leads (CSV)', '/admin/hosts/export.csv']]],
      ['Edit', [['Templates', '/admin/mail?tab=template'], ['Builder', '/admin/mail?tab=builder']]], ['View', [['Inbox', '/admin/mail'], ['Sent', '/admin/mail?f=sent'], ['Scheduled', '/admin/mail?f=scheduled'], ['Archive', '/admin/mail?f=archive']]],
      ['Go', [['Team overview', '/admin'], ['Contacts', '/admin/contacts'], ['Sales today', '/admin/sales'], ['Users', '/admin/hosts']]], ['Tools', [['Email templates', '/admin/emails'], ['Email campaigns', '/admin/campaigns'], ['Sales flows', '/admin/flows'], ['Email sending', '/admin/sending']]],
      ['Teams', TEAMS.map(([k, l]) => [l, '/admin/mail?f=team-' + k])], ['Window', [['Unified Inbox', '/admin/inbox'], ['Mail', '/admin/mail']]], ['Help', [['Email the team', 'mailto:' + cfg.company.support], ['Email sending status', '/admin/sending']]]];
    const topLeft = '<nav class="menus">' + menus.map(([l, L]) => '<details class="dd"><summary' + (l === 'Mail' ? ' class="on"' : '') + '>' + l + '</summary><div class="menu">' + L.map(([a, h]) => '<a href="' + E(h) + '">' + E(a) + '</a>').join('') + '</div></details>').join('') + '</nav>';
    const body = tabs + '<div class="mcols">' + listH + composer + preview + right + '</div>';
    const html = frame({ title: 'Mail', cls: 'mail', me: who.email, meName: who.name, q: sp.get('q') || '', searchAction: '/admin/mail', searchPh: 'Search BookingBooster...', kFirst: true, dot: inboxL.some(c => c.unread), topLeft, side, body, note, bad,
      js: 'window.MAIL=1;window.PREVIEW_ON=' + (sentSel ? 0 : 1) + ';' });
    return send(res, 200, html, 'text/html; charset=utf-8', { 'cache-control': 'no-store' });
  }

  function draftFrom(f, old) {
    const at = f.at ? Date.parse(f.at + ':00Z') : 0;
    // datetime-local is UK wall time: adjust by London's offset on that day
    const off = at ? (new Date(at).toLocaleString('en-GB', { timeZone: TZ, timeZoneName: 'shortOffset' }).match(/GMT([+-]\d+)?/) || [])[1] : 0;
    return Object.assign({}, old || {}, { from: fromOk(f.from), to: String(f.to || '').trim().slice(0, 200), toName: String(f.toName || '').slice(0, 120), cc: String(f.cc || '').slice(0, 400), subject: String(f.subject || '').slice(0, 200), heading: String(f.heading || '').slice(0, 200),
      body: clean(f.body), button: String(f.button || '').slice(0, 60), url: String(f.url || '').slice(0, 500), style: f.style === 'plain' ? 'plain' : 'designed', preview: String(f.preview || '').slice(0, 200), tpl: String(f.tpl || '').slice(0, 40),
      attach: String(f.attach || '').split(',').filter(k => ASSETS.some(a => a.key === k)), approval: f.approval === '1', updated: now(), _at: at ? at - (+off || 0) * 3600e3 : 0 });
  }
  async function mailPost(req, res, p) {
    const who = await me(req), by = String(who.email || '').toLowerCase();
    const sm = p.match(/^\/admin\/mail\/star\/(\d+)$/);
    if (sm) { const s = await kvJ('inbox:c:' + sm[1]); await setState(sm[1], { star: !s.star }); return redirect(res, '/admin/mail'); }
    if (p === '/admin/mail/preview') {
      const f = await jsonBody(req, 2e5); const d = draftFrom(f);
      const c = d.to ? await contactFor(d.to) : null;
      const r = emailHtml(d, vars(c, { first_name: firstName(d.toName || (c && c.lead.name)) || 'there' }));
      return json(res, { html: r.html, subject: r.subject });
    }
    if (p !== '/admin/mail/save') return false;
    const f = await formBody(req), id = /^[a-z0-9]{4,20}$/.test(f.id || '') ? f.id : '';
    const old = id ? await kvJ('mail:draft:' + id) : null, d = draftFrom(f, old), act = f.act || 'save';
    const keep = async () => { const k = id || newId(); delete d._at; await kvPut('mail:draft:' + k, d); return k; };
    const back = (k, note, bad) => redirect(res, '/admin/mail?' + (k ? 'd=' + k + '&' : '') + (bad ? 'err=' : 'note=') + encodeURIComponent(note));
    const c = d.to ? await contactFor(d.to) : null;
    const render = to => emailHtml(d, vars(c, { first_name: firstName(d.toName || (c && c.lead.name)) || 'there', email: to }));
    if (act === 'savetpl') { const k = newId(); await kvPut('mail:tpl:' + k, { name: d.subject ? d.subject.slice(0, 40) : 'My template', subject: d.subject, heading: d.heading, body: d.body, button: d.button, url: d.url }); const kk = await keep(); return back(kk, 'Saved to My templates.'); }
    if (act === 'trash' && id) { await kvPut('mail:draft:' + id, Object.assign(d, { trashed: now(), sendAt: 0 })); return redirect(res, '/admin/mail?f=trash&note=' + encodeURIComponent('Draft moved to Trash.')); }
    if (act === 'restore' && id) { delete d.trashed; await kvPut('mail:draft:' + id, d); return back(id, 'Draft restored.'); }
    if (act === 'test') {
      const r = render(by); const k = await keep();
      const s = await sendTeamEmail({ to: by, from: d.from, subject: '[Test] ' + r.subject, html: r.html, text: r.text, by, kind: 'test', self: true });
      await kvPut('mail:draft:' + k, Object.assign(d, { tested: now() }));
      return back(k, s.ok ? (cfg.email.provider ? 'Test sent to ' + by + '.' : 'Test saved to the outbox. Email sending is off, so it was not delivered.') : 'Test not sent: ' + s.error, !s.ok);
    }
    if (act === 'schedule') {
      const at = d._at; if (!at || at < now() + 60e3) { const k = await keep(); return back(k, 'Pick a time at least a minute from now.', true); }
      const rs = await reach(d.to); if (!rs.ok) { const k = await keep(); return back(k, 'Not scheduled: ' + rs.error, true); }
      d.sendAt = at; d.scheduledBy = by; const k = await keep(); return back(k, 'Scheduled for ' + when(at, true) + '.');
    }
    if (act === 'unschedule') { d.sendAt = 0; const k = await keep(); return back(k, 'Schedule cancelled. It is a draft again.'); }
    if (act === 'send') {
      if (d.approval) { d.approvalBy = by; const k = await keep(); return back(k, 'Saved for approval. Another team member can open it from Drafts, switch off Request approval and send.'); }
      const r = render(d.to); const s = await sendTeamEmail({ to: d.to, from: d.from, cc: d.cc, subject: r.subject, html: r.html, text: r.text, by, convoId: c ? c.id : '', kind: 'mail' });
      if (s.deferred) { d.sendAt = now() + 30 * 60e3; d.scheduledBy = by; d.waiting = s.error; const k = await keep(); return back(k, 'Queued, not sent yet. ' + s.error + ' It will go from the sales mailbox as soon as it is allowed. You can see it in Scheduled.'); }
      if (!s.ok) { const k = await keep(); return back(k, (s.blocked ? 'Not sent. ' : 'Not sent: ') + s.error, true); }
      if (id) await q.kvDel.run('mail:draft:' + id);
      return redirect(res, '/admin/mail?f=sent&note=' + encodeURIComponent(s.via === 'sales' ? 'Sent to ' + d.to + ' from the sales mailbox ' + s.mailbox + '.' : cfg.email.provider ? 'Sent to ' + d.to + '.' : 'Saved to the outbox. Email sending is off, so it was not delivered.'));
    }
    const k = await keep(); return back(k, 'Draft saved.');
  }

  // Scheduled emails go out from the background tick.
  async function run(t) {
    let n = 0;
    for (const d of await drafts()) {
      if (!d.sendAt || d.trashed || d.sendAt > t) continue;
      await kvPut('mail:draft:' + d.id, Object.assign({}, d, { sendAt: 0, sending: t })); // claim it first so a second tick does not send twice
      const c = await contactFor(d.to);
      const r = emailHtml(d, vars(c, { first_name: firstName(d.toName || (c && c.lead.name)) || 'there', email: d.to }));
      const s = await sendTeamEmail({ to: d.to, from: d.from, cc: d.cc, subject: r.subject, html: r.html, text: r.text, by: d.scheduledBy || 'schedule', convoId: c ? c.id : '', kind: 'scheduled' });
      if (s.ok) { await q.kvDel.run('mail:draft:' + d.id); n++; }
      else if (s.deferred) await kvPut('mail:draft:' + d.id, Object.assign({}, d, { sendAt: t + 30 * 60e3, waiting: s.error })); // the sales mailbox is outside its hours or limit: try again later
      else await kvPut('mail:draft:' + d.id, Object.assign({}, d, { sendAt: 0, error: s.error }));
    }
    return n;
  }

  async function route(req, res, p, m, u) {
    const note = u.searchParams.get('note') || '', err = u.searchParams.get('err') || '';
    if (p === '/admin/inbox' && m === 'GET') return inboxPage(req, res, u, err || note, !!err);
    if (p === '/admin/mail' && m === 'GET') return mailPage(req, res, u, err || note, !!err);
    if (p.startsWith('/admin/inbox/c/')) return inboxPost(req, res, p, u);
    if (p === '/admin/mail/run' && m === 'POST' && cfg.testClock) { const j = await jsonBody(req, 1e3); return json(res, { sent: await run(+j.at || now()) }); } // test servers only
    if (p.startsWith('/admin/mail/') && m === 'POST') return mailPost(req, res, p);
    return false;
  }
  return { route, run, status, emailHtml, TEMPLATES, clean };
};

/* ---------- styles (to the design) ---------- */
const CSS = `
*{box-sizing:border-box}html,body{height:100%}[hidden]{display:none!important}
body{margin:0;font:13px/1.45 Inter,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111A33;background:#F3F5FA;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}button,input,select,textarea{font:inherit;color:inherit}
.i{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}.i.big{width:26px;height:26px}.i.tiny{width:12px;height:12px}
.top{height:56px;background:#0C1735;color:#fff;display:flex;align-items:center;gap:14px;padding:0 18px 0 16px;position:sticky;top:0;z-index:30}
.brand{display:flex;align-items:center;gap:9px;font:700 21px/1 Inter;letter-spacing:-.6px}.bbm{width:30px;height:30px;flex:none}.brand span{margin-right:4px}
.connect{background:#2B5CF6;color:#fff;font-weight:700;font-size:16px;padding:7px 12px;border-radius:7px}
.tsearch{flex:0 1 600px;margin:0 auto;display:flex;align-items:center;gap:10px;height:38px;border:1px solid #3A4A78;border-radius:9px;padding:0 12px;background:#0F1C40;color:#C9D1E8}
.tsearch input{flex:1;background:none;border:0;outline:0;color:#fff;font-size:14px}.tsearch input::placeholder{color:#C9D1E8}
.tsearch kbd{font:500 13px Inter;color:#C9D1E8}
.mail .tsearch{flex:0 1 310px;margin:0 22px 0 auto;background:#16244A}.mail .tsearch kbd{color:#fff}
.tright{display:flex;align-items:center;gap:6px}
.aia{display:flex;align-items:center;gap:8px;border:1px solid #3A4A78;background:#1A2852;border-radius:8px;padding:7px 14px;font-weight:600;margin-right:12px}
.tib{position:relative;width:38px;height:38px;display:grid;place-items:center;border-radius:8px;color:#fff}.tib .i{width:21px;height:21px}.tib:hover{background:#1A2852}
.tib .dot{position:absolute;top:8px;right:9px;width:7px;height:7px;border-radius:50%;background:#FF5A5F}
details.me{position:relative;margin-left:6px}details.me summary{list-style:none;display:flex;align-items:center;gap:9px;cursor:pointer;font-weight:500}details summary::-webkit-details-marker{display:none}
.av{width:34px;height:34px;border-radius:50%;background:#2B5CF6;display:grid;place-items:center;font-weight:600;font-size:14px}
details.me .menu{right:0;left:auto;top:44px;color:#111A33}
.menu{position:absolute;z-index:40;top:calc(100% + 6px);left:0;min-width:220px;background:#fff;border:1px solid #E3E7F0;border-radius:10px;box-shadow:0 12px 32px rgba(12,23,53,.16);padding:6px;display:grid}
.menu.right{left:auto;right:0}.menu.up{top:auto;bottom:calc(100% + 6px)}.menu.pad{padding:12px;gap:10px;min-width:260px}
.menu a,.menu button,.menu>span{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:7px;border:0;background:none;text-align:left;cursor:pointer;font-size:13.5px;white-space:nowrap}
.menu a:hover,.menu button:hover{background:#F1F4FB}.menu a.on{background:#EEF3FF;color:#1F46D8;font-weight:600}.menu a.on .i{margin-left:auto;color:#2B5CF6}
.menu .dis{opacity:.55;cursor:not-allowed}.menu .dis small{margin-left:auto;font-size:11.5px;color:#7A8297}.menu small{margin-left:auto;color:#7A8297;font-size:11.5px;padding-left:12px}.menu form{display:contents}.menu>b{padding:6px 10px;font-size:12px;color:#5B6478}
details.dd{position:relative}details.dd>summary{list-style:none;cursor:pointer}
.wrap{display:flex;min-height:calc(100vh - 56px)}
.side{width:226px;flex:none;background:#0E1A3B;color:#E6EBF7;display:flex;flex-direction:column;position:sticky;top:56px;height:calc(100vh - 56px);overflow:auto}
.mail .side{width:214px}
.sbiz{display:flex;gap:12px;align-items:center;padding:18px 16px 14px;border-bottom:1px solid #22305A;color:#fff}.sbiz b{display:block;font-size:13.5px}.sbiz em{font-style:normal;font-size:12.5px;color:#B9C3DE}
.mail .sbiz{border:0;padding:14px 12px 12px}.mail .sbiz .i.big{background:#1E2C55;border-radius:8px;padding:5px;width:32px;height:32px}
.newmsg{margin:2px 12px 12px;background:#2B5CF6;color:#fff;border-radius:8px;height:38px;display:flex;align-items:center;justify-content:center;gap:8px;font-weight:600}
.snav{display:grid;gap:1px;padding:10px 12px}.snav a,.tgrp summary{display:flex;align-items:center;gap:12px;padding:7.5px 10px;border-radius:7px;color:#E6EBF7;font-size:14px}
.mail .snav{padding:0 10px}.mail .snav a,.mail .tgrp summary{padding:5px 10px;font-size:13px}.mail .snav .i{width:17px;height:17px}
.snav a:hover{background:#18264D}.snav a.on{background:#22335F;color:#fff;font-weight:500}.snav .i{width:19px;height:19px;color:#D5DCEE}
.snav .badge{margin-left:auto;background:#2B5CF6;color:#fff;font-style:normal;font-size:12px;font-weight:600;padding:1px 8px;border-radius:9px}
.mail .snav .badge{background:none;color:#fff}.mail .snav a.on .badge{background:#2B5CF6}
.snav hr{border:0;border-top:1px solid #22305A;margin:10px 0}.snav .sgrp{margin:12px 10px 4px;font-size:13.5px;color:#E6EBF7}
.tgrp{display:grid;gap:1px}.tgrp summary{cursor:pointer}.tgrp summary .i:last-child{margin-left:auto;width:14px}.tgrp>a{padding-left:20px!important}
.sfoot{margin-top:auto;position:relative;height:170px;overflow:hidden}.sfoot img{width:100%;height:100%;object-fit:cover;display:block}
.sfoot p{position:absolute;left:0;right:0;bottom:12px;margin:0;text-align:center;font-weight:600;font-size:13.5px;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.mail .sfoot p{display:none}
.main{flex:1;min-width:0;padding:16px 14px 14px 14px}
.flash{background:#E7F6EE;color:#14774A;border-radius:9px;padding:9px 14px;font-weight:600;margin-bottom:12px}.flash.bad{background:#FDECEC;color:#B4232A}
.ihead{display:flex;gap:16px;align-items:center;justify-content:space-between;margin:-4px 0 6px}
.ihead h1{margin:0;font-size:28px;letter-spacing:-.7px;font-weight:800}.ihead p{margin:2px 0 0;color:#3C465E;font-size:13.5px;white-space:nowrap}.ihead>div:first-child{flex:none}
.tiles{display:flex;gap:6px;flex-wrap:nowrap;justify-content:flex-end;flex:1;min-width:0}.tile svg{width:25px;height:25px;flex:none}.tile{flex:none}
.tile{display:flex;align-items:center;gap:8px;background:#fff;border:1px solid #E3E7F0;border-radius:10px;padding:7px 10px 7px 9px;min-width:0;box-shadow:0 1px 2px rgba(12,23,53,.04)}
.tile em{display:block;font-style:normal;font-size:11px;font-weight:600;white-space:nowrap}.tile b{display:block;font-size:17px;line-height:1.1}.tile.off{opacity:.62}
.tile.on{border:2px solid #2B5CF6;padding:6px 9px 6px 8px}.tile.all{min-width:90px;justify-content:center}.tile.all span{text-align:left}
.tabs{display:flex;gap:4px;border-bottom:1px solid #E3E7F0;margin:0 -14px 12px;padding:0 14px}
.tabs a{display:flex;align-items:center;gap:8px;padding:9px 18px 11px;color:#1F2740;font-weight:500;border-bottom:3px solid transparent;margin-bottom:-1px}
.tabs a{font-size:13.5px}.tabs a.on{color:#2B5CF6;border-color:#2B5CF6;font-weight:600}.tabs .chip{font-style:normal;background:#EEF1F7;border-radius:9px;font-size:12px;padding:1px 8px;font-weight:600}
.cols{display:grid;grid-template-columns:186px 262px minmax(420px,1fr) 396px;gap:12px;align-items:start}
.panel{background:#fff;border:1px solid #E3E7F0;border-radius:12px}
.chp{padding:12px 10px}.grp summary{display:flex;align-items:center;justify-content:space-between;padding:2px 6px 10px;cursor:pointer;font-size:15px}
.cb{display:flex;align-items:center;gap:9px;padding:6px 8px;border-radius:7px;cursor:pointer;font-size:13px;white-space:nowrap}.cb input{width:17px;height:17px;accent-color:#2B5CF6;margin:0}
.cb.all{background:#EEF3FF;font-weight:500}.cb i{margin-left:auto;font-style:normal;color:#1F2740;font-size:13.5px}.cb span{flex:1}
.grp+.grp{border-top:1px solid #EEF1F7;margin-top:8px;padding-top:12px}.fl{display:grid;gap:4px;margin:6px 0 10px;font-size:12.5px;color:#5B6478}
.fl input,.fl select,.fl textarea{border:1px solid #D9DEEA;border-radius:8px;padding:8px 10px;font-size:14px;color:#111A33;background:#fff;width:100%}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:38px;padding:0 15px;border-radius:8px;border:1px solid #D9DEEA;background:#fff;font-weight:600;cursor:pointer;white-space:nowrap}
.btn.sm{height:32px;padding:0 11px;font-size:13.5px}.btn.primary{background:#2B5CF6;border-color:#2B5CF6;color:#fff}.btn.primary:disabled{opacity:.5;cursor:not-allowed}
.btn.ghost{background:#fff}.btn.ai{color:#2B5CF6;border-color:#DCE4FF;background:#F4F7FF}
.split{display:inline-flex;position:relative}.split>.btn:first-child{border-radius:8px 0 0 8px}.split .caret{border-radius:0 8px 8px 0;padding:0 8px;border-left:1px solid rgba(255,255,255,.35)}.split .menu{display:none}.split .menu.open{display:grid}
.ib{width:32px;height:32px;display:inline-grid;place-items:center;border-radius:7px;border:0;background:none;cursor:pointer;color:#3C465E}.ib:hover{background:#F1F4FB}.ib.dis{opacity:.35}
.ib .i{width:19px;height:19px}
.ph{display:flex;align-items:center;gap:8px;padding:14px 14px 6px 16px}.ph b{font-size:15px}.pha{margin-left:auto;display:flex;gap:2px}.ph2{padding:0 10px 4px}
.clist{display:flex;flex-direction:column;min-height:640px}.clist .rows{flex:1}
.crow{display:grid;grid-template-columns:8px 40px minmax(0,1fr);gap:6px;align-items:start;padding:10px 10px 10px 6px;border-top:1px solid #EEF1F7;position:relative}
.crow:hover{background:#F8FAFE}.crow.on{background:#EEF3FF}.ud{width:7px;height:7px;border-radius:50%;margin-top:16px}.new .ud{background:#2B5CF6}
.cav{width:38px;height:38px;border-radius:50%;background:#F1F4FB;display:grid;place-items:center;border:1px solid #E3E7F0}
.cm{min-width:0;display:grid;gap:1px}.cm>span{min-width:0;overflow:hidden}.cm .l1{display:flex;gap:6px}.cm b{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cm time{margin-left:auto;font-size:12.5px;color:#3C465E;white-space:nowrap}
.cm .l2{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#1F2740}.cm .l3{font-size:11.5px;color:#5B6478;display:flex;align-items:center;gap:6px;white-space:nowrap}
.l3t{min-width:0;overflow:hidden;text-overflow:ellipsis}.newp{flex:none;font-style:normal;background:#E2EAFF;color:#2B5CF6;font-weight:600;font-size:11px;padding:0 7px;border-radius:5px;margin-left:auto}
.stf{margin:0;align-self:end}.crow .stf{position:absolute;right:10px;top:31px}.crow .cm .l2{padding-right:22px}.star{border:0;background:none;padding:0;cursor:pointer;color:#5B6478;display:grid}.star .i{width:17px;height:17px}.star.on{color:#F5B400}.star.on .i{fill:#F5B400}
.pager{display:flex;justify-content:space-between;align-items:center;padding:10px 14px 12px 18px;border-top:1px solid #EEF1F7;font-size:13.5px}.pager>span:last-child{display:flex;gap:10px}
.empty{display:grid;justify-items:center;text-align:center;gap:6px;padding:40px 20px;color:#5B6478}.empty b{color:#111A33;font-size:15px}.empty p{margin:0;max-width:280px}.empty.tall{padding:140px 20px}
.thread{display:flex;flex-direction:column;min-height:700px}
.th{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid #EEF1F7}.th h2{margin:0;font-size:17px;letter-spacing:-.2px}.th p{margin:0;font-size:13px;color:#3C465E}.th form{margin:0}
.thm{width:34px;height:34px;display:grid;place-items:center}.sp{flex:1}
.msgs{padding:14px 14px 6px;display:grid;gap:12px;align-content:start}
.msg{display:grid;grid-template-columns:36px 1fr;gap:10px}.mav{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:600;font-size:13px;background:hsl(var(--h,220) 45% 90%);color:hsl(var(--h,220) 45% 28%)}
.mav.bb{background:#E2EAFF;color:#2B5CF6}.mb{background:#F4F6FA;border-radius:10px;padding:10px 14px 12px}.mh{display:flex;align-items:center;gap:6px;font-size:13px;margin-bottom:8px}.mh b{font-size:13.5px}.mh span{color:#3C465E}.mch{margin-left:auto}
.mt{font-size:13.5px;line-height:1.55;color:#1B2440;white-space:normal;overflow-wrap:anywhere}.msub{font-weight:600;font-size:13.5px;margin:-2px 0 6px}
.msg.out .mb{background:#fff;border:1px solid #E3E7F0}.msg.draft .mb{border:1px solid #9DB4FF;background:#fff}
.pill{display:inline-flex;align-items:center;gap:4px;font-style:normal;font-size:12px;font-weight:600;padding:2px 9px;border-radius:6px;background:#EEF1F7;color:#3C465E}
.pill.info{background:#E2EAFF;color:#2B5CF6}.pill.good{background:#E3F6EB;color:#11834D}.pill.warn{background:#FFF3D6;color:#9A6200}.pill.bad{background:#FDECEC;color:#B4232A}.pill .i{width:14px;height:14px}
.composer{margin:auto 14px 14px;border:1px solid #E3E7F0;border-radius:10px}
.ctools{display:flex;align-items:center;gap:5px;padding:8px 8px;border-bottom:1px solid #EEF1F7}
.ctools>details>summary{display:flex;align-items:center;gap:6px;border:1px solid #D9DEEA;border-radius:7px;padding:4px 8px;font-size:12px;background:#fff;white-space:nowrap}.ctools .i{width:16px;height:16px}.ctools .ib{width:26px;height:28px;flex:none}
.chsel>summary b{font-weight:600}.chsel .menu{min-width:270px}
.fmt{display:flex;gap:2px;padding:4px 8px}.composer textarea{width:100%;min-height:110px;border:0;outline:0;resize:vertical;padding:6px 14px;font-size:14px}
.cfoot{display:flex;gap:8px;align-items:center;padding:8px 10px;border-top:1px solid #EEF1F7}
.rcol{display:grid;gap:12px}
.rtabs{display:flex;gap:4px;border-bottom:1px solid #EEF1F7;padding:0 14px}.rtabs{gap:14px!important}.rtabs a{padding:12px 4px;font-weight:500;border-bottom:3px solid transparent;margin-bottom:-1px;font-size:13.5px;white-space:nowrap}.rtabs a.on{color:#2B5CF6;border-color:#2B5CF6;font-weight:600}
.rbody{padding:14px 16px}
.ct{display:flex;gap:14px;align-items:center}.bigav{width:56px;height:56px;border-radius:50%;display:grid;place-items:center;font-size:20px;font-weight:600;background:hsl(var(--h,220) 40% 92%);color:hsl(var(--h,220) 45% 26%);flex:none}
.ct b{display:block;font-size:15.5px}.ct div>span{display:block;font-size:13px;color:#1F2740}.ct .cmk{align-self:start}
.cinfo{list-style:none;padding:0;margin:12px 0 10px;display:grid;gap:8px}.cinfo li{display:flex;gap:12px;align-items:center;font-size:13.5px}.cinfo .i{color:#3C465E}.cinfo .lnk{color:#1F46D8;font-weight:600}
.tagl{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px}.tg{display:inline-block;padding:4px 14px;border-radius:7px;font-weight:600;font-size:13px}.tg.t0{background:#E2EAFF;color:#2B5CF6}.tg.t1{background:#EDE6FF;color:#6A3DE8}.tg.t2{background:#E3F6EB;color:#11834D}
.mrp .tg.t1{background:#E3F6EB;color:#11834D;padding:2px 10px}
h4{margin:0 0 8px;font-size:14.5px}.rbody h4{padding-top:12px;border-top:1px solid #EEF1F7}
.tl{list-style:none;padding:0;margin:0 0 6px;display:grid;gap:4px}.tl li{display:grid;grid-template-columns:32px 1fr;gap:10px;align-items:start;padding:4px 0}.tl li+li{border-top:1px solid #F1F3F8;padding-top:8px}
.tli{width:30px;height:30px;display:grid;place-items:center;color:#3C465E}.tl b{display:block;font-size:13px}.tl em{font-style:normal;font-size:12.5px;color:#3C465E}
.about{display:flex;gap:12px;align-items:start}.about p{margin:0;font-size:13.5px}.muted{color:#5B6478;font-size:13px}
.integ{padding:14px 16px}.ih{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px}.ih b{font-size:16px}
.ig{display:flex;justify-content:space-between}.igc{display:grid;justify-items:center;gap:10px}.igm{width:42px;height:42px;border:1px solid #E3E7F0;border-radius:10px;display:grid;place-items:center}
.st{width:19px;height:19px;border-radius:50%;display:grid;place-items:center;font-style:normal;font-weight:800;font-size:12px;color:#fff}.st .i{width:12px;height:12px;stroke-width:3}.st.on{background:#12A150}.st.wait{background:#E8A400}.st.off{background:#C7CDDA}
.ip{margin:14px 0 6px;font-size:13px;color:#3C465E}.manage{display:flex;justify-content:flex-end;align-items:center;gap:6px;color:#1F46D8;font-weight:600;font-size:14px}
.nform{display:grid;gap:8px;margin-bottom:12px}.nform textarea{border:1px solid #D9DEEA;border-radius:8px;padding:8px 10px;min-height:70px}.nform .btn{justify-self:end}
.notes{list-style:none;padding:0;margin:0;display:grid;gap:10px}.notes li{background:#FFF9E8;border-radius:8px;padding:10px 12px}.notes p{margin:0 0 4px}.notes em{font-style:normal;font-size:12px;color:#5B6478}
.aisum p{margin:0 0 6px}.aisum em{display:block;font-style:normal;font-size:12px;color:#5B6478;margin-bottom:10px}
/* mail */
.menus{display:flex;gap:2px;margin-left:24px}.menus summary{padding:7px 11px;border-radius:7px;font-size:14px;color:#fff}.menus summary:hover,.menus details[open] summary{background:#1A2852}.menus .menu{color:#111A33}
.mail .main{padding:0}.wtabs{display:flex;align-items:end;gap:2px;padding:10px 12px 0;border-bottom:1px solid #E3E7F0;background:#F3F5FA}
.wt{display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:9px 9px 0 0;font-weight:500;font-size:14px;min-width:150px;color:#1F2740;border:1px solid transparent;border-bottom:0}
.wt.on{background:#fff;border-color:#E3E7F0;font-weight:700;margin-bottom:-1px;padding-bottom:10px}.wt .x{margin-left:auto;display:grid;color:#5B6478}.wt .x .i{width:15px;height:15px}.wt.add{min-width:0;padding:9px}
.mcols{display:grid;grid-template-columns:304px minmax(470px,1fr) 300px 250px;gap:12px;padding:12px;align-items:start}
.mlist{min-height:780px}.mlist .ph{padding:12px 12px 8px}.selall input{width:17px;height:17px;margin:0 6px 0 2px}.mlist h5{margin:0;padding:10px 16px 6px;font-size:14px;font-weight:500;color:#1F2740}
.mrow{display:grid;grid-template-columns:8px 38px minmax(0,1fr) 20px;gap:8px;padding:9px 10px 9px 6px;align-items:start;border-radius:0}.mrow:hover{background:#F8FAFE}.mrow.on{background:#EEF3FF}
.mrow .mav{width:36px;height:36px;font-size:13px}.mrow .mav.bb{background:none}.mrow .mav.bb .bbm{width:36px;height:36px}
.mm{min-width:0;display:grid;gap:1px}.mm .l1{display:flex;align-items:baseline;gap:2px;white-space:nowrap;overflow:hidden}.mm .l1 b{font-size:13px;flex:none;max-width:60%;overflow:hidden;text-overflow:ellipsis}.mm .l1 small{font-size:12px;min-width:0;color:#1F2740;overflow:hidden;text-overflow:ellipsis}.mm time{margin-left:auto;font-size:12px;color:#3C465E;padding-left:6px}
.mm .l2{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.mm .l3{font-size:12px;color:#5B6478;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mrow .star{align-self:center;margin-top:6px}.pdf,.ficon{width:30px;height:36px;border-radius:6px;background:#FDECEC;color:#E5484D;display:grid;place-items:center;font-weight:800;font-size:10.5px}.ficon.doc{background:#E2EAFF;color:#2B5CF6}
.comp{position:relative}.ch2{display:flex;align-items:center;gap:8px;padding:10px 14px 8px}.ch2 b{font-size:15px}.ch2 .dd>summary.btn{display:inline-flex}
.frow{display:grid;grid-template-columns:62px 1fr;align-items:center;gap:8px;padding:3px 14px}.frow>span{font-size:13px;color:#1F2740}
.frow select,.frow input{height:34px;border:1px solid #D9DEEA;border-radius:8px;padding:0 10px;background:#fff;width:100%}.frow select{max-width:340px}
.tobox{display:flex;align-items:center;gap:8px;height:34px;border:1px solid #D9DEEA;border-radius:8px;padding:0 10px}.tobox input{border:0!important;height:32px!important;padding:0!important;flex:1;outline:0}
.tobox a{color:#2B5CF6;font-size:13px}.chipn{background:#EEF1F7;border-radius:6px;padding:2px 8px;font-size:12.5px;white-space:nowrap}
.mtabs{display:flex;gap:6px;padding:4px 14px 0;border-bottom:1px solid #EEF1F7;margin-top:4px}.mtabs a{padding:8px 16px;border-bottom:3px solid transparent;margin-bottom:-1px;font-weight:500}.mtabs a.on{color:#2B5CF6;border-color:#2B5CF6;font-weight:600}
.trow{display:flex;align-items:center;gap:12px;padding:8px 14px 2px}.trow>span{font-size:13.5px}.tsel>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;min-width:240px;height:34px;border:1px solid #D9DEEA;border-radius:8px;padding:0 10px;font-size:13.5px}
.trow .dd>summary.btn{display:inline-flex}.tb{display:flex;align-items:center;gap:1px;padding:4px 12px;flex-wrap:nowrap}.tb select{height:32px;border:1px solid #D9DEEA;border-radius:7px;padding:0 8px;margin-right:12px;min-width:104px}
.cwrap{padding:4px 14px 10px}.canvas{border:1px solid #E3E7F0;border-radius:10px;overflow:hidden;max-height:272px;overflow-y:auto}
.chead img{display:block;width:100%;height:96px;object-fit:cover;object-position:0 30%}.canvas.plain .chead,.canvas.plain h1,.canvas.plain .bar{display:none}
.cbody{padding:18px 30px 14px}.cbody h1{margin:0 0 10px;font-size:28px;line-height:1.08;letter-spacing:-.7px;font-weight:800;color:#0E1A3B;outline:0}.cbody .bar{display:block;width:48px;height:4px;background:#2B5CF6;border-radius:2px;margin:0 0 18px}
#ebd{outline:0;font-size:13.5px;line-height:1.55}#ebd p{margin:0 0 10px}.cbtn span{display:inline-block;background:#2B5CF6;color:#fff;font-weight:600;padding:9px 18px;border-radius:8px}
.bld{padding:10px 14px;display:grid;gap:2px}
.atts{display:flex;gap:8px;flex-wrap:wrap;padding:0 14px 8px}.att{display:inline-flex;gap:8px;align-items:center;border:1px solid #E3E7F0;border-radius:8px;padding:5px 8px 5px 10px;font-size:13px}.att b{color:#E5484D;font-size:11px}.att a{display:grid}.att .i{width:14px;height:14px}
.tpls{border-top:1px solid #EEF1F7;padding:4px 10px 2px}.tpls nav{display:flex;gap:2px;align-items:center;padding:0 4px 6px}.tpls nav button{border:0;background:none;padding:6px 8px;font-size:12px;white-space:nowrap;cursor:pointer;border-bottom:2px solid transparent}.tpls nav button.on{color:#2B5CF6;border-color:#2B5CF6;font-weight:600}
.va{margin-left:auto;display:flex;gap:4px;align-items:center;color:#2B5CF6;font-size:12px;white-space:nowrap}.va .i{width:14px;height:14px}
.tcar{display:grid;grid-template-columns:24px 1fr 24px;align-items:center}.tcards{display:flex;gap:10px;overflow-x:auto;scroll-behavior:smooth;scrollbar-width:none;padding:2px}
.tcard{flex:none;width:94px;border:1px solid #E3E7F0;border-radius:9px;padding:4px;display:grid;gap:4px;align-content:start;text-align:center;font-size:11px;line-height:1.2;min-height:82px}.tcard.on{border:2px solid #2B5CF6;padding:4px}
.timg{display:block;height:40px;border-radius:5px;background:#0B1736 url(/email-img/night-cabin.jpg) 70% center/cover}
.mfoot{display:flex;align-items:center;gap:0;padding:8px 12px 10px;border-top:1px solid #EEF1F7;margin-top:6px}
.tog{display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;margin-right:2px;white-space:nowrap}.tog input{display:none}.tog i{width:34px;height:20px;border-radius:10px;background:#D9DEEA;position:relative;transition:.15s}.tog i::after{content:'';position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:#fff;transition:.15s}
.tog input:checked+i{background:#2B5CF6}.tog input:checked+i::after{left:17px}.mfoot .split .btn{margin-left:0}.mfoot .btn{margin-left:6px;height:36px;padding:0 12px}.mfoot .ib{width:27px}.mfoot .split .caret{padding:0 7px}
.assets-pop{position:absolute;left:60px;bottom:60px;max-height:320px;overflow:auto}.assets-pop .pdfi{color:#E5484D;font-size:10.5px}
.pv .ph{padding:12px 12px 6px 14px}.pvt{display:flex;align-items:center;gap:6px;padding:4px 12px 10px}.dv{width:38px;height:34px;border:1px solid #D9DEEA;border-radius:7px;background:#fff;display:grid;place-items:center;cursor:pointer}.dv.on{background:#E2EAFF;border-color:#9DB4FF;color:#2B5CF6}
.pvt select{height:34px;border:1px solid #D9DEEA;border-radius:7px;padding:0 8px;min-width:96px}
.pvbox{padding:0 10px 10px;display:flex;justify-content:center}.pvc{width:100%;border:1px solid #E3E7F0;border-radius:10px;overflow:hidden;transition:width .2s;background:#fff}
.gh{display:flex;align-items:center;gap:12px;padding:10px 12px;border-bottom:1px solid #EEF1F7;color:#3C465E}.gl{display:flex;align-items:center;gap:6px;font-size:15px;color:#3C465E}.gl b{font-weight:600}
.gs{display:flex;gap:8px;align-items:start;padding:12px 12px 4px}.gs h3{margin:0;font-size:16px;line-height:1.2;letter-spacing:-.2px;flex:1}
.gf{display:flex;align-items:center;gap:8px;padding:8px 12px}.gav .bbm{width:32px;height:32px}.gf b{display:block;font-size:13.5px}.gf small{display:flex;align-items:center;gap:2px;font-size:12px;color:#5B6478}.gf time{font-size:12.5px;color:#3C465E}
#pvf{width:100%;height:470px;border:0;display:block;background:#EEF1F7}.pvn{padding:0 14px 12px;margin:0}
.mrp .rbody{padding:12px 14px}.mrp .ct{gap:10px}.mrp .bigav{width:44px;height:44px;font-size:16px}.mrp .ct b{font-size:15px}.mrp .cinfo{gap:9px}.mrp .cinfo li{font-size:12px;overflow-wrap:anywhere}
.h4r{display:flex;align-items:center;justify-content:space-between;border-top:1px solid #EEF1F7;padding-top:12px;margin-top:4px}.h4r h4{border:0;padding:0;margin:0}.mrp .tl b{font-size:13px}.mrp .tl em{font-size:12px}.mrp .tl{margin-top:8px}
.vft{display:flex;justify-content:center;gap:6px;align-items:center;color:#2B5CF6;font-size:13px;font-weight:500}.vft .i{width:14px;height:14px}
.assets{padding:6px 14px 12px}.atabs{display:flex;gap:4px;border-bottom:1px solid #EEF1F7;margin:8px 0}.atabs a{padding:7px 10px;font-size:13.5px;border-bottom:3px solid transparent;margin-bottom:-1px}.atabs a.on{color:#2B5CF6;border-color:#2B5CF6;font-weight:600}
.files{list-style:none;padding:0;margin:0;display:grid;gap:10px}.files li{display:grid;grid-template-columns:32px minmax(0,1fr) 30px;gap:10px;align-items:center}.files li>span{min-width:0}.files b{display:block;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.files em{font-style:normal;font-size:12px;color:#5B6478}
/* closer to the design (pass 2) */
body{color:#0F1730}
.sbiz b{white-space:nowrap;font-size:13.5px}.sbiz{padding:16px 14px 14px}.sbiz .i.big{width:28px;height:28px}
.snav a,.tgrp summary{font-weight:500}
.inbox .snav{padding:8px 12px}.inbox .snav a{padding:7px 10px;font-size:14.5px}
.sfoot{height:250px}.sfoot img{object-position:center bottom}.sfoot::before{content:'';position:absolute;inset:0 0 auto;height:90px;background:linear-gradient(#0E1A3B,rgba(14,26,59,0))}
.sfoot p{bottom:18px;font-size:14px;font-weight:600}
.tile{padding:8px 9px 8px 8px;gap:7px;min-height:56px;border-radius:11px}.tile svg{width:27px;height:27px}.tile em{font-size:11.5px;font-weight:600;color:#0F1730}.tile b{font-size:19px;font-weight:700}
.tile.on{padding:7px 8px 7px 7px}.tile.all em{font-size:12px}.tile.off{opacity:1}
.tabs a{font-size:14px;font-weight:500;padding:11px 22px 13px;color:#0F1730}.tabs a .i{width:19px;height:19px}.tabs .chip{background:#E9EDF6;padding:1px 9px}
.ihead{margin-bottom:10px}.ihead p{font-size:13px}.tiles{gap:5px}.tile.all{min-width:84px}
.cav{border:0;width:38px;height:38px}.cav.c-email,.cav.c-chat{background:#EEF1F8}.cav.c-airbnb{background:#FFE9EC}.cav.c-instagram{background:#FDEBF3}.cav.c-messenger{background:#E8EEFF}.cav.c-whatsapp{background:#E4F7EA}
.cav.c-linkedin{background:#0A66C2}.cav.c-linkedin svg rect:first-child{fill:transparent}.cav.c-booking{background:#003580}.cav.c-booking svg rect:first-child{fill:transparent}
.crow{border-top:0;border-bottom:1px solid #EEF1F7;margin:0 6px;border-radius:0;padding:10px 8px 10px 2px}.crow.on{background:#EAF0FF;border-radius:9px;border-color:transparent}
.cm b{font-weight:700}.cm .l2{font-weight:500;color:#0F1730}.cm .l3{color:#3C465E}
.newp{border:1px solid #9DB4FF;background:#EAF0FF;border-radius:10px;padding:0 8px;font-size:11.5px}
.th .dd>summary.ib{border:1px solid #D9DEEA;width:34px;height:34px}.th .btn.sm{height:34px}
.mb{background:#EEF2FA}.msg.out .mb{background:#fff}.msg.draft .mb{background:#F7F9FF;border-color:#9DB4FF}
.cmk{display:grid;justify-items:end;gap:6px}.cmk .dd .ib{width:24px;height:24px}
.tg.t1{background:#EDE6FF;color:#6A3DE8}
.tl.step li{border:0!important;padding:0 0 10px;position:relative;grid-template-columns:34px 1fr}.tl.step li:not(:last-child)::before{content:'';position:absolute;left:16px;top:34px;bottom:-2px;width:1px;background:#D9DEEA}
.tl.step .tli{width:34px;height:34px;border-radius:50%;background:#EEF2FA;color:#1B2A5E}.tl.step .tli .i{width:17px;height:17px}
/* mail */
.mail .top{height:52px}.mail .wrap{min-height:calc(100vh - 52px)}.mail .side{top:52px;height:calc(100vh - 52px)}
.menus summary.on{font-weight:700}.menus{margin-left:20px}
.mail .sbiz{padding:12px 12px 10px}.mail .sbiz .i.big{width:30px;height:30px}.mail .sbiz b{font-size:13px}
.mail .snav a,.mail .tgrp summary{padding:4.5px 10px;font-size:13px}.mail .snav .sgrp{margin:10px 10px 2px;font-size:13px}
.mail .sfoot{height:180px}
.wtabs{padding:8px 10px 0}.wt{padding:8px 12px;min-width:170px}.wt.on{padding-bottom:9px}
.mcols{padding:8px;gap:8px;grid-template-columns:304px minmax(500px,1fr) 296px 252px}
.mav.lt{background:#E6ECFB;color:#1B2A5E;font-weight:700}
.mrow{border-bottom:1px solid #EEF1F7;padding:10px 10px 10px 6px}.mm .l1 b{font-weight:700}.mm .l2{font-weight:600;color:#0F1730}
.tochip{display:inline-flex;align-items:center;gap:4px;background:#E6ECFB;border-radius:14px;padding:2px 6px 2px 10px;font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;max-width:78%}.tochip span{overflow:hidden;text-overflow:ellipsis}.tochip a{display:grid}.tochip .i{width:13px;height:13px}
.tobox a[data-show]{margin-left:auto}.tobox a[data-show]+a{margin-left:0}
.pvs{width:100%;height:410px;overflow:hidden;position:relative;background:#EEF1F7}
#pvf{width:125%;height:512px;transform:scale(.8);transform-origin:0 0;position:absolute;left:0;top:0}
.pvbox{padding:0 10px 10px}.pv .pvn{padding-top:2px}
.mrp .cinfo li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}.mrp .cinfo li{font-size:12px}
.assets .h4r h4{white-space:nowrap;font-size:13.5px}.assets .btn.sm{height:28px;padding:0 9px;color:#2B5CF6;border-color:#C9D6FF;background:#F4F7FF}
.mrp .tl.step .tli{width:30px;height:30px}.mrp .tl.step li{grid-template-columns:30px 1fr}.mrp .tl.step li:not(:last-child)::before{left:14.5px;top:30px}
.canvas{max-height:290px}
@media (max-width:1500px){.cols{grid-template-columns:170px 250px minmax(360px,1fr) 340px}.mcols{grid-template-columns:280px minmax(420px,1fr) 290px}.mrp{grid-column:1/-1}}
@media (max-width:1200px){.cols{grid-template-columns:240px minmax(0,1fr)}.chp{display:none}.rcol{grid-column:1/-1}.tiles{display:none}.mcols{grid-template-columns:1fr}.menus{display:none}.side{display:none}}
`;

/* ---------- small client script: menus, editor, live preview ---------- */
const JS = `
(function(){
var $=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return [].slice.call((r||document).querySelectorAll(s))};
document.addEventListener('click',function(e){$$('details.dd[open],details.me[open]').forEach(function(d){if(!d.contains(e.target))d.removeAttribute('open')});
  var om=e.target.closest('[data-open-menu]');$$('.split .menu.open').forEach(function(m){if(!om||m.id!==om.dataset.openMenu)m.classList.remove('open')});if(om){e.preventDefault();$('#'+om.dataset.openMenu).classList.toggle('open')}});
document.addEventListener('keydown',function(e){if((e.metaKey||e.ctrlKey)&&e.key==='k'){var q=$('#tsq');if(q){e.preventDefault();q.focus()}}});
$$('a[data-post]').forEach(function(a){a.addEventListener('click',function(e){if(a.getAttribute('href')==='#')return e.preventDefault();e.preventDefault();var u=new URL(a.href),f=document.createElement('form');f.method='post';f.action=u.pathname;u.searchParams.forEach(function(v,k){var i=document.createElement('input');i.type='hidden';i.name=k;i.value=v;f.appendChild(i)});document.body.appendChild(f);f.submit()})});
var chf=$('#chf');if(chf){$$('input[name=ch]',chf).forEach(function(i){i.addEventListener('change',function(){chf.submit()})});var al=$('[data-all]',chf);if(al)al.addEventListener('change',function(){$$('input[name=ch]',chf).forEach(function(i){i.checked=false});chf.submit()})}
$$('[data-open]').forEach(function(b){b.addEventListener('click',function(){var g=$('#'+b.dataset.open+' details.grp:last-of-type');if(g)g.open=!g.open})});
var rt=$('#rt');
function ins(t){var el=document.activeElement&&document.activeElement.isContentEditable?document.activeElement:rt;if(!el)return;if(el===rt){var s=rt.selectionStart||rt.value.length;rt.value=rt.value.slice(0,s)+t+rt.value.slice(rt.selectionEnd||s);rt.focus()}else document.execCommand('insertText',false,t)}
$$('[data-ins]').forEach(function(a){a.addEventListener('mousedown',function(e){e.preventDefault()});a.addEventListener('click',function(e){e.preventDefault();var ed=window._lastEd;if(ed&&!rt){ed.focus()}ins(a.dataset.ins);a.closest('details').removeAttribute('open');if(window.pv)pv()})});
if(rt){$$('[data-tpl]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();rt.value=(window.TPL[a.dataset.tpl]||'');a.closest('details').removeAttribute('open');rt.focus()})});
  $$('[data-md]').forEach(function(b){b.addEventListener('click',function(){var s=rt.selectionStart,en=rt.selectionEnd,t=rt.value.slice(s,en),k=b.dataset.md,o=t;
    if(k==='bold')o='**'+t+'**';else if(k==='italic')o='_'+t+'_';else if(k==='underline')o=t;else if(k==='ul')o=(t||'item').split('\\n').map(function(x){return '- '+x}).join('\\n');else if(k==='ol')o=(t||'item').split('\\n').map(function(x,i){return (i+1)+'. '+x}).join('\\n');else if(k==='link'){var u=prompt('Link address','https://');if(!u)return;o=(t||u)+' ('+u+')'}
    rt.value=rt.value.slice(0,s)+o+rt.value.slice(en);rt.focus()})});
  var db=$('[data-date]');if(db)db.addEventListener('click',function(){var d=prompt('Follow-up date (YYYY-MM-DD)',new Date(Date.now()+864e5*3).toISOString().slice(0,10));if(!d)return;var f=$('#rf');var x=document.createElement('form');x.method='post';x.action=f.action.replace(/reply$/,'followup');x.innerHTML='<input name="date"><input name="back">';x.date.value=d;x.back.value=f.back.value;document.body.appendChild(x);x.submit()});
  var at=$('[data-attach]');if(at)at.addEventListener('click',function(){location.href='/admin/mail?f=attachments'})}
if(!window.MAIL)return;
var mf=$('#mf'),hd=$('#ehd'),bd=$('#ebd'),fh=$('#fh'),fb=$('#fb'),fa=$('#fa'),pvf=$('#pvf'),cv=$('#cv');
[hd,bd].forEach(function(el){if(el)el.addEventListener('focus',function(){window._lastEd=el})});
function sync(){if(hd)fh.value=hd.innerText.trim();if(bd)fb.value=bd.innerHTML;var bh=$('#bh');if(bh&&document.activeElement!==bh)bh.value=fh.value}
var t=null;window.pv=function(){clearTimeout(t);t=setTimeout(function(){sync();if(!window.PREVIEW_ON)return;var o={};new FormData(mf).forEach(function(v,k){o[k]=v});fetch('/admin/mail/preview',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(o)}).then(function(r){return r.json()}).then(function(j){if(j.html){pvf.srcdoc=j.html;$('#pvs').textContent=j.subject||'(no subject)'}})},400)};
mf.addEventListener('input',pv);mf.addEventListener('change',pv);mf.addEventListener('submit',sync);
var bh=$('#bh');if(bh)bh.addEventListener('input',function(){hd.innerText=bh.value});var bbtn=$('#bbtn');if(bbtn)bbtn.addEventListener('input',function(){var p=$('.cbtn');p.hidden=!bbtn.value;$('#ebt').textContent=bbtn.value});
var bst=$('#bst');if(bst)bst.addEventListener('change',function(){cv.classList.toggle('plain',bst.value==='plain')});
$$('[data-mode]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();$$('[data-mode]').forEach(function(x){x.classList.toggle('on',x===a)});var m=a.dataset.mode;$('.mode-t').hidden=m!=='template';$('.mode-b').hidden=m!=='builder';$('.mode-e').hidden=m==='builder';history.replaceState(null,'',location.pathname+location.search.replace(/([?&])tab=[a-z]+&?/,'$1').replace(/[?&]$/,'')+(location.search?'&':'?')+'tab='+m)})});
$$('[data-cmd]').forEach(function(b){b.addEventListener('mousedown',function(e){e.preventDefault()});b.addEventListener('click',function(){var c=b.dataset.cmd;if(c==='createLink'){var u=prompt('Link address','https://');if(u)document.execCommand('createLink',false,u)}else if(c==='attach'||c==='img'){togglePop()}else if(c==='button'){$('[data-mode=builder]').click()}else document.execCommand(c,false,null);pv()})});
var blk=$('#blk');if(blk)blk.addEventListener('change',function(){if(window._lastEd)window._lastEd.focus();document.execCommand('formatBlock',false,blk.value);pv()});
var pop=$('#apop');function togglePop(){pop.hidden=!pop.hidden}
$$('[data-attach]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();togglePop()})});
$$('[data-foot]').forEach(function(b){b.addEventListener('click',function(){var k=b.dataset.foot;if(k==='attach')togglePop();else if(k==='schedule'){var d=$('.ch2 details.dd');d.open=true}else if(k==='book'){if(bd){bd.focus();document.execCommand('insertHTML',false,'<a href="{{book_call_url}}">Book a call</a>');pv()}}else if(k==='sig'){if(bd){bd.focus();document.execCommand('insertHTML',false,'<p>Kind regards,<br>BookingBooster Team</p>');pv()}}else if(k==='format'){$('.tb').scrollIntoView({block:'nearest'})}})});
document.addEventListener('click',function(e){var a=e.target.closest('[data-attach-key]');if(!a)return;e.preventDefault();var s=fa.value?fa.value.split(','):[];if(s.indexOf(a.dataset.attachKey)<0)s.push(a.dataset.attachKey);fa.value=s.join(',');pop.hidden=true;mf.requestSubmit?mf.requestSubmit($('[name=act][value=save]')):mf.submit()});
$$('[data-unattach]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();fa.value=fa.value.split(',').filter(function(x){return x!==a.dataset.unattach}).join(',');a.closest('.att').remove();pv()})});
$$('[data-show]').forEach(function(a){a.addEventListener('click',function(e){e.preventDefault();$('#'+a.dataset.show).hidden=false})});
$$('.tpls nav button').forEach(function(b){b.addEventListener('click',function(){$$('.tpls nav button').forEach(function(x){x.classList.toggle('on',x===b)});var c=b.dataset.cat;$$('.tcard').forEach(function(x){x.hidden=c!=='Sales'&&c!=='My templates'?x.dataset.c!==c:(c==='My templates'?x.dataset.c!=='My templates':false)})})});
$$('[data-scroll]').forEach(function(b){b.addEventListener('click',function(){$('#tcards').scrollLeft+=b.dataset.scroll*220})});
$$('.dv').forEach(function(b){b.addEventListener('click',function(){$$('.dv').forEach(function(x){x.classList.toggle('on',x===b)});$('#pvc').style.width=b.dataset.w})});
var cl=$('#cl');if(cl)cl.addEventListener('change',function(){$('#gl b').textContent=cl.value});
var full=$('[data-full]');if(full)full.addEventListener('click',function(e){e.preventDefault();var w=window.open('','_blank');if(w){w.document.write(pvf.srcdoc);w.document.close()}});
var cp=$('[data-copyhtml]');if(cp)cp.addEventListener('click',function(){navigator.clipboard&&navigator.clipboard.writeText(pvf.srcdoc);cp.title='Copied'});
var ux=$('[data-unto]');if(ux)ux.addEventListener('click',function(e){e.preventDefault();$('#tochip').remove();var i=$('#toi');i.hidden=false;i.value='';i.focus()});var toi=$('#toi');if(toi)toi.addEventListener('change',function(){var o=[].slice.call($('#tolist').options).filter(function(x){return x.value===toi.value})[0];mf.toName.value=o?o.textContent:''});
})();
`;

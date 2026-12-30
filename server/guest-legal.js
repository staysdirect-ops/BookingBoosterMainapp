// What every booking site tells guests about who they book with: the host's contact details, booking terms and a guest
// privacy notice. The law asks for the trader's name, address and contact details, the total price and the terms before
// a guest pays (Consumer Contracts Regulations 2013, E-Commerce Regulations 2002), and UK GDPR asks for a privacy notice.
// Written from what the app actually does. Standard wording: hosts should have it checked for their own business.
'use strict';
const { esc } = require('./pages');

// The host's details as guests see them. Email falls back to the account email, which guests already get replies from.
function trader(s) {
  const a = (s && s.account) || {};
  return { business: a.business || '', owner: a.owner || '', address: a.address || '', email: a.contactEmail || a.email || '', phone: a.contactPhone || '' };
}
const tel = n => String(n).replace(/[^\d+]/g, '');

// A short block for the bottom of a booking site: who runs it, how to reach them, and the two pages.
function block(s, base) {
  const t = trader(s), b = String(base || '').replace(/\/$/, '');
  return '<div class="lg-block"><p><b>' + esc(t.business || t.owner) + '</b>' + (t.owner && t.business ? ', run by ' + esc(t.owner) : '') + (t.address ? '. ' + esc(t.address) : '') + '.</p>' +
    '<p>' + (t.email ? '<a href="mailto:' + esc(t.email) + '">' + esc(t.email) + '</a>' : '') + (t.phone ? (t.email ? ' · ' : '') + '<a href="tel:' + esc(tel(t.phone)) + '">' + esc(t.phone) + '</a>' : '') + '</p>' +
    '<p><a href="' + esc(b + '/terms') + '">Booking terms</a> · <a href="' + esc(b + '/privacy') + '">Privacy notice</a> · Card payments are processed securely by Stripe.</p></div>';
}

function page(title, body, s, p, base) {
  const t = trader(s);
  return '<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + ' · ' + esc(p.name) + '</title>' +
    '<meta name="robots" content="noindex"><style>body{font:16px/1.65 system-ui,-apple-system,Segoe UI,sans-serif;color:#1d1d1f;background:#fafaf8;margin:0}main{max-width:720px;margin:0 auto;padding:48px 22px 80px}' +
    'h1{font-size:32px;line-height:1.15;margin:0 0 8px}h2{font-size:19px;margin:30px 0 6px}p,li{color:#3a3a3c}a{color:#1f4fb8}.top{font-size:14px;margin-bottom:28px;display:block}ul{padding-left:20px}.who{background:#fff;border:1px solid #e5e5e0;border-radius:12px;padding:14px 18px}</style></head>' +
    '<body><main><a class="top" href="' + esc(base) + '">← Back to ' + esc(p.name) + '</a><h1>' + esc(title) + '</h1>' +
    '<div class="who"><p style="margin:0"><b>' + esc(t.business || t.owner) + '</b>' + (t.owner && t.business ? ', run by ' + esc(t.owner) : '') + '<br>' + (t.address ? esc(t.address) + '<br>' : '') +
    (t.email ? 'Email: <a href="mailto:' + esc(t.email) + '">' + esc(t.email) + '</a>' : '') + (t.phone ? '<br>Phone: <a href="tel:' + esc(tel(t.phone)) + '">' + esc(t.phone) + '</a>' : '') + '</p></div>' + body + '</main></body></html>';
}
// The host's cancellation policy in words (set in Payments; the same rule as BB.cancelTerms in web/src/store-ext.js).
function cancelPolicy(s) {
  const c = ((s && s.account) || {}).cancel || {}, ok = [1, 3, 7, 14, 30, 60, 0];
  const d = c.days !== null && c.days !== '' && ok.includes(+c.days) ? +c.days : 7, note = String(c.note || '').trim();
  const t = d === 0 ? 'Bookings are non-refundable: once booked, a stay cannot be cancelled for a refund.'
    : 'You can cancel for a full refund up to ' + d + ' day' + (d === 1 ? '' : 's') + ' before arrival. After that, no refund. If you book with less notice than that, you can cancel within 24 hours of booking for a full refund.';
  return note ? t + ' ' + note.replace(/\.?$/, '.') : t;
}
const sec = (h, ...ps) => '<h2>' + h + '</h2>' + ps.map(x => Array.isArray(x) ? '<ul>' + x.map(i => '<li>' + i + '</li>').join('') + '</ul>' : '<p>' + x + '</p>').join('');

function terms(s, p, base) {
  const t = trader(s), who = esc(t.business || t.owner || 'your host'), money = n => '£' + Number(n || 0).toLocaleString('en-GB');
  const rules = (p.rules || []).map(esc);
  return page('Booking terms', '<p>These terms apply when you book ' + esc(p.name) + ' on this website. Your booking is a contract between you and ' + who + '. Bookingbooster provides the website and booking software, and is not a party to your booking.</p>' +
    sec('The price',
      'The total you see before you pay is the full price of your stay: the nights you choose, the cleaning fee' + (p.petsAllowed && +p.petFee ? ', the pet fee if you bring a dog,' : '') + ' and any promo code you use. There is no booking fee.',
      'Prices are per stay, in pounds, and can differ by date. The price you are charged is the one shown when you book.') +
    sec('Paying',
      'Card payments are taken by Stripe and paid straight to ' + who + '. Your card details go to Stripe, not to us or the host.',
      'If the host offers bank transfer, your invoice shows the amount, the bank details and the date it is due. Your dates are held until then.') +
    sec('Your stay',
      ['Check-in is from ' + esc(p.checkinTime || '4pm') + ' and checkout is by ' + esc(p.checkoutTime || '10am') + '.', 'The home sleeps up to ' + (+p.maxGuests || 2) + ' guests. The minimum stay is ' + (+p.minNights || 1) + ' night' + (+p.minNights === 1 ? '' : 's') + ', and can be longer on some dates.',
        p.petsAllowed ? 'Dogs are welcome' + (+p.petFee ? ' for ' + money(p.petFee) + ' a stay' : '') + '.' : 'Pets are not allowed.'].concat(rules)) +
    sec('Changes and cancelling',
      esc(cancelPolicy(s)) + ' Your booking confirmation email repeats the terms for your stay.',
      'Because this is accommodation for fixed dates, the 14-day cancellation right in the Consumer Contracts Regulations does not apply. Your other legal rights are not affected.') +
    sec('Questions and complaints', 'Contact ' + who + ' using the details at the top of this page. If something is wrong during your stay, tell the host as soon as you can so they can put it right.') +
    sec('The law', 'These terms are governed by the law of the part of the United Kingdom where the home is, and its courts can hear any dispute.'), s, p, base);
}

function privacy(s, p, base) {
  const t = trader(s), who = esc(t.business || t.owner || 'your host');
  return page('Privacy notice', '<p>How ' + who + ' uses your personal data when you look at or book ' + esc(p.name) + ' on this website.</p>' +
    sec('Who is responsible', who + ' is the controller of your data. Bookingbooster runs this website, payments, check-in and messages for the host and processes your data on the host’s behalf, under a contract.') +
    sec('What we collect', ['Your name, email and phone number, your dates and party size, and any message you send.', 'Payment details are handled by Stripe. Neither the host nor Bookingbooster sees your full card number.',
      'If the host asks for them before you arrive: check-in answers, your signature on the house rules and a photo of your ID.', 'Reviews and ratings you choose to leave.',
      'Visits to this website are counted each day without cookies and without storing your IP address. Advertising or analytics tags from the host, if any, only load after you agree in the cookie banner.']) +
    sec('Why we use it', ['To take and manage your booking, payment and stay: this is needed for our contract with you.', 'To send booking emails and messages about your stay: the same.',
      'To send you offers by email: only if you ticked the box to join the guest list. Every email has a one-click unsubscribe link.', 'To keep records the law requires, such as for tax: a legal obligation.']) +
    sec('Who sees it', 'The host, Bookingbooster as their processor, Stripe for payments, the email and text services that deliver your booking messages, and our hosting provider. Google Fonts serves the fonts on this website and sees your IP address when it does. Your data is not sold.') +
    sec('How long it is kept', 'ID photos are deleted 30 days after checkout, or when a booking is cancelled. Your booking record is kept for as long as the host needs it for their records, which for tax can be up to six years. You can ask for anything else to be deleted sooner.') +
    sec('Your rights', 'You can ask for a copy of your data, ask for it to be corrected or deleted, or object to how it is used. Contact ' + who + ' using the details at the top of this page. If you are unhappy with the answer, you can complain to the Information Commissioner’s Office at ico.org.uk.'), s, p, base);
}

module.exports = { trader, block, terms, privacy };

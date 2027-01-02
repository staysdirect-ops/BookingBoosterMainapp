// Personal discount codes for the plan (for example a win-back offer to one host who stopped at sign-up).
// Each code is made in Stripe on first use with a fixed id (a coupon plus a promotion code with the same name), so
// every server finds the same one, and the job tick makes it early so a host can also type it at Stripe Checkout.
// A code works from a link (/start?code=EMMA25, or /app/pay?code=EMMA25 once signed in), on monthly billing only,
// until the end of its last day (UK time). Stripe enforces the limits: uses, new customers only, expiry.
'use strict';

const PRICE = 197; // the Growth plan, £ a month inc. VAT

const CODES = {
  // Win-back offer for one host who chose Growth monthly and stopped before paying (1 January 2027).
  EMMA25: { percent: 25, months: 12, uses: 1, newOnly: true, until: '2027-01-15', plan: 'Growth' },
  // Same offer for James, a host the owner is already talking to (2 January 2027).
  JAMES25: { percent: 25, months: 12, uses: 1, newOnly: true, until: '2027-01-16', plan: 'Growth' },
};
// More codes can be added without a code change, as JSON in the OFFER_CODES setting (the tests use this too).
try { Object.assign(CODES, JSON.parse(process.env.OFFER_CODES || '{}')); } catch (_) {}

// End of the last day in UK time: GMT in winter, BST (UTC+1) from the last Sunday in March to the last Sunday in October.
function endOfUkDay(day) {
  const utc = Date.parse(day + 'T23:59:59Z'), y = +day.slice(0, 4);
  const lastSun = m => { const d = new Date(Date.UTC(y, m + 1, 0)); return Date.UTC(y, m, d.getUTCDate() - d.getUTCDay(), 1); };
  return utc >= lastSun(2) && utc < lastSun(9) ? utc - 3600e3 : utc;
}
const norm = c => String(c || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 30);
// The code's terms, or null if there is no such code or it has expired.
function find(code, now) {
  const k = norm(code), d = k && Object.hasOwn(CODES, k) ? CODES[k] : null;
  if (!d || (now || Date.now()) > endOfUkDay(d.until)) return null;
  return Object.assign({ code: k, expires: endOfUkDay(d.until) }, d);
}
const pounds = n => '£' + (Math.round(n * 100) % 100 ? n.toFixed(2) : String(Math.round(n)));
// What the host pays each month while the code lasts, and in words for the pay page and sign-up.
function monthly(d) { return Math.round(PRICE * (100 - d.percent)) / 100; }
function describe(d) {
  return { price: monthly(d), full: PRICE, text: pounds(monthly(d)) + ' a month for your first ' + d.months + ' months (' + d.percent + '% off with code ' + d.code + '), then ' + pounds(PRICE) + ' a month' };
}
const active = now => Object.keys(CODES).map(k => find(k, now)).filter(Boolean);

module.exports = { CODES, find, describe, monthly, active, endOfUkDay, norm, pounds, PRICE };

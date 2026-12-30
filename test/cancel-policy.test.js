// Cancellation policy: the host chooses it (seven days stays the default), guests see it before they pay, it is kept
// with each booking, and it goes on Stripe's payment page and in the booking confirmation.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

let t, home;
test.before(async () => { t = await start(); await t.signup(); await t.launch(); home = await t.home(); });
test.after(() => t.stop());

const book = (input, kind) => fetch(t.base + '/api/public/' + home.slug + '/book', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: Object.assign({ propertyId: home.p.id, adults: 2 }, input), kind }) }).then(r => r.json());
const state = async () => (await t.call('/api/state')).body.state;

test('without a choice, bookings carry the old seven-day rule', async () => {
  const r = await book({ checkIn: t.dateIn(40), checkOut: t.dateIn(42), name: 'Dee Fault', email: 'dee@guest.co.uk' }, 'request');
  assert.equal(r.ok, true, JSON.stringify(r));
  const b = (await state()).bookings.find(x => x.id === r.bookingId);
  assert.match(b.cancel, /^Free cancellation until .+ \(7 days before arrival\)\. After that, no refund\.$/);
});

test('a host sets their own policy; odd values are refused', async () => {
  assert.equal((await t.act('setCancelPolicy', 5, '')).body.result.ok, false);
  assert.equal((await t.act('setCancelPolicy', 14, 'If we re-let your dates we refund what we re-let them for')).body.result.ok, true);
  assert.deepEqual((await state()).account.cancel, { days: 14, note: 'If we re-let your dates we refund what we re-let them for' });
  const page = await (await fetch(home.url.replace(/^https?:\/\/[^/]+/, t.base))).text();
  assert.match(page, /"cancel":\{"days":14/, 'the booking site knows the policy');
});

let bid;
test('a new booking keeps the policy it was made under, and the confirmation states it', async () => {
  await t.act('saveBankTransfer', { on: true, holder: 'Test Stays Ltd', sortCode: '200000', account: '12345678', days: 3 });
  const r = await book({ checkIn: t.dateIn(30), checkOut: t.dateIn(33), name: 'Pat Policy', email: 'pat@guest.co.uk' }, 'transfer');
  assert.equal(r.ok, true, JSON.stringify(r)); bid = r.bookingId;
  const b = (await state()).bookings.find(x => x.id === bid);
  assert.match(b.cancel, /\(14 days before arrival\)\. After that, no refund\. If we re-let your dates we refund what we re-let them for\.$/);
  await t.act('setCancelPolicy', 0, '');
  assert.equal((await state()).bookings.find(x => x.id === bid).cancel, b.cancel, 'a later change does not rewrite agreed terms');
  await t.act('markPaid', bid);
  const mail = await t.until(async () => { const o = (await t.call('/api/outbox')).body.items; return o.find(x => /^Booked:/.test(x.subject || '') && x.recipient === 'pat@guest.co.uk'); });
  assert.match(mail.body, /Cancellation policy: Free cancellation until/);
});

test('non-refundable and short-notice stays read correctly', async () => {
  const r = await book({ checkIn: t.dateIn(60), checkOut: t.dateIn(62), name: 'Nora Refund', email: 'nora@guest.co.uk' }, 'request');
  assert.match((await state()).bookings.find(x => x.id === r.bookingId).cancel, /^Non-refundable/);
  await t.act('setCancelPolicy', 7, '');
  const s = await book({ checkIn: t.dateIn(3), checkOut: t.dateIn(5), name: 'Sam Soon', email: 'sam@guest.co.uk' }, 'request');
  assert.match((await state()).bookings.find(x => x.id === s.bookingId).cancel, /^Cancel within 24 hours of booking for a full refund/);
});

test('Stripe\'s payment page shows the booking\'s cancellation terms beside Pay', async () => {
  let got = '';
  const mock = http.createServer((q, s) => { let raw = ''; q.on('data', c => raw += c); q.on('end', () => { got = raw; s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"id":"cs_1","url":"https://x"}'); }); });
  await new Promise(r => mock.listen(0, r));
  try {
    const stripe = require('../server/stripe')({ stripe: { key: 'sk_test_x', apiBase: 'http://localhost:' + mock.address().port, prices: {}, feePct: 0 } });
    await stripe.checkoutBooking({ account: 'acct_1', booking: { id: 'B-1', total: 300, checkIn: '2027-02-01', checkOut: '2027-02-03', cancel: 'Non-refundable: once booked, this stay cannot be cancelled for a refund.' }, property: { name: 'Fell' }, email: 'g@x.co.uk', successUrl: 'https://a', cancelUrl: 'https://b', meta: { workspace: 'w', booking: 'B-1', kind: 'booking' } });
    assert.equal(new URLSearchParams(got).get('custom_text[submit][message]'), 'Cancellation policy: Non-refundable: once booked, this stay cannot be cancelled for a refund.');
  } finally { mock.close(); }
});

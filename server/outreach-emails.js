// Outreach email sequences for imported leads (server/lead-import.js), by source tag.
//
// BOTH SEQUENCES ARE INACTIVE DRAFTS. `active: false` below means the engine will not enrol anyone in them and will
// not send a single step, whatever else is set. Switching one on is a reviewed code change: set `active: true` here,
// merge and deploy. (Test servers can switch them on with OUTREACH_TEST_ON, which only works with ALLOW_TEST_CLOCK=1.)
//
// Every series sends with via: 'sales', from the sales mailboxes (server/sales-mail.js), never through Resend.
//
// Copy is stored exactly as approved, with merge fields in curly brackets. At send time every field must have a value,
// or the step is held back rather than sent with a gap. Each email gets the sender line, {company_footer} and a
// one-click unsubscribe link added under the copy.
//   {first_name} {greeting} {property_name} {town} {brand} {link} {sender_name} {company_footer}
// {greeting} is "Hi Sam", or "Hello" when a host-list contact's name is a business.
'use strict';

const SENDER = 'Faster Software Group trading as Booking Booster';

const series = {
  // Sequence A: scraped UK hosts, 4 emails
  'outreach-a': {
    name: 'Outreach A: scraped UK hosts',
    active: false, via: 'sales',
    sources: ['scraped'],
    steps: [
      { key: 'A1', day: 1, subject: '{property_name}: bookings without the commission', body: `Hi {first_name},

I came across {property_name} and wanted to ask one question. When a guest books with you through a platform, how much of that booking do you actually keep?

Booking Booster builds and runs a direct booking website for your holiday let, on your own domain. Guests see live availability, book instantly and pay you directly by card. We take no commission on any booking.

It is £197 a month including VAT, with no setup fee and no contract.

Would it be worth a look? You can see how it works here: {link}

{sender_name}
Booking Booster` },
      { key: 'A2', day: 4, subject: 'What the £197 a month covers', body: `Hi {first_name},

A fair question about any monthly fee is what you get for it. For Booking Booster it is this:

- Your own booking website on your own domain, with live availability and instant booking. Guests pay you directly, by card into your own Stripe account or by bank transfer, so we never hold your money.
- Google and Bing set up, with an area guide and guest FAQs, so the site can be found on Google.
- A guest check-in app with door codes, plus emails to bring past guests back.
- One plan covers up to 3 homes.

You can cancel at any time, and you keep your domain and your guest list if you leave.

Have a look here: {link}

{sender_name}` },
      { key: 'A3', day: 9, subject: 'Can a guest find {property_name} without a platform?', body: `Hi {first_name},

Try searching for a holiday let in {town} on Google, or asking ChatGPT for one. The question is whether {property_name} shows up by itself, or only inside someone else's listing site.

Booking Booster sites are set up for both. We publish local search pages each month, and each site is structured so that AI tools such as ChatGPT, Gemini and Perplexity can read it and recommend it. Every home also gets a search health score, so you can see what is working.

The guests who find you that way book with you directly and pay you directly.

Details are here: {link}

{sender_name}` },
      { key: 'A4', day: 15, subject: 'Shall I close this off?', body: `Hi {first_name},

I have written a few times about a direct booking site for {property_name}, and I don't want to keep filling your inbox.

If the timing is wrong, no problem at all, and this is my last email. If you would like to see it, the page is here: {link}. It is £197 a month, or £1,970 if paid yearly, which works out as two months free.

Either way, I wish you a full calendar.

{sender_name}` },
    ],
  },

  // Sequence B: Stays Direct and Contractor Stop hosts, 3 emails. {brand} follows the lead's source tag.
  'outreach-b': {
    name: 'Outreach B: Stays Direct and Contractor Stop hosts',
    active: false, via: 'sales',
    sources: ['stays-direct', 'contractor-stop'],
    steps: [
      { key: 'B1', day: 1, subject: 'A booking site of your own, with no commission', body: `{greeting},

You are getting this because you signed up as a host with {brand} and said you were happy to hear about services for hosts. I am writing about one we have built.

It is called Booking Booster. It gives your holiday let its own booking website, on your own domain, where guests see live availability, book instantly and pay you directly by card. We take no commission on any booking.

Nothing changes with your {brand} listing. This sits alongside it, so the guests who look for you directly have somewhere to book.

It is £197 a month including VAT for up to 3 homes, with no setup fee and no contract. If you run more than 3, reply and I will tell you what it would cost.

Have a look: {link}

{sender_name}` },
      { key: 'B2', day: 5, subject: 'Your guests, your list', body: `{greeting},

The part of this I would want to know as a host is who owns the relationship with the guest. With Booking Booster, you do.

With a Booking Booster site, every guest who books is on your own guest list. The site sends them check-in details and door codes, and follows up by email so they come back to you next time. If you ever leave, you keep the domain and you can export the whole list.

One plan covers up to 3 properties. Details are here: {link}

{sender_name}` },
      { key: 'B3', day: 10, subject: 'Last note on this', body: `{greeting},

This is my last email about Booking Booster, so I will keep it short.

Your own booking site, no commission, guests pay you directly. £197 a month, or £1,970 if paid yearly, which works out as two months free. Cancel any time.

If you want it, start here: {link}. If you have a question first, just reply to this email and I will answer it myself.

{sender_name}` },
    ],
  },
  // One-off test, approved by the owner on 12 Dec 2026 (decision card in the sales thread): one email each to 17 hosts
  // whose own site shows they are a limited company or LLP (PECR allows business email to companies, with an opt-out).
  // Only the listed lead ids can ever be enrolled; nothing goes before `startAt`, and only through a real email provider.
  // Paused 28 Dec 2026: Resend's acceptable use policy bans cold outreach, even where PECR allows it, and can close the
  // account (taking booking and guest emails with it). These must not go through Resend; a separate sales mailbox is being set up.
  'company-test-a': {
    name: 'Company test A: hosts without online booking',
    active: false, via: 'sales', sources: [], leads: [51, 309, 144, 121, 440, 462, 451, 263, 437, 755, 69], startAt: Date.UTC(2026, 11, 14, 8, 0), spacingMin: 8,
    steps: [{ key: 'CA1', day: 1, subject: '{property_name}: can guests book you in one go?', body: `Hello,

I was looking at {property_name} in {town}. You have a lovely site, but a guest who wants to book has to send an enquiry and wait for a reply. Plenty of them move on to a listing site while they wait, and you pay commission when they book there.

Booking Booster adds live availability and instant booking to your own domain. Guests pay you directly by card, and we take no commission. We also set your site up for Google, Bing and ChatGPT-style searches.

It is £197 a month including VAT. There's no setup fee and no contract.

Would it be useful if I sent over a two-minute look at what it would look like for {property_name}? Just reply "yes".

{sender_name}
Booking Booster

You're getting this because {property_name} lists this address publicly for business enquiries. If you'd rather not hear from us, reply "no thanks" or use the unsubscribe link below and we won't email again.` }],
  },
  'company-test-b': {
    name: 'Company test B: hosts with a booking system',
    active: false, via: 'sales', sources: [], leads: [202, 226, 120, 718, 154, 264], startAt: Date.UTC(2026, 11, 14, 9, 30), spacingMin: 8,
    steps: [{ key: 'CB1', day: 1, subject: '{property_name}: more direct bookings from Google and AI search', body: `Hello,

I was looking at {property_name} in {town}. You already take bookings online, which puts you ahead of most. The harder part is getting guests to find you before they find you on a listing site that charges commission.

Booking Booster sets your site up so Google, ChatGPT and other AI search tools can read and recommend it, with an area guide and answers to the questions guests ask. Guests who find you that way book with you directly. We take no commission.

It is £197 a month including VAT. There's no setup fee and no contract.

Would a two-minute look at what we'd do for {property_name} be useful? Just reply "yes".

{sender_name}
Booking Booster

You're getting this because {property_name} lists this address publicly for business enquiries. If you'd rather not hear from us, reply "no thanks" or use the unsubscribe link below and we won't email again.` }],
  },
};

const BRANDS = { 'stays-direct': 'Stays Direct', 'contractor-stop': 'Contractor Stop' };
const forSource = source => Object.keys(series).find(k => series[k].sources.includes(source)) || null;

module.exports = { series, SENDER, BRANDS, forSource };

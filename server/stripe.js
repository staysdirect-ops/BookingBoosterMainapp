// Stripe over its REST API (no SDK). Each host has their own full Stripe account (their own Dashboard, their own
// payouts, Stripe's fees and any disputes on their account). Guest payments are direct charges made on the host's
// account with the Stripe-Account header, so guest money never touches Bookingbooster's Stripe balance. Hosts pay
// for their Bookingbooster plan with a subscription on our account.
'use strict';
const crypto = require('crypto');

module.exports = function (cfg) {
  // Read each time: on Supabase the key can also be saved from the team page (kept encrypted in the database).
  const keyOf = () => cfg.stripe.key;
  function form(obj, prefix, out) {
    out = out || [];
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined || v === null) continue;
      const name = prefix ? prefix + '[' + k + ']' : k;
      if (Array.isArray(v)) v.forEach((x, i) => typeof x === 'object' ? form(x, name + '[' + i + ']', out) : out.push([name + '[' + i + ']', String(x)]));
      else if (typeof v === 'object') form(v, name, out);
      else out.push([name, String(v)]);
    }
    return out;
  }
  async function api(method, path, params, opts) {
    if (!keyOf()) throw new Error('Stripe is not set up on this server.');
    const headers = { authorization: 'Bearer ' + keyOf() };
    if (opts && opts.account) headers['Stripe-Account'] = opts.account;
    if (opts && opts.idem) headers['Idempotency-Key'] = opts.idem;
    if (opts && opts.version) headers['Stripe-Version'] = opts.version;
    let url = (cfg.stripe.apiBase || 'https://api.stripe.com') + '/v1' + path, body;
    if (params && method === 'GET') url += '?' + new URLSearchParams(form(params));
    else if (params) { body = new URLSearchParams(form(params)); headers['content-type'] = 'application/x-www-form-urlencoded'; }
    const r = await fetch(url, { method, headers, body });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j.error && j.error.message) || 'Stripe error ' + r.status); e.stripe = j.error; throw e; }
    return j;
  }
  const pence = n => Math.round(Number(n) * 100);

  // What the platform keeps from a guest payment: only a commission if STRIPE_APPLICATION_FEE_PCT is set (normally 0,
  // so nothing). Stripe's own card fee is charged to the host's Stripe account by Stripe, so we never add or pass it on.
  function appFee(amountPence) {
    const S = cfg.stripe, commission = S.feePct ? Math.round(amountPence * S.feePct / 100) : 0;
    const fee = Math.min(amountPence, commission); return fee > 0 ? fee : undefined;
  }
  const on = account => { if (!account) throw new Error('This host has not connected their Stripe account.'); return { account }; };
  return {
    get enabled() { return !!keyOf(); }, api,
    async connect({ email, business, accountId, returnUrl, refreshUrl }) {
      // A full Stripe account the host owns: their own Dashboard login, Stripe bills its fees to them and Stripe (not us)
      // covers payment losses. The same as a Standard account, set with controller properties.
      const acct = accountId || (await api('POST', '/accounts', { country: 'GB', email, business_profile: { name: business, mcc: '7011', product_description: 'Holiday let bookings' },
        controller: { stripe_dashboard: { type: 'full' }, fees: { payer: 'account' }, losses: { payments: 'stripe' }, requirement_collection: 'stripe' },
        capabilities: { card_payments: { requested: true } } })).id;
      const link = await api('POST', '/account_links', { account: acct, refresh_url: refreshUrl, return_url: returnUrl, type: 'account_onboarding' });
      return { account: acct, url: link.url };
    },
    async account(id) { const a = await api('GET', '/accounts/' + id); return { id: a.id, charges: !!a.charges_enabled, payouts: !!a.payouts_enabled, details: !!a.details_submitted, bank: a.external_accounts && a.external_accounts.data && a.external_accounts.data[0] ? (a.external_accounts.data[0].bank_name || 'Bank') + ' ••' + a.external_accounts.data[0].last4 : null }; },
    async checkoutBooking({ account, booking, property, email, successUrl, cancelUrl, meta }) {
      const fee = appFee(pence(booking.total));
      const s = await api('POST', '/checkout/sessions', {
        mode: 'payment', customer_email: email, success_url: successUrl, cancel_url: cancelUrl, expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
        line_items: [{ quantity: 1, price_data: { currency: 'gbp', unit_amount: pence(booking.total), product_data: { name: property.name + ', ' + booking.checkIn + ' to ' + booking.checkOut, description: 'Direct booking ' + booking.id } } }],
        payment_intent_data: { application_fee_amount: fee, metadata: meta, description: property.name + ' booking ' + booking.id },
        metadata: meta,
        // The host's cancellation terms, agreed with the booking, shown again beside Stripe's Pay button.
        custom_text: booking.cancel ? { submit: { message: ('Cancellation policy: ' + booking.cancel).slice(0, 1200) } } : undefined,
      }, Object.assign(on(account), { idem: 'bk-' + meta.workspace + '-' + booking.id }));
      return { id: s.id, url: s.url };
    },
    async checkoutCharge({ account, name, amount, email, successUrl, cancelUrl, meta }) {
      const s = await api('POST', '/checkout/sessions', { mode: 'payment', customer_email: email, success_url: successUrl, cancel_url: cancelUrl,
        line_items: [{ quantity: 1, price_data: { currency: 'gbp', unit_amount: pence(amount), product_data: { name } } }],
        payment_intent_data: { application_fee_amount: appFee(pence(amount)), metadata: meta }, metadata: meta }, on(account));
      return { id: s.id, url: s.url };
    },
    // Damage deposit: the card is saved (not charged) on the host's own Stripe account, so the host can charge up to the
    // deposit there if something is broken. Nothing is kept on Bookingbooster's account.
    async checkoutDeposit({ account, email, successUrl, cancelUrl, meta }) {
      const s = await api('POST', '/checkout/sessions', { mode: 'setup', currency: 'gbp', customer_creation: 'always', customer_email: email, success_url: successUrl, cancel_url: cancelUrl, setup_intent_data: { metadata: meta, description: 'Damage deposit card on file' }, metadata: meta }, on(account));
      return { id: s.id, url: s.url };
    },
    // A refund comes out of the host's own Stripe balance, like any refund they make in their Dashboard.
    async refund(paymentIntent, amount, account) { return api('POST', '/refunds', { payment_intent: paymentIntent, amount: amount ? pence(amount) : undefined, refund_application_fee: cfg.stripe.feePct ? true : undefined }, on(account)); },
    appFee,
    // The add-on price this account should pay: All channels (£29) replaces the calendar sync add-on (£15), never both.
    addonPrice({ addon, tier, annual }) { const P = cfg.stripe.prices; if (!addon) return null; return tier === 'all' ? (annual ? P.allChannelsAnnual : P.allChannels) : (annual ? P.addonAnnual : P.addon); },
    // Keeps a running subscription in step when the host adds, changes or drops the add-on from their console.
    // Prorated, so they pay for the days they use. Returns what changed.
    async syncAddon(customer, want) {
      const P = cfg.stripe.prices; const ours = [P.addon, P.addonAnnual, P.allChannels, P.allChannelsAnnual].filter(Boolean);
      const list = await api('GET', '/subscriptions', { customer, status: 'active', limit: 10 });
      const sub = (list.data || [])[0]; if (!sub) return { changed: false, reason: 'no subscription' };
      const items = (sub.items && sub.items.data) || []; const have = items.filter(it => it.price && ours.includes(it.price.id || it.price));
      const pid = it => it.price.id || it.price;
      if (want && have.length === 1 && pid(have[0]) === want) return { changed: false };
      if (want && !have.some(it => pid(it) === want)) await api('POST', '/subscription_items', { subscription: sub.id, price: want, quantity: 1, proration_behavior: 'create_prorations' });
      for (const it of have) if (pid(it) !== want) await api('DELETE', '/subscription_items/' + it.id, { proration_behavior: 'create_prorations' });
      return { changed: true };
    },
    // Founding-host coupon: takes the first monthly invoice down to the founding price (£1), once, for the first N hosts.
    // Made on first use with a fixed id, so every server finds the same one. Returns the coupon id, or null if it is
    // used up, expired or the offer is off.
    async foundingCoupon() {
      const F = cfg.founding; if (!F || !F.on) return null;
      const off = Math.round(197 * 100 - F.price * 100), id = 'BB_FOUNDING_' + off + '_' + F.spots + '_' + String(F.until).replace(/-/g, '');
      const redeemBy = Math.floor(Date.parse(F.until + 'T23:59:59Z') / 1000);
      if (!(redeemBy > Date.now() / 1000)) return null;
      let c = null;
      try { c = await api('GET', '/coupons/' + id); } catch (e) { if (!e.stripe || e.stripe.code !== 'resource_missing') throw e; }
      if (!c) c = await api('POST', '/coupons', { id, name: 'Founding host: first month £' + F.price, amount_off: off, currency: 'gbp', duration: 'once', max_redemptions: F.spots, redeem_by: redeemBy, metadata: { offer: 'founding' } });
      return c && c.valid !== false ? c.id : null;
    },
    // A personal discount code (server/offer-codes.js): a coupon (BB_OFFER_<code>) and a promotion code a host can type,
    // both made on first use. The promotion code carries the limits (uses, first payment only, expiry), so Stripe refuses
    // it once it is used or expired. Pinned to an API version where promotion codes take a coupon directly.
    // Returns the promotion code's id, or null if it can no longer be used.
    async offerPromo(d) {
      const V = { version: '2024-06-20' }, id = 'BB_OFFER_' + d.code, exp = Math.floor(d.expires / 1000);
      if (!(exp > Date.now() / 1000)) return null;
      const found = await api('GET', '/promotion_codes', { code: d.code, limit: 10 }, V);
      const ours = ((found && found.data) || []).filter(p => (p.coupon && (p.coupon.id || p.coupon)) === id);
      const live = ours.find(p => p.active && (!p.max_redemptions || p.times_redeemed < p.max_redemptions) && (!p.expires_at || p.expires_at > Date.now() / 1000));
      if (live) return live.id;
      if (ours.length) return null; // made before and now used up or switched off: never make a second one
      let c = null;
      try { c = await api('GET', '/coupons/' + id, null, V); } catch (e) { if (!e.stripe || e.stripe.code !== 'resource_missing') throw e; }
      if (!c) c = await api('POST', '/coupons', { id, name: d.percent + '% off for ' + d.months + ' months (' + d.code + ')', percent_off: d.percent, duration: 'repeating', duration_in_months: d.months, max_redemptions: d.uses, redeem_by: exp, metadata: { offer: 'code', code: d.code } }, V);
      const p = await api('POST', '/promotion_codes', { coupon: id, code: d.code, max_redemptions: d.uses, expires_at: exp, restrictions: d.newOnly ? { first_time_transaction: true } : undefined, metadata: { offer: 'code' } }, V); // Stripe refuses a second active code with the same name
      return p && p.active !== false ? p.id : null;
    },
    async subscribe({ customer, customerEmail, plan, addon, tier, annual, successUrl, cancelUrl, meta, coupon, promotionCode }) {
      // Annual billing (2 months free) uses the yearly prices; the add-on then bills yearly too, at 12 × £15.
      // No setup fee and no free month: the first month (or year) is paid at checkout, before the host sets anything up.
      const P = cfg.stripe.prices, yearly = annual && P[plan + 'Annual'];
      const price = yearly ? P[plan + 'Annual'] : P[plan]; if (!price) throw new Error('No Stripe price is set for the ' + plan + ' plan.');
      const add = tier === 'all' ? (yearly ? P.allChannelsAnnual : P.allChannels) || (yearly ? P.addonAnnual : P.addon) : yearly ? P.addonAnnual : P.addon;
      const items = [{ price, quantity: 1 }]; if (addon && add) items.push({ price: add, quantity: 1 });
      const s = await api('POST', '/checkout/sessions', Object.assign({ mode: 'subscription', customer: customer || undefined, customer_email: customer ? undefined : customerEmail, line_items: items, success_url: successUrl, cancel_url: cancelUrl, subscription_data: { metadata: meta }, metadata: meta }, coupon ? { discounts: [{ coupon }] } : promotionCode ? { discounts: [{ promotion_code: promotionCode }] } : { allow_promotion_codes: true }));
      return { id: s.id, url: s.url };
    },
    // AI credit top-up: a one-off card payment to Bookingbooster (not to the host's own Stripe account).
    async checkoutCredit({ customer, email, pounds, successUrl, cancelUrl, meta }) {
      const s = await api('POST', '/checkout/sessions', { mode: 'payment', customer: customer || undefined, customer_email: customer ? undefined : email, success_url: successUrl, cancel_url: cancelUrl,
        line_items: [{ quantity: 1, price_data: { currency: 'gbp', unit_amount: pence(pounds), tax_behavior: 'inclusive', product_data: { name: 'Bookingbooster AI credit top-up', description: '£' + pounds + ' of AI credit for the site builder, funnels and reply drafts. Never expires.', tax_code: 'txcd_10103001' } } }],
        payment_intent_data: { metadata: meta, description: 'AI credit top-up £' + pounds }, invoice_creation: { enabled: true }, metadata: meta });
      return { id: s.id, url: s.url };
    },
    // Account deletion: end every live subscription for this customer straight away.
    async cancelSubscriptions(customer) {
      const list = await api('GET', '/subscriptions', { customer, status: 'all', limit: 100 });
      for (const sub of list.data || []) if (!['canceled', 'incomplete_expired'].includes(sub.status)) await api('DELETE', '/subscriptions/' + sub.id);
    },
    // Damage: charge the card the guest saved at check-in, on the host's own Stripe account.
    async chargeDamage({ setupIntent, account, amount, description, meta, idem }) {
      const si = await api('GET', '/setup_intents/' + setupIntent, null, on(account));
      const pm = si.payment_method && (si.payment_method.id || si.payment_method), customer = si.customer && (si.customer.id || si.customer);
      if (!pm || !customer) throw new Error('The guest’s card was not saved, so it cannot be charged.');
      const p = pence(amount), fee = appFee(p);
      return api('POST', '/payment_intents', { amount: p, currency: 'gbp', customer, payment_method: pm, off_session: true, confirm: true, description,
        application_fee_amount: fee, metadata: meta }, Object.assign(on(account), { idem }));
    },
    async portal(customer, returnUrl) { const s = await api('POST', '/billing_portal/sessions', { customer, return_url: returnUrl }); return s.url; },
    verify(payload, header) {
      // Two endpoints point here: the platform one, and the Connect one that carries hosts' account.updated events.
      const secrets = [cfg.stripe.webhookSecret, cfg.stripe.connectWebhookSecret].filter(Boolean); if (!secrets.length || !header) return false;
      const parts = Object.fromEntries(String(header).split(',').map(x => x.split('=')));
      const t = parts.t; if (!t || Math.abs(Date.now() / 1000 - +t) > 600) return false;
      return secrets.some(secret => {
        const want = crypto.createHmac('sha256', secret).update(t + '.' + payload).digest('hex');
        return String(header).split(',').filter(x => x.startsWith('v1=')).some(x => { const v = x.slice(3); return v.length === want.length && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(want)); });
      });
    },
  };
};

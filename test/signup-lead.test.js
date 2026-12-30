'use strict';
// People who type their name and email into the sign-up form are saved as a lead straight away, even if they never
// finish. One lead per email: finishing the sign-up marks that same lead finished. No follow-up emails start.
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');

test('an unfinished sign-up is saved as one lead, and finishing marks the same lead', async () => {
  const t = await start({ ADMIN_EMAILS: 'host@example.co.uk' });
  try {
    const save = b => t.call('/api/signup-lead', { body: b });
    const home = String((await t.call('/start')).body);
    assert.match(home, /signupLeadUrl/, 'the sign-up page knows where to save the lead');
    assert.equal((await save({ name: 'Sam', email: 'not-an-email' })).status, 400);
    assert.equal((await save({ name: '', email: 'sam@example.co.uk' })).status, 400);
    const r = await save({ name: 'Sam Host', email: 'Sam@Example.co.uk', plan: 'Growth', annual: false, utm: { utm_source: 'instagram', utm_campaign: 'reel<1>' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await save({ name: 'Sam Host', email: 'sam@example.co.uk', business: 'Fell Stays', utm: { utm_source: 'facebook' } });
    let rows = await t.sql("SELECT * FROM leads WHERE lower(email) = 'sam@example.co.uk'");
    assert.equal(rows.length, 1, 'typing again updates the same lead');
    assert.equal(rows[0].kind, 'signup'); assert.equal(rows[0].name, 'Sam Host');
    let d = JSON.parse(rows[0].data);
    assert.equal(d.finished, 'no'); assert.equal(d.business, 'Fell Stays'); assert.equal(d.plan, 'Growth'); assert.equal(d.billing, 'monthly');
    assert.equal(d.utm_source, 'instagram', 'keeps the first campaign'); assert.equal(d.utm_campaign, 'reel1');
    assert.equal((await t.sql('SELECT * FROM lead_seq WHERE lead_id = ?', rows[0].id)).length, 0, 'no follow-up emails start');

    const s = await t.signup({ account: { name: 'Sam Host', business: 'Fell Stays', email: 'sam@example.co.uk', password: 'correcthorse1' } });
    assert.ok(s.status < 400, JSON.stringify(s.body));
    rows = await t.sql("SELECT * FROM leads WHERE lower(email) = 'sam@example.co.uk'");
    assert.equal(rows.length, 1, 'finishing does not add a second lead');
    assert.equal(JSON.parse(rows[0].data).finished, 'yes');
    await save({ name: 'Sam Host', email: 'sam@example.co.uk' });
    assert.equal(JSON.parse((await t.sql('SELECT data FROM leads WHERE id = ?', rows[0].id))[0].data).finished, 'yes', 'a later visit does not undo it');

    // Someone who signs up without the form saving them first still gets one finished lead.
    await t.call('/logout', { method: 'POST' });
    const s2 = await t.signup({ account: { name: 'Host Two', email: 'host@example.co.uk', password: 'correcthorse1' } });
    assert.ok(s2.status < 400, JSON.stringify(s2.body));
    const two = await t.sql("SELECT data FROM leads WHERE kind = 'signup' AND lower(email) = 'host@example.co.uk'");
    assert.equal(two.length, 1); assert.equal(JSON.parse(two[0].data).finished, 'yes');

    const admin = String((await t.call('/admin/leads')).body);
    assert.match(admin, /sam@example\.co\.uk/); assert.match(admin, /finished: no|finished: yes/);
    const privacy = String((await t.call('/privacy')).body);
    assert.match(privacy, /People who start signing up/);
  } finally { await t.stop(); }
});

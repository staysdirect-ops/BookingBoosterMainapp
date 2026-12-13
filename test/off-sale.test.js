'use strict';
// All channels is off sale until our live channel account is in place: sign-up never adds or bills it, and the
// sales pages stop offering it. New sites' headlines only state facts the host gave us.
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');

test('All channels is off sale: a sign-up asking for it does not get it', async () => {
  const t = await start({});
  try {
    const r = await t.signup({ addon: true, allChannels: 'prices' });
    assert.ok(r.status < 400, JSON.stringify(r.body));
    const s = (await t.call('/api/state')).body.state;
    assert.ok(!s.account.addon, 'no add-on on the account');
    const hub = s.integrations.find(i => i.id === 'hub');
    assert.ok(!hub || !hub.connected, 'All channels is not switched on');
    const home = await t.call('/');
    assert.doesNotMatch(String(home.body), /All channels add-on \(£15 a month\)/);
  } finally { await t.stop(); }
});

test('new sites never claim sea views, harbours, fells or Georgian buildings', () => {
  const src = require('fs').readFileSync(require.resolve('../web/src/site.js'), 'utf8');
  const h = src.match(/const H = \{[^\n]*\};/)[0];
  assert.doesNotMatch(h, /sea|harbour|fellside|georgian/i);
});

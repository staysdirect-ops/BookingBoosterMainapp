// The booking sites page and lists: calendar links (today, included) and two-way connections (coming soon) stay apart,
// the calendar list matches the app's catalogue, and nothing says two-way sync is available yet.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const sites = require('../server/booking-sites');
const answers = require('../server/answers');

test('the calendar list matches the sites the app offers calendar links for', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'src', 'store-ext.js'), 'utf8');
  const block = src.slice(src.indexOf('BB.ICAL_SITES = BB.ICAL_SITES || ['), src.indexOf('const siteDef'));
  const app = [...block.matchAll(/\['[a-z0-9]+', (?:'([^']+)'|"([^"]+)")/g)].map(m => m[1] || m[2]);
  const ours = sites.CALENDAR.flatMap(x => x[1]);
  assert.deepStrictEqual([...ours].sort(), [...app].sort());
  assert.equal(sites.calendarCount(), app.length + 3);
});

test('two-way list is the 80 Channex sites, picks come from it', () => {
  assert.equal(sites.TWO_WAY.length, 80); assert.equal(new Set(sites.TWO_WAY).size, 80);
  for (const n of sites.TWO_WAY_PICKS.flatMap(x => x[1]).concat(sites.LAUNCH_FIRST, sites.LAUNCH_NEXT)) assert.ok(sites.TWO_WAY.includes(n), n);
});

test('the booking sites page says two-way is coming soon, never available, and names no partners', () => {
  const r = answers.render('https://example.test', '/booking-sites');
  assert.ok(r); const html = r.head + r.body;
  assert.match(html, /Coming soon/); assert.match(html, /not available yet/);
  assert.match(html, /not affiliated with or endorsed by them/);
  assert.doesNotMatch(html, /partner(s|ed)? with us|official partner|£29|live two-way|channex/i);
  for (const n of ['Hipcamp', 'Mr &amp; Mrs Smith', 'Yatra', 'Sawday']) assert.ok(html.includes(n), n);
  assert.ok(answers.list().some(x => x.path === '/booking-sites'));
});

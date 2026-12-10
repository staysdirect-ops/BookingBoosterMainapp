// The email finder: reads hosts' own websites for a public contact email. Research only, nothing is sent.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const F = require('../server/email-finder');
const DB = require('../server/db');

test('finds emails in pages, including written-out ones, and skips junk', () => {
  assert.deepEqual(F.emailsIn('<a href="mailto:Info@GullBarn.co.uk">mail</a> or bookings [at] gullbarn [dot] co.uk'), ['info@gullbarn.co.uk', 'bookings@gullbarn.co.uk']);
  assert.deepEqual(F.emailsIn('logo@2x.png user@example.com 1234@sentry.io name@domain.com'), []);
  assert.equal(F.emailsIn('hello&#64;wren.co.uk')[0], 'hello@wren.co.uk');
  assert.equal(F.emailsIn('<a href="mailto:st&#97;&#121;@b&#114;a&#99;k&#101;nrigg.com">x</a>')[0], 'stay@brackenrigg.com', 'addresses hidden with HTML codes');
  assert.equal(F.pick(['jo@gmail.com', 'stay@wren.co.uk'], 'https://www.wren.co.uk'), 'stay@wren.co.uk', 'own domain first');
  assert.equal(F.pick(['jo@gmail.com'], 'https://www.wren.co.uk'), 'jo@gmail.com');
  assert.equal(F.pick(['info@latinotype.com'], 'https://www.wren.co.uk'), null, 'another business named in the text is not the host');
  assert.deepEqual(F.emailsIn('<p>Email ninette@alnsideassociates.co.ukVisit us</p>'), ['ninette@alnsideassociates.co.uk']);
  assert.deepEqual(F.emailsIn('<style>/* font by info@latinotype.com */</style><!-- dev@agency.com --><p>hi</p>'), []);
  assert.deepEqual(F.contactLinks('<a href="/about">About</a><a href="/contact-us">Get in touch</a><a href="https://other.com/contact">x</a><a href="/rooms">Rooms</a>', 'https://wren.co.uk/'), ['https://wren.co.uk/contact-us', 'https://wren.co.uk/about']);
  assert.equal(F.robotsBlocks('User-agent: *\nDisallow: /'), true);
  assert.equal(F.robotsBlocks('User-agent: *\nDisallow: /admin'), false);
  assert.equal(F.robotsBlocks('User-agent: Googlebot\nDisallow: /'), false);
});

test('scans each host once, follows a contact link, and stores the email without sending anything', async () => {
  const pages = {
    '/a/': '<h1>Gull Barn</h1><a href="/a/contact">Contact us</a>', '/a/contact': 'Email us: <a href="mailto:stay@gullbarn.co.uk">stay@gullbarn.co.uk</a> or call',
    '/b/': '<p>Book now</p>', '/robots.txt': 'User-agent: *\nDisallow: /private',
  };
  const srv = http.createServer((q, s) => { const b = pages[q.url]; s.writeHead(b ? 200 : 404, { 'content-type': 'text/html' }); s.end(b || ''); }).listen(0);
  const base = 'http://localhost:' + srv.address().port;
  const db = DB.open({}); await db.ready; const t = Date.now();
  const ins = (name, site, extra) => db.prepare('INSERT INTO leads (kind, email, name, data, created_at) VALUES (?, ?, ?, ?, ?)').run('import', '', name, JSON.stringify(Object.assign({ Website: site }, extra || {})), t);
  await ins('Gull Barn', base + '/a/'); await ins('Heron Hut', base + '/b/'); await ins('Nope', base + '/c/', { 'Outreach status': 'Do not contact' });
  await db.prepare('INSERT INTO leads (kind, email, name, data, created_at) VALUES (?, ?, ?, ?, ?)').run('import', '', 'No site', '{}', t);
  const f = F({ db });
  test.after(() => srv.close());
  const r = await f.run(10, 3);
  assert.equal(r.scanned, 3); assert.equal(r.found, 1);
  const rows = Object.fromEntries((await db.prepare("SELECT name, email, has_email, data FROM leads").all()).map(x => [x.name, x]));
  assert.equal(rows['Gull Barn'].email, 'stay@gullbarn.co.uk'); assert.equal(Number(rows['Gull Barn'].has_email), 1);
  assert.equal(JSON.parse(rows['Gull Barn'].data)['Email source'], base + '/a/contact');
  assert.equal(JSON.parse(rows['Heron Hut'].data).email_scan.state, 'none');
  assert.equal(JSON.parse(rows['Nope'].data).email_scan.state, 'skipped');
  assert.equal((await f.run(10, 3)).scanned, 0, 'each host is scanned once');
  assert.deepEqual(await f.stats(), { sites: 3, scanned: 3, emails: 1 });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM lead_seq').get()).n, 0, 'nobody is enrolled in any emails');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM outbox').get()).n, 0, 'nothing is sent');
  srv.close(); await db.close();
});

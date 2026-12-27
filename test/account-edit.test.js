// Full account editing: the host changes every detail on their account page, the team edits any account from
// Users, a new web address keeps old links working, and nobody can lock the team out of the admin.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const start = require('./harness');

let t;
test.before(async () => { t = await start(); await t.signup(); await t.sql("UPDATE workspaces SET billing_status = 'active'"); });
test.after(() => t.stop());
const form = (p, o) => t.call(p, { body: new URLSearchParams(o).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const login = email => t.call('/login', { body: new URLSearchParams({ email, password: 'correcthorse1' }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: t.base } });
const wid = async () => (await t.sql("SELECT id FROM workspaces WHERE kind = 'live'"))[0].id;

test('the host changes their phone and web address, and old links keep working', async () => {
  const { slug, p } = await t.home();
  const page = (await t.call('/app/account')).body; assert.match(page, /name="phone"/); assert.match(page, /name="slug" value="test-stays"/);
  assert.equal((await form('/app/account/profile', { owner: 'Test Host', business: 'Test Stays', email: 'host@example.co.uk', phone: '07700 900123', slug: 'Bad Slug!' })).status, 400);
  const r = await form('/app/account/profile', { owner: 'Test Host', business: 'Test Stays', email: 'host@example.co.uk', phone: '07700 900123', slug: 'sea-stays' });
  assert.equal(r.status, 302);
  const boot = (await t.call('/api/state')).body; assert.equal(boot.state.account.phone, '07700 900123');
  assert.match(boot.siteUrls[p.id], /\/s\/sea-stays\//);
  await t.launch(); const nr = await fetch(t.base + '/s/sea-stays/' + p.id); assert.equal(nr.status, 200, 'new address works ' + nr.status);
  assert.equal((await fetch(t.base + '/s/' + slug + '/' + p.id)).status, 200, 'old address still works');
});

test('a new account cannot take an address another account used before', async () => {
  const r = await t.call('/api/signup', { body: { plan: 'Growth', account: { name: 'Other Host', business: 'Test Stays', email: 'other@example.co.uk', password: 'correcthorse1' } } });
  assert.ok(r.status < 400, JSON.stringify(r.body));
  const slugs = (await t.sql("SELECT slug FROM workspaces WHERE kind = 'live' ORDER BY created_at")).map(x => x.slug);
  assert.deepEqual(slugs, ['sea-stays', 'test-stays-2']);
  await login('host@example.co.uk');
});

test('the team edits any account from Users, and cannot change a team admin email away from the team', async () => {
  await t.sql("INSERT INTO kv (k, v) VALUES ('config:admins', 'host@example.co.uk') ON CONFLICT (k) DO UPDATE SET v = excluded.v");
  await login('host@example.co.uk');
  const other = (await t.sql("SELECT w.id, u.id AS uid FROM workspaces w JOIN users u ON u.workspace_id = w.id WHERE u.email = 'other@example.co.uk'"))[0];
  const page = (await t.call('/admin/hosts/' + other.id)).body; assert.match(page, /Edit details/); assert.match(page, new RegExp('name="email_' + other.uid + '"'));
  const saved = await form('/admin/hosts/' + other.id + '/edit', { owner: 'Olive Host', business: 'Olive Stays', phone: '+44 7700 900456', slug: 'olive-stays', ['email_' + other.uid]: 'olive@example.co.uk', ['name_' + other.uid]: 'Olive Host' });
  assert.match(saved.body, /Details saved/);
  const row = (await t.sql('SELECT slug, state FROM workspaces WHERE id = ?', other.id))[0]; const a = JSON.parse(row.state).account;
  assert.equal(row.slug, 'olive-stays'); assert.equal(a.owner, 'Olive Host'); assert.equal(a.business, 'Olive Stays'); assert.equal(a.phone, '+44 7700 900456'); assert.equal(a.email, 'olive@example.co.uk');
  assert.equal((await t.sql('SELECT email FROM users WHERE id = ?', other.uid))[0].email, 'olive@example.co.uk');
  // taken address and someone else's email are refused
  assert.match((await form('/admin/hosts/' + other.id + '/edit', { owner: 'Olive Host', business: 'Olive Stays', slug: 'test-stays' })).body, /already taken/);
  assert.match((await form('/admin/hosts/' + other.id + '/edit', { owner: 'Olive Host', business: 'Olive Stays', slug: 'olive-stays', ['email_' + other.uid]: 'host@example.co.uk' })).body, /already used/);
  // the admin's own sign-in email cannot move off the team list
  const me = (await t.sql("SELECT u.id, u.workspace_id FROM users u WHERE u.email = 'host@example.co.uk'"))[0];
  const lock = await form('/admin/hosts/' + me.workspace_id + '/edit', { owner: 'Test Host', business: 'Test Stays', slug: 'sea-stays', ['email_' + me.id]: 'someone@example.co.uk' });
  assert.match(lock.body, /team admin email/);
  assert.equal((await form('/app/account/profile', { owner: 'Test Host', business: 'Test Stays', email: 'someone@example.co.uk', slug: 'sea-stays' })).status, 400);
  assert.equal((await t.sql('SELECT email FROM users WHERE id = ?', me.id))[0].email, 'host@example.co.uk');
  assert.equal((await t.call('/admin')).status, 200, 'still a team admin');
});

test('a host cannot open the team edit', async () => {
  await t.sql("DELETE FROM kv WHERE k = 'config:admins'");
  const id = await wid();
  assert.equal((await form('/admin/hosts/' + id + '/edit', { owner: 'X Y', business: 'X Y' })).status, 404);
});

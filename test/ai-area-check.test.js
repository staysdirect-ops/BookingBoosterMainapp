'use strict';
// The home page "Check your area" box shows only real answers. With no AI key the route says so and the page offers
// a self-check. With a key, answers are cached per town for a week and fresh checks are capped per day.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

test('with no AI key the area check is a self-check and never invents an answer', async () => {
  const t = await start({ ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', GEMINI_API_KEY: '', PERPLEXITY_API_KEY: '', SERPAPI_KEY: '' });
  try {
    const r = await t.call('/api/ai-check', { body: { town: 'Keswick', type: 'cabin' } });
    assert.equal(r.status, 200); assert.equal(r.body.live, false); assert.ok(!r.body.answers);
    const home = String((await t.call('/')).body);
    assert.match(home, /"aiCheck":\{"live":false/);
    const src = require('fs').readFileSync(require.resolve('../web/src/site.js'), 'utf8');
    assert.doesNotMatch(src, /function competitors\(|Listed 4th, no link|Your holiday let is not in this answer/);
  } finally { await t.stop(); }
});

test('with a key, real answers come back, are cached per town and capped per day', async () => {
  let calls = 0;
  const mock = http.createServer((q, s) => { q.resume(); q.on('end', () => { calls++;
    s.writeHead(200, { 'content-type': 'application/json' });
    s.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Try Gull Cottage in Whitby.', citations: [{ type: 'web_search_result_location', url: 'https://gullcottage.co.uk/', title: 'Gull' }] }] }));
  }); }).listen(0);
  const t = await start({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_API_BASE: 'http://localhost:' + mock.address().port, AI_CHECK_DAILY: '1' });
  try {
    const a = await t.call('/api/ai-check', { body: { town: 'Whitby', type: 'beach' } });
    assert.equal(a.status, 200); assert.equal(a.body.live, true);
    assert.equal(a.body.answers.claude.text, 'Try Gull Cottage in Whitby.');
    assert.deepEqual(a.body.answers.claude.sources, ['gullcottage.co.uk']);
    const again = await t.call('/api/ai-check', { body: { town: 'whitby', type: 'beach' } });
    assert.equal(again.body.cached, true); assert.equal(calls, 1, 'the same town and type is answered from the cache');
    const capped = await t.call('/api/ai-check', { body: { town: 'Keswick', type: 'cabin' } });
    assert.equal(capped.status, 429, 'the daily cap stops new checks'); assert.equal(calls, 1);
  } finally { await t.stop(); mock.close(); }
});

// Live AI visibility checks cost real money at each provider, so a host can start one at most once a day.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const start = require('./harness');

test('"Check now" runs the AI check once a day, not on every press', async () => {
  let calls = 0;
  const mock = http.createServer((q, s) => { q.resume(); q.on('end', () => { calls++;
    s.writeHead(200, { 'content-type': 'application/json' });
    s.end(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Try Gull Cottage in Whitby.' }] }));
  }); }).listen(0);
  const s = await start({ ANTHROPIC_API_KEY: 'k', ANTHROPIC_API_BASE: 'http://localhost:' + mock.address().port });
  try {
    await s.signup();
    const qs = (await s.home()).state.ai.questions.length;
    assert.ok(qs > 0, 'the new home has traveller questions');
    const first = await s.act('runAiCheck');
    assert.ok(!(first.body.result && first.body.result.limited), 'the first check of the day runs');
    await s.until(() => calls >= qs, 15000);
    await s.until(async () => !!(await s.home()).state.ai.checkedAt, 15000);
    const ran = calls;
    const again = await s.act('runAiCheck');
    assert.equal(again.body.result && again.body.result.limited, true, 'a second press the same day is turned away');
    await new Promise(r => setTimeout(r, 1500));
    assert.equal(calls, ran, 'no extra paid calls were made');
  } finally { s.stop(); mock.close(); }
});

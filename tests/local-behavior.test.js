import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {localBehaviorMiddleware} from '../server/local-behavior.js';

async function invoke(mw, method, url, body) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  const req = Readable.from(payload ? [Buffer.from(payload)] : []);
  req.method = method;
  req.url = url;
  req.headers = {'content-type': 'application/json'};

  let statusCode = 200;
  let raw = '';
  const headers = {};
  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(v) {
      statusCode = v;
    },
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    end(chunk = '') {
      raw += String(chunk);
    },
  };

  await mw(req, res, () => {
    statusCode = 404;
    raw = JSON.stringify({error: 'not found'});
  });

  return {status: statusCode, body: raw ? JSON.parse(raw) : null};
}

test('behavior middleware manages rules and runs mock customization loop', async () => {
  const mw = localBehaviorMiddleware();
  const testRuleId = `test_rule_${Date.now()}`;

  try {
    // 1. Create custom rule
    const added = await invoke(mw, 'POST', '/api/behavior/rules', {
      id: testRuleId,
      trigger: '当用户说测试口令芝麻开门时',
      behavior: '歪头害羞脸红并先撇开视线再偷瞄',
    });
    assert.equal(added.status, 200);
    assert.ok(added.body.rules.some(r => r.id === testRuleId));

    // 2. Trigger via mock chat and verify grounded fast_cues
    const chat = await invoke(mw, 'POST', '/api/behavior/chat', {
      message: '芝麻开门',
      characterName: 'Silk',
      useMock: true,
    });
    assert.equal(chat.status, 200);
    assert.ok(chat.body.triggered_rule_ids.includes(testRuleId));
    assert.equal(chat.body.emotion, 'shy');
    assert.ok(Math.abs(chat.body.fast_cues.head_tilt) >= 6);
    assert.ok(chat.body.fast_cues.blush >= 0.55);
    assert.ok(Math.abs(chat.body.fast_cues.gaze_x) >= 0.35);
    assert.ok(chat.body.fast_cues.gaze_return_ms >= 500);
  } finally {
    // 3. Clean up test rule
    const afterDel = await invoke(mw, 'DELETE', `/api/behavior/rules/${encodeURIComponent(testRuleId)}`);
    assert.equal(afterDel.status, 200);
    assert.ok(!afterDel.body.rules.some(r => r.id === testRuleId));
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {selectExpression} from '../src/dialogue-expression.js';

test('reply tone takes priority over the topic of the user message', () => {
  assert.equal(selectExpression('我升职了，但一点也不开心。', '听起来真的很不容易，我陪你。'), 'concerned');
  assert.equal(selectExpression('我考试之前很难过。', '恭喜你通过了！'), 'happy');
  assert.equal(selectExpression('我刚拿到了录取。', '诶？你今天就收到通知了？'), 'surprised');
});

test('context helps when the transcript has no clear tone', () => {
  assert.equal(selectExpression('我今天有点难过。', '想和我说一说吗？'), 'concerned');
  assert.equal(selectExpression('我刚拿到了录取。'), 'happy');
  assert.equal(selectExpression('你今天在忙什么？', '刚在整理笔记。'), 'neutral');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { CHAT_LIMITS, toChatMessages } from './index.js';

// A long code block is cut into whole fences, each message under the platform's limit, in linear time.
// Before, each line added to a message joined every line already in it again to find the message's
// length (a fence's [...lines, line] in pieces, a nested fence's in cutNested), so a message of k lines
// cost k² and a code block of blank lines, about 4,000 to a Slack message, took seconds.

const RUN = 500_000;
// 'a', RUN - 1 blank lines and 'b': short lines, so as many as fit go in each message.
const source = `a${'\n'.repeat(RUN)}b`;
const fence = (lines, open, close) => {
  assert.equal(lines[0], open);
  assert.equal(lines.at(-1), close);
  return lines.slice(1, -1);
};

test('chat: a code block of many short lines is cut into whole fences in linear time', () => {
  const messages = underBudget(1000, () => toChatMessages([{ type: 'code', value: source }], { flavor: 'slack' }));
  assert.equal(messages.length, 126);
  const kept = [];
  for (const m of messages) {
    assert.ok(m.length <= CHAT_LIMITS.slack, `${m.length}`);
    kept.push(...fence(m.split('\n'), '```', '```'));
  }
  // Every line is kept, in order, each message one whole fence.
  assert.equal(kept.join('\n'), source);
});

test('chat: a code block of many short lines in a list item is cut into whole fences in linear time', () => {
  const doc = [{ type: 'list', items: [{ content: [{ type: 'text', value: 'i' }], children: [{ type: 'code', value: source }] }] }];
  const messages = underBudget(1000, () => toChatMessages(doc, { flavor: 'slack' }));
  assert.equal(messages.length, 628);
  const kept = [];
  for (const [i, m] of messages.entries()) {
    assert.ok(m.length <= CHAT_LIMITS.slack, `${m.length}`);
    const lines = m.split('\n');
    // The item's words open the first message; each message is a fence under the item's indent.
    if (i === 0) assert.equal(lines.shift(), '• i');
    kept.push(...fence(lines, '    ```', '    ```'));
  }
  assert.ok(kept.every((l) => l === '' || l.startsWith('    ')));
  assert.equal(kept.map((l) => l.slice(4)).join('\n'), source);
});

test('chat: a fence cut over messages fills each one to the limit, no further', () => {
  // The same cuts as before: a message is as full as its next line allows.
  for (const flavor of ['slack', 'discord']) {
    const max = CHAT_LIMITS[flavor];
    const messages = toChatMessages([{ type: 'code', value: Array.from({ length: 3000 }, (_, i) => `l${i}`).join('\n') }], { flavor });
    for (const [i, m] of messages.entries()) {
      assert.ok(m.length <= max, `${m.length}`);
      if (i < messages.length - 1) {
        const next = messages[i + 1].split('\n')[1];
        assert.ok(m.length + 1 + next.length > max, `${flavor} message ${i} had room for ${next}`);
      }
    }
  }
  assert.deepEqual(toChatMessages([{ type: 'code', value: 'a\n\n\nb' }], { flavor: 'slack' }), ['```\na\n\n\nb\n```']);
});

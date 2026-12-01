// The playground's Use current names button: currentNamesIn moves old field names to current ones.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentNamesIn } from './playground/editing.js';

test('currentNamesIn moves an old field name and counts it', () => {
  const old = `${JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Hi' }] }, null, 2)}\n`;
  const named = currentNamesIn(old);
  assert.equal(named.moved, 1);
  assert.equal(named.dropped, 0);
  assert.equal(named.text, `${JSON.stringify({ blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Hi' }] }] }, null, 2)}\n`);

  const current = '[{"type":"heading","level":2,"content":[{"type":"text","value":"Hi"}]}]';
  assert.deepEqual(currentNamesIn(current), { text: current, moved: 0, dropped: 0 });

  assert.match(currentNamesIn('{"blocks": [').error, /^the JSON does not parse \(line 1, column 13: /);
  assert.equal(currentNamesIn('{"title": "x"}').error, 'the doc has no blocks list');
});

test('currentNamesIn counts a value dropped because the current name already held one', () => {
  const both = JSON.stringify([{ type: 'heading', level: 2, text: 'Old', content: [{ type: 'text', value: 'New' }] }]);
  const named = currentNamesIn(both);
  assert.equal(named.moved, 0);
  assert.equal(named.dropped, 1);
  assert.deepEqual(JSON.parse(named.text), [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'New' }] }]);
});

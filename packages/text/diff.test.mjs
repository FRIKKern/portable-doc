import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffLines } from './diff.js';

test('an oversized unchanged edit shows context instead of removing and adding the same text', () => {
  const old_string = 'same\n'.repeat(2001);
  const rows = diffLines({ file_path: 'sample.txt', old_string, new_string: old_string });
  assert.equal(rows.length, 2001);
  assert.ok(rows.every(({ op, text }) => op === '=' && text === 'same'));
});

test('an unchanged hunk leaves budget to show later removals before additions and keep context', () => {
  const same = 'same\n'.repeat(2000);
  const rows = diffLines({
    file_path: 'sample.txt',
    edits: [
      { old_string: same, new_string: same },
      { old_string: 'old\ncontext', new_string: 'new\ncontext' },
    ],
  });
  assert.ok(rows.slice(0, 2000).every(({ op, text }) => op === '=' && text === 'same'));
  assert.deepEqual(rows.slice(2000), [
    { op: 'gap', text: '' },
    { op: '-', text: 'old' },
    { op: '+', text: 'new' },
    { op: '=', text: 'context' },
  ]);
});

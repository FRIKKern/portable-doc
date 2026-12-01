import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODES, validate } from '@portable-doc/validate';
import { codeDetail } from './commands/codes.js';
import { upgraded } from './commands/upgrade.js';
import { main } from './index.js';

// too_deep's doc is 101 blocks deep and not_a_doc's has no blocks: upgrade reads neither as a doc to fold.
const FOLDED = CODES.filter((code) => code !== 'too_deep' && code !== 'not_a_doc');

test('every codes example upgrade can read is written with current names, and still gets only its own code', () => {
  for (const code of FOLDED) {
    const { doc } = codeDetail(code).example;
    const up = upgraded(doc);
    assert.deepEqual(up.changed, [], `${code}: upgrade would rename ${JSON.stringify(up.changed)}`);
    assert.deepEqual(up.doc, doc, code);
    assert.deepEqual([...new Set(validate(doc).errors.map((e) => e.code))], [code], code);
  }
});

test('the fix hints that show a block show it with content', () => {
  for (const code of ['block_not_object', 'portable_text_block']) {
    const { fix } = codeDetail(code);
    assert.ok(fix.includes('"content": [{ "type": "text", "value": "…" }]'), `${code}: ${fix}`);
    assert.ok(!fix.includes('"text": "…"'), `${code}: ${fix}`);
  }
});

test('codes value_not_allowed --example prints JSON with content and no "text" key', async () => {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['codes', 'value_not_allowed', '--example'], io), 0);
  const doc = JSON.parse(stdout);
  assert.deepEqual(doc.blocks[0].content, [{ type: 'text', value: 'Title' }]);
  assert.ok(!/"text"\s*:/.test(stdout), stdout);
});

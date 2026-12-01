import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { COMMENT, sync } from '../examples/readme-sync/src/readme.mjs';

// The README sync example: README.md written from a doc under a generated-file comment, and the
// first stale line named for --check. Importing it writes nothing: only `npm run readme` there writes.

const example = new URL('../examples/readme-sync/', import.meta.url);
const sample = JSON.parse(fs.readFileSync(new URL('docs/readme.json', example), 'utf8'));

test('from nothing, the text is the comment line, a blank line, then toMarkdown of the doc, and it is stale', () => {
  const { text, stale, line } = sync(sample, '');
  assert.ok(COMMENT.startsWith('<!--') && COMMENT.endsWith('-->') && !COMMENT.includes('\n'), COMMENT);
  assert.equal(text, `${COMMENT}\n\n${toMarkdown(sample)}`);
  assert.ok(!text.includes('\n---\n') && !text.includes('{#'), text);
  assert.deepEqual({ stale, line }, { stale: true, line: 1 });
});

test('the same text is not stale; one word changed is, at that line', () => {
  const { text } = sync(sample, '');
  assert.deepEqual(sync(sample, text), { text, stale: false, line: null });
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.includes('never copied by hand'));
  assert.ok(at > 0, text);
  const edited = text.replace('never copied by hand', 'not copied by hand');
  assert.deepEqual(sync(sample, edited), { text, stale: true, line: at + 1 });
  assert.deepEqual(sync(sample, `${text}more\n`), { text, stale: true, line: lines.length });
});

test('the committed README.md is the one sync writes, so the example stays true', () => {
  const current = fs.readFileSync(new URL('README.md', example), 'utf8');
  assert.deepEqual(sync(sample, current), { text: current, stale: false, line: null });
});

test('importing the module writes nothing', async () => {
  const list = () => fs.readdirSync(example, { recursive: true }).sort();
  const before = list();
  await import('../examples/readme-sync/src/readme.mjs?fresh');
  assert.deepEqual(list(), before);
});

// Share link on an example still as it opened gives the short `#example=<id>` link the
// docs-site Try it links use; an edited doc is carried in the link as `#doc=`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playgroundExamples } from './playground/examples.mjs';
import { decodeShare, shareHashOf } from './playground/share.js';
import { opening } from './playground/ways-in.js';

const examples = playgroundExamples();
const heading = examples.find((example) => example.id === 'block-heading');
const empty = { getItem: () => null, setItem() {} };

test('an unchanged example shares #example=block-heading', async () => {
  assert.ok(heading, 'the menu has a heading example');
  const hash = await shareHashOf(JSON.stringify(heading.doc), heading);
  assert.equal(hash, '#example=block-heading');
  const opened = await opening(examples, hash, empty);
  assert.equal(opened.exampleId, 'block-heading');
  assert.deepEqual(JSON.parse(opened.text), heading.doc, 'the link opens the same example');
});

test('a reformatted example still does', async () => {
  assert.equal(await shareHashOf(JSON.stringify(heading.doc, null, 2), heading), '#example=block-heading');
  assert.equal(await shareHashOf(`\n  ${JSON.stringify(heading.doc, null, 7)}\n`, heading), '#example=block-heading');
});

test('an edited example shares #doc=', async () => {
  const edited = JSON.stringify({ blocks: [...heading.doc.blocks, { type: 'divider' }] });
  const hash = await shareHashOf(edited, heading);
  assert.match(hash, /^#doc=(pack|deflate|json)\./);
  assert.equal(await decodeShare(hash), edited);
  const broken = JSON.stringify(heading.doc).slice(0, -1);
  assert.equal(await decodeShare(await shareHashOf(broken, heading)), broken, 'text that does not parse is carried as typed');
  assert.match(await shareHashOf(JSON.stringify(heading.doc), undefined), /^#doc=/, 'no example open: the doc goes in the link');
});

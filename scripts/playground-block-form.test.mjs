// The playground's Fields pane: fieldsOf reads a block's fields from its type's schema properties,
// and setField writes one change back as that block alone, laid out with the text's indent, so the
// rest of the JSON stays as typed; a value the validator refuses is refused with its words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { readBlockSchema } from '../packages/validate/spec-schema.js';
import { explainWith, readCodes } from '../packages/mcp/explain-words.js';
import { blockPathOf, fieldsOf, setField, valueOf } from './playground/block-form.js';

const explain = explainWith(readCodes(fs.readFileSync(new URL('../packages/validate/CODES.md', import.meta.url), 'utf8')));
const checkOf = (doc) => {
  const result = validate(doc);
  return result.ok ? [] : explain(result.errors, doc);
};
const image = JSON.parse(fs.readFileSync(new URL('../goldens/blocks/image.golden.json', import.meta.url), 'utf8')).input;
const doc = () => ({
  title: 'Harbour',
  blocks: [
    { type: 'heading', id: 'top', level: 2, text: 'Tides' },
    structuredClone(image),
    { type: 'paragraph', text: 'High and low.' },
  ],
});

test('fields for an image block are src, alt, width, height and bleed, each with an input that fits', () => {
  const FIVE = ['src', 'alt', 'width', 'height', 'bleed'];
  const all = fieldsOf(image);
  // Every other property the spec gives image (Barkpark's split adds a binding object), read from the schema, not
  // from the pane: the pane shows each one, read-only. The shared ones (type, id, locked, role) are never fields.
  const others = Object.keys(readBlockSchema().definitions.blocks.image.properties).filter((key) => !FIVE.includes(key) && !['type', 'id', 'locked', 'role'].includes(key));
  assert.deepEqual(all.filter((f) => !FIVE.includes(f.key)).map((f) => [f.key, f.kind]), others.map((key) => [key, 'read-only']), 'each other image field the spec has, shown read-only');
  const fields = all.filter((f) => FIVE.includes(f.key));
  assert.deepEqual(fields.map((f) => f.key), FIVE);
  assert.deepEqual(fields.map((f) => f.kind), ['text', 'text', 'text', 'text', 'checkbox']);
  assert.deepEqual(fields.map((f) => f.value), [image.src, image.alt, image.width, image.height, image.bleed]);
  const bleed = fields.find((f) => f.key === 'bleed');
  for (const checked of [true, false]) {
    const done = setField(JSON.stringify(doc()), '/blocks/1', 'bleed', valueOf(bleed, checked), checkOf);
    assert.deepEqual(JSON.parse(done.text).blocks[1], { ...image, bleed: checked });
  }
  assert.match(setField(JSON.stringify(doc()), '/blocks/1', 'bleed', 'true', checkOf).error, /^bleed refused: .+/);
  assert.equal(fields.find((f) => f.key === 'width').numeric, true, 'width takes a number or a string');
  assert.equal(valueOf(fields.find((f) => f.key === 'width'), '800'), 800);
  assert.equal(valueOf(fields.find((f) => f.key === 'width'), '50%'), '50%');
  assert.equal(valueOf(fields.find((f) => f.key === 'alt'), ''), undefined, 'a cleared box drops the field');
  const heading = fieldsOf({ type: 'heading', level: 2, content: [] });
  assert.equal(heading.find((f) => f.key === 'level').kind, 'number');
  assert.equal(heading.find((f) => f.key === 'content').kind, 'read-only', 'content is shown, not edited');
  assert.equal(fieldsOf({ type: 'callout', collapsed: true }).find((f) => f.key === 'collapsed').kind, 'checkbox');
  assert.deepEqual(fieldsOf({ type: 'no-such-block' }), []);
});

test('setting alt changes only that block in the JSON text, at its indent', () => {
  for (const [indent, end] of [[2, '\n'], ['\t', ''], [0, '']]) {
    const text = JSON.stringify(doc(), null, indent) + end;
    const done = setField(text, '/blocks/1', 'alt', 'Boats at dawn', checkOf);
    assert.equal(done.error, undefined, `indent ${JSON.stringify(indent)}`);
    const want = doc();
    want.blocks[1].alt = 'Boats at dawn';
    assert.equal(done.text, JSON.stringify(want, null, indent) + end, `indent ${JSON.stringify(indent)}`);
    assert.equal(done.text.slice(0, done.start), text.slice(0, done.start), 'the text before the block stays');
    assert.equal(done.text.slice(done.start + done.replacement.length), text.slice(done.end), 'the text after the block stays');
  }
});

test('a cleared field leaves the block; a value the validator refuses leaves the text and says why', () => {
  const text = JSON.stringify(doc(), null, 2);
  const cleared = setField(text, '/blocks/1', 'alt', undefined, checkOf);
  assert.equal(Object.hasOwn(JSON.parse(cleared.text).blocks[1], 'alt'), false);
  const refused = setField(text, '/blocks/0', 'level', 9, checkOf);
  assert.equal(refused.text, undefined);
  assert.match(refused.error, /^level refused: .+/);
  assert.equal(setField(text, '/blocks/0', 'level', 3, checkOf).error, undefined);
  assert.match(setField(text, '/blocks/7', 'alt', 'x').error, /no longer in the JSON/);
  assert.match(setField('{"blocks": [', '/blocks/0', 'alt', 'x').error, /does not parse/);
});

test('blockPathOf finds the block a jump lands in, a bare array too', () => {
  assert.equal(blockPathOf(doc(), '/blocks/0/level'), '/blocks/0');
  assert.equal(blockPathOf(doc(), '/blocks/1'), '/blocks/1');
  assert.equal(blockPathOf(doc(), ''), null);
  assert.equal(blockPathOf(doc().blocks, '/2/text'), '/2');
});

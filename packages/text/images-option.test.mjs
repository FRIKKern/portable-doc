// The images option: 'alt' writes each image as its alt alone, 'none' leaves it out (a figure keeps
// its caption), in toMarkdown and toPlainText; another value, or round-trip with any but 'inline', throws.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const SRC = 'https://img.example/cat.png';
const FIG = 'https://img.example/dog.png';
const doc = [
  { type: 'paragraph', content: [{ type: 'text', value: 'Before the pictures.' }] },
  { type: 'image', src: SRC, alt: 'A cat asleep' },
  { type: 'figure', child: { type: 'image', src: FIG, alt: 'A dog running' }, caption: 'The dog at noon' },
];

for (const [name, write] of [['toMarkdown', toMarkdown], ['toPlainText', toPlainText]]) {
  test(`${name}: images 'inline' (the default) keeps each image's address`, () => {
    assert.equal(write(doc, { images: 'inline' }), write(doc));
    assert.ok(write(doc).includes(SRC));
  });

  test(`${name}: images 'alt' writes the alt alone, with no address`, () => {
    const out = write(doc, { images: 'alt' });
    for (const s of ['Before the pictures.', 'A cat asleep', 'A dog running', 'The dog at noon']) assert.ok(out.includes(s), s);
    assert.ok(!out.includes(']('), out);
    assert.ok(!out.includes(SRC) && !out.includes(FIG), out);
    assert.ok(!out.includes('Image'), out);
  });

  test(`${name}: images 'none' leaves the paragraph and the caption only`, () => {
    const out = write(doc, { images: 'none' });
    assert.ok(out.includes('Before the pictures.') && out.includes('The dog at noon'), out);
    for (const s of ['A cat asleep', 'A dog running', SRC, FIG, '](']) assert.ok(!out.includes(s), s);
  });

  test(`${name}: any other images value is a TypeError`, () => {
    for (const v of ['x', true, null, 1]) assert.throws(() => write(doc, { images: v }), TypeError);
  });
}

const FIELD = 'https://img.example/owl.png';
const fieldDoc = [
  { type: 'paragraph', content: [{ type: 'text', value: 'Before the field.' }] },
  { type: 'field-image', label: 'Owl photo', value: FIELD },
];

for (const [name, write] of [['toMarkdown', toMarkdown], ['toPlainText', toPlainText]]) {
  test(`${name}: images 'none' writes no address for a field-image block`, () => {
    const out = write(fieldDoc, { images: 'none' });
    assert.ok(out.includes('Before the field.'), out);
    for (const s of [FIELD, '](']) assert.ok(!out.includes(s), s);
  });

  test(`${name}: images 'alt' writes a field-image block's label alone`, () => {
    const out = write(fieldDoc, { images: 'alt' });
    assert.ok(out.includes('Owl photo'), out);
    for (const s of [FIELD, '](', 'Owl photo:']) assert.ok(!out.includes(s), s);
  });

  test(`${name}: images 'inline' keeps a field-image block's address`, () => {
    assert.ok(write(fieldDoc).includes(FIELD));
  });
}

test("round-trip mode refuses images but 'inline'", () => {
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', images: 'alt' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', images: 'none' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', images: 'x' }), TypeError);
  assert.equal(typeof toMarkdown(doc, { mode: 'round-trip', images: 'inline' }).markdown, 'string');
});

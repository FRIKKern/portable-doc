// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromRtf } from './rtf-import.js';

const t = (value) => ({ type: 'text', value });

// As Word writes it: a stylesheet naming heading 1, an \info title and author, a bulleted list in
// \listtext, a 2x2 table and a HYPERLINK field; a non-Latin word as \u escapes with a ? fallback.
const NOTE = String.raw`{\rtf1\ansi\ansicpg1252\deff0
{\fonttbl{\f0\froman Times New Roman;}{\f1\fswiss Arial;}}
{\colortbl;\red255\green0\blue0;}
{\stylesheet{\s0 Normal;}{\s1\outlinelevel0 heading 1;}{\*\cs10 Default Paragraph Font;}}
{\info{\title Field notes}{\author Ada Example}}
\pard\s1 Garden plan\par
\pard\s0 Plain, {\b bold} and {\i italic} words, caf\'e9 and \u1052?\u1080?\u1088?.\par
{\listtext\f1\'b7\tab}Beans\par
{\listtext\f1\'b7\tab}Peas\par
\pard\trowd\cellx2000\cellx4000
\intbl Row\cell Count\cell\row
\intbl Beans\cell 4\cell\row
\pard See {\field{\*\fldinst HYPERLINK "https://example.com/seeds"}{\fldrslt {\ul seed list}}} now.\par
}`;

test('an RTF note imports its title, author, a heading, marks, a \\u word, a list, a table and a link as a valid doc', () => {
  const { doc, notices } = fromRtf(NOTE);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices, []);
  assert.equal(doc.title, 'Field notes');
  assert.deepEqual(doc.meta, { author: 'Ada Example' });
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Garden plan')] },
    {
      type: 'paragraph',
      content: [t('Plain, '), { type: 'strong', children: [t('bold')] }, t(' and '), { type: 'em', children: [t('italic')] }, t(' words, caf\u00e9 and \u041c\u0438\u0440.')],
    },
    { type: 'list', ordered: false, items: [[t('Beans')], [t('Peas')]] },
    { type: 'table', rows: [[[t('Row')], [t('Count')]], [[t('Beans')], [t('4')]]] },
    { type: 'paragraph', content: [t('See '), { type: 'link', href: 'https://example.com/seeds', children: [{ type: 'underline', children: [t('seed list')] }] }, t(' now.')] },
  ]);
});

test('import reads a .rtf file by its name; a file that is not RTF is refused in plain words', () => {
  const read = importText('note.rtf', NOTE);
  assert.ok(validate(read.doc).ok);
  assert.equal(read.doc.blocks[0].type, 'heading');
  assert.deepEqual(fromRtf('just words').failure, { kind: 'rtf', message: 'not an RTF file: it does not start with {\\rtf' });
  assert.equal(importText('note.rtf', 'just words').failure.kind, 'rtf');
});

test('a picture and an object are skipped with a notice each and never run; \\bin data is skipped; a numbered \\pntext list is ordered', () => {
  const rtf = String.raw`{\rtf1\ansi Before {\pict\pngblip\picw10 89504e47} after.\par
{\object\objemb{\*\objdata 0105}{\result kept}}\par
{\*\unknown hidden}{\pntext 1.\tab}First\par
{\pntext 2.\tab}Second\par
{\pict\bin4 {}\\x} tail\par}`;
  const { doc, notices } = fromRtf(rtf);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(
    notices.map((n) => [n.code, n.line]),
    [['rtf_picture_skipped', 1], ['rtf_object_skipped', 2]],
  );
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: [t('Before  after.')] },
    { type: 'list', ordered: true, items: [[t('First')], [t('Second')]] },
    { type: 'paragraph', content: [t('tail')] },
  ]);
});

test('\\ansicpg reads 8-bit text in its code page, and \\uc0 skips nothing', () => {
  const { doc } = fromRtf(String.raw`{\rtf1\ansi\ansicpg1251 \'cf\'f0\'e8\'e2\'e5\'f2 {\uc0\u8364} \line next\par}`);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('\u041f\u0440\u0438\u0432\u0435\u0442 \u20ac \nnext')] }]);
});

test('hostile RTF is cut by the work meter: 10,000 nested groups, a huge \\bin and a million control words each finish under 1 s', () => {
  const deep = underBudget(1000, () => fromRtf(`{\\rtf1 ${'{'.repeat(10_000)}deep words${'}'.repeat(10_000)}}`));
  assert.ok(validate(deep.doc).ok);
  const cut = deep.notices.find((n) => n.code === 'import_work_spent');
  assert.ok(cut, JSON.stringify(deep.notices));
  assert.deepEqual(deep.doc.blocks.at(-1), { type: 'paragraph', content: [t('deep words')] });

  const bin = underBudget(1000, () => fromRtf(`{\\rtf1 {\\pict\\bin20000000 ${'x'.repeat(20_000_000)}} after\\par}`));
  assert.ok(validate(bin.doc).ok);
  assert.ok(bin.notices.some((n) => n.code === 'import_work_spent'));

  const words = underBudget(1000, () => fromRtf(`{\\rtf1 ${'\\b\\b0'.repeat(500_000)} end\\par}`));
  assert.ok(validate(words.doc).ok);
  assert.deepEqual(words.doc.blocks, [{ type: 'paragraph', content: [t('end')] }]);
});

test('a tiny budget cuts the parse, and the rest of the words are kept as one plain paragraph', () => {
  const rtf = `{\\rtf1 ${Array.from({ length: 50 }, (_, i) => `item ${i}\\par`).join('\n')}}`;
  const { doc, notices } = fromRtf(rtf, { budget: 200 });
  assert.ok(validate(doc).ok);
  assert.ok(notices.some((n) => n.code === 'import_work_spent'));
  assert.ok(JSON.stringify(doc).includes('item 49'));
});

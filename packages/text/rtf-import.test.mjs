// SPDX-License-Identifier: Apache-2.0
// fromRtf reads an RTF file's paragraphs, marks, heading styles, lists, tables and links (rtf-import.js),
// leaves pictures and objects out with a notice, and charges every token to the import's one work meter,
// so a hostile file stays cheap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromRtf } from './index.js';
import { workMeter } from './import-work.js';

// RTF source as written: String.raw keeps each backslash. B writes the ones before a \u word.
const B = '\\';
const rtf = String.raw;
const t = (value) => [{ type: 'text', value }];
const RUSSIAN = [1055, 1088, 1080, 1074, 1077, 1090].map((n) => `${B}u${n}?`).join('');

const NOTE = rtf`{\rtf1\ansi \ansicpg1252\deff0{\fonttbl{\f0 Times;}{\f1 Symbol;}}{\colortbl;\red0\green0\blue0;}
{\stylesheet{\s0 Normal;}{\s1 heading 1;}{\*\cs10 Default Paragraph Font;}}
{\info{\title Trip notes}{\author Ada}{\company Acme}}
\pard\s1 Packing\par
\pard\s0 Some {\b bold} and {\i italic} words, caf\'e9 and ${RUSSIAN}.\par
{\pntext \f1\'b7\tab}\pard socks\par
{\pntext \f1\'b7\tab}\pard maps\par
\trowd\cellx1000\cellx2000\pard\intbl A1\cell B1\cell\row
\trowd\cellx1000\cellx2000\pard\intbl A2\cell B2\line more\cell\row
\pard See {\field{\*\fldinst{HYPERLINK "https://example.com/trip"}}{\fldrslt{\ul the site}}} or {\field{\*\fldinst HYPERLINK "javascript:alert(1)"}{\fldrslt this}}.\par
}`;

test('an RTF note with a Heading 1, bold and italic, a \\u word, a bulleted list, a 2x2 table and a HYPERLINK field reads as those blocks', () => {
  const { doc, notices } = fromRtf(NOTE);
  assert.deepEqual(doc, {
    title: 'Trip notes',
    meta: { author: 'Ada' },
    blocks: [
      { type: 'heading', level: 1, content: t('Packing') },
      {
        type: 'paragraph',
        content: [...t('Some '), { type: 'strong', children: t('bold') }, ...t(' and '), { type: 'em', children: t('italic') }, ...t(' words, café and Привет.')],
      },
      { type: 'list', ordered: false, items: [t('socks'), t('maps')] },
      { type: 'table', rows: [[t('A1'), t('B1')], [t('A2'), t('B2\nmore')]] },
      // The link's address is kept, never fetched; a javascript: one links nowhere and keeps its words.
      { type: 'paragraph', content: [...t('See '), { type: 'link', href: 'https://example.com/trip', children: [{ type: 'underline', children: t('the site') }] }, ...t(' or this.')] },
    ],
  });
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
  // import note.rtf reads it the same way, the ending in any case.
  assert.deepEqual(importText('note.RTF', NOTE), { doc, notices: [] });
});

test('an outline level makes a heading, a numbered marker an ordered list, and \\uc skips its fallback', () => {
  const { doc } = fromRtf(rtf`{\rtf1 \pard\outlinelevel1 Plan\par
\pard{\listtext 1.\tab}first\par
{\listtext 2.\tab}second\par
\pard\uc2\u1488\'3f\'3f\u1497??\par}`);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 2, content: t('Plan') },
    { type: 'list', ordered: true, items: [t('first'), t('second')] },
    { type: 'paragraph', content: t('אי') },
  ]);
});

test('a \\pict and an \\object are left out with one notice each, a \\bin payload skipped whole', () => {
  const { doc, notices } = fromRtf(rtf`{\rtf1 Before.\par
{\pict\pngblip\bin4 {}{}}{\pict\pngblip 89504e47}{\object\objemb{\*\objdata 0102}}After.\par}`);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: t('Before.') }, { type: 'paragraph', content: t('After.') }]);
  assert.deepEqual(notices, [
    { code: 'rtf_object_skipped', path: '/blocks/1', line: 2, kind: 'pict', count: 2 },
    { code: 'rtf_object_skipped', path: '/blocks/1', line: 2, kind: 'object', count: 1 },
  ]);
});

test('every token draws on the meter it is handed, and past the budget the rest keeps its words with the budget notice', () => {
  const meter = workMeter();
  fromRtf(NOTE, meter);
  assert.ok(meter.spent >= NOTE.length, `spent ${meter.spent}`);
  const { doc, notices } = fromRtf(rtf`{\rtf1 one\par
two {\b three}\par
four}`, { budget: 40 });
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: t('one') }, { type: 'paragraph', content: t('two three four') }]);
  assert.deepEqual(notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 2, lines: 2 }]);
});

test('10,000 nested groups are cut by the meter, a huge \\bin payload and a million control words finish, each under 1 s', () => {
  const nested = underBudget(1000, () => fromRtf(`{${B}rtf1 ${'{'.repeat(10_000)}deep${'}'.repeat(10_000)}}`));
  assert.deepEqual(nested.doc.blocks, [{ type: 'paragraph', content: t('deep') }]);
  assert.equal(nested.notices[0].code, 'import_work_spent');
  const bin = underBudget(1000, () => fromRtf(`{${B}rtf1 {${B}pict${B}bin5000000 ${'x'.repeat(5_000_000)}}after${B}par}`));
  assert.deepEqual(bin.doc.blocks, [{ type: 'paragraph', content: t('after') }]);
  assert.equal(bin.notices[0].kind, 'pict');
  const words = underBudget(1000, () => fromRtf(`{${B}rtf1 ${`${B}b ${B}b0 `.repeat(500_000)}end${B}par}`));
  assert.deepEqual(words.doc.blocks, [{ type: 'paragraph', content: t('end') }]);
  for (const out of [nested, bin, words]) assert.ok(validate(out.doc).ok);
});

test('anything that is not RTF text gives an empty doc and never throws', () => {
  for (const input of [undefined, null, 42, '', '{', '}}}', rtf`{\*\fldinst x}{\fldrslt\u}${B}`, rtf`{\rtf1\ansicpg99999 \'e9}`]) {
    const { doc } = fromRtf(input);
    assert.ok(validate(doc).ok, String(input));
  }
});

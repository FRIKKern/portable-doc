// SPDX-License-Identifier: Apache-2.0
// fromRtf reads an RTF file's paragraphs, marks, heading styles, lists, tables and links (rtf-import.js),
// leaves pictures and objects out with a notice, and charges every token to the import's one work meter,
// so a hostile file stays cheap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { fromRtf, toRtf } from './index.js';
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

test('an ordered list toRtf wrote reads back at its start: 0, 3, five digits and the largest safe number, 1 left out', () => {
  for (const start of [0, 3, 12345, Number.MAX_SAFE_INTEGER]) {
    const doc = [{ type: 'list', ordered: true, start, items: [t('first'), t('second')] }];
    assert.deepEqual(fromRtf(toRtf(doc)), { doc: { blocks: doc }, notices: [] }, `start ${start}`);
    assert.ok(validate({ blocks: doc }).ok);
  }
  const one = [{ type: 'list', ordered: true, items: [t('first'), t('second')] }];
  assert.deepEqual(fromRtf(toRtf([{ ...one[0], start: 1 }])), { doc: { blocks: one }, notices: [] });
  // A number past the safe ones, a letter or a roman numeral still makes an ordered list, with no start.
  const { doc } = fromRtf(rtf`{\rtf1 {\listtext 9007199254740993.\tab}big\par
\pard then\par {\listtext (c)\tab}see\par
{\listtext iv.\tab}four\par}`);
  assert.deepEqual(doc.blocks, [
    { type: 'list', ordered: true, items: [t('big')] },
    { type: 'paragraph', content: t('then') },
    { type: 'list', ordered: true, items: [t('see'), t('four')] },
  ]);
});

test('a list marker holding a million digits or a million spaces reads in linear time, under 1 s', () => {
  const digits = underBudget(1000, () => fromRtf(`{${B}rtf1 {${B}listtext ${'7'.repeat(1_000_000)}.}item${B}par}`));
  assert.deepEqual(digits.doc.blocks, [{ type: 'list', ordered: true, items: [t('item')] }]);
  const spaces = underBudget(1000, () => fromRtf(`{${B}rtf1 {${B}listtext x${' '.repeat(1_000_000)}}item${B}par}`));
  assert.deepEqual(spaces.doc.blocks, [{ type: 'list', ordered: false, items: [t('item')] }]);
  for (const out of [digits, spaces]) assert.ok(validate(out.doc).ok);
});

test('a \\chftn and its {\\footnote} read as a [n] marker and a footnote block, the paragraph keeping its style', () => {
  // As Word writes a note: its \pard and \s inside the note shape the note, not the heading the marker sits in.
  const { doc, notices } = fromRtf(rtf`{\rtf1{\stylesheet{\s0 Normal;}{\s1 heading 1;}{\s16 footnote text;}}
\pard\s1 Packing{\super\chftn}{\footnote\pard\plain\s16 {\super\chftn} Weigh it\par first.}\par
\pard\s0 Tents{\super\chftn}{\footnote {\super\chftn} Caf\'e9 ones} and maps.\par}`);
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: t('Packing[1]') },
    { type: 'paragraph', content: t('Tents[2] and maps.') },
    { type: 'footnote', notes: [{ text: 'Weigh it first.' }, { text: 'Café ones' }] },
  ]);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
});

test('a starred {\\*\\footnote}, as LibreOffice writes it, is a note too: each marker its own number', () => {
  const { doc, notices } = fromRtf(rtf`{\rtf1 A{\super\chftn{\*\footnote \chftn one}} B{\super\chftn{\*\footnote \chftn two}}\par}`);
  assert.deepEqual(doc.blocks, [
    { type: 'paragraph', content: t('A[1] B[2]') },
    { type: 'footnote', notes: [{ text: 'one' }, { text: 'two' }] },
  ]);
  assert.deepEqual(notices, []);
  assert.ok(validate(doc).ok);
});

test('a doc with notes toRtf wrote reads back as the doc: each marker in place, the notes in a footnote block', () => {
  const doc = [
    { type: 'paragraph', content: t('See the map[1] and the list[2].') },
    { type: 'paragraph', content: t('Then go.') },
    { type: 'footnote', notes: [{ text: 'Drawn in 2019.' }, { text: 'Kept short.' }] },
  ];
  assert.deepEqual(fromRtf(toRtf(doc)), { doc: { blocks: doc }, notices: [] });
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

// Where a budget cut falls, the rest of the paragraph reads as the same words a full read gives: every escape
// decoded (\{ \} \\ \'hh \uN with its fallback, \~ \emdash), the fallback of a \uN read before the cut left
// out, and no space put into a word the cut fell inside.
const ESCAPED = rtf`Set \{a\} to C:\\temp, caf\'e9 \u-10179?\u-8704? na\u239?ve\~ok\emdash done`;
const WORDS = 'Set {a} to C:\\temp, café 😀 naïve\u00a0ok—done';

/** The work the import spends reading `prefix`: a budget from it on cuts the text after it. */
function spent(prefix) {
  const meter = workMeter();
  fromRtf(prefix, meter);
  return meter.spent;
}

test('past the budget the rest of a paragraph keeps every escaped character, wherever the cut falls', () => {
  const head = rtf`{\rtf1\uc1 {\b one}\par `;
  const src = head + ESCAPED + rtf`\par}`;
  const full = [{ type: 'paragraph', content: [{ type: 'strong', children: t('one') }] }, { type: 'paragraph', content: t(WORDS) }];
  assert.deepEqual(fromRtf(src), { doc: { blocks: full }, notices: [] });
  for (let budget = spent(head); budget < spent(head + ESCAPED + rtf`\par`); budget++) {
    const { doc, notices } = fromRtf(src, { budget });
    assert.deepEqual(doc, { blocks: full }, `budget ${budget}`);
    assert.deepEqual(notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 1, lines: 1 }], `budget ${budget}`);
  }
});

test('a doc toRtf wrote, cut anywhere in its last paragraph, reads back as the doc with the budget notice', () => {
  const doc = [
    { type: 'paragraph', content: [{ type: 'em', children: t('first') }] },
    { type: 'paragraph', content: t('Set {a} to C:\\temp, café 😀 naïve\u00a0ok — done') },
  ];
  const src = toRtf(doc);
  assert.deepEqual(fromRtf(src), { doc: { blocks: doc }, notices: [] });
  const last = src.lastIndexOf(rtf`\pard`);
  for (let budget = spent(src.slice(0, last)); budget < spent(src.slice(0, src.indexOf(rtf`\par` + '\n', last) + 4)); budget++) {
    const out = fromRtf(src, { budget });
    assert.deepEqual(out.doc, { blocks: doc }, `budget ${budget}`);
    assert.deepEqual(out.notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 6, lines: 3 }], `budget ${budget}`);
  }
});

test('a rest of 200,000 escapes past the budget reads whole in linear time, under 1 s', () => {
  const n = 200_000;
  const head = rtf`{\rtf1\uc1 x\par `;
  const src = head + rtf`\u233?\'e9\{\}\\`.repeat(n) + rtf`\par}`;
  const { doc, notices } = underBudget(1000, () => fromRtf(src, { budget: spent(head) }));
  assert.ok(doc.blocks.length === 2 && doc.blocks[1].content[0].value === 'éé{}\\'.repeat(n), 'the rest reads whole');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: t('x') }, { type: 'paragraph', content: t('éé{}\\'.repeat(n)) }]);
  assert.deepEqual(notices, [{ code: 'import_work_spent', rule: 'budget', path: '/blocks/1', line: 1, lines: 1 }]);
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

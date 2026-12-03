// SPDX-License-Identifier: Apache-2.0
// fromRtf reads what WordPad, TextEdit and Word write (rtf-import.js): headings by style, marks, Unicode,
// lists, tables and HYPERLINK fields; pictures are left out with a notice, and every token is charged to
// the import's one work meter, so a hostile file stays cheap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { RTF_EMBED_SKIPPED, fromRtf } from './index.js';

const t = (value) => ({ type: 'text', value });

const NOTE = String.raw`{\rtf1\ansi\ansicpg1252\deff0{\fonttbl{\f0\fswiss Helvetica;}}{\colortbl;\red0\green0\blue0;}
{\stylesheet{\s0 Normal;}{\s1\sbasedon0 heading 1;}}
{\info{\title Field notes}{\author Ada Example}}
\pard\s1\b0 Trip plan\par
\pard\s0 We go {\b far} and {\i fast}, caf\'e9 and \uc1\u1052?\u1080?\u1088? too.\par
\pard{\listtext\'95\tab}\ls1 maps\par
{\listtext\'95\tab}snacks\par
\pard\intbl\trowd\cellx1000\cellx2000 A\cell B\cell\row
\pard\intbl\trowd\cellx1000\cellx2000 1\cell 2\cell\row
\pard See {\field{\*\fldinst{ HYPERLINK "https://example.com/a" }}{\fldrslt{\ul the site}}}.\par
{\pict\pngblip\picw10\pich10 89504e470d0a1a0a}
}`;

test('an RTF with a heading style, marks, Unicode, a list, a 2x2 table and a HYPERLINK field reads as those blocks', () => {
  const { doc, notices } = fromRtf(NOTE);
  assert.equal(doc.title, 'Field notes');
  assert.equal(doc.meta.author, 'Ada Example');
  assert.deepEqual(doc.blocks, [
    { type: 'heading', level: 1, content: [t('Trip plan')] },
    {
      type: 'paragraph',
      content: [t('We go '), { type: 'strong', children: [t('far')] }, t(' and '), { type: 'em', children: [t('fast')] }, t(', café and Мир too.')],
    },
    { type: 'list', ordered: false, items: [[t('maps')], [t('snacks')]] },
    { type: 'table', rows: [[[t('A')], [t('B')]], [[t('1')], [t('2')]]] },
    { type: 'paragraph', content: [t('See '), { type: 'link', href: 'https://example.com/a', children: [{ type: 'underline', children: [t('the site')] }] }, t('.')] },
  ]);
  assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.deepEqual(notices.map((n) => [n.code, n.kind, n.count, n.line]), [[RTF_EMBED_SKIPPED, 'picture', 1, 11]]);
});

test('import note.rtf reads it with fromRtf, an outline level makes a heading, and a file not opening with {\\rtf is refused', () => {
  const out = importText('note.rtf', String.raw`{\rtf1 \pard\outlinelevel1 Part\par \pard{\listtext 1.\tab}first\par {\listtext 2.\tab}second\par}`);
  assert.deepEqual(out.doc.blocks, [
    { type: 'heading', level: 2, content: [t('Part')] },
    { type: 'list', ordered: true, items: [[t('first')], [t('second')]] },
  ]);
  assert.deepEqual(importText('note.rtf', 'plain words').failure, { kind: 'rtf', message: 'not an RTF file: it does not open with {\\rtf' });
});

test('a field that is not a safe link keeps its words, and \\bin bytes and objects are never read as text', () => {
  const rtf = String.raw`{\rtf1 {\field{\*\fldinst HYPERLINK "javascript:alert(1)"}{\fldrslt click}} {\object{\*\objdata 0102}{\result kept}}{\pict\bin4 ab}c}after\par}`;
  const { doc, notices } = fromRtf(rtf);
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('click after')] }]);
  assert.deepEqual(notices.map((n) => [n.kind, n.count]), [['object', 1], ['picture', 1]]);
});

test('10,000 nested groups are cut by the meter under 1 s, with its notice', () => {
  const rtf = `{\\rtf1 ${'{'.repeat(10_000)}deep${'}'.repeat(10_000)}}`;
  const { doc, notices } = underBudget(1000, () => fromRtf(rtf));
  assert.ok(validate(doc).ok);
  assert.equal(notices.at(-1).code, 'import_work_spent');
  assert.deepEqual(doc.blocks, [{ type: 'paragraph', content: [t('deep')] }]);
});

test('a huge \\bin payload and a million control words finish under 1 s each', () => {
  const big = `{\\rtf1 {\\pict\\bin20000000 ${'x'.repeat(20_000_000)}}after\\par}`;
  const cut = underBudget(1000, () => fromRtf(big));
  assert.equal(cut.notices.find((n) => n.code === 'import_work_spent')?.code, 'import_work_spent');
  assert.ok(!JSON.stringify(cut.doc).includes('xxxx'));
  const many = `{\\rtf1 ${'\\b '.repeat(1_000_000)}end\\par}`;
  const { doc } = underBudget(1000, () => fromRtf(many));
  assert.ok(validate(doc).ok);
  assert.equal(doc.blocks.length, 1);
});

// SPDX-License-Identifier: Apache-2.0
// fromCaptions reads WebVTT and SubRip caption files (captions-import.js, formats/vtt.js, formats/srt.js):
// cues in time order become paragraphs by speaker and pause, each led by its speaker and start time;
// rolling repeats, tags and NOTE blocks are gone; import tells both by their ending and first lines; and
// hostile files end on the import's work meter well under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { fromCaptions } from './captions-import.js';
import { IMPORT_WORK } from './import-work.js';

const t = (value) => ({ type: 'text', value });
const said = (speaker, words) => ({ type: 'paragraph', content: [{ type: 'strong', children: [t(speaker)] }, t(` ${words}`)] });
const plain = (words) => ({ type: 'paragraph', content: [t(words)] });

const VTT = `WEBVTT
Kind: captions

NOTE Cut the intro
before release.

STYLE
::cue { color: yellow }

1
00:00:01.000 --> 00:00:03.000 align:start position:10%
<v Ana>Pack <b>water</b>.

2
00:00:03.000 --> 00:00:05.000
<v Ana>Pack <b>water</b>.
<v Ana>And a map.

00:00:05.000 --> 00:00:07.000
<v.loud Bob>Which <i>map</i>?

00:00:10.000 --> 00:00:12.000
<v Bob>The harbour one.

00:12.500 --> 00:13.000
<v Ana><c.yellow>Both</c> &amp; noon.
`;

// The same cues as SubRip, the third and fourth swapped: read in time order all the same.
const SRT = `1
00:00:01,000 --> 00:00:03,000
Pack <b>water</b>.

2
00:00:03,000 --> 00:00:05,000
Pack <b>water</b>.
And a map.

4
00:00:10,000 --> 00:00:12,000
The harbour one.

3
00:00:05,000 --> 00:00:07,000 X1:10 X2:20 Y1:10 Y2:20
{\\an8}Which <i>map</i>?

5
00:00:12,500 --> 00:00:13,000
<font color="yellow">Both</font> &amp; noon.
`;

test('WebVTT: two speakers, a rolling repeat and a 3 s pause give four paragraphs led by speaker and start time; NOTE is dropped', () => {
  const { doc, notices } = fromCaptions(VTT, { title: 'harbour' });
  assert.deepEqual(notices, []);
  assert.deepEqual(doc, {
    title: 'harbour',
    meta: { duration: '00:00:13' },
    blocks: [said('Ana', '(00:00:01) Pack water. And a map.'), said('Bob', '(00:00:05) Which map?'), said('Bob', '(00:00:10) The harbour one.'), said('Ana', '(00:00:12) Both & noon.')],
  });
  assert.ok(validate(doc).ok);
  assert.doesNotMatch(JSON.stringify(doc), /intro|release|yellow/);
});

test('SubRip: the same captions, in time order, alike without speakers', () => {
  const { doc, notices } = fromCaptions(SRT, { srt: true, title: 'harbour' });
  assert.deepEqual(notices, []);
  assert.deepEqual(doc, { title: 'harbour', meta: { duration: '00:00:13' }, blocks: [plain('(00:00:01) Pack water. And a map. Which map?'), plain('(00:00:10) The harbour one. Both & noon.')] });
  assert.ok(validate(doc).ok);
});

test('import tells .vtt and .srt by their first lines and reads them with the file name as title', () => {
  assert.equal(formatOf('talk.vtt', VTT)?.id, 'vtt');
  assert.equal(formatOf('talk.srt', SRT)?.id, 'srt');
  assert.equal(formatOf('talk.vtt', '# Notes\n'), undefined);
  assert.equal(formatOf('talk.srt', '# Notes\n'), undefined);
  assert.deepEqual(importText('talk.vtt', VTT).doc, { ...fromCaptions(VTT).doc, title: 'talk' });
  assert.deepEqual(importText('talk.srt', SRT).doc, { ...fromCaptions(SRT, { srt: true }).doc, title: 'talk' });
});

test('the reader fetches no address and reads no file', () => {
  const source = fs.readFileSync(new URL('./captions-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bfetch\b|\bimport\(|from ['"]node:|XMLHttpRequest/);
});

test('hostile files end with a budget notice under 1 s: 500,000 one-word cues, cues out of order, a 4 MB cue, 100,000 nested <c> tags', () => {
  const budgetEnd = (read) => {
    assert.ok(validate(read.doc).ok);
    assert.equal(read.notices.at(-1).code, IMPORT_WORK.notice);
    assert.equal(read.notices.at(-1).rule, 'budget');
    return read;
  };
  const pad = (n) => `${n}`.padStart(2, '0');
  const at = (s) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}.000`;
  const many = `WEBVTT\n\n${Array.from({ length: 500_000 }, (_, i) => `${at(i)} --> ${at(i + 1)}\nw${i}\n\n`).join('')}`;
  const one = budgetEnd(underBudget(1000, () => fromCaptions(many)));
  assert.match(one.doc.blocks[0].content[0].value, /^\(00:00:00\) w0 w1 w2 /);
  // The rest past the cut is kept as written, from the cue the meter stopped in.
  assert.match(one.doc.blocks.at(-1).content[0].value, /^\d\d:\d\d:\d\d\.000 --> /);
  assert.ok(one.doc.blocks.at(-1).content[0].value.endsWith('w499999'));

  // Back to front, 4 s apart: each cue read is its own paragraph, earliest first.
  const back = `WEBVTT\n\n${Array.from({ length: 200_000 }, (_, i) => `${at(900_000 - 4 * i)} --> ${at(900_001 - 4 * i)}\nw${i}\n\n`).join('')}`;
  const sorted = budgetEnd(underBudget(1000, () => fromCaptions(back))).doc.blocks.slice(0, -1);
  assert.ok(sorted.length > 1000);
  const times = sorted.map((b) => b.content[0].value.slice(1, 9));
  assert.deepEqual(times, [...times].sort());

  const long = `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${'word '.repeat(800_000)}\n`;
  assert.ok(long.length > 4_000_000);
  budgetEnd(underBudget(1000, () => fromCaptions(long, { limits: { budget: 1_000_000 } })));
  // On the whole budget it is one paragraph, every word kept.
  const whole = underBudget(1000, () => fromCaptions(long));
  assert.deepEqual(whole.notices, []);
  assert.equal(whole.doc.blocks[0].content[0].value.length, '(00:00:01) '.length + 'word '.length * 800_000 - 1);

  const deep = `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${'<c.x>'.repeat(100_000)}deep${'</c>'.repeat(100_000)}\n`;
  budgetEnd(underBudget(1000, () => fromCaptions(deep, { limits: { budget: 100_000 } })));
  assert.deepEqual(underBudget(1000, () => fromCaptions(deep)).doc.blocks, [plain('(00:00:01) deep')]);
});

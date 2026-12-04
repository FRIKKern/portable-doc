// SPDX-License-Identifier: Apache-2.0
// fromCaptions reads WebVTT and SubRip captions (captions-import.js): a talk with two speakers, rolling
// repeats and a pause imports as one paragraph per speaker turn with its start time, the same captions as
// SRT read alike without speakers, NOTE and STYLE blocks are left out, import tells each by its first lines,
// and hostile captions stop on the import's work meter well under a second.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importText } from '../cli/commands/import.js';
import { formatOf } from '../cli/import-formats.js';
import { fromCaptions } from './captions-import.js';

const t = (value) => ({ type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const b = (value) => ({ type: 'strong', children: [t(value)] });

const VTT = `WEBVTT - Team call
Kind: captions

STYLE
::cue { color: yellow }

NOTE made by the recorder,
not a caption

intro
00:00:01.000 --> 00:00:03.000 align:start position:10%
<v Ana>Pack <b>water</b>

00:00:03.000 --> 00:00:05.000
<v Ana>Pack <b>water</b>
before <c.yellow>noon</c> &amp; rest.

00:00:05.500 --> 00:00:07.000
<v.loud Bo>And <i>a map</i>.</v>

00:00:10.000 --> 00:00:12.000
<v Bo>Then we go.

00:00:12.500 --> 00:00:14.250
<v Ana>Agreed.
`;

const SRT = `1
00:00:01,000 --> 00:00:03,000
Pack <b>water</b>

2
00:00:03,000 --> 00:00:05,000
Pack <b>water</b>
before <font color="yellow">noon</font> &amp; rest.

3
00:00:05,500 --> 00:00:07,000
{\\an8}And <i>a map</i>.

4
00:00:10,000 --> 00:00:12,000
Then we go.

5
00:00:12,500 --> 00:00:14,250
Agreed.
`;

test('WebVTT with two <v> speakers, rolling repeats and a 3 s pause imports to four paragraphs led by speaker and start time; NOTE and STYLE are left out', () => {
  const { doc, notices } = importText('team-call.vtt', VTT);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc, {
    title: 'team-call',
    meta: { duration: '00:00:14' },
    blocks: [
      p(b('Ana'), t(' (00:00:01) Pack water before noon & rest.')),
      p(b('Bo'), t(' (00:00:05) And a map.')),
      p(b('Bo'), t(' (00:00:10) Then we go.')),
      p(b('Ana'), t(' (00:00:12) Agreed.')),
    ],
  });
  assert.ok(validate(doc).ok);
  assert.doesNotMatch(JSON.stringify(doc), /recorder|yellow|cue/);
});

test('the same captions as SRT import alike without speakers: one paragraph per run of cues with no pause over 2 s', () => {
  const { doc, notices } = importText('team-call.srt', SRT);
  assert.deepEqual(notices, []);
  assert.deepEqual(doc, {
    title: 'team-call',
    meta: { duration: '00:00:14' },
    blocks: [p(t('(00:00:01) Pack water before noon & rest. And a map.')), p(t('(00:00:10) Then we go. Agreed.'))],
  });
});

test('cues read in time order, whatever order the file lists them in; a block with no timing is no cue', () => {
  const vtt = 'WEBVTT\n\n00:01:00.000 --> 00:01:01.000\nlast\n\n00:00:59.000 --> 00:00:59.500\nfirst\n\nstray line\nnot a cue\n';
  assert.deepEqual(fromCaptions(vtt).doc.blocks, [p(t('(00:00:59) first last'))]);
  assert.deepEqual(fromCaptions('1:02:03.000 --> 1:02:04.000\nhours\n', { kind: 'vtt' }).doc, { meta: { duration: '01:02:04' }, blocks: [p(t('(01:02:03) hours'))] });
});

test('import tells WebVTT by its first line and SubRip by its numbered first cue; other text under those endings is not taken', () => {
  assert.equal(formatOf('a.vtt', VTT)?.id, 'vtt');
  assert.equal(formatOf('a.vtt', '\uFEFFWEBVTT\n')?.id, 'vtt');
  assert.equal(formatOf('a.srt', SRT)?.id, 'srt');
  assert.equal(formatOf('a.vtt', 'WEBVTTX\n'), undefined);
  assert.equal(formatOf('a.srt', 'Hello\n00:00:01,000 --> 00:00:02,000\n'), undefined);
});

// Each hostile file at the import's own limits, then at a small budget, where it ends with the budget's notice.
const HOSTILE = {
  'cues': () => Array.from({ length: 500_000 }, (_, i) => `${i + 1}\n00:00:01,000 --> 00:00:02,000\nw\n`).join('\n'),
  'a cue of 4 MB': () => `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v ${' a'.repeat(1_000_000)}${'word '.repeat(400_000)}\n`,
  'timestamps out of order': () => Array.from({ length: 100_000 }, (_, i) => `${i + 1}\n00:00:${`${59 - (i % 60)}`.padStart(2, '0')},000 --> 00:00:00,500\nw${i}\n`).join('\n'),
  'nested <c> tags': () => `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${'<c.x>'.repeat(100_000)}deep${'</c>'.repeat(100_000)}\n`,
};

test('hostile captions (500,000 cues, a 4 MB cue, timestamps out of order, 100,000 nested <c> tags) finish under 1 s on the work meter, with the budget notice past it', () => {
  for (const [name, make] of Object.entries(HOSTILE)) {
    const input = make();
    const kind = input.startsWith('WEBVTT') ? 'vtt' : 'srt';
    const whole = underBudget(1000, () => fromCaptions(input, { kind }));
    assert.ok(validate(whole.doc).ok, name);
    if (name === 'cues') assert.deepEqual(whole.notices.map((n) => n.rule), ['budget'], name);
    if (name === 'nested <c> tags') assert.deepEqual(whole.doc.blocks, [p(t('(00:00:01) deep'))]);
    const small = underBudget(1000, () => fromCaptions(input, { kind, limits: { budget: 100_000 } }));
    assert.equal(small.notices.length, 1, name);
    assert.equal(small.notices[0].rule, 'budget', name);
    assert.equal(small.doc.blocks.at(-1).type, 'paragraph', name);
  }
});

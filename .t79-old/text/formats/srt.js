// SPDX-License-Identifier: Apache-2.0
// A SubRip caption file. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCaptions } from '../captions-import.js';
import { stem } from '../format-kit.js';

// A SubRip file opens with a numbered cue: its number, then its --> timing.
const SRT = /^\uFEFF?\s*\d{1,9}[ \t]*(?:\r?\n|\r)[ \t]*(?:\d{1,9}:)?\d{1,2}:\d{2}[.,]\d{1,3}[ \t]*-->/;

export const format = {
  order: 247,
  id: 'srt',
  name: 'SubRip captions',
  ends: ['srt'],
  root: (text) => SRT.test(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromCaptions(text, { kind: 'srt', limits, title: stem(name) }),
  help: `SubRip captions (.srt, numbered cues with --> timings) import as a transcript as WebVTT captions do: cues
in time order, tags stripped, rolling repeats dropped, cues joined into paragraphs until a pause over 2 s, each led
by its start time.`,
  sample: '1\n00:00:01,000 --> 00:00:03,000\nPack water before noon.\n\n2\n00:00:03,500 --> 00:00:05,000\nAnd a map.\n',
};

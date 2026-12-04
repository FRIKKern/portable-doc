// SPDX-License-Identifier: Apache-2.0
// A WebVTT caption file. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCaptions } from '../captions-import.js';
import { stem } from '../format-kit.js';

// A WebVTT file's first line is WEBVTT, alone or followed by a space, a tab and words.
const VTT = /^\uFEFF?WEBVTT(?:[ \t]|\r?\n|\r|$)/;

export const format = {
  order: 246,
  id: 'vtt',
  name: 'WebVTT captions',
  ends: ['vtt'],
  root: (text) => VTT.test(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromCaptions(text, { kind: 'vtt', limits, title: stem(name) }),
  help: `WebVTT captions (.vtt, a file whose first line is WEBVTT) import as a transcript: cues in time order, tags
stripped, rolling repeats dropped, one speaker's cues one paragraph until a pause over 2 s or a <v> speaker change,
each led by the speaker in bold and its start time; NOTE, STYLE and REGION blocks are left out.`,
  sample: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Ana>Pack water before noon.\n\n00:00:03.500 --> 00:00:05.000\n<v Bo>And a map.\n',
};

// SPDX-License-Identifier: Apache-2.0
// A SubRip caption file: a .srt file of numbered cue blocks with --> timings. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCaptions } from '../captions-import.js';
import { stem } from '../format-kit.js';

const SRT = /^\uFEFF?\s*\d+[ \t]*\r?\n[ \t]*(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}[ \t]*-->/;

export const format = {
  order: 264,
  id: 'srt',
  name: 'SubRip captions',
  ends: ['srt'],
  text: true,
  root: (text) => SRT.test(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromCaptions(text, { srt: true, title: name === undefined ? undefined : stem(name), limits }),
  help: `A SubRip caption file (.srt, numbered cues with --> timings) imports as a transcript as WebVTT does: cues in
time order, tags stripped, repeated lines dropped, lines joined into a paragraph until a pause of more than 2 s, each
led by its start time as hh:mm:ss.`,
  sample: '1\n00:00:01,000 --> 00:00:03,000\nPack water before noon.\n\n2\n00:00:03,500 --> 00:00:05,000\nAnd a map.\n',
};

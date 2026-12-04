// SPDX-License-Identifier: Apache-2.0
// A WebVTT caption file: a .vtt file whose first line is WEBVTT. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCaptions } from '../captions-import.js';
import { stem } from '../format-kit.js';

const VTT = /^\uFEFF?WEBVTT(?:[ \t]|\r?\n|\r|$)/;

export const format = {
  order: 262,
  id: 'vtt',
  name: 'WebVTT captions',
  ends: ['vtt'],
  text: true,
  root: (text) => VTT.test(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromCaptions(text, { title: name === undefined ? undefined : stem(name), limits }),
  help: `A WebVTT caption file (.vtt, its first line WEBVTT) imports as a transcript: cues in time order, tags stripped,
a line the cue before showed dropped, and the lines of one speaker (<v Name>) joined into a paragraph until the
speaker changes or a pause of more than 2 s, led by the speaker in bold and the start time as hh:mm:ss. NOTE blocks
are dropped; the title is the file's name and meta.duration the last cue's end.`,
  sample: 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<v Ana>Pack water before noon.\n\n00:00:03.500 --> 00:00:05.000\n<v Ana>And a map.\n',
};

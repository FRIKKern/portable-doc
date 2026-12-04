// SPDX-License-Identifier: Apache-2.0
// render --format rtf: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toRtf } from '../rtf.js';

export const writer = {
  order: 190,
  format: {
    // Not a playground tab yet. Text, not a zip: no picture is embedded, so it reads no file.
    name: 'rtf', writer: '@portable-doc/text toRtf', about: 'Rich Text Format for WordPad, TextEdit and any word processor', key: 'rtf', ending: 'rtf', mcp: true, options: [], flags: [],
    write: (doc) => toRtf(doc),
  },
  registry: [
    // Rich Text Format for word processors: its \uN? escapes hold every letter past ASCII, so the tests read
    // its text through rtfText (scripts/lib/writers.mjs).
    { order: 170, name: 'RTF', package: '@portable-doc/text', export: 'toRtf', writes: 'rtf', write: (blocks) => ({ output: toRtf(blocks) }) },
  ],
};

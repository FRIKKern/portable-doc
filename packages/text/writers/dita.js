// SPDX-License-Identifier: Apache-2.0
// render --format dita: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toDita } from '../dita.js';

export const writer = {
  order: 160,
  format: {
    // A topic for DITA-OT; not a playground tab yet.
    name: 'dita', writer: '@portable-doc/text toDita', about: 'a DITA topic for DITA-OT and other DITA publishing tools', key: 'dita', ending: 'dita', mcp: true, options: [], flags: [],
    write: (doc) => toDita(doc),
  },
  registry: [
    // A DITA topic: XML whose text the tests read through docbookText, as DocBook's. Given blocks, not a
    // doc, it writes no <shortdesc>, the summary that repeats a doc's first words.
    { order: 140, name: 'DITA', package: '@portable-doc/text', export: 'toDita', writes: 'dita', write: (blocks) => ({ output: toDita(blocks) }) },
  ],
};

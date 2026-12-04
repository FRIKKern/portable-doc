// SPDX-License-Identifier: Apache-2.0
// render --format typst: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toTypst } from '../typst.js';

export const writer = {
  order: 150,
  format: {
    // Not a playground tab yet. An image is a path Typst reads beside the .typ file; nothing is read here.
    name: 'typst', writer: '@portable-doc/text toTypst', about: 'Typst markup for papers and reports, to compile with typst compile', key: 'typst', ending: 'typ', mcp: true, options: [], flags: [],
    write: (doc) => toTypst(doc),
  },
  registry: [
    // Typst markup: its backslash escapes part words, never join them.
    { order: 130, name: 'Typst', package: '@portable-doc/text', export: 'toTypst', writes: 'typst', write: (blocks) => ({ output: toTypst(blocks) }) },
  ],
};

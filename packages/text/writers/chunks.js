// SPDX-License-Identifier: Apache-2.0
// render --format chunks: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toChunks } from '../chunks.js';

export const writer = {
  order: 290,
  format: {
    // One JSON line per section, each string JSON-escaped, so no word of the doc can end a line or a field.
    name: 'chunks', writer: '@portable-doc/text toChunks', about: 'JSON lines for a search or embedding index, one a section with its heading path, anchor, plain text, words and links', key: 'chunks', ending: 'jsonl', mcp: true, options: [], flags: ['--max-words'],
    write: (doc, o = {}) => toChunks(doc, { maxWords: o.maxWords }),
  },
  registry: [
    // JSON lines for a search index, one per section: a test reads them through chunkText (scripts/lib/writers.mjs), as an
    // index does, since a JSON escape (\n, \") would join a letter to a word.
    { order: 230, name: 'search chunks', package: '@portable-doc/text', export: 'toChunks', writes: 'jsonl', write: (blocks) => ({ output: toChunks(blocks) }) },
  ],
};

// SPDX-License-Identifier: Apache-2.0
// render --format asciidoc: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toAsciiDoc } from '../asciidoc.js';

export const writer = {
  order: 110,
  format: {
    name: 'asciidoc', writer: '@portable-doc/text toAsciiDoc', about: 'AsciiDoc for Asciidoctor and Antora', key: 'asciidoc', mcp: true, options: [], flags: [], write: (doc) => toAsciiDoc(doc),
    label: 'AsciiDoc', file: ['adoc', 'text/asciidoc;charset=utf-8'],
  },
  registry: [
    // AsciiDoc for Asciidoctor: its backslashes and {empty} part markup from words, never a word.
    { order: 90, name: 'AsciiDoc', package: '@portable-doc/text', export: 'toAsciiDoc', writes: 'asciidoc', write: (blocks) => ({ output: toAsciiDoc(blocks) }) },
  ],
};

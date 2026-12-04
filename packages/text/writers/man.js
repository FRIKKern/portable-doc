// SPDX-License-Identifier: Apache-2.0
// render --format man: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toMan } from '../man.js';

export const writer = {
  order: 70,
  format: {
    name: 'man', writer: '@portable-doc/text toMan', about: 'a roff man page', key: 'man', mcp: true, options: [], flags: ['--man-section', '--name'], write: (doc, o = {}) => toMan(doc, { name: o.name, section: o.manSection }),
    label: 'Man page', file: ['1', 'text/troff;charset=utf-8'],
  },
  registry: [
    // A roff man page: its escapes (\f[B], \[rs], \-, \&) part words, never join them.
    { order: 50, name: 'man page', package: '@portable-doc/text', export: 'toMan', writes: 'roff', write: (blocks) => ({ output: toMan(blocks) }) },
  ],
};

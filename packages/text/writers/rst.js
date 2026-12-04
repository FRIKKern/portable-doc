// SPDX-License-Identifier: Apache-2.0
// render --format rst: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toRst } from '../rst.js';

export const writer = {
  order: 90,
  format: {
    name: 'rst', writer: '@portable-doc/text toRst', about: 'reStructuredText for Sphinx', key: 'rst', mcp: true, options: [], flags: [], write: (doc) => toRst(doc),
    label: 'reStructuredText', file: ['rst', 'text/x-rst;charset=utf-8'],
  },
  registry: [
    // reStructuredText for Sphinx: its backslash escapes part words, never join them.
    { order: 70, name: 'reStructuredText', package: '@portable-doc/text', export: 'toRst', writes: 'rst', write: (blocks) => ({ output: toRst(blocks) }) },
  ],
};

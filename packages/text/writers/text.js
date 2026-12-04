// SPDX-License-Identifier: Apache-2.0
// render --format text: its row of the render formats (formats.js) and its writers in the registry (scripts/lib/writers.mjs). This file is the whole of it.
import { toPlainText } from '../index.js';

export const writer = {
  order: 30,
  format: {
    name: 'text', writer: '@portable-doc/text toPlainText', about: 'plain text', key: 'text', mcp: true, options: ['width', 'links', 'omit_types'], flags: ['--width', '--links', '--images'], write: (doc) => toPlainText(doc),
    label: 'Text', file: ['txt', 'text/plain;charset=utf-8'],
  },
  registry: [
    { order: 20, name: 'plain text', package: '@portable-doc/text', export: 'toPlainText', writes: 'text', write: (blocks) => ({ output: toPlainText(blocks) }) },
  ],
};

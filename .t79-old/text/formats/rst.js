// SPDX-License-Identifier: Apache-2.0
// A reStructuredText file. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromRst } from '../rst-import.js';

export const format = {
  order: 50,
  id: 'rst',
  name: 'reStructuredText',
  ends: ['rst'],
  text: true,
  browser: true,
  read: (text) => fromRst(text),
};

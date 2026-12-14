// SPDX-License-Identifier: Apache-2.0
// A Typst document. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTypst } from '../typst-import.js';

export const format = {
  order: 250,
  id: 'typst',
  name: 'Typst document',
  ends: ['typ'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTypst(text, limits),
};

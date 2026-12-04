// SPDX-License-Identifier: Apache-2.0
// A LaTeX article. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromLatex } from '../latex-import.js';

export const format = {
  order: 100,
  id: 'latex',
  name: 'LaTeX article',
  ends: ['tex'],
  text: true,
  browser: true,
  read: (text) => fromLatex(text),
};

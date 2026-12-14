// SPDX-License-Identifier: Apache-2.0
// A BibTeX or BibLaTeX file. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromBibtex } from '../bibtex-import.js';

export const format = {
  order: 200,
  id: 'bibtex',
  name: 'BibTeX references',
  ends: ['bib'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromBibtex(text, limits),
};

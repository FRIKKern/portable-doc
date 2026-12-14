// SPDX-License-Identifier: Apache-2.0
// A Quarto document. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromQuarto } from '../quarto-import.js';

export const format = {
  order: 150,
  id: 'quarto',
  name: 'Quarto document',
  ends: ['qmd'],
  text: true,
  browser: true,
  read: (text) => fromQuarto(text),
};

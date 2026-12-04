// SPDX-License-Identifier: Apache-2.0
// A DITA topic. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromDita } from '../dita-import.js';

export const format = {
  order: 260,
  id: 'dita',
  name: 'DITA topic',
  ends: ['dita'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromDita(text, limits),
};

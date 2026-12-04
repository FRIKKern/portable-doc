// SPDX-License-Identifier: Apache-2.0
// A CSV table, titled with its file's name. One row of portable-doc import's table (import-formats.js): this file is the whole of it.
import { csvDoc } from '../csv-read.js';
import { stem } from '../import-kit.js';

export const format = {
  order: 70,
  id: 'csv',
  name: 'CSV table',
  ends: ['csv'],
  text: true,
  browser: true,
  read: (text, { name } = {}) => csvDoc(text, stem(name)),
};

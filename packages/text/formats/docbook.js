// SPDX-License-Identifier: Apache-2.0
// A DocBook 5 file. A .xml file whose root is not DocBook's is another format's, or Markdown; a .dbk file that is not DocBook fails. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromDocBook } from '../docbook-import.js';

export const format = {
  order: 160,
  id: 'docbook',
  name: 'DocBook 5',
  ends: ['dbk', 'xml'],
  root: (text, end) => end === 'dbk' || !fromDocBook(text).failure,
  browser: true,
  read: (text) => fromDocBook(text),
};

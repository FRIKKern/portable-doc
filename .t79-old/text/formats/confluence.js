// SPDX-License-Identifier: Apache-2.0
// A Confluence page in storage format; a .xml file only when it holds ac: or ri: elements. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromConfluence } from '../confluence-import.js';

// Confluence storage format holds ac: or ri: elements.
const CONFLUENCE = /<(?:ac|ri):[a-z]/i;

export const format = {
  order: 120,
  id: 'confluence',
  name: 'Confluence storage format',
  ends: ['confluence', 'xml'],
  root: (text) => CONFLUENCE.test(text),
  browser: true,
  read: (text) => fromConfluence(text),
};

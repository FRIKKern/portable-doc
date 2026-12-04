// SPDX-License-Identifier: Apache-2.0
// A plain text note, or a DokuWiki page under a data/pages/ folder. One row of portable-doc import's table (import-formats.js): this file is the whole of it.
import { fromDokuWiki, fromPlainText } from '@portable-doc/text';
import { dokuPage } from '../import-kit.js';

export const format = {
  order: 170,
  id: 'text',
  name: 'Plain text note',
  ends: ['txt'],
  browser: true,
  read: (text, { name } = {}) => (dokuPage(name) ? fromDokuWiki(text, undefined, { page: dokuPage(name) }) : fromPlainText(text)),
};

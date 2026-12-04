// SPDX-License-Identifier: Apache-2.0
// An OPML outline. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromOpml } from '../opml-import.js';

export const format = {
  order: 140,
  id: 'opml',
  name: 'OPML outline',
  ends: ['opml'],
  text: true,
  browser: true,
  read: (text) => fromOpml(text),
};

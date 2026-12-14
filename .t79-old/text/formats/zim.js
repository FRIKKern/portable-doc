// SPDX-License-Identifier: Apache-2.0
// A Zim wiki page: a .txt file that opens with its Content-Type line. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromZim } from '../zim-import.js';
import { stem } from '../format-kit.js';

// A Zim wiki page opens with its Content-Type header line; any other .txt is a plain text note.
const ZIM = /^\uFEFF?Content-Type:[ \t]*text\/x-zim-wiki[ \t]*(?:\r?\n|\r|$)/i;

export const format = {
  order: 180,
  id: 'zim',
  name: 'Zim wiki page',
  ends: ['txt'],
  root: (text) => ZIM.test(text),
  browser: true,
  read: (text, { name, limits } = {}) => fromZim(text, limits, { page: name === undefined ? undefined : stem(name) }),
};

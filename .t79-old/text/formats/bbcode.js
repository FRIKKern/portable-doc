// SPDX-License-Identifier: Apache-2.0
// A BBCode forum post. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromBBCode } from '../bbcode-import.js';

export const format = {
  order: 210,
  id: 'bbcode',
  name: 'BBCode forum post',
  ends: ['bbcode', 'bb'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromBBCode(text, limits),
};

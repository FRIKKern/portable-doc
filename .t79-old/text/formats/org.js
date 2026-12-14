// SPDX-License-Identifier: Apache-2.0
// An Emacs Org file. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromOrg } from '../org-import.js';

export const format = {
  order: 90,
  id: 'org',
  name: 'Emacs Org',
  ends: ['org'],
  text: true,
  browser: true,
  read: (text) => fromOrg(text),
};

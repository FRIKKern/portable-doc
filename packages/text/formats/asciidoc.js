// SPDX-License-Identifier: Apache-2.0
// An AsciiDoc file. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromAsciiDoc } from '../asciidoc-import.js';

export const format = {
  order: 40,
  id: 'asciidoc',
  name: 'AsciiDoc',
  ends: ['adoc', 'asciidoc'],
  text: true,
  browser: true,
  read: (text) => fromAsciiDoc(text),
};

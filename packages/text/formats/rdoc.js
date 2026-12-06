// SPDX-License-Identifier: Apache-2.0
// Ruby RDoc markup, the documentation markup of Ruby and its gems. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromRdoc } from '../rdoc-import.js';

export const format = {
  order: 254,
  id: 'rdoc',
  name: 'RDoc markup',
  ends: ['rdoc'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromRdoc(text, limits),
  help: `RDoc markup (.rdoc; convert --from rdoc) imports too: = headings, *bold*, _italic_ and +code+ words and
the <b> <i> <em> <tt> <code> tags, * - 1. and a. lists nested by indent, [label] and label:: lists, indented
code, ---, {words}[url], word[url], bare addresses and link:path links, image addresses as images (never read)
and \\ escapes; :include:, :call-seq: and other directives are never followed and keep their words with a notice.`,
  sample: '= Packing\n\nPack *water* before _noon_; see {the map}[https://example.com/map].\n\n* tent\n  * pegs\n',
};

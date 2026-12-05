// SPDX-License-Identifier: Apache-2.0
// A JATS journal article, as open-access archives ship them (.nxml). A file whose root is not <article> fails. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromJats } from '../jats-import.js';

export const format = {
  order: 254,
  id: 'jats',
  name: 'JATS journal article',
  ends: ['nxml', 'jats'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromJats(text, limits),
  help: `A JATS journal article (.nxml or .jats), as open-access archives ship them, imports too: its title, authors,
publication date, abstract and keywords go to the doc; each sec is a heading by its depth, bold, italic,
monospace, sup and sub marks, ext-link links and xref links to #ids, fig and table-wrap figures with their
captions (a graphic never read), lists, disp-quote quotes, code, tex-math equations, fn notes and the ref-list
as a numbered list. The DOCTYPE is never read and no entity it declares is expanded.`,
  sample: '<article><front><article-meta><title-group><article-title>Packing</article-title></title-group></article-meta></front><body><sec><title>Gear</title><p>Pack <bold>water</bold> before <italic>noon</italic>.</p></sec></body></article>\n',
};

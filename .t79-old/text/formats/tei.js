// SPDX-License-Identifier: Apache-2.0
// A TEI P5 file, as digital editions and text archives ship them. A .tei file whose root is not <TEI> fails. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTei } from '../tei-import.js';

export const format = {
  order: 256,
  id: 'tei',
  name: 'TEI P5 XML',
  ends: ['tei'],
  // Its own ending is always TEI's: a file whose root is not TEI fails with its reason, not as no format's.
  root: (text, end) => end === 'tei',
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTei(text, limits),
  help: `A TEI P5 file (.tei), as digital editions and text archives ship them, imports too: the teiHeader's title, authors,
date, language and keywords go to the doc; each div is a heading by its depth with its xml:id as the anchor, hi by its
rend (bold, italic, underline, strike, sup, sub, code), emph and code marks, ref links (#id refs too), lb line breaks,
figures with their head as the caption (a graphic never read), tables with label rows as the head, lists (a gloss list
as terms), quote and cit quotes, foot notes as footnotes and other notes as callouts, TeX formulas as maths and
listBibl as a list of references. The DOCTYPE is never read and no entity it declares is expanded.`,
  sample: '<TEI xmlns="http://www.tei-c.org/ns/1.0"><teiHeader><fileDesc><titleStmt><title>Packing</title></titleStmt></fileDesc></teiHeader><text><body><div><head>Gear</head><p>Pack <hi rend="bold">water</hi> before <emph>noon</emph>.</p></div></body></text></TEI>\n',
};

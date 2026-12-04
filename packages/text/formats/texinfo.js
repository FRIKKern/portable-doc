// SPDX-License-Identifier: Apache-2.0
// A Texinfo manual, the format GNU manuals are written in. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTexinfo } from '../texinfo-import.js';

export const format = {
  order: 252,
  id: 'texinfo',
  name: 'Texinfo manual',
  ends: ['texi', 'texinfo', 'txi'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTexinfo(text, limits),
  help: `A Texinfo manual (.texi, .texinfo, .txi; convert --from texinfo) imports too: @settitle as the title and
@author into meta; @chapter, @section, @subsection and @subsubsection (and their @unnumbered and @appendix forms)
as headings, each @node name the next heading's id; @emph, @strong, @code, @samp, @var, @file and @kbd marks;
@uref and @url links; @xref, @pxref and @ref as links to that node's heading; @example, @lisp and @verbatim as
code; @itemize and @enumerate lists; @table as a two-column table; @quotation as a quote. @include is never
followed and @macro definitions are not expanded, a notice each.`,
  sample: '@settitle Packing\n\n@node Water\n@chapter Water\n\nPack @strong{water} before @emph{noon}; @pxref{Water}.\n\n@itemize @bullet\n@item tent\n@item pegs\n@end itemize\n',
};

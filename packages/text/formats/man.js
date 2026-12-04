// SPDX-License-Identifier: Apache-2.0
// A roff man page, man or mdoc macros: a .1 to .8 or .man file only when it opens with .TH or .Dd (after any comment lines). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMan } from '../man-import.js';

const PAGE = /^\uFEFF?(?:[.'][ \t]*\\["#][^\r\n]*(?:\r?\n|\r))*[.'][ \t]*(?:TH|Dd)(?:[ \t]|\r|\n|$)/;

export const format = {
  order: 252,
  id: 'man',
  name: 'man page',
  // Its letter ending first: tools that name a sample file by the first ending read doc.1 as no text.
  ends: ['man', '1', '2', '3', '4', '5', '6', '7', '8'],
  root: (text) => PAGE.test(text),
  browser: true,
  read: (text, { limits, beside } = {}) => fromMan(text, { limits, beside }),
  help: `A roff man page (.1 to .8 or .man that opens with .TH or mdoc's .Dd; convert --from man) imports too: .TH as the
title and date, .SH and .SS headings, paragraphs, .TP and .IP options as a two-column table, .EX and .nf examples as
code, .B, .I and \\fB fonts as marks, .UR and .MT links, and a SEE ALSO name(N) as a link to name.N when that file
sits beside the page. Other macros keep their words, noticed; .so, .sy and the like are never read or run, and
.de, .ds and the like are never expanded.`,
  sample: '.TH PACK 1 2026-12-04\n.SH NAME\npack \\- fill a bag\n.SH OPTIONS\n.TP\n.B \\-v\nSay each item.\n.SH EXAMPLES\n.EX\npack \\-v water\n.EE\n.SH SEE ALSO\n.BR tar (1)\n',
};

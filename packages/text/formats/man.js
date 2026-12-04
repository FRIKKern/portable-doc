// SPDX-License-Identifier: Apache-2.0
// A roff man page. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMan } from '../man-import.js';

// A man page opens with its .TH (mdoc: .Dd) line, after any comment or blank lines; any other .1 to .8 file is no row's.
const MAN = /^\uFEFF?(?:[.']\\["#].*(?:\r?\n|\r)|[ \t]*(?:\r?\n|\r))*[.'][ \t]*(?:TH|Dd)\b/;

export const format = {
  order: 450,
  id: 'man',
  name: 'man page',
  ends: ['man', '1', '2', '3', '4', '5', '6', '7', '8'],
  root: (text) => MAN.test(text.slice(0, 4096)),
  browser: true,
  read: (text, { limits, beside } = {}) => fromMan(text, limits, { beside }),
  help: `A roff man page (.1 to .8 or .man, opening with .TH or mdoc's .Dd) imports as a doc: .TH the title and
date, .SH and .SS headings, .PP paragraphs, .TP and .IP options a table of option and meaning (bullet and number
tags a list, nested by .RS), .EX and .nf code, .B, .I, .BR and \\fB fonts, named escapes, .UR and .MT links, and
SEE ALSO name(N) a link to name.N when that file sits beside the page. Nothing is run or read: .so, .sy and the
like give a notice, and no macro the page defines is expanded.`,
  sample: '.TH PACK 1 2026-12-04\n.SH NAME\npack \\- fill a bag\n.SH OPTIONS\n.TP\n.B \\-v\nSay more.\n',
};

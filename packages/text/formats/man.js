// SPDX-License-Identifier: Apache-2.0
// A roff man page: a .1 to .8 or .man file that opens with its .TH (man) or .Dd (mdoc) line, comments
// before it allowed, so any other file with such an ending is not taken. One row of portable-doc import's
// table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMan } from '../man-import.js';

// Blank lines and roff comments (.\" '\" .\#), then the page's .TH or .Dd.
const PAGE = /^\uFEFF?(?:[.'][ \t]*\\["#][^\n]*\r?\n|[ \t]*\r?\n)*[.'][ \t]*(?:TH|Dd)(?:[ \t]|\r?\n|$)/;

export const format = {
  order: 251,
  id: 'man',
  name: 'roff man page',
  ends: ['1', '2', '3', '4', '5', '6', '7', '8', 'man'],
  root: (text) => PAGE.test(text),
  browser: true,
  read: (text, { limits, beside } = {}) => fromMan(text, limits, { beside }),
  help: `A roff man page (.1 to .8 or .man, opening with .TH or mdoc's .Dd) imports with .TH as its title and date,
.SH and .SS headings, .TP and .IP options as a two-column table, .EX and .nf examples as code, .B and \\fB fonts as
marks, .UR links, tbl tables, and each SEE ALSO name(N) a link to name.N when that file sits beside it. mdoc pages
get headings, paragraphs and code; other macros keep their words, one notice per kind. .so, .sy and the other
requests that read or run are never acted on, and .de and .ds are never expanded.`,
  sample: '.TH PACK 1 2026-01-05\n.SH NAME\npack \\- fill a bag\n.SH OPTIONS\n.TP\n.B \\-w\nPack \\fIwater\\fR first.\n.SH EXAMPLE\n.EX\npack \\-w tent\n.EE\n',
};

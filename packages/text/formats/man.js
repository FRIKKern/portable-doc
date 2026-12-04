// SPDX-License-Identifier: Apache-2.0
// A roff man page (man(7), mdoc(7) in part). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMan } from '../man-import.js';

// A man page opens with a .TH (man) or .Dd (mdoc) line, after any blank or comment lines; a .1 to .8 or
// .man file that does not is another row's, or Markdown.
const ROFF = /^\uFEFF?(?:[ \t]*(?:[.'][ \t]*)?\\["#][^\n]*\n|[ \t]*\r?\n)*[.'][ \t]*(?:TH|Dd)(?:[ \t\r\n]|$)/;

export const format = {
  order: 255,
  id: 'man',
  name: 'man page',
  ends: ['man', '1', '2', '3', '4', '5', '6', '7', '8'],
  root: (text) => ROFF.test(text),
  text: true,
  browser: true,
  // `beside(name)`, import's, says which SEE ALSO pages sit beside the file; the playground and MCP have none.
  read: (text, { limits, beside } = {}) => fromMan(text, limits, { beside }),
  help: `A roff man page (.1 to .8, .man; opening with .TH or .Dd; convert --from man) imports without running a request:
.TH as title and date, .SH and .SS as headings, .TP and .IP items as an option table or a list, .EX and .nf as code,
.TS tables, fonts as marks, .UR links, and SEE ALSO's name(N) as a link to name.N when that file is beside it;
.so, .sy and the like noticed, never acted on.`,
  sample: '.TH NOTES 1 2026-12-04\n.SH NAME\nnotes \\- pack \\fBwater\\fR before noon\n.SH OPTIONS\n.TP\n.B \\-n\nshow, pack nothing\n',
};

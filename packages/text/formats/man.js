// SPDX-License-Identifier: Apache-2.0
// A roff man page (.1 to .8, .man): a file whose first line, after any comment or blank lines, is .TH (man) or .Dd (mdoc). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { stem } from '../format-kit.js';
import { fromMan } from '../man-import.js';

const MAN = /^\uFEFF?(?:[.'][ \t]*\\".*(?:\r?\n|\r)|[ \t]*(?:\r?\n|\r))*[.'][ \t]*(?:TH|Dd)(?:[ \t]|\r?\n|\r|$)/;

export const format = {
  order: 248,
  id: 'man',
  name: 'roff man page',
  // Its letter ending first: tests name a sample file by it, and git keeps no tracked .1 file.
  ends: ['man', '1', '2', '3', '4', '5', '6', '7', '8'],
  root: (text) => MAN.test(text),
  text: true,
  browser: true,
  // `beside(name)`, given by import for a file on disk, says whether a SEE ALSO page sits beside it.
  read: (text, { name, limits, beside } = {}) => fromMan(text, limits, { title: stem(name), beside }),
  help: `A roff man page (.1 to .8 or .man, opening with .TH, or .Dd for mdoc) imports as a reference doc: .TH as the
title, name(section), and its date; .SH and .SS as headings; .TP and .IP options as a table of Option and Meaning (a
list when the tags are bullets or numbers), nested by .RS; .EX and .nf as code; fonts as bold and italic; .UR links,
and in SEE ALSO a name(N) whose file sits beside the page as a link to it. Requests that read files or run commands
(.so, .sy, .pi) are never acted on, and user macros (.de, .ds) never expanded; each gives a notice.`,
  sample: '.TH PACK 1 2026-12-04\n.SH NAME\npack \\- fill a bag\n.SH OPTIONS\n.TP\n.B \\-w\nPack \\fIwater\\fR before noon.\n',
};

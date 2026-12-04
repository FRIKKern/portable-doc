// SPDX-License-Identifier: Apache-2.0
// A roff man page (.1 to .8, or .man): a file only when it opens with a .TH or .Dd line, comments before it allowed. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMan } from '../man-import.js';

const MAN = /^\uFEFF?(?:[.'][ \t]*\\["#][^\n]*\n|[ \t]*\n)*[.'][ \t]*(?:TH|Dd)(?:[ \t\n]|$)/;

export const format = {
  order: 440,
  id: 'man',
  name: 'man page',
  ends: ['1', '2', '3', '4', '5', '6', '7', '8', 'man'],
  text: true,
  root: (text) => MAN.test(text),
  browser: true,
  read: (text, { beside, limits } = {}) => fromMan(text, limits, { beside }),
  help: `A roff man page (.1 to .8 or .man, opening with .TH or .Dd; convert --from man) imports too, never run: .TH as the
title and date, .SH and .SS as headings, .TP and .IP options as a two-column table (bullets as a list), .RS nesting,
.EX and .nf as code, .TS tables, fonts as strong and em, .UR links, and SEE ALSO's name(N) as a link to name.N when
that file sits beside it. .so, .sy and the other requests that read or run are never acted on, with a notice;
macros (.de, .ds) are never expanded, their words kept.`,
  sample: '.TH TOOL 1 2026-12-02\n.SH NAME\ntool \\- turn docs into pages\n.SH OPTIONS\n.TP\n.B \\-o\nwhere to write\n',
};

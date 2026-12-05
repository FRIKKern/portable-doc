// SPDX-License-Identifier: Apache-2.0
// A MoinMoin 1.9 wiki page's raw text. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromMoinMoin } from '../moinmoin-import.js';

export const format = {
  order: 252,
  id: 'moinmoin',
  name: 'MoinMoin wiki page',
  ends: ['moin'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromMoinMoin(text, limits),
  help: `A MoinMoin 1.9 wiki page (.moin; convert --from moinmoin) imports too: = headings =, ''italic'', '''bold''',
__, ^sup^, ,,sub,,, --(strike)-- and \`code\` marks, [[Page|words]] links (a page name links to its slug.json beside
the page), bare addresses, {{attachment:x.png|alt}} images (never read), indented * and 1. lists, || tables (span
markup dropped with a notice), {{{ }}} code with a #!python language, ---- dividers and <<TableOfContents>>; ## and
#pragma lines are left out, and other <<Macro()>> calls keep their words with a notice.`,
  sample: "= Packing =\n\nPack '''water''' before ''noon''; see [[Camp Map|the map]].\n\n * tent\n  * pegs\n",
};

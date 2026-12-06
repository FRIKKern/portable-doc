// SPDX-License-Identifier: Apache-2.0
// A PmWiki page's source, as its wiki.d keeps the text. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromPmWiki } from '../pmwiki-import.js';

export const format = {
  order: 254,
  id: 'pmwiki',
  name: 'PmWiki page',
  ends: ['pmwiki'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromPmWiki(text, limits),
  help: `A PmWiki page's source (.pmwiki; convert --from pmwiki) imports too: (:title:) as the doc's title, ! headings,
''italic'', '''bold''', @@code@@, {+underline+} and {-strike-} marks, [[Page]], [[Group.Page]], [[Page|words]] and
[[url|words]] links (a page links to its slug.json beside the page), bare addresses, Attach:x.png images (never
read), * and # lists nested by repeat, :term:definition lists, || tables with ||! head cells, [@ @] code, [= =]
words, lines led by a space as code, ---- dividers and ->indented quotes; other (:directives:) are left out with a
notice.`,
  sample: "(:title Packing:)\n! Gear\n\nPack '''water''' before ''noon''; see [[Camp Map|the map]].\n\n* tent\n** pegs\n",
};

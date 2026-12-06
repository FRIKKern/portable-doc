// SPDX-License-Identifier: Apache-2.0
// An XWiki 2.1 page's text. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromXWiki } from '../xwiki-import.js';

export const format = {
  order: 254,
  id: 'xwiki',
  name: 'XWiki page',
  ends: ['xwiki'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromXWiki(text, limits),
  help: `An XWiki 2.1 page (.xwiki; convert --from xwiki) imports too: = headings =, **bold**, //italic//, __, --, ##,
^^ and ,, marks, [[words>>Space.Page]] links (a page links to its slug.json beside the page), bare addresses,
[[image:x.png||alt="words"]] images (never read), * and 1. lists nested by repeat, |= head tables, > quotes, ----,
{{code language="x"}} code, {{info}}, {{warning}} and {{error}} callouts and {{toc/}}; {{velocity}}, {{groovy}},
{{python}} and {{html}} bodies stay plain text, never run, and other macros keep their words with a notice.`,
  sample: '= Packing =\n\nPack **water** before //noon//; see [[the map>>Camp.Map]].\n\n* tent\n** pegs\n',
};

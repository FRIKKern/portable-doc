// SPDX-License-Identifier: Apache-2.0
// A WikiCreole 1.0 page. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCreole } from '../creole-import.js';

export const format = {
  order: 248,
  id: 'creole',
  name: 'WikiCreole page',
  ends: ['creole'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromCreole(text, limits),
  help: `A WikiCreole 1.0 page (.creole; convert --from creole) imports too: = headings, **bold**, //italic//, __, ^^,
,, and ## marks, {{{code}}}, [[target|words]] links (a page name links to its .json beside the page), bare
addresses, {{src|alt}} images (never read), * and # lists, |= head tables, {{{ }}} code blocks, \\\\ breaks and
----; <<plugin>> calls keep their words with a notice.`,
  sample: '= Packing\n\nPack **water** before //noon//; see [[Map|the map]].\n\n* tent\n** pegs\n',
};

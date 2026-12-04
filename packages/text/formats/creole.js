// SPDX-License-Identifier: Apache-2.0
// A WikiCreole 1.0 page. One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromCreole } from '../creole-import.js';

export const format = {
  order: 265,
  id: 'creole',
  name: 'WikiCreole page',
  ends: ['creole'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromCreole(text, limits),
  help: `A WikiCreole 1.0 page (.creole) imports too: = headings, **bold**, //italic// and the other marks, [[links]]
(a page name as its doc beside this one, Page.json), bare addresses, {{images}}, * and # lists, |= tables,
{{{code}}}, \\\\ breaks and ---- dividers; <<plugin>> calls keep their words with one notice per kind. No address
is fetched and no image is read.`,
  sample: '= Packing\n\nPack **water** before //noon//; see [[Trail map]].\n\n* boots\n** socks\n',
};

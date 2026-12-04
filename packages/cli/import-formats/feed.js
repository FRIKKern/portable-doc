// SPDX-License-Identifier: Apache-2.0
// A saved RSS or Atom feed; a .xml file only when its root is <rss> or <feed>. One row of portable-doc import's table (import-formats.js): this file is the whole of it.
import { FEED_ROOT } from '../import-kit.js';

export const format = {
  order: 110,
  id: 'feed',
  name: 'RSS or Atom feed',
  ends: ['rss', 'atom', 'xml'],
  root: (text, end) => end !== 'xml' || FEED_ROOT.test(text),
  module: 'feed-import.js',
  is: 'isFeed',
  run: 'runFeed',
};

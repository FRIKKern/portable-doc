// SPDX-License-Identifier: Apache-2.0
// A TWiki or Foswiki topic's text (TML). One row of portable-doc import's table (packages/cli/import-formats.js): this file is the whole of it.
import { fromTWiki } from '../twiki-import.js';

export const format = {
  order: 254,
  id: 'twiki',
  name: 'TWiki or Foswiki topic',
  ends: ['twiki', 'foswiki'],
  text: true,
  browser: true,
  read: (text, { limits } = {}) => fromTWiki(text, limits),
  help: `A TWiki or Foswiki topic's text (.twiki or .foswiki; convert --from twiki) imports too: ---+ headings, *bold*,
_italic_, __both__, =fixed= and ==bold fixed== marks, [[Web.Topic][words]], [[Topic]] and [[url][words]] links (a
topic links to its slug.json beside the topic), bare addresses, WikiWords and !WikiWord as plain words, * and 1.
lists nested by three spaces, $ term: definitions, | tables with a *head* row, <verbatim> and <pre> code, ---
dividers and %TOC% as contents; %META% lines are left out and any other %MACRO% keeps its name, never expanded,
with a notice.`,
  sample: '---+ Packing\n\nPack *water* before _noon_; see [[Main.CampMap][the map]].\n\n   * tent\n      * pegs\n',
};

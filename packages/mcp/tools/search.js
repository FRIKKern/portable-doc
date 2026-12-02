// SPDX-License-Identifier: Apache-2.0
// The search MCP tool. tools.js lists this file as the tool search, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { searchReply, searchTool } from '../search.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 220;
export const help = 'rank the heading sections of docs by a query, with snippet and #anchor';
export const flow = 'search.js ─► packages/cli/search-index.js createIndex over every doc\'s sections ─► { results: [{ name, heading, anchor, path, score, snippet }], near? }';
export const readme = '| `search` | `docs` (1 to 20 entries `{ name, doc }`), `query`, optional `limit` (a whole number from 1 to 50, default 10) | `{ results: [{ name, heading, anchor, path, score, snippet }] }`, best first, the ranking `portable-doc search --json` prints for the same docs written as files named `name`: each doc split at its headings, nested ones too, each section ranked by BM25 over its folded words, a word in the heading counting three times and common English and Norwegian words such as `how`, `the` and `og` left out; `anchor` the section\'s `#anchor`, as `get` and `render` with `headingIds` take it, `path` the heading\'s JSON pointer (both and `heading` `null` for the blocks before a doc\'s first heading), `snippet` its best block\'s text around the first matched word with each matched word as `**word**`; no hit gives `results: []` and `near`, up to 3 words the docs hold closest to the query\'s, as `find` gives them; a blank query or one of only common words is `InvalidParams` saying so, and so is a `docs` entry that is not a doc or a name used twice |';

export const schema = searchTool(DOC, LOCAL);

export const handler = (args, size) => result(searchReply(args, (doc, name) => checkDoc(doc, size, name)), false, 'search');

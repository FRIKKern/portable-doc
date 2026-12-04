// SPDX-License-Identifier: Apache-2.0
// Docs with nothing in them, made by hand: no blocks, a title only, and one empty block of each
// kind a writer must still handle. The shared cases in fixtures/ all have words, so these are the
// only docs that ask a writer what it writes for nothing. The empty test
// (packages/text/writers-empty.test.mjs) and the parse test (packages/text/writers-parse.test.mjs)
// read them.

/**
 * Each case as { name, doc, empty? }: `doc` is a list of blocks, or a doc with a title. `empty` marks
 * a block that holds nothing to show, which a writer writes as if the doc had no blocks.
 */
export const EMPTY_DOCS = [
  { name: 'no blocks', doc: [] },
  { name: 'a title only', doc: { title: 'Notes', blocks: [] } },
  { name: 'an empty paragraph', doc: [{ type: 'paragraph', content: [] }], empty: true },
  { name: 'an empty list', doc: [{ type: 'list', ordered: false, items: [] }], empty: true },
  { name: 'a list of one empty item', doc: [{ type: 'list', ordered: false, items: [[]] }], empty: true },
  { name: 'a table with no rows', doc: [{ type: 'table', head: [], rows: [] }], empty: true },
  { name: 'a table of empty cells', doc: [{ type: 'table', head: [[], []], rows: [[[], []]] }] },
  { name: 'an empty code block', doc: [{ type: 'code', value: '' }], empty: true },
  { name: 'a callout with no body', doc: [{ type: 'callout', tone: 'note', content: [] }] },
  { name: 'a heading with no words', doc: [{ type: 'heading', level: 2, content: [] }], empty: true },
];

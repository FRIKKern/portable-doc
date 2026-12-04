// SPDX-License-Identifier: Apache-2.0
// The registry's editor source writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { blocksToMarkdown, markdownToBlocks } from '../../../packages/editor/src/markdown.js';

export const writer = {
  registry: [
    {
      order: 290,
      // The editor's source mode: Markdown that reads back as the same blocks, with what Markdown
      // cannot say carried as a block's JSON in an HTML comment.
      name: 'editor source',
      package: '@portable-doc/editor',
      export: 'blocksToMarkdown',
      writes: 'markdown',
      write: (blocks) => {
        const markdown = blocksToMarkdown(blocks);
        return { output: markdown, readBack: markdownToBlocks(markdown) };
      },
    },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'editor source': {
    anchors: {
      excused: [
        ['heading', 'the editor gives each block it reads a new id, so a heading with no id of its own reads back anchored at that one'],
        ['stray', 'the editor gives each block it reads a new id, so a heading with no id of its own reads back anchored at that one'],
        ['link', "the editor's source mode writes a link mark as its words alone; it keeps only a link node's address"],
      ],
    },
    'block-ids': {
      excused: [
        ['block', "the editor's source mode carries a block's id as JSON in a comment, for its own reader, not as an anchor"],
        ['link', "the editor's source mode writes a link mark as its words alone; it keeps only a link node's address"],
      ],
    },
    callouts: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callout is pinned there first",
    },
    code: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its code is pinned there first",
    },
    'code-tabs': {
      excused: [
        ['apart', "the synced editor's source mode writes a list item's text only, not the blocks under it (packages/editor, decision 0012): Barkpark writes it, so it is fixed there first"],
      ],
    },
    embeds: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its embeds are pinned there first",
    },
    equations: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012) has no equation form: Barkpark writes it, so its equations are pinned there first",
    },
    expandables: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): it carries an expandable whole as JSON in a comment, which Barkpark pins",
    },
    images: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its images are pinned there first",
    },
    'item-blocks': {
      excused: [
        ['*', 'inside', "the synced editor's Markdown (packages/editor, decision 0012): its source mode writes an item's words and nested lists only, so a block under an item is lost; Barkpark writes it, so the fix comes there first"],
      ],
    },
    'link-words': {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its links are pinned there first",
    },
    lists: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its list shape is pinned there first",
    },
    marks: {
      excused: [
        ['strong', "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its marks are fixed there first"],
        ['em', "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its marks are fixed there first"],
        ['strike', "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its marks are fixed there first"],
      ],
    },
    meta: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with meta: Barkpark writes it",
    },
    parse: {
      parse: { as: null, why: 'its grammar takes any text: a stray mark shows as a character, it never breaks the file; the keep tests read its meaning' },
    },
    quotes: {
      excused: [
        ['source', "the synced editor's source mode (packages/editor, decision 0012) reads a blank cite back as no source, where the others fall back to attribution; Barkpark writes it, so the fix lands there first"],
        ['mark', "the synced editor's source mode (packages/editor, decision 0012) keeps a list item's words only, so a quote in a list item is gone on read back; Barkpark writes it, so the fix lands there first"],
      ],
    },
    steps: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its steps are pinned there first",
    },
    title: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with a title: Barkpark writes it",
    },
  },
};

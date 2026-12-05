// SPDX-License-Identifier: Apache-2.0
// The registry's editor export writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { blocksToExportMarkdown } from '../../../packages/editor/src/markdown.js';

export const writer = {
  registry: [
    // The editor's Markdown for a file a person takes away: the canvas element's toMarkdown(),
    // which runs blocksToExportMarkdown.
    {
      order: 280,
      name: 'editor export',
      package: '@portable-doc/editor',
      export: 'blocksToExportMarkdown',
      method: '<bp-paper-canvas>.toMarkdown',
      writes: 'markdown',
      write: (blocks) => ({ output: blocksToExportMarkdown(blocks) }),
    },
  ],
};

// What each writers-keep test reads of this file's registry writers, by writer and test: the losses
// they declare (unread, excused, ...) and how each format shows what a test checks. A test-side
// declaration, kept out of the runtime: render, MCP and the playground read only `writer`.
export const keeps = {
  'editor export': {
    anchors: {
      excused: [
        ['heading', "the editor's export writes no {#id}; a Markdown host slugs a heading's words its own way: -1 for a repeat, a dash kept per space, its own id lost"],
        ['id', "the editor's export writes no {#id}; a Markdown host slugs a heading's words its own way: -1 for a repeat, a dash kept per space, its own id lost"],
        ['stray', "the editor's export writes no {#id}; a Markdown host slugs a heading's words its own way: -1 for a repeat, a dash kept per space, its own id lost"],
      ],
    },
    'block-coverage': {
      excused: ['chat-tool-diff', 'master-ref', 'video'].map((type) => [
        type,
        "the synced editor's export (packages/editor, decision 0012) writes the block as a note that it is not included in Markdown export; Barkpark writes it, so it is fixed there first",
      ]),
    },
    'block-ids': {
      excused: [
        ['block', "the editor's export writes a block as Markdown with no <a id> before it"],
      ],
    },
    callouts: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its callout label is pinned there first",
    },
    code: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its code is pinned there first",
    },
    embeds: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its embeds are pinned there first",
    },
    equations: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012) has no equation form: Barkpark writes it, so its equations are pinned there first",
    },
    expandables: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its fold is pinned there first",
    },
    footnotes: {
      excused: "the synced editor's Markdown (packages/editor, decision 0012) writes the notes as a quote with no numbers: Barkpark writes it, so its notes are pinned there first",
    },
    images: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its images are pinned there first",
    },
    'link-words': {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its links are pinned there first",
    },
    lists: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its list shape is pinned there first",
    },
    marks: {
      excused: [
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
        ['source', "the synced editor's Markdown (packages/editor, decision 0012) reads a blank cite as no source, where the others fall back to attribution; Barkpark writes it, so the fix lands there first"],
      ],
    },
    spans: {
      excused: [
        ['words', "the editor's Markdown reads no spans: a covered cell's words show"],
        ['spread', "the editor's Markdown reads no spans: a covered cell's words show"],
      ],
    },
    steps: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its steps are pinned there first",
    },
    title: {
      unread: "the synced editor's Markdown (packages/editor, decision 0012) takes blocks, not a doc with a title: Barkpark writes it",
    },
    words: {
      listed: [
        ['tone', "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
        ['verdict', 'a setting, written as the colour of the digits; the schema types it as a plain string, so the test cannot tell its kind'],
        ['lang', "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
        ['kind', "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
        ['align', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['mode', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['role', 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
        ['id', "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
        ['source', 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
        ['sourceDefault', 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
        ['posterAt', 'a setting, the frame a player shows before it plays; the schema does not name it'],
        ['style', 'a field the schema does not name: blocks are open, and writers read only what it names'],
      ],
    },
  },
};

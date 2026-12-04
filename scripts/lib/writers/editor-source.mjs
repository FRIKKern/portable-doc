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

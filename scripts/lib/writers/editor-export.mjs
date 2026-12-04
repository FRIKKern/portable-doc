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

// SPDX-License-Identifier: Apache-2.0
// The registry's HTML with field and embed blocks writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { renderPortableDocument } from '@portable-doc/react';
import { embedBlocks } from '@portable-doc/react/embed';
import { fieldBlocks } from '@portable-doc/react/field-blocks';

export const writer = {
  registry: [
    {
      order: 270,
      // What the CLI's render and preview write: the HTML with the field and embed block writers.
      name: 'HTML with field and embed blocks',
      package: '@portable-doc/react',
      export: 'renderPortableDocument',
      writes: 'html',
      write: (blocks) => ({ output: renderPortableDocument(blocks, { blocks: { ...fieldBlocks, ...embedBlocks() } }) }),
    },
  ],
};

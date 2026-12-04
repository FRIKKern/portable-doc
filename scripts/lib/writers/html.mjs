// SPDX-License-Identifier: Apache-2.0
// The registry's HTML writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { renderPortableDocument } from '@portable-doc/react';

export const writer = {
  registry: [
    { order: 250, name: 'HTML', package: '@portable-doc/react', export: 'renderPortableDocument', writes: 'html', write: (blocks) => ({ output: renderPortableDocument(blocks) }) },
  ],
};

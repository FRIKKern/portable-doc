// SPDX-License-Identifier: Apache-2.0
// The registry's HTML page writer, built in another package, so it has no render format of its own here. This file is the whole of it.
import { renderPage } from '@portable-doc/react';

export const writer = {
  registry: [
    // One whole page around the HTML, as a server with no React of its own serves a doc.
    { order: 260, name: 'HTML page', package: '@portable-doc/react', export: 'renderPage', writes: 'html', write: (blocks) => ({ output: renderPage(blocks) }) },
  ],
};

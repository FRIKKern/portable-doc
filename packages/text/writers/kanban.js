// SPDX-License-Identifier: Apache-2.0
// render --format kanban: its row of the render formats (formats.js). This file is the whole of it.
import { toKanban } from '../kanban.js';

// No registry writer: a board holds a doc's task lists alone, by design, so the writers-keep tests, which
// check that a doc's words, marks and blocks carry through, have nothing to read here. Headings with no
// tasks and every block that is not a task list are left out; packages/text/kanban-writer.test.mjs pins it.
export const writer = {
  order: 229,
  format: {
    // Not a playground tab yet. Nothing is fetched or read.
    name: 'kanban', writer: '@portable-doc/text toKanban', about: "an Obsidian Kanban board of the doc's task lists, a lane per heading", key: 'kanban', ending: 'md', mcp: true, options: [], flags: [],
    write: (doc) => toKanban(doc),
    readme: [
      '- `--format kanban -o board.md` writes the doc\'s task lists as an Obsidian',
      '  Kanban board: each heading with task items under it is a lane, each task a',
      '  `- [ ]` or `- [x]` card (a nested task its own card, its parent after `←`),',
      '  a lane of done tasks marked **Complete**, a YYYY-MM-DD date as `@{date}`,',
      '  #tags, links and marks kept. Every other block is left out.',
    ].join('\n'),
  },
};

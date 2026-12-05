// SPDX-License-Identifier: Apache-2.0
// render --format kanban: the Kanban writer (kanban.js) pins its board form, its escapes, the empty
// board, and its writer file's row (writers/kanban.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_TASKS, toKanban } from './kanban.js';
import { writer } from './writers/kanban.js';

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const tasks = (...items) => ({ type: 'list', task: true, items });
const item = (checked, content, children) => ({ content: typeof content === 'string' ? [t(content)] : content, checked, ...(children ? { children } : {}) });

const DOC = {
  title: 'Launch plan',
  blocks: [
    h(2, 'Before'),
    p('Read this first.'),
    tasks(item(true, 'Book the hall'), item(true, 'Print the maps')),
    h(2, 'Notes'),
    p('No tasks here.'),
    h(2, 'During'),
    tasks(
      item(false, [t('Open the doors on 2026-03-14 '), { type: 'tag', name: 'venue' }]),
      item(true, [t('Greet '), t('guests', 'strong'), t(', see '), t('the list', { type: 'link', href: 'https://example.com/guests' }), t(' #people')], [tasks(item(false, 'Count chairs'))]),
    ),
    { type: 'list', items: ['Not a task'] },
    h(3, 'After'),
    tasks(item(false, 'Sweep up')),
  ],
};

const SETTINGS = '%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%\n';

const EXPECTED = `---

kanban-plugin: board

---

## Before

**Complete**
- [x] Book the hall
- [x] Print the maps


## During

- [ ] Open the doors on @{2026-03-14} #venue
- [x] Greet **guests**, see [the list](https://example.com/guests) #people
- [ ] Count chairs ← Greet **guests**, see [the list](https://example.com/guests) #people


## After

- [ ] Sweep up



${SETTINGS}`;

test('task lists under headings are lanes of cards: done state, a complete lane, a nested task, a date, tags, marks and links', () => {
  assert.equal(toKanban(DOC), EXPECTED);
});

test('doc text holding { } < > [ ] and markup stays escaped text; a date in it is still marked as one', () => {
  const out = toKanban([h(2, '{lane} <b>'), tasks(item(false, '{x} <b>y</b> a > b [z](w) *a* @{2026-01-01}'), item(false, '# not a heading'))]);
  assert.equal(out.split('\n---\n\n')[1], `## \\{lane\\} \\<b>

- [ ] \\{x\\} \\<b>y\\</b> a > b \\[z\\](w) \\*a\\* @\\{@{2026-01-01}\\}
- [ ] \\# not a heading



${SETTINGS}`);
  // Code keeps its words as written, and a date in code stays a date's text.
  assert.match(toKanban([tasks(item(false, [t('run '), t('make {all} 2026-01-01', 'code')]))]), /^- \[ \] run `make \{all\} 2026-01-01`$/m);
});

test('a doc with no tasks writes the board shell with a notice', () => {
  const shell = `---\n\nkanban-plugin: board\n\n---\n\n${NO_TASKS}\n\n${SETTINGS}`;
  assert.equal(toKanban({ title: 'Empty', blocks: [h(2, 'Nothing'), p('Words only.'), { type: 'list', items: ['a'] }] }), shell);
  assert.equal(toKanban([]), shell);
});

test('tasks before any heading are a lane under the title, and a doc writes the same text twice', () => {
  assert.match(toKanban({ title: 'Chores', blocks: [tasks(item(false, 'Water plants'))] }), /^## Chores\n\n- \[ \] Water plants$/m);
  assert.equal(toKanban(DOC), toKanban(structuredClone(DOC)));
});

test('the writer file is render --format kanban, with no registry writer for the keep tests to walk', () => {
  assert.equal(writer.format.name, 'kanban');
  assert.equal(writer.format.ending, 'md');
  assert.equal(writer.format.write(DOC), EXPECTED);
  assert.equal(writer.registry, undefined);
});

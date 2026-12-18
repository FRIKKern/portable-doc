// render --format kanban writes a doc's task lists as an Obsidian Kanban board: the kanban-plugin
// front matter, a "## heading" lane for each heading with tasks under it, each task a "- [ ]" or
// "- [x]" card (a nested one with its parent's words after " ← "), "**Complete**" under a lane whose
// tasks are all done, dates as @{…}, #words as tags, and the plugin's settings footer. Headings with
// no tasks and every other block are left out. Card words go through the Markdown writer's escapes,
// and { } < > [ ] in doc text stay text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { writer } from './writers/kanban.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const h = (level, ...content) => ({ type: 'heading', level, content });
const p = (...content) => ({ type: 'paragraph', content });
const task = (checked, words, children) => ({ content: typeof words === 'string' ? [t(words)] : words, checked, ...(children ? { children } : {}) });
const tasks = (...items) => ({ type: 'list', task: true, items });
const write = (doc) => writer.format.write(doc, {});

const FOOTER = ['%% kanban:settings', '```', '{"kanban-plugin":"board"}', '```', '%%'];

const PLAN = {
  title: 'Launch plan',
  blocks: [
    h(1, t('Launch')),
    p(t('Everything for the spring launch.')),
    h(2, t('Before')),
    tasks(
      task(false, 'Book the hall by 2026-03-14'),
      task(true, [t('Print '), t('posters', [{ type: 'strong' }]), t(' #design')], [tasks(task(false, 'Pick paper'))]),
    ),
    h(2, t('Notes')),
    p(t('No tasks here.')),
    { type: 'code', lang: 'sh', value: 'echo hi' },
    h(2, t('Day of')),
    { type: 'list', items: [[t('Doors at nine')]] },
    tasks(task(false, [t('Read the '), t('checklist', [{ type: 'link', attrs: { href: 'https://example.com/list' } }])])),
    h(2, t('After')),
    tasks(task(true, 'Send thanks'), task(true, 'Pay the band')),
  ],
};

test('three headings holding tasks write their lanes, cards, a complete marker and the settings footer', () => {
  assert.equal(
    write(PLAN),
    [
      '---',
      '',
      'kanban-plugin: board',
      '',
      '---',
      '',
      '## Before',
      '',
      '- [ ] Book the hall by @{2026-03-14}',
      '- [x] Print **posters** #design',
      '- [ ] Pick paper ← Print **posters** #design',
      '',
      '',
      '## Day of',
      '',
      '- [ ] Read the [checklist](https://example.com/list)',
      '',
      '',
      '## After',
      '',
      '**Complete**',
      '- [x] Send thanks',
      '- [x] Pay the band',
      '',
      '',
      '',
      ...FOOTER,
      '',
    ].join('\n'),
  );
});

test('headings without tasks, paragraphs, code and plain lists are left out', () => {
  const out = write(PLAN);
  for (const gone of ['Launch', 'Notes', 'No tasks here', 'echo hi', 'Doors at nine', 'spring']) assert.ok(!out.includes(gone), gone);
});

test('a task holding { } < > [ ] stays escaped text', () => {
  const out = write({ blocks: [h(2, t('Risky <b>{lane}</b>')), tasks(task(false, 'Fix {x} <script>alert(1)</script> [y] @{2020-01-01} > %% end'))] });
  const card = out.split('\n').find((l) => l.startsWith('- [ ] '));
  assert.ok(out.includes('## Risky \\<b\\>\\{lane\\}\\</b\\>'), out);
  assert.ok(!/(^|[^\\])[<>]/.test(card), card);
  assert.ok(!/(^|[^\\])[{}]/.test(card), card);
  assert.ok(card.includes('@\\{2020-01-01\\}'), card);
  assert.ok(card.includes('\\[y\\]'), card);
  assert.ok(card.includes('\\%%'), card);
  assert.ok(card.includes('\\>'), card);
});

test('a doc with no tasks writes the front matter, a notice and the footer', () => {
  const out = write({ title: 'Notes', blocks: [h(2, t('Ideas')), p(t('Nothing to do.')), { type: 'list', items: [[t('A thought')]] }] });
  assert.equal(out, ['---', '', 'kanban-plugin: board', '', '---', '', "%% No task items in this doc: a board shows a doc's task lists, as lanes under their headings. %%", '', '', '', ...FOOTER, ''].join('\n'));
  assert.equal(write({ blocks: [] }), out);
});

test('tasks above the first heading go in a lane named by the title, else Tasks', () => {
  assert.match(write({ title: 'Chores', blocks: [tasks(task(false, 'Sweep'))] }), /\n## Chores\n\n- \[ \] Sweep\n/);
  assert.match(write([tasks(task(false, 'Sweep'))]), /\n## Tasks\n\n- \[ \] Sweep\n/);
});

test('the output is the same across two runs', () => {
  assert.equal(write(PLAN), write(PLAN));
});

// One lane named Tasks holding the given cards, as a board writes it.
const board = (...cards) => ['---', '', 'kanban-plugin: board', '', '---', '', '## Tasks', '', ...cards, '', '', '', ...FOOTER, ''].join('\n');
const one = (...content) => [tasks(task(false, content))];
const N = 100_000;

test('a tag holding a long run of / is read in linear time, and only the / it ends in is cut', () => {
  assert.equal(write(one(t('#a/////b and #c///'))), board('- [ ] #a/////b and #c///'));
  const slashes = '/'.repeat(N);
  assert.equal(underBudget(250, () => write(one(t(`#a${slashes}b`)))), board(`- [ ] #a${slashes}b`));
  assert.equal(underBudget(250, () => write(one(t(`#a${slashes}b${slashes} x`)))), board(`- [ ] #a${slashes}b${slashes} x`));
});

test('code or an address holding a long run of U+E000 with no U+E001 after it is written in linear time', () => {
  assert.equal(write(one(t('due 2026-03-14 '), { type: 'code', value: '\uE000\uE000x' })), board('- [ ] due @{2026-03-14} `\uE000\uE000x`'));
  const run = '\uE000'.repeat(N);
  assert.equal(underBudget(250, () => write(one({ type: 'code', value: run }))), board(`- [ ] \`${run}\``));
  assert.equal(underBudget(250, () => write(one(t('go', [{ type: 'link', attrs: { href: `https://example.com/${run}` } }])))), board(`- [ ] [go](https://example.com/${run})`));
  assert.equal(underBudget(250, () => write(one(t('on 2026-03-14 '), { type: 'code', value: run }))), board(`- [ ] on @{2026-03-14} \`${run}\``));
});

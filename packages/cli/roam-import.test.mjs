// SPDX-License-Identifier: Apache-2.0
// import roam.json -o folder: a Roam Research JSON export, one doc per page, uids as block ids, ((uid))
// refs as links to the doc and block that hold them, TODO and DONE as checklist items, cut under 1 s.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { ROAM_REF_KEPT_AS_TEXT, isRoam, readRoam } from './roam-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-roam-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const t = (value) => ({ type: 'text', value });
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const EXPORT = [
  {
    title: 'Garden plan',
    'create-time': 1700000000000,
    'edit-time': 1700000500000,
    children: [
      { string: 'Beds', heading: 2, uid: 'hd-1' },
      {
        string: 'Raised beds need **compost** and [[Soil]].',
        uid: 'par-1',
        children: [{ string: 'Dig the rows', uid: 'kid-1', children: [{ string: 'Deep enough', uid: 'deep-1' }] }, { string: 'Rake', uid: 'kid-2' }],
      },
      { string: '{{[[TODO]]}} Order seeds', uid: 'todo-1' },
      { string: '{{[[DONE]]}} Fix the fence', uid: 'done-1', children: [{ string: 'with wire', uid: 'wire-1' }] },
    ],
  },
  {
    title: 'Week notes',
    'create-time': 1700100000000,
    children: [{ string: 'See ((par-1)) and ((deep-1)), not ((gone-123)).', uid: 'week-1' }],
  },
];

test('a two-page export reads as two docs: a heading, a paragraph with its uid as id, nested lists, a checklist, a wikilink and refs as links', () => {
  const { docs, notices } = readRoam(JSON.stringify(EXPORT));
  assert.deepEqual(notices, []);
  assert.deepEqual(
    docs.map((d) => d.name),
    ['garden-plan', 'week-notes'],
  );
  const [garden, week] = docs.map((d) => d.doc);
  for (const doc of [garden, week]) assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
  assert.equal(garden.title, 'Garden plan');
  assert.equal(garden.meta.date.slice(0, 10), '2023-11-14');
  assert.equal(garden.meta.updated.slice(0, 10), '2023-11-14');
  assert.deepEqual(garden.blocks, [
    { type: 'heading', level: 2, id: 'hd-1', content: [t('Beds')] },
    { type: 'paragraph', id: 'par-1', content: [t('Raised beds need '), { type: 'strong', children: [t('compost')] }, t(' and '), { type: 'wikilink', target: 'Soil', children: [t('Soil')] }, t('.')] },
    { type: 'list', ordered: false, items: [{ content: [t('Dig the rows')], children: [{ type: 'list', ordered: false, items: [[t('Deep enough')]] }] }, [t('Rake')]] },
    {
      type: 'list',
      ordered: false,
      task: true,
      items: [
        { content: [t('Order seeds')], checked: false },
        { content: [t('Fix the fence')], checked: true, children: [{ type: 'list', ordered: false, items: [[t('with wire')]] }] },
      ],
    },
  ]);
  // A ref to a top-level block, and one to a block nested under it, both link to that block of the other doc.
  const link = { type: 'link', href: './garden-plan.json#par-1' };
  assert.deepEqual(week.blocks, [
    {
      type: 'paragraph',
      id: 'week-1',
      content: [t('See '), { ...link, children: [t('Raised beds need compost and Soil.')] }, t(' and '), { ...link, children: [t('Deep enough')] }, t(', not ((gone-123)).')],
    },
  ]);
  // The ref no block has stays as written, with its page's one notice.
  assert.deepEqual(
    docs[1].notices.map((n) => [n.code, n.count, n.ids]),
    [[ROAM_REF_KEPT_AS_TEXT, 1, ['gone-123']]],
  );
});

test('isRoam tells an export from a doc; import roam.json -o folder writes one doc per page, a clash -2', () => {
  const file = path.join(tmp, 'roam.json');
  fs.writeFileSync(file, JSON.stringify([...EXPORT, { title: 'Garden plan', children: [{ string: 'Again' }] }]));
  const doc = path.join(tmp, 'doc.json');
  fs.writeFileSync(doc, JSON.stringify({ title: 'A doc', blocks: [] }));
  assert.equal(isRoam(file), true);
  assert.equal(isRoam(doc), false);
  assert.equal(isRoam(path.join(tmp, 'none.json')), false);

  const out = path.join(tmp, 'out');
  const done = run(['import', file, '-o', out]);
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['garden-plan-2.json', 'garden-plan.json', 'week-notes.json']);
  assert.equal(json(path.join(out, 'garden-plan.json')).blocks[1].id, 'par-1');
  assert.equal(json(path.join(out, 'week-notes.json')).blocks[0].content[1].href, './garden-plan.json#par-1');
  assert.match(done.stderr, /roam_ref_kept_as_text/);

  const usage = run(['import', file]);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /needs -o naming a folder/);
});

test('a hostile export is cut on the meter under 1 s: 10,000-deep children, a million ((refs))', () => {
  const n = 10_000;
  const deep = `[{"title":"Deep","children":[${'{"string":"down","uid":"u","children":['.repeat(n)}${']}'.repeat(n)}]}]`;
  const cut = underBudget(1000, () => readRoam(deep));
  assert.equal(cut.docs[0].doc.title, 'Deep');
  assert.ok(cut.docs[0].notices.some((x) => x.code === 'import_work_spent'), 'the meter cut the nesting');

  const many = JSON.stringify([
    { title: 'Target', children: [{ string: 'the target', uid: 'abcdefghi' }] },
    { title: 'Refs', children: [{ string: '((abcdefghi)) '.repeat(1_000_000) }] },
  ]);
  const refs = underBudget(1000, () => readRoam(many));
  assert.equal(refs.docs.length, 2);
  assert.ok(refs.docs[1].notices.some((x) => x.code === 'import_work_spent'), 'the meter cut the refs');
});

test('a heading puts each white-space run holding a line end on one space, and keeps a run without one', () => {
  const got = readRoam(
    JSON.stringify([
      {
        title: 'H',
        children: [
          { string: 'a  \t b\n \r\n  c\u2028 d', heading: 2, uid: 'h-1' },
          { string: `x${' '.repeat(5)}y\r\nz`, heading: 1 },
          { string: '$& \n $1', heading: 3 },
        ],
      },
    ]),
  );
  assert.deepEqual(got.docs[0].doc.blocks, [
    { type: 'heading', level: 2, content: [t('a  \t b c\u2028 d')], id: 'h-1' },
    { type: 'heading', level: 1, content: [t('x     y z')] },
    { type: 'heading', level: 3, content: [t('$& $1')] },
  ]);
  assert.deepEqual(got.docs[0].notices, []);
});

test('a heading holding a long run of spaces and tabs with no line end is put on one line in linear time', () => {
  const n = 60_000;
  const run = ' \t'.repeat(n);
  const text = JSON.stringify([{ title: 'Long', children: [{ string: `a${run}b\n${run}c`, heading: 1 }] }]);
  const got = underBudget(250, () => readRoam(text));
  assert.deepEqual(got.docs[0].doc.blocks, [{ type: 'heading', level: 1, content: [t(`a${run}b c`)] }]);
  assert.deepEqual(got.docs[0].notices, []);
});

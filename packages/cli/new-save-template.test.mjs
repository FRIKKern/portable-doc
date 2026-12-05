// SPDX-License-Identifier: Apache-2.0
// portable-doc new --save-template NAME --from DOC saves a doc as a team template: headings kept,
// other blocks hinted or emptied, ids, meta.date, meta.author and ticks removed, named values as
// {{placeholders}}; new --template NAME then fills it. Synthetic docs in a temporary folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => [{ type: 'text', value }];
const plain = (content) => content.map((n) => n.value).join('');
const RFC = {
  title: 'RFC 12: Faster builds',
  meta: { lang: 'en', owner: 'Ada Example', date: '2026-11-02', author: 'Ada Example', description: 'Faster builds, by Ada Example' },
  blocks: [
    { type: 'heading', level: 1, id: 'top', content: text('RFC 12: Faster builds') },
    { type: 'heading', level: 2, id: 'problem', content: text('Problem') },
    { type: 'paragraph', id: 'p1', content: [{ type: 'text', value: 'Builds take ten minutes; see ' }, { type: 'text', value: 'the old RFC', marks: [{ type: 'link', href: './rfc-7.json' }] }, { type: 'text', value: ' and ', marks: [] }, { type: 'text', value: 'a site', marks: [{ type: 'link', href: 'https://example.org/' }] }] },
    { type: 'heading', level: 2, id: 'plan', content: text('Plan') },
    { type: 'list', id: 'steps', task: true, items: [{ checked: true, content: text('Cache the deps') }, { checked: false, content: text('Split the tests') }] },
    { type: 'table', id: 'costs', head: [text('Step'), text('Minutes')], rows: [[text('Install'), text('4')], [text('Test'), text('6')]] },
  ],
};

/** A folder with portable-doc.json { templates: "templates" } and docs/rfc-12.json, as the working folder. */
async function team(body) {
  const home = process.cwd();
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-save-template-')));
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ templates: 'templates' }));
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'rfc-12.json'), JSON.stringify(RFC));
    process.chdir(dir);
    await body(dir);
  } finally {
    process.chdir(home);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const ids = (blocks) => JSON.stringify(blocks).match(/"id":/g) ?? [];

test('--save-template keeps headings, hints the other blocks, unticks items, drops ids, date and author, and writes {{title}} and {{owner}}', () => team(async (dir) => {
  const r = await call(['new', '--save-template', 'rfc', '--from', 'docs/rfc-12.json', '--placeholders', 'title,owner']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(r.stdout, 'templates/rfc.json: kept 3 headings and 3 other blocks; emptied the words of 3 blocks; removed 6 ids, meta.date, meta.author, 1 check; placeholders {{title}}, {{owner}}\n');
  const t = JSON.parse(fs.readFileSync(path.join(dir, 'templates', 'rfc.json'), 'utf8'));
  assert.equal(t.title, '{{title}}');
  assert.deepEqual(t.meta, { lang: 'en', owner: '{{owner}}', description: 'Faster builds, by {{owner}}' });
  assert.deepEqual(ids(t.blocks), [], 'no block ids');
  assert.deepEqual(t.blocks.map((b) => b.type), ['heading', 'heading', 'paragraph', 'heading', 'list', 'table']);
  assert.deepEqual(t.blocks.filter((b) => b.type === 'heading').map((h) => [h.level, plain(h.content)]), [[1, '{{title}}'], [2, 'Problem'], [2, 'Plan']]);
  assert.deepEqual(t.blocks[2].content, [{ type: 'text', value: '[Write the problem here] ' }, { type: 'text', value: 'the old RFC', marks: [{ type: 'link', href: './rfc-7.json' }] }], 'the hint, then the link to another doc');
  assert.deepEqual(t.blocks[4].items.map((i) => [i.checked, plain(i.content)]), [[false, '[Write the plan here]'], [false, '[Write the plan here]']]);
  assert.deepEqual([t.blocks[5].head, t.blocks[5].rows], [[[], []], [[[], []], [[], []]]]);

  const made = await call(['new', '--template', 'rfc', '--set', 'title=RFC 13: Smaller images', '--set', 'owner=Bo Example']);
  assert.equal(made.status, 0, made.stderr);
  const doc = JSON.parse(made.stdout);
  assert.equal(doc.title, 'RFC 13: Smaller images');
  assert.equal(plain(doc.blocks[0].content), 'RFC 13: Smaller images');
  assert.equal(doc.meta.owner, 'Bo Example');
  assert.equal(doc.meta.description, 'Faster builds, by Bo Example');
  assert.deepEqual(validate(doc), { ok: true });
}));

test('--keep-words keeps the words; ticks and ids still go', () => team(async (dir) => {
  const r = await call(['new', '--save-template', 'rfc', '--from', 'docs/rfc-12.json', '--keep-words']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /kept the words; removed 6 ids, meta\.date, meta\.author, 1 check; placeholders none\n$/);
  const t = JSON.parse(fs.readFileSync(path.join(dir, 'templates', 'rfc.json'), 'utf8'));
  assert.equal(t.title, 'RFC 12: Faster builds');
  assert.deepEqual(t.blocks[2].content, RFC.blocks[2].content);
  assert.deepEqual(t.blocks[4].items.map((i) => [i.checked, plain(i.content)]), [[false, 'Cache the deps'], [false, 'Split the tests']]);
  assert.deepEqual(t.blocks[5].rows, RFC.blocks[5].rows);
  assert.deepEqual(ids(t.blocks), []);
}));

test('a doc whose meta.lang is not en gets empty blocks, links to other docs kept', () => team(async (dir) => {
  fs.writeFileSync(path.join(dir, 'docs', 'rfc-12.json'), JSON.stringify({ ...RFC, meta: { lang: 'nb' } }));
  const r = await call(['new', '--save-template', 'rfc', '--from', 'docs/rfc-12.json']);
  assert.equal(r.status, 0, r.stderr);
  const t = JSON.parse(fs.readFileSync(path.join(dir, 'templates', 'rfc.json'), 'utf8'));
  assert.deepEqual(t.blocks[2].content, [{ type: 'text', value: 'the old RFC', marks: [{ type: 'link', href: './rfc-7.json' }] }]);
  assert.deepEqual(t.blocks[4].items.map((i) => i.content), [[], []]);
}));

test('an existing template is not overwritten without --force', () => team(async (dir) => {
  const file = path.join(dir, 'templates', 'rfc.json');
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(file, '{"title":"kept","blocks":[]}');
  const r = await call(['new', '--save-template', 'rfc', '--from', 'docs/rfc-12.json']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [2, '', 'templates/rfc.json: the template already exists; give --force to overwrite it\n']);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"title":"kept","blocks":[]}');
  const forced = await call(['new', '--save-template', 'rfc', '--from', 'docs/rfc-12.json', '--force']);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).title, 'RFC 12: Faster builds');
}));

test('usage errors: no templates folder, no --from, a placeholder with no value, --keep-words alone', () => team(async (dir) => {
  const missing = await call(['new', '--save-template', 'rfc', '--from', 'docs/rfc-12.json', '--placeholders', 'team']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--placeholders team: docs\/rfc-12\.json has no meta\.team/);
  assert.equal((await call(['new', '--save-template', 'rfc'])).status, 2);
  assert.equal((await call(['new', '--keep-words'])).status, 2);
  assert.equal((await call(['new', 'out.json', '--save-template', 'rfc', '--from', 'docs/rfc-12.json'])).status, 2);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}');
  const none = await call(['new', '--save-template', 'rfc', '--from', 'docs/rfc-12.json']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /needs a templates folder/);
  assert.equal(fs.existsSync(path.join(dir, 'templates')), false, 'nothing written');
}));

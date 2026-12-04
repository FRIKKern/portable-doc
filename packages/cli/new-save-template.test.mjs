// SPDX-License-Identifier: Apache-2.0
// new --save-template NAME --from DOC: a doc as a team template in the templates folder, which
// new --template NAME then fills.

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
const RFC = {
  title: 'RFC 12: Faster builds',
  meta: { lang: 'en', owner: 'Ada', date: '2026-11-02', author: 'Ada', description: 'How we cut build time' },
  blocks: [
    { id: 'top', type: 'heading', level: 1, content: text('RFC 12: Faster builds') },
    { id: 'p0', type: 'paragraph', content: text('Owned by Ada.') },
    { id: 'problem', type: 'heading', level: 2, content: text('Problem') },
    { id: 'p1', type: 'paragraph', content: [...text('Builds take 20 minutes, see '), { type: 'text', value: 'the last RFC', marks: [{ type: 'link', href: './rfc-11.json' }] }, ...text('.')] },
    { id: 'plan', type: 'heading', level: 2, content: text('Plan') },
    { id: 'steps', type: 'list', ordered: false, task: true, items: [{ checked: true, content: text('Cache the deps') }, { checked: false, content: text('Split the suite') }] },
    { id: 'costs', type: 'table', header: true, rows: [[text('Step'), text('Minutes')], [text('Deps'), text('12')]] },
  ],
};

/** A folder with portable-doc.json { templates: "templates" } and rfc-12.json, as the working folder. */
function team(body, config = { templates: 'templates' }) {
  return async () => {
    const home = process.cwd();
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-save-template-')));
    try {
      fs.mkdirSync(path.join(dir, '.git'));
      fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
      fs.writeFileSync(path.join(dir, 'rfc-12.json'), JSON.stringify(RFC));
      process.chdir(dir);
      await body(dir);
    } finally {
      process.chdir(home);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

const saved = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'templates', 'rfc.json'), 'utf8'));
const words = (nodes) => nodes.map((n) => n.value).join('');

test('new --save-template keeps headings, hints the rest, drops ids, date, author and ticks, and writes the placeholders', team(async (dir) => {
  const r = await call(['new', '--save-template', 'rfc', '--from', 'rfc-12.json', '--placeholders', 'title,owner']);
  assert.equal(r.stderr, '');
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'templates/rfc.json: kept 3 headings and 4 blocks as hints; removed 7 ids, 1 checked item, meta.date, meta.author; placeholders {{title}}, {{owner}}\n');
  const t = saved(dir);
  assert.equal(validate(t).ok, true);
  assert.equal(t.title, '{{title}}');
  assert.deepEqual(t.meta, { lang: 'en', owner: '{{owner}}', description: 'How we cut build time' });
  assert.equal(JSON.stringify(t).includes('"id"'), false);
  const [h1, p0, problem, p1, plan, steps, costs] = t.blocks;
  assert.deepEqual([h1, problem, plan].map((h) => words(h.content)), ['{{title}}', 'Problem', 'Plan']);
  assert.equal(words(p0.content), '[Write it here]');
  assert.equal(words(p1.content), '[Write the problem here] the last RFC', 'the link to another doc stays');
  assert.equal(p1.content[2].marks[0].href, './rfc-11.json');
  assert.deepEqual(steps.items.map((i) => [i.checked, words(i.content)]), [[false, '[Write the plan here]'], [false, '[Write the plan here]']]);
  assert.deepEqual(costs.rows, [[text('Step'), text('Minutes')], [[], []]]);

  const made = await call(['new', 'rfc-13.json', '--template', 'rfc', '--set', 'title=RFC 13: Smaller images', '--set', 'owner=Lin']);
  assert.equal(made.stderr, '');
  assert.equal(made.status, 0);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'rfc-13.json'), 'utf8'));
  assert.equal(doc.title, 'RFC 13: Smaller images');
  assert.equal(doc.meta.owner, 'Lin');
  assert.equal(words(doc.blocks[0].content), 'RFC 13: Smaller images');
  assert.equal(validate(doc).ok, true);
}));

test('new --save-template --keep-words keeps the text; a doc not in English gets empty runs', team(async (dir) => {
  const kept = await call(['new', '--save-template', 'rfc', '--from', 'rfc-12.json', '--keep-words']);
  assert.equal(kept.status, 0);
  assert.match(kept.stdout, /kept 3 headings and 4 blocks with their words/);
  const t = saved(dir);
  assert.equal(words(t.blocks[1].content), 'Owned by Ada.');
  assert.deepEqual(t.blocks[5].items.map((i) => [i.checked, words(i.content)]), [[false, 'Cache the deps'], [false, 'Split the suite']]);
  assert.equal(t.meta.date, undefined);

  fs.writeFileSync('nb.json', JSON.stringify({ ...RFC, meta: { lang: 'nb' } }));
  const other = await call(['new', '--save-template', 'notat', '--from', 'nb.json']);
  assert.equal(other.status, 0);
  const n = JSON.parse(fs.readFileSync(path.join(dir, 'templates', 'notat.json'), 'utf8'));
  assert.deepEqual(n.blocks[1].content, text(''));
}));

test('new --save-template keeps an existing template without --force', team(async (dir) => {
  fs.mkdirSync(path.join(dir, 'templates'));
  fs.writeFileSync(path.join(dir, 'templates', 'rfc.json'), '{"title":"Ours","blocks":[]}');
  const r = await call(['new', '--save-template', 'rfc', '--from', 'rfc-12.json']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /templates\/rfc\.json: the template already exists; give --force to overwrite it/);
  assert.equal(saved(dir).title, 'Ours');
  const forced = await call(['new', '--save-template', 'rfc', '--from', 'rfc-12.json', '--force']);
  assert.equal(forced.status, 0);
  assert.equal(saved(dir).title, 'RFC 12: Faster builds');
}));

test('new --save-template is a usage error with no templates folder set', team(async () => {
  const none = await call(['new', '--save-template', 'rfc', '--from', 'rfc-12.json']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /--save-template needs a templates folder/);
}, {}));

test('new --save-template asks for --from and a value for each placeholder', team(async () => {
  const bare = await call(['new', '--save-template', 'rfc']);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /--save-template needs --from DOC/);
  const missing = await call(['new', '--save-template', 'rfc', '--from', 'rfc-12.json', '--placeholders', 'team']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /--placeholders team: rfc-12\.json has no meta\.team to replace/);
  const stray = await call(['new', '--keep-words']);
  assert.equal(stray.status, 2);
  assert.match(stray.stderr, /--keep-words is for --save-template/);
}));

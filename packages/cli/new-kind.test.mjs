// SPDX-License-Identifier: Apache-2.0
// new --kind: a doc built from a portable-doc.json kind's sections, in order, with meta.kind set, that
// check's structure check finds no section missing or out of order in. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const RFC = { match: 'rfcs/**', sections: [{ heading: 'Problem' }, { heading: 'Proposal', aliases: ['Design'], minWords: 50 }, { heading: 'Alternatives', optional: true }] };
const RUNBOOK = { sections: [{ heading: 'Steps', level: 3 }, { heading: 'Rollback' }] };

function repo(config = { kinds: { rfc: RFC, runbook: RUNBOOK } }, files = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'new-kind-')));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'rfcs'));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

const plain = (content) => content.map((n) => n.value).join('');
const shape = (doc) => doc.blocks.map((b) => (b.type === 'heading' ? `h${b.level} ${plain(b.content)}` : `${b.type} ${plain(b.content)}`));
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

test('new --kind rfc writes its sections in order with meta.kind, and check finds none missing or out of order', async () => {
  const dir = repo();
  const r = await call(dir, ['new', 'rfcs/cache.json', '--kind', 'rfc']);
  assert.equal(r.status, 0, r.stderr);
  const doc = read(dir, 'rfcs/cache.json');
  assert.equal(doc.title, 'rfc');
  assert.deepEqual(doc.meta, { kind: 'rfc' });
  assert.deepEqual(shape(doc), ['h2 Problem', 'paragraph ', 'h2 Proposal', 'paragraph ', 'h2 Alternatives', 'paragraph [optional]']);
  assert.ok(validate(doc).ok);
  const checked = await call(dir, ['check', 'rfcs', '--only', 'structure', '--json']);
  const rules = JSON.parse(checked.stdout).filter((p) => p.check === 'structure').map((p) => p.rule);
  // Only minWords is left for the writer: Proposal's 50 words.
  assert.deepEqual(rules, ['short-section'], checked.stdout);
});

test('new --kind takes --title, keeps a section\'s level, and --required-only drops the optional sections', async () => {
  const dir = repo();
  const r = await call(dir, ['new', '--kind', 'rfc', '--required-only', '--title', 'Cache keys']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Cache keys');
  assert.deepEqual(shape(doc), ['h2 Problem', 'paragraph ', 'h2 Proposal', 'paragraph ']);
  const runbook = JSON.parse((await call(dir, ['new', '--kind', 'runbook'])).stdout);
  assert.deepEqual(shape(runbook), ['h3 Steps', 'paragraph ', 'h2 Rollback', 'paragraph ']);
});

test('new --kind --hints writes a bracketed hint naming the section and its minWords', async () => {
  const dir = repo();
  const r = await call(dir, ['new', '--kind', 'rfc', '--hints']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(shape(JSON.parse(r.stdout)).filter((s) => s.startsWith('paragraph')), [
    'paragraph [Write the Problem section]',
    'paragraph [Write the Proposal section, at least 50 words]',
    'paragraph [optional] [Write the Alternatives section]',
  ]);
});

test('new --kind --template fills the sections the template has, by heading or alias', async () => {
  const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
  const template = { title: '{{title}}', meta: { owner: 'docs' }, blocks: [{ type: 'heading', level: 2, content: [{ type: 'text', value: 'Design' }] }, para('Describe the change.'), { type: 'heading', level: 2, content: [{ type: 'text', value: 'Notes' }] }, para('Left out.')] };
  const dir = repo(undefined, { 'rfc-template.json': template });
  const r = await call(dir, ['new', '--kind', 'rfc', '--template', 'rfc-template.json']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.deepEqual(doc.meta, { owner: 'docs', kind: 'rfc' });
  assert.deepEqual(shape(doc), ['h2 Problem', 'paragraph ', 'h2 Proposal', 'paragraph Describe the change.', 'h2 Alternatives', 'paragraph [optional]']);
});

test('an unknown kind is a usage error listing the kinds; no kinds, or --required-only alone, is one too', async () => {
  const dir = repo();
  const r = await call(dir, ['new', 'x.json', '--kind', 'rcf']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown kind "?rcf"?; the kinds: rfc, runbook/);
  assert.match(r.stderr, /Did you mean rfc\?/);
  assert.equal(fs.existsSync(path.join(dir, 'x.json')), false);
  const none = await call(repo({}), ['new', '--kind', 'rfc']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /defines no kinds/);
  const alone = await call(dir, ['new', '--required-only']);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--required-only is for --kind/);
  const mixed = await call(dir, ['new', '--kind', 'rfc', '--outline', '-']);
  assert.equal(mixed.status, 2);
  assert.match(mixed.stderr, /--kind takes only/);
});

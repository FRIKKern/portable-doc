// SPDX-License-Identifier: Apache-2.0
// check's structure: portable-doc.json's kinds name the sections each doc kind needs, in order, and check
// reports a missing one, one out of order, one under its minWords and a meta.kind no kind defines, each
// naming the kind and the heading; --skip structure leaves it out. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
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

const SENTENCE = 'Boats leave the quiet harbour at noon when tides rise.';
// A level 2 heading and a paragraph of ten words a sentence.
const section = (heading, sentences) => [
  { type: 'heading', level: 2, content: [{ type: 'text', value: heading }] },
  { type: 'paragraph', content: [{ type: 'text', value: Array.from({ length: sentences }, () => SENTENCE).join(' ') }] },
];
const doc = (...parts) => ({ title: 'Harbour moorings', blocks: parts.flat() });

const RFC = { match: 'rfcs/**', sections: [{ heading: 'Problem' }, { heading: 'Proposal', aliases: ['Design'], minWords: 50 }, { heading: 'Alternatives', optional: true }] };
const RUNBOOK = { sections: [{ heading: 'Steps' }, { heading: 'Rollback' }] };

function repo(files, config) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-kinds-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

const FILES = {
  // An alias heading counts, and the optional Alternatives may be left out.
  'rfcs/good.json': doc(section('problem', 6), section('Design', 6)),
  'rfcs/missing.json': doc(section('Proposal', 6), section('Alternatives', 1)),
  'rfcs/order.json': doc(section('Proposal', 6), section('Problem', 6)),
  'rfcs/thin.json': doc(section('Problem', 6), section('Proposal', 2)),
  'ops/restart.json': { ...doc(section('Steps', 3)), meta: { kind: 'runbook' } },
  'ops/memo.json': { ...doc(section('Steps', 3)), meta: { kind: 'runbok' } },
  'notes/plain.json': doc(section('Notes', 3)),
};

test('each doc of a kind is held to its sections: missing, out of order, under minWords, and an unknown meta.kind', async () => {
  const dir = repo(FILES, { kinds: { rfc: RFC, runbook: RUNBOOK } });
  const r = await call(dir, ['check', '.', '--only', 'structure']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, [
    'ops/memo.json: structure unknown-kind at /meta/kind: meta.kind "runbok" is not a kind portable-doc.json defines; the kinds: rfc, runbook. Did you mean runbook?',
    'ops/restart.json: structure missing-section at (root): the runbook kind needs a "Rollback" section, and the doc has none',
    'rfcs/missing.json: structure missing-section at (root): the rfc kind needs a "Problem" section, and the doc has none',
    'rfcs/order.json: structure section-order at /blocks/0: the rfc kind puts "Proposal" after "Problem", and the doc has it before',
    'rfcs/thin.json: structure short-section at /blocks/2: the "Proposal" section has 20 words, under the rfc kind\'s 50 (minWords)',
    'structure: 5 problems',
    '',
  ].join('\n'));
});

test('check --json carries the kind in each structure row, and --rule picks one rule', async () => {
  const dir = repo(FILES, { kinds: { rfc: RFC, runbook: RUNBOOK } });
  const rows = JSON.parse((await call(dir, ['check', 'rfcs', '--json'])).stdout).filter((p) => p.check === 'structure');
  assert.deepEqual(rows.map((p) => [p.file, p.rule, p.path]), [['rfcs/missing.json', 'missing-section', ''], ['rfcs/order.json', 'section-order', '/blocks/0'], ['rfcs/thin.json', 'short-section', '/blocks/2']]);
  assert.ok(rows.every((p) => p.message.includes('the rfc kind') || p.message.includes("the rfc kind's")), JSON.stringify(rows));
  const one = JSON.parse((await call(dir, ['check', 'rfcs', '--json', '--rule', 'short-section'])).stdout);
  assert.deepEqual(one.map((p) => [p.file, p.rule]), [['rfcs/thin.json', 'short-section']]);
});

test('--skip structure leaves it out; without kinds it does not run, and --only structure is a usage error', async () => {
  const dir = repo(FILES, { kinds: { rfc: RFC, runbook: RUNBOOK } });
  const skipped = await call(dir, ['check', '.', '--skip', 'structure']);
  assert.doesNotMatch(skipped.stdout, /structure/);
  const bare = repo(FILES, null);
  assert.doesNotMatch((await call(bare, ['check', '.'])).stdout, /structure/);
  const only = await call(bare, ['check', '.', '--only', 'structure']);
  assert.equal(only.status, 2);
  assert.match(only.stderr, /--only structure runs nothing: portable-doc\.json sets no kinds/);
});

test('a kind the reader cannot take is a config error naming the key', async () => {
  const dir = repo(FILES, { kinds: { rfc: { match: 'rfcs/**', sections: [{ heading: 'Problem', minWord: 50 }] } } });
  const r = await call(dir, ['check', '.']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown key "kinds\.rfc\.sections\[0\]\.minWord"; the section keys: heading, level, aliases, optional, minWords/);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'which-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const put = (name, doc) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
};
put('api/limits.json', {
  title: 'Rate limits',
  blocks: [
    { type: 'paragraph', text: 'How many calls a key may make.' },
    { type: 'heading', level: 2, text: 'Quotas' },
    { type: 'paragraph', text: 'Each plan has a daily quota.' },
  ],
});
put('api/keys.json', { title: 'API keys', meta: { aliases: ['Tokens'] }, blocks: [{ type: 'heading', level: 2, text: 'Rotating a key' }] });
put('guide/start.json', { title: 'Getting started', blocks: [{ type: 'heading', level: 2, text: 'Limits of the free plan' }] });
const limits = path.join(dir, 'api', 'limits.json');

test('which prints the doc a title names, with its title', async () => {
  const r = await call(['which', 'rate limits', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${limits}  Rate limits\n`);
});

test('which prints path#anchor when a heading is the best match', async () => {
  const r = await call(['which', 'quotas', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${limits}#quotas  Rate limits\n`);
});

test('which matches meta.aliases, case and a letter off', async () => {
  assert.equal((await call(['which', 'TOKENS', dir])).stdout, `${path.join(dir, 'api', 'keys.json')}  API keys\n`);
  assert.equal((await call(['which', 'qotas', dir])).stdout, `${limits}#quotas  Rate limits\n`);
});

test('which --all lists the docs best first with scores, a title above a heading', async () => {
  const r = await call(['which', 'limits', dir, '--all']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    `${limits}  3.00  Rate limits`,
    `${path.join(dir, 'guide', 'start.json')}#limits-of-the-free-plan  1.00  Getting started`,
  ]);
  const json = JSON.parse((await call(['which', 'limits', dir, '--all', '--json'])).stdout);
  assert.deepEqual(json[1], { path: path.join(dir, 'guide', 'start.json'), anchor: 'limits-of-the-free-plan', title: 'Getting started', score: 1 });
});

test('which exits 1 and says so when nothing matches, and 2 with no words', async () => {
  const r = await call(['which', 'zebra crossing', dir]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /nothing found/);
  assert.equal((await call(['which', 'the', dir])).status, 2);
});

test('which answers on a folder of 10,000 docs within the time budget', async () => {
  const many = path.join(dir, 'many');
  fs.mkdirSync(many);
  for (let i = 0; i < 10_000; i++) {
    const doc = { title: `Page ${i}`, meta: { aliases: [`p${i}`] }, blocks: [{ type: 'heading', level: 2, text: `Part ${i}` }, { type: 'paragraph', text: 'Some words.' }] };
    fs.writeFileSync(path.join(many, `${i}.json`), JSON.stringify(doc));
  }
  // CPU time, so a loaded runner's queue does not count; about 300 ms on a laptop, the budget leaves room.
  const started = process.cpuUsage();
  const r = await call(['which', 'page 9999', many]);
  const { user, system } = process.cpuUsage(started);
  withinBudget(3000, user + system, 'which on 10,000 docs');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${path.join(many, '9999.json')}  Page 9999\n`);
});

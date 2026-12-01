import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });

test('relink warns when the new address is a relative file that is not there, naming the nearest one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-target-'));
  try {
    const doc = path.join(dir, 'guide.json');
    fs.writeFileSync(path.join(dir, 'setup.json'), JSON.stringify({ blocks: [{ type: 'paragraph', id: 'start', content: [] }] }));
    fs.writeFileSync(doc, JSON.stringify({ blocks: [link('./old.json'), link('./old.json#start')] }));

    const typo = await call(['relink', './old.json', './setu.json', doc]);
    assert.equal(typo.status, 1, typo.stderr);
    assert.equal(typo.stderr, `${doc}: ./setu.json is not there (did you mean ./setup.json?)\n${doc}: ./setu.json#start is not there (did you mean ./setup.json#start?)\n`);
    assert.equal(typo.stdout, `${doc}: /blocks/0: ./old.json -> ./setu.json\n${doc}: /blocks/1: ./old.json#start -> ./setu.json#start\n`);

    const right = await call(['relink', './old.json', './setup.json', doc]);
    assert.equal(right.status, 1, right.stderr);
    assert.equal(right.stderr, '');

    const url = await call(['relink', './old.json', 'https://x', doc]);
    assert.equal(url.status, 1, url.stderr);
    assert.equal(url.stderr, '');

    fs.writeFileSync(doc, JSON.stringify({ blocks: [link('./old.json#strat')] }));
    const name = await call(['relink', './old.json', './setup.json', doc]);
    assert.equal(name.stderr, `${doc}: ./setup.json#strat is not there (did you mean ./setup.json#start?)\n`);

    const json = await call(['relink', './old.json', './nowhere-near.json', doc, '--json']);
    assert.equal(json.status, 1);
    assert.equal(json.stderr, '');
    assert.deepEqual(JSON.parse(json.stdout), [
      { file: doc, path: '/blocks/0', from: './old.json#strat', to: './nowhere-near.json#strat' },
      { warnings: [{ file: doc, to: './nowhere-near.json#strat', near: null }] },
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

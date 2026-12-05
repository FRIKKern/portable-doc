// SPDX-License-Identifier: Apache-2.0
// words --unknown lists the words lint's spelling rule names across a folder, flags likely typos,
// and --write seeds the team's word list from the rest, after which the rule names only the typos.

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

const para = (id, value) => ({ type: 'paragraph', id, content: [{ type: 'text', value }] });
const KNOWN = 'we\nrun\non\nand\nreceive\nmail\n';

/** A folder with a portable-doc.json whose dictionary is known.txt, two docs using Kubernetes five times, recieve once and a code word; the cwd moved there. */
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'words-unknown-')));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'known.txt'), KNOWN);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['known.txt'] } }));
  fs.writeFileSync(path.join(dir, 'docs/a.json'), JSON.stringify({ blocks: [para('a', 'We run Kubernetes and Kubernetes.'), { type: 'code', id: 'c', code: 'kubectlx apply' }] }));
  fs.writeFileSync(path.join(dir, 'docs/b.json'), JSON.stringify({ blocks: [para('b', 'Kubernetes on Kubernetes, Kubernetes.'), para('t', 'We recieve mail.')] }));
  process.chdir(dir);
  return dir;
}

test('words --unknown lists the unknown words by count with first places and likely typos; --min and --write; lint then names only the typo', async () => {
  const home = process.cwd();
  const dir = folder();
  try {
    const listed = await call(['words', '.', '--unknown']);
    assert.equal(listed.status, 1, listed.stderr);
    assert.equal(listed.stdout, '5  Kubernetes  docs/a.json:/blocks/0\n1  recieve  docs/b.json:/blocks/1  likely typo of "receive"\n');

    const json = await call(['words', '.', '--unknown', '--json']);
    assert.deepEqual(JSON.parse(json.stdout), [
      { word: 'Kubernetes', count: 5, first: 'docs/a.json:/blocks/0', typo: false },
      { word: 'recieve', count: 1, first: 'docs/b.json:/blocks/1', typo: true },
    ]);
    assert.ok(!json.stdout.includes('kubectlx'), 'a word in code is not listed');

    const min = await call(['words', '.', '--unknown', '--min', '2']);
    assert.equal(min.stdout, '5  Kubernetes  docs/a.json:/blocks/0\n');

    const wrote = await call(['words', '.', '--unknown', '--write', 'known.txt']);
    assert.equal(wrote.status, 0, wrote.stderr);
    assert.match(wrote.stdout, /^added 1 word to known\.txt$/m);
    assert.equal(fs.readFileSync(path.join(dir, 'known.txt'), 'utf8'), `${KNOWN}Kubernetes\n`);

    const again = await call(['words', '.', '--unknown', '--write', 'known.txt']);
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /^added 0 words to known\.txt$/m);
    assert.equal(fs.readFileSync(path.join(dir, 'known.txt'), 'utf8'), `${KNOWN}Kubernetes\n`);

    const lint = await call(['lint', 'docs', '--json']);
    const spelling = JSON.parse(lint.stdout).flatMap((d) => d.problems).filter((p) => p.rule === 'spelling');
    assert.deepEqual(spelling.map((p) => p.message.split('"')[1]), ['recieve']);
  } finally {
    process.chdir(home);
  }
});

test('words --unknown refuses a --write file outside the folder, --write without --unknown, and a config with no dictionaries', async () => {
  const home = process.cwd();
  const dir = folder();
  try {
    const outside = await call(['words', 'docs', '--unknown', '--write', 'known.txt']);
    assert.equal(outside.status, 2);
    assert.match(outside.stderr, /not inside the folder read/);
    assert.equal(fs.readFileSync(path.join(dir, 'known.txt'), 'utf8'), KNOWN);

    const alone = await call(['words', '.', '--write', 'known.txt']);
    assert.equal(alone.status, 2);
    assert.match(alone.stderr, /--write goes with --unknown/);

    fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}');
    const off = await call(['words', '.', '--unknown']);
    assert.equal(off.status, 2);
    assert.match(off.stderr, /--unknown needs portable-doc\.json lint\.dictionaries/);
  } finally {
    process.chdir(home);
  }
});

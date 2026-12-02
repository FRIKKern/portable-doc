// SPDX-License-Identifier: Apache-2.0
// render --flavor obsidian prints a doc as an Obsidian note, and import --report --flavor obsidian
// finds a vault's notes the same once written back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-obsidian-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

const t = (value) => ({ type: 'text', value });
const doc = path.join(tmp, 'note.json');
put(doc, JSON.stringify({ blocks: [
  { type: 'callout', tone: 'success', collapsible: true, collapsed: true, content: [t('Folded tip')] },
  { type: 'paragraph', content: [t('See '), { type: 'link', href: './Plan.json#setup', children: [t('the plan')] }, t('.')] },
  { type: 'equation', tex: 'E = mc^2', display: true },
] }));

test('render --flavor obsidian prints callouts, doc links as wikilinks and $$ maths', async () => {
  const r = await call(['render', doc, '--flavor', 'obsidian']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '> [!tip]- Folded tip\n\nSee [[Plan#setup|the plan]].\n\n$$\nE = mc^2\n$$\n');
});

test('render --flavor other than obsidian, with --callouts, --wikilinks, --round-trip or --format text is a usage error', async () => {
  for (const extra of [['--flavor', 'bear'], ['--flavor', 'obsidian', '--callouts', 'github'], ['--flavor', 'obsidian', '--wikilinks', tmp], ['--flavor', 'obsidian', '--round-trip'], ['--flavor', 'obsidian', '--format', 'text']]) {
    const r = await call(['render', doc, ...extra]);
    assert.equal(r.status, 2, extra.join(' '));
    assert.match(r.stderr, /--flavor/, extra.join(' '));
  }
});

test('import --report --flavor obsidian finds a vault the same; without the flavor its callouts change', async () => {
  const vault = path.join(tmp, 'vault');
  put(path.join(vault, 'Plan.md'), '# Plan\n\nThe gist. ^summary\n\n> [!tip]- Folded tip\n>\n> Hidden until opened.\n\n![[diagram.png|300]]\n\n$$\nE = mc^2\n$$\n');
  put(path.join(vault, 'Notes.md'), 'Read [[Plan#^summary|the gist]] and #project/alpha.\n');
  const r = await call(['import', vault, '-o', path.join(tmp, 'docs'), '--report', '--flavor', 'obsidian', '--strict']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Plan\.md: same\n/);
  assert.match(r.stdout, /Notes\.md: same\n/);
  const plain = await call(['import', vault, '-o', path.join(tmp, 'docs-plain'), '--report']);
  assert.match(plain.stdout, /Plan\.md: \d+ changes?\n/);
  assert.equal((await call(['import', vault, '-o', path.join(tmp, 'docs-x'), '--flavor', 'obsidian'])).status, 2);
});

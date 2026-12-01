import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });

const guide = JSON.stringify([
  { type: 'paragraph', text: 'Before every section.' },
  { type: 'heading', level: 2, text: 'Install' },
  { type: 'paragraph', text: 'Run the installer once.' },
  { type: 'heading', level: 3, text: 'On a laptop' },
  { type: 'paragraph', text: 'Open the harbour map.' },
  { type: 'heading', level: 2, text: 'Use' },
  { type: 'paragraph', text: 'Follow the tide tables.' },
]);

test('render --section install keeps the Install heading and its h3, not Use', () => {
  const r = run(['render', '--section', 'install', '--format', 'text'], guide);
  assert.equal(r.status, 0, r.stderr);
  for (const text of ['Install', 'Run the installer once.', 'On a laptop', 'Open the harbour map.']) assert.ok(r.stdout.includes(text), `holds ${text}`);
  for (const text of ['Before every section.', 'Use', 'Follow the tide tables.']) assert.ok(!r.stdout.includes(text), `leaves out ${text}`);
});

test('render --section reads a heading id too, and the cut runs to the end of the doc', () => {
  const doc = JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install' }, { type: 'heading', level: 2, text: 'Use', id: 'usage' }, { type: 'paragraph', text: 'Follow the tide tables.' }] });
  const r = run(['render', '--section', 'usage'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Use/);
  assert.match(r.stdout, /Follow the tide tables\./);
  assert.doesNotMatch(r.stdout, /Install/);
});

test('render --section with an unknown name exits 2 and suggests the closest', () => {
  const r = run(['render', '--section', 'instal', '--format', 'text'], guide);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /no section "instal"\nDid you mean install\?/);
  const far = run(['render', '--section', 'nowhere'], guide);
  assert.equal(far.status, 2);
  assert.match(far.stderr, /Sections: install, use/);
});

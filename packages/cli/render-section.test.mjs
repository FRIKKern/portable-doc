import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });

const guide = JSON.stringify({
  title: 'Guide',
  blocks: [
    { type: 'paragraph', text: 'Before any section.' },
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Run the installer once.' },
    { type: 'heading', level: 3, text: 'On a boat' },
    { type: 'paragraph', text: 'Mind the tide tables.' },
    { type: 'heading', level: 2, text: 'Use', id: 'usage' },
    { type: 'paragraph', text: 'Open the harbour map.' },
  ],
});

test('render --section install --format text keeps Install and its h3, not Use', () => {
  const r = run(['render', '--section', 'install', '--format', 'text'], guide);
  assert.equal(r.status, 0, r.stderr);
  for (const kept of ['Install', 'Run the installer once.', 'On a boat', 'Mind the tide tables.']) assert.ok(r.stdout.includes(kept), `missing ${kept}`);
  for (const cut of ['Before any section.', 'Use', 'Open the harbour map.']) assert.ok(!r.stdout.includes(cut), `kept ${cut}`);
});

test('render --section finds a heading by its id, up to the end of the doc', () => {
  const r = run(['render', '--section=usage'], guide);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Open the harbour map\./);
  assert.ok(!r.stdout.includes('Install'));
});

test('render --section instal exits 2 and suggests install', () => {
  const r = run(['render', '--section', 'instal', '--format', 'text'], guide);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /no section "instal", did you mean "install"\?/);
});

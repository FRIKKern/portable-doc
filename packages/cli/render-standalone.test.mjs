import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-standalone-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const blocks = [
  { type: 'heading', level: 2, text: 'Harbour notes' },
  { type: 'paragraph', text: 'The tide turns at noon.' },
];
const css = fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');

test('render --format html --standalone writes one whole page: doctype, the doc text, the stylesheet inline', () => {
  const file = path.join(tmp, 'notes.json');
  const out = path.join(tmp, 'notes.html');
  fs.writeFileSync(file, JSON.stringify(blocks));
  const r = run(['render', file, '--format', 'html', '--standalone', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n/);
  assert.match(page, /<title>notes\.json<\/title>/);
  assert.match(page, /<h2>Harbour notes<\/h2>/);
  assert.match(page, /The tide turns at noon\./);
  assert.ok(css.length > 0 && page.includes(css.trim()), 'paper-surface.css is inline');
  assert.match(page, /<div class="bp-paper-surface">/);
  assert.match(page, /prefers-color-scheme: dark/);
  assert.doesNotMatch(page, /<link /, 'nothing loads from elsewhere');
  assert.match(page, /<\/html>\n$/);
});

test('render --standalone takes the page title from the doc\'s own title, escaped', () => {
  const r = run(['render', '--format', 'html', '--standalone'], JSON.stringify({ title: 'Tides & <times>', blocks }));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<title>Tides &#38; &#60;times&#62;<\/title>/);
});

test('--standalone with --format text is a usage error, exit 2', () => {
  const r = run(['render', '--format', 'text', '--standalone'], JSON.stringify(blocks));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--standalone is for --format html/);
  assert.equal(r.stdout, '');
});

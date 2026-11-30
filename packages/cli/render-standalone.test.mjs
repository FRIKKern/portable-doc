import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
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

test('render --standalone pages carry a Content-Security-Policy that lets only their own theme script run', () => {
  const file = path.join(tmp, 'policy.json');
  const out = path.join(tmp, 'policy.html');
  fs.writeFileSync(file, JSON.stringify(blocks));
  const r = run(['render', file, '--format', 'html', '--standalone', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  const meta = page.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/);
  assert.ok(meta, 'the page holds a Content-Security-Policy meta tag');
  assert.ok(page.indexOf(meta[0]) < page.indexOf('<style>'), 'the policy comes before anything it governs');
  const policy = Object.fromEntries(meta[1].split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1, 'one inline script: the theme');
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.deepEqual(policy['script-src'], [`'sha256-${hash}'`]);
  assert.deepEqual(policy['default-src'], ["'none'"]);
  assert.deepEqual(policy['style-src'], ["'unsafe-inline'"]);
  assert.deepEqual(policy['object-src'], ["'none'"]);
  assert.deepEqual(policy['base-uri'], ["'none'"]);
  assert.deepEqual(policy['form-action'], ["'none'"]);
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

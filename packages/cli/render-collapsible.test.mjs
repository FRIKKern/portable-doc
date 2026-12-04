// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --collapsible <level>: each top-level section at that level folds into a <details>
// with its heading and id in <summary>, deeper headings inside; --open starts them open; meta.collapsible does the same
// without the flag; the one fixed script holds no doc text; print opens every section; other formats are unchanged.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FOLD_SCRIPT, FOLD_STYLE, fold, foldMarks, metaLevel } from './render-collapsible.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const BLOCKS = [
  { type: 'paragraph', text: 'Lead words before any section.' },
  { type: 'heading', level: 2, text: 'Install the beacon' },
  { type: 'paragraph', text: 'Bolt it to the quay.' },
  { type: 'heading', level: 3, text: 'On the pier' },
  { type: 'paragraph', text: 'Use the long rope.' },
  { type: 'heading', level: 2, text: 'Tune the lamp' },
  { type: 'paragraph', text: 'Turn the dial slowly.' },
  { type: 'heading', level: 1, text: 'Appendix' },
  { type: 'paragraph', text: 'Words outside every section.' },
];
const DOC = { title: 'Harbour FAQ', blocks: BLOCKS };
const META = { title: 'Harbour FAQ', meta: { collapsible: 2 }, blocks: BLOCKS };
const page = (args, doc = DOC) => run(['--format', 'html', '--standalone', ...args], doc);
const detailsOf = (html) => [...html.matchAll(/<details class="pd-fold"( open)?><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)];
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;

// What the CLI tests read in a page: two closed h2 sections, the h3 in the first, lead and appendix outside.
function assertFolded(html, { open = false } = {}) {
  const found = detailsOf(html);
  assert.equal(found.length, 2, 'one <details> per h2 section');
  for (const d of found) assert.equal(Boolean(d[1]), open, open ? 'starts open' : 'starts closed');
  assert.match(found[0][2], /^<h2 id="install-the-beacon">Install the beacon<\/h2>$/, 'the heading and its id are the summary');
  assert.match(found[0][3], /Bolt it to the quay\.[\s\S]*<h3 id="on-the-pier">On the pier<\/h3>[\s\S]*Use the long rope\./, 'the h3 stays inside');
  assert.match(found[1][2], /^<h2 id="tune-the-lamp">Tune the lamp<\/h2>$/);
  assert.doesNotMatch(found[1][3], /Appendix/, 'a higher heading ends the section');
  const before = html.slice(0, html.indexOf('<details'));
  assert.match(before, /Lead words before any section\.[\s\S]*<div class="pd-fold-all" id="pd-fold-all" hidden><button type="button" data-pd-all="open">Expand all<\/button> <button type="button" data-pd-all="close">Collapse all<\/button><\/div>\n$/, 'the buttons sit just above the first section, hidden until the script runs');
  assert.doesNotMatch(html, /data-pd-fold=/, 'no marker is left on a heading');
}

test('--collapsible 2 wraps each h2 section in a closed <details>, heading and id in <summary>, the h3 inside', () => {
  const r = page(['--collapsible', '2']);
  assert.equal(r.status, 0, r.stderr);
  assertFolded(r.stdout);
});

test('--open starts the sections open', () => {
  const r = page(['--collapsible', '2', '--open']);
  assert.equal(r.status, 0, r.stderr);
  assertFolded(r.stdout, { open: true });
});

test('meta.collapsible 2 folds the same without the flag; the flag wins over it', () => {
  const r = page([], META);
  assert.equal(r.status, 0, r.stderr);
  assertFolded(r.stdout);
  const flag = page(['--collapsible', '1'], META);
  assert.equal(flag.status, 0, flag.stderr);
  assert.equal(detailsOf(flag.stdout).length, 1, '--collapsible 1 folds the h1 section only');
  const bad = page([], { ...META, meta: { collapsible: 9 } });
  assert.equal(bad.status, 0, bad.stderr);
  assert.match(bad.stderr, /meta\.collapsible must be 1 to 6; sections not folded/);
  assert.doesNotMatch(bad.stdout, /<details/);
});

test('the page runs one fixed fold script, allowed by hash, holding no doc text', () => {
  const r = page(['--collapsible', '2']);
  assert.equal(r.status, 0, r.stderr);
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the fold script');
  assert.equal(scripts[1], FOLD_SCRIPT);
  for (const words of ['Harbour', 'beacon', 'quay', 'lamp', 'Appendix']) assert.ok(!FOLD_SCRIPT.includes(words), `no "${words}" in the script`);
  const policy = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.ok(policy.includes(`script-src ${scripts.map(hash).join(' ')};`), 'the policy allows both scripts by hash');
  const both = page(['--collapsible', '2', '--search']);
  assert.equal(both.status, 0, both.stderr);
  assert.ok(scriptsOf(both.stdout)[1].endsWith(`\n${FOLD_SCRIPT}`), 'with --search, one script runs both');
});

test('print opens every section and hides the buttons', () => {
  const r = page(['--collapsible', '2']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(FOLD_STYLE));
  assert.match(FOLD_STYLE, /@media print \{ details\.pd-fold::details-content \{ content-visibility: visible; display: block; \} \}/);
  assert.match(FOLD_STYLE, /@media print \{ \.pd-fold-all \{ display: none !important; \}/);
  assert.match(FOLD_SCRIPT, /addEventListener\('beforeprint', \(\) => \{\n {2}was = folds\(\)\.map\(\(d\) => d\.open\);\n {2}for \(const d of folds\(\)\) d\.open = true;/);
});

test('other formats, and html without --standalone, are unchanged by meta.collapsible; the flags are for a standalone page', () => {
  for (const args of [['--format', 'markdown'], ['--format', 'text'], ['--format', 'html']]) {
    const plain = run(args, DOC);
    const meta = run(args, META);
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(meta.stdout, plain.stdout, `${args.join(' ')} reads no meta.collapsible`);
  }
  assert.doesNotMatch(run(['--format', 'html'], META).stdout, /<details/);
  for (const args of [['--format', 'markdown', '--collapsible', '2'], ['--format', 'html', '--collapsible', '2'], ['--format', 'html', '--open'], ['--format', 'html', '--standalone', '--collapsible', '7']]) {
    assert.equal(run(args, DOC).status, 2, `${args.join(' ')} is a usage error`);
  }
});

test('fold, foldMarks and metaLevel on their own: nested headings are never marked, a body without marks is kept', () => {
  const nested = { type: 'heading', level: 2, text: 'Nested' };
  const blocks = [{ type: 'h2', text: 'A' }, { type: 'section', blocks: [nested] }, { type: 'heading', level: 1, text: 'B' }, null];
  const marks = foldMarks({ blocks }, 2);
  assert.deepEqual(marks(blocks[0]), { 'data-pd-fold': 'open' });
  assert.deepEqual(marks(blocks[2]), { 'data-pd-fold': 'close' });
  assert.equal(marks(nested), undefined);
  const body = '<div class="bp-paper-surface"><p>x</p><h2 data-pd-fold="open" id="a">A</h2><p>y</p></div>\n';
  assert.equal(fold(body), `<div class="bp-paper-surface"><p>x</p>${'<div class="pd-fold-all" id="pd-fold-all" hidden><button type="button" data-pd-all="open">Expand all</button> <button type="button" data-pd-all="close">Collapse all</button></div>\n'}<details class="pd-fold"><summary><h2 id="a">A</h2></summary>\n<p>y</p></details>\n</div>\n`);
  assert.equal(fold('<div class="bp-paper-surface"><p>x</p></div>\n'), '<div class="bp-paper-surface"><p>x</p></div>\n');
  assert.deepEqual([undefined, 2, '3', 0, 7, '2.5', 'two'].map((v) => metaLevel({ meta: v === undefined ? {} : { collapsible: v } })), [undefined, 2, 3, null, null, null, null]);
  assert.equal(metaLevel([]), undefined);
  assert.doesNotThrow(() => new Function(FOLD_SCRIPT), 'the script parses as a classic script');
});

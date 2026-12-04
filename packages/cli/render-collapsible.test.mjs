// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --collapsible <n>: each section at level n folds in <details>, its heading and
// id inside the summary, deeper headings inside the section; --open starts them open; meta.collapsible does the same
// without the flag; the page's one more script is fixed, holding no doc text; print opens every section; other
// formats are unchanged.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { FOLD_SCRIPT, FOLD_STYLE, foldHtml, foldLevel, foldMarks } from './render-collapsible.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const h = (level, id, text) => ({ type: 'heading', level, id, text });
const p = (text) => ({ type: 'paragraph', text });
const DOC = {
  title: 'Questions',
  blocks: [
    p('Read the answers below.'),
    h(2, 'tides', 'When are the tides?'),
    p('Twice a day.'),
    h(3, 'spring', 'Spring tides'),
    p('At full moon.'),
    h(2, 'fuel', 'Where is the fuel dock?'),
    p('By the quay.'),
    h(1, 'more', 'More'),
    p('Outside every section.'),
  ],
};
const withMeta = (meta) => ({ ...DOC, meta });

const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
// The section each details holds: its summary and the text after it, tags dropped.
const sections = (html) => [...html.matchAll(/<details class="pd-fold"( open)?><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map((m) => ({ open: Boolean(m[1]), summary: m[2], body: m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() }));

// The renderer's shape, as far as folding reads it: one root element per top-level block, blockAttributes right after the tag.
const fakeRender = (doc, attributes) =>
  `<div class="bp-paper-surface">${doc.blocks
    .map((b) => {
      const extra = Object.entries(attributes(b) ?? {}).map(([k, v]) => ` ${k}="${v}"`).join('');
      return b.type === 'heading' ? `<h${b.level}${extra} id="${b.id}">${b.text}</h${b.level}>` : `<p${extra}>${b.text}</p>`;
    })
    .join('')}</div>\n`;

test('foldHtml wraps each level-2 section, heading and id in its summary, the h3 inside and the h1 outside', () => {
  const { doc, attributes, token } = foldMarks(DOC, 2);
  assert.equal(doc.blocks.filter((b) => attributes(b)).length, 3, 'the two h2s and the h1 are marked, nothing else');
  const html = foldHtml(fakeRender(doc, attributes), { token });
  assert.doesNotMatch(html, /data-pd-fold=/, 'the marks are gone');
  assert.deepEqual(sections(html), [
    { open: false, summary: '<h2 id="tides">When are the tides?</h2>', body: 'Twice a day. Spring tides At full moon.' },
    { open: false, summary: '<h2 id="fuel">Where is the fuel dock?</h2>', body: 'By the quay.' },
  ]);
  assert.ok(html.indexOf('id="pd-fold-all"') < html.indexOf('<details'), 'Expand all and Collapse all come before the first section');
  assert.ok(html.indexOf('<p>Read the answers below.</p>') < html.indexOf('id="pd-fold-all"'));
  assert.match(html, /<\/details>\n<h1 id="more">More<\/h1><p>Outside every section.<\/p><\/div>\n$/);
  assert.ok(sections(foldHtml(fakeRender(doc, attributes), { token, open: true })).every((s) => s.open), '--open starts them open');
  // A last section runs to the end of the doc, its details closed inside the page's surface.
  const tail = foldMarks({ blocks: DOC.blocks.slice(0, 7) }, 2);
  assert.match(foldHtml(fakeRender(tail.doc, tail.attributes), { token: tail.token }), /By the quay\.<\/p><\/details>\n<\/div>\n$/);
});

test('doc text that looks like a mark is not taken for one', () => {
  const { doc, attributes, token } = foldMarks({ blocks: [p(`<h2 data-pd-fold="${'0'.repeat(16)}-open"`), h(2, 'a', 'A'), p('x')] }, 2);
  assert.notEqual(token, '0'.repeat(16));
  assert.equal(sections(foldHtml(fakeRender(doc, attributes), { token })).length, 1);
});

test('foldLevel: the flag, else meta.collapsible 1 to 6, else none', () => {
  assert.equal(foldLevel(withMeta({ collapsible: 3 }), 2), 2);
  assert.equal(foldLevel(withMeta({ collapsible: 3 })), 3);
  assert.equal(foldLevel(withMeta({ collapsible: '4' })), 4);
  for (const bad of [0, 7, 2.5, 'two', null, true]) assert.equal(foldLevel(withMeta({ collapsible: bad })), null, String(bad));
  assert.equal(foldLevel(DOC), null);
  assert.equal(foldLevel(DOC.blocks), null);
});

test('the script holds no doc text and the print sheet opens every section', () => {
  assert.doesNotThrow(() => new Function(FOLD_SCRIPT), 'the script parses as a classic script');
  assert.match(FOLD_SCRIPT, /beforeprint/, 'printing opens the closed sections and closes them again after');
  assert.match(FOLD_STYLE, /@media print \{[^]*\.pd-fold::details-content \{ content-visibility: visible; display: block; \}/);
  assert.match(FOLD_STYLE, /@media print \{[^]*\.pd-fold-all \{ display: none; \}/, 'no buttons in print');
});

test('render --standalone --collapsible 2 folds the page, its script allowed by hash; --open starts it open', () => {
  const r = run(['--format', 'html', '--standalone', '--collapsible', '2'], { ...DOC, title: '</script><script>alert(1)</script>' });
  assert.equal(r.status, 0, r.stderr);
  const got = sections(r.stdout);
  assert.deepEqual(got.map((s) => s.summary.match(/<h2 id="([^"]+)"/)?.[1]), ['tides', 'fuel'], 'each h2 and its id is in a summary');
  assert.match(got[0].body, /Spring tides At full moon\./, 'the h3 stays inside');
  assert.ok(got.every((s) => !s.open), 'closed by default');
  assert.doesNotMatch(r.stdout, /data-pd-fold=/);
  const scripts = scriptsOf(r.stdout);
  assert.deepEqual(scripts.slice(1), [FOLD_SCRIPT], 'the one more script is the fixed one');
  const policy = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.ok(policy.includes(`script-src ${scripts.map(hash).join(' ')};`));
  assert.ok(r.stdout.includes(FOLD_STYLE));
  const open = run(['--format', 'html', '--standalone', '--collapsible', '2', '--open'], DOC);
  assert.equal(open.status, 0, open.stderr);
  assert.ok(sections(open.stdout).length === 2 && sections(open.stdout).every((s) => s.open));
});

test('meta.collapsible 2 folds the page as --collapsible 2 does; the flag wins over it', () => {
  const flag = run(['--format', 'html', '--standalone', '--collapsible', '2', '--no-footer'], withMeta({ collapsible: 3 }));
  const meta = run(['--format', 'html', '--standalone', '--no-footer'], withMeta({ collapsible: 2 }));
  assert.equal(meta.status, 0, meta.stderr);
  assert.equal(meta.stdout, flag.stdout);
  assert.equal(sections(meta.stdout).length, 2);
});

test('with --search both scripts share the one slot', () => {
  const r = run(['--format', 'html', '--standalone', '--search', '--collapsible', '2'], DOC);
  assert.equal(r.status, 0, r.stderr);
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2);
  assert.ok(scripts[1].endsWith(`\n${FOLD_SCRIPT}`));
});

test('other formats and html without --standalone are unchanged; the flags are refused there', () => {
  for (const args of [['--format', 'markdown'], ['--format', 'text'], ['--format', 'html']]) {
    const plain = run(args, DOC);
    assert.equal(plain.status, 0, plain.stderr);
    assert.equal(run(args, withMeta({ collapsible: 2 })).stdout, run(args, withMeta({})).stdout, args.join(' '));
  }
  for (const args of [['--format', 'markdown', '--collapsible', '2'], ['--format', 'html', '--collapsible', '2'], ['--format', 'html', '--standalone', '--open'], ['--format', 'html', '--standalone', '--collapsible', '7']]) {
    const r = run(args, DOC);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--collapsible|--open/);
  }
});

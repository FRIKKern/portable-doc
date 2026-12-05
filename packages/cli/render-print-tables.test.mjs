// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: printed pages keep tables and figures readable. A table's head row repeats on
// each page, rows, images, figures, code blocks, quotes and callouts are not split, headings never sit alone at a
// page's foot, paragraphs keep 3 lines each side of a break; all in print only, so the screen page is as it was.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PAGE_PRINT_STYLE, standalonePage } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (doc) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone'], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const text = (value) => [{ type: 'text', value }];
const DOC = {
  title: 'Berths',
  blocks: [
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'table', head: [text('Berth'), text('Boats')], rows: [[text('Inner'), text('12')], [text('Outer'), text('4')]] },
  ],
};

// The rules inside the page's print block, by selector.
const rulesOf = (css) => {
  const block = css.match(/@media print \{\n([\s\S]*?)\n\}/)?.[1] ?? '';
  return new Map([...block.matchAll(/^\s*([^{\n]+?) \{ ([^}]*) \}$/gm)].map((m) => [m[1], m[2]]));
};

test('the standalone print CSS repeats table heads, keeps rows, images, figures, code and callouts whole, and headings with what follows', () => {
  const rules = rulesOf(PAGE_PRINT_STYLE);
  assert.ok(rules.size > 0, 'the print block holds rules');
  assert.match(rules.get('thead') ?? '', /display: table-header-group;/);
  const whole = [...rules].find(([selector]) => /\btr\b/.test(selector));
  assert.ok(whole, 'a rule names tr');
  for (const name of ['tr', 'img', 'figure', 'pre', 'blockquote', '.bp-callout']) {
    assert.ok(whole[0].split(/,\s*/).includes(name), `${name} is kept whole`);
  }
  assert.match(whole[1], /break-inside: avoid;/);
  assert.match(rules.get('h1, h2, h3, h4, h5, h6') ?? '', /break-after: avoid;/);
  assert.match(rules.get('p') ?? '', /orphans: 3; widows: 3;/);
  assert.match(rules.get('pre') ?? '', /box-decoration-break: clone;/, 'a code block longer than a page carries its frame onto the next');
});

test('every standalone page carries the print rules, and its screen CSS is as it was', () => {
  const page = standalonePage({ title: 'Berths', css: '.x { color: red; }', body: '<p>x</p>' });
  assert.equal(page.split(PAGE_PRINT_STYLE).length, 2, 'the print block is on the page once');
  const screen = page.replace(`${PAGE_PRINT_STYLE}\n`, '');
  assert.match(screen, /<style>\nbody \{ margin: 0; padding: 2rem 1rem; background: Canvas; color: CanvasText; \}\nmain \{ max-width: 48rem; margin: 0 auto; \}\n<\/style>/);
  assert.doesNotMatch(screen, /@media print/, 'nothing else on the plain page is print-only');
});

test('render --standalone writes a table head row inside <thead>, so it repeats on each printed page', () => {
  const r = run(DOC);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(PAGE_PRINT_STYLE), 'the page holds the print rules');
  const table = r.stdout.match(/<table[\s\S]*?<\/table>/)?.[0] ?? '';
  assert.match(table, /<thead><tr>[\s\S]*Berth[\s\S]*Boats[\s\S]*<\/tr><\/thead>/);
  const body = table.match(/<tbody>([\s\S]*)<\/tbody>/)?.[1] ?? '';
  assert.doesNotMatch(body, /Berth/, 'the head row is not the first body row');
  assert.match(body, /Inner[\s\S]*Outer/);
});

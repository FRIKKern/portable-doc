// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --table-tools: head-row tables get sort buttons with aria-sort, numbers and dates
// sort as such, long tables a filter box; tables with spans are left alone, the script holds no doc text, and without
// the flag the page is as it was.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { TABLE_SCRIPT, TABLE_STYLE, compareKeys, markTables, sortKey } from './render-table-tools.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input) => spawnSync(process.execPath, [bin, ...args], { cwd: path.join(here, '..', '..'), input, encoding: 'utf8' });
const text = (value) => [{ type: 'text', value }];
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const sorted = (cells) => [...cells].sort((a, b) => compareKeys(sortKey(a), sortKey(b), collator));

test('the comparator sorts sizes, times and counts as numbers, dates as dates and the rest as words', () => {
  assert.deepEqual(sorted(['10 MB', '2 MB', '1 GB', '500 kB']), ['500 kB', '2 MB', '10 MB', '1 GB']);
  assert.deepEqual(sorted(['1.5 s', '900 ms', '2 min']), ['900 ms', '1.5 s', '2 min']);
  assert.deepEqual(sorted(['12,000', '9', '1,200', '-3']), ['-3', '9', '1,200', '12,000']);
  assert.deepEqual(sorted(['2026-12-01', '2026-01-05', '5 Feb 2026', 'March 1, 2026']), ['2026-01-05', '5 Feb 2026', 'March 1, 2026', '2026-12-01']);
  assert.deepEqual(sorted(['pear', '', 'Apple', 'item 10', 'item 9']), ['Apple', 'item 9', 'item 10', 'pear', '']);
  assert.equal(sortKey('12 apples')[0], 2, 'an unknown unit is text');
});

test('only tables with a head row and no spanned cell are marked', () => {
  const head = '<table role="presentation" class="bp-table"><thead><tr><th class="bp-table__th">A</th></tr></thead><tbody><tr><td class="bp-table__td">colspan="2"</td></tr></tbody></table>';
  const spans = '<table role="presentation" class="bp-table"><thead><tr><th class="bp-table__th">A</th></tr></thead><tbody><tr><td class="bp-table__td" colspan="2">x</td></tr></tbody></table>';
  const bare = '<table role="presentation" class="bp-table"><tbody><tr><td class="bp-table__td">x</td></tr></tbody></table>';
  assert.equal(markTables(head), head.replace('class="bp-table">', 'class="bp-table" data-pd-table-tools>'));
  assert.equal(markTables(spans), spans);
  assert.equal(markTables(bare + spans), bare + spans);
});

// Just enough DOM to run the page script on a marked table.
class Node {
  constructor(tag, value = '') { Object.assign(this, { tagName: tag, kids: [], attrs: {}, on: {}, value, parent: null, hidden: false }); }
  get firstChild() { return this.kids[0]; }
  get cells() { return this.kids; }
  get rows() { return this.kids; }
  get textContent() { return this.tagName === '#text' ? this.value : this.kids.map((k) => k.textContent).join(''); }
  set textContent(v) { this.kids = [new Node('#text', String(v))]; }
  appendChild(n) { if (n.parent) n.parent.kids.splice(n.parent.kids.indexOf(n), 1); n.parent = this; this.kids.push(n); return n; }
  append(...ns) { for (const n of ns) this.appendChild(typeof n === 'string' ? new Node('#text', n) : n); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, f) { this.on[type] = f; }
  before(n) { this.placedBefore = n; }
}
const el = (tag, kids = []) => { const n = new Node(tag); n.append(...kids); return n; };
function page(head, rows) {
  const table = el('table');
  table.attrs = { role: 'presentation', 'data-pd-table-tools': '' };
  table.tHead = el('thead', [el('tr', head.map((h) => el('th', [h])))]);
  table.tBodies = [el('tbody', rows.map((r) => el('tr', r.map((c) => el('td', [c])))))];
  vm.runInNewContext(TABLE_SCRIPT, { Intl, document: { documentElement: { lang: 'en' }, querySelectorAll: () => [table], createElement: (t) => new Node(t) } });
  return table;
}
const column = (table, i) => table.tBodies[0].rows.map((r) => r.cells[i].textContent);

test('the page script makes header buttons that sort by type and flip aria-sort', () => {
  const table = page(['Plan', 'Size', 'Since'], [['Pro', '10 MB', '2026-12-01'], ['Free', '2 MB', '2026-01-05'], ['Team', '1.5 GB', '2025-06-30']]);
  const [, size, since] = table.tHead.rows[0].cells;
  assert.equal(size.firstChild.tagName, 'button', 'the header text is in a button, so the keyboard reaches it');
  assert.equal(size.textContent, 'Size');
  assert.equal(size.getAttribute('aria-sort'), 'none');
  assert.equal(table.getAttribute('role'), null, 'the table is a table again for screen readers');
  size.firstChild.on.click();
  assert.deepEqual(column(table, 1), ['2 MB', '10 MB', '1.5 GB']);
  assert.equal(size.getAttribute('aria-sort'), 'ascending');
  size.firstChild.on.click();
  assert.deepEqual(column(table, 1), ['1.5 GB', '10 MB', '2 MB']);
  assert.equal(size.getAttribute('aria-sort'), 'descending');
  since.firstChild.on.click();
  assert.deepEqual(column(table, 2), ['2025-06-30', '2026-01-05', '2026-12-01']);
  assert.equal(size.getAttribute('aria-sort'), 'none');
  assert.equal(table.placedBefore, undefined, 'three rows get no filter box');
});

test('a 12-row table gets a filter box that hides rows without its text and says the count', () => {
  const table = page(['Code', 'Meaning'], Array.from({ length: 12 }, (_, i) => [`E${i + 1}`, i % 3 ? 'Timeout' : 'Not found']));
  const box = table.placedBefore;
  const input = box.kids.find((k) => k.tagName === 'input');
  const live = box.kids.find((k) => k.attrs['aria-live'] === 'polite');
  input.value = 'NOT FOUND';
  input.on.input();
  assert.equal(table.tBodies[0].rows.filter((r) => !r.hidden).length, 4);
  assert.equal(live.textContent, '4 of 12 rows shown');
  input.value = '';
  input.on.input();
  assert.equal(table.tBodies[0].rows.filter((r) => r.hidden).length, 0);
});

// Through the CLI: these need @portable-doc/react built, as every html render does.
const DOC = {
  title: 'Plans',
  meta: { lang: 'en' },
  blocks: [
    { type: 'table', head: [text('Plan'), text('Storage')], rows: [[text('Zebra secret plan'), text('10 MB')], [text('Free'), text('2 MB')]] },
    { type: 'table', head: [text('Code'), text('Meaning')], rows: Array.from({ length: 12 }, (_, i) => [text(`E${i}`), text('Timeout')]) },
    { type: 'table', head: [text('A'), text('B')], rows: [[text('wide'), text('')], [text('x'), text('y')]], spans: [{ row: 0, col: 0, colspan: 2 }] },
    { type: 'table', rows: [[text('no'), text('head')]] },
  ],
};
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

test('--table-tools marks head-row tables without spans and adds the fixed script by hash', () => {
  const r = run(['render', '--format', 'html', '--standalone', '--table-tools'], JSON.stringify(DOC));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.match(/data-pd-table-tools/g).length, 2, 'the two head-row tables, not the spanned or head-less one');
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the table script');
  assert.equal(scripts[1], TABLE_SCRIPT);
  assert.doesNotMatch(TABLE_SCRIPT, /Zebra|Timeout|Plans/, 'no doc text in the script');
  assert.ok(r.stdout.includes(hash(TABLE_SCRIPT)), 'the policy allows the script by its hash');
  assert.ok(r.stdout.includes(TABLE_STYLE));
  const meta = run(['render', '--format', 'html', '--standalone'], JSON.stringify({ ...DOC, meta: { lang: 'en', tableTools: true } }));
  assert.equal(meta.stdout.match(/data-pd-table-tools/g).length, 2, 'meta.tableTools does the same');
});

test('without --table-tools the page is unchanged, and the flag needs --standalone html', () => {
  const r = run(['render', '--format', 'html', '--standalone'], JSON.stringify(DOC));
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /data-pd-table-tools|pd-sort/);
  assert.equal(scriptsOf(r.stdout).length, 1);
  const bad = run(['render', '--format', 'html', '--table-tools'], JSON.stringify(DOC));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--table-tools is for --format html --standalone/);
});

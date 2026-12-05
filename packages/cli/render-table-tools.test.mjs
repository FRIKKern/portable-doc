// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --table-tools: head-row tables without spans are marked for one fixed script that
// adds sort buttons with aria-sort, sorting numbers and dates as such; a table over 10 rows gets a filter box; the
// script holds no doc text; meta.tableTools does the same; without either the page is unchanged.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TABLE_SCRIPT, TABLE_STYLE, columnKind, compareCells, markTables, metaTableTools, sortKey } from './render-table-tools.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const PLANS = { type: 'table', head: ['Plan', 'Storage', 'Since'], rows: [['Harbour', '10 MB', '2026-12-01'], ['Quay', '2 MB', '2026-01-05'], ['Beacon', '1,500 MB', '2025-06-30']] };
const CODES = { type: 'table', head: ['Code', 'Meaning'], rows: Array.from({ length: 12 }, (_, i) => [`E${100 + i}`, `Lighthouse fault ${i}`]) };
const HEADLESS = { type: 'table', rows: [['tide', 'rope'], ['buoy', 'sail']] };
const SPANNED = { type: 'table', head: ['Pier', 'Dock'], rows: [['anchor', ''], ['ferry', 'mooring']], spans: [{ row: 0, col: 0, colspan: 2 }] };
const DOC = { title: 'Harbour plans', blocks: [PLANS, CODES, HEADLESS, SPANNED] };
const page = (args, doc = DOC) => run(['--format', 'html', '--standalone', ...args], doc);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const FILTER = /<div class="pd-table-filter" hidden><label>Filter rows <input type="search" autocomplete="off"><\/label> <span role="status" aria-live="polite"><\/span><\/div>\n<table role="presentation" class="bp-table" data-pd-table-tools>/g;

test('--table-tools marks head-row tables for the script, a 12-row table gets a filter box, spans and headless tables none', () => {
  const r = page(['--table-tools']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.match(/<table [^>]*data-pd-table-tools>/g).length, 2, 'the plans and codes tables');
  assert.equal(r.stdout.match(FILTER).length, 1, 'only the 12-row table gets the filter box');
  assert.match(r.stdout, /data-pd-table-tools><thead><tr><th class="bp-table__th"><span>Plan<\/span><\/th>/);
  assert.match(r.stdout, /<table role="presentation" class="bp-table"><tbody><tr><td class="bp-table__td"><span>tide<\/span>/, 'a headless table is left as it is');
  assert.match(r.stdout, /<table role="presentation" class="bp-table"><thead><tr><th class="bp-table__th"><span>Pier<\/span>/, 'a table with spans is left unsortable');
  assert.ok(r.stdout.includes(TABLE_STYLE));
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the table script');
  assert.equal(scripts[1], TABLE_SCRIPT);
  for (const words of ['Harbour', 'Quay', 'Beacon', 'Lighthouse', 'Storage', 'E100']) assert.ok(!TABLE_SCRIPT.includes(words), `no "${words}" in the script`);
});

test('meta.tableTools does the same without the flag; without either, and without --standalone, the page is unchanged', () => {
  const flag = page(['--table-tools']);
  const meta = page([], { ...DOC, meta: { tableTools: true } });
  assert.equal(meta.status, 0, meta.stderr);
  assert.equal(meta.stdout, flag.stdout);
  const plain = page([]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /data-pd-table-tools|pd-table-filter|pd-sort/);
  assert.equal(scriptsOf(plain.stdout).length, 1, 'only the theme script');
  assert.equal(run(['--format', 'html'], { ...DOC, meta: { tableTools: true } }).stdout, run(['--format', 'html'], DOC).stdout);
  const none = page(['--table-tools'], { title: 'No tables', blocks: [HEADLESS] });
  assert.equal(none.stdout, page([], { title: 'No tables', blocks: [HEADLESS] }).stdout, 'no marked table, no script');
  for (const args of [['--format', 'html', '--table-tools'], ['--format', 'markdown', '--table-tools']]) assert.equal(run(args, DOC).status, 2, `${args.join(' ')} is a usage error`);
});

test('the comparator orders 2 MB before 10 MB and 2026-01-05 before 2026-12-01', () => {
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  assert.ok(compareCells('2 MB', '10 MB', 'number', collator) < 0);
  assert.ok(compareCells('900 MB', '1 GB', 'number', collator) < 0, 'units scale');
  assert.ok(compareCells('1,234', '987', 'number', collator) > 0, 'thousands separators');
  assert.ok(compareCells('1.5 s', '200 ms', 'number', collator) > 0);
  assert.ok(compareCells('2026-01-05', '2026-12-01', 'date', collator) < 0);
  assert.ok(compareCells('Dec 1, 2025', '5 Jan 2026', 'date', collator) < 0, 'month-name dates');
  assert.ok(compareCells('apple', 'Banana', 'text', collator) < 0);
  assert.equal(columnKind(['2 MB', '', '10 MB', '1.5 GB']), 'number', 'empty cells do not decide');
  assert.equal(columnKind(['2026-01-05', 'March 3, 2026']), 'date');
  assert.equal(columnKind(['2 MB', '2026-01-05']), 'text');
  assert.deepEqual(['v1.2.3', 'Room 101', '12 apples', '2026-13'].map(sortKey), [null, null, null, null]);
  assert.deepEqual([true, 'true', 'yes', undefined].map((v) => metaTableTools({ meta: { tableTools: v } })), [true, true, false, false]);
});

test('in the page, the script adds sort buttons with aria-sort, sorts by type, and filters a long table', async () => {
  const { JSDOM } = await import('jsdom');
  const table = (rows) => `<table role="presentation" class="bp-table"><thead><tr><th class="bp-table__th"><span>Plan</span></th><th class="bp-table__th"><span>Storage</span></th></tr></thead><tbody>${rows.map(([a, b]) => `<tr><td class="bp-table__td"><span>${a}</span></td><td class="bp-table__td"><span>${b}</span></td></tr>`).join('')}</tbody></table>`;
  const rows = [['Harbour', '10 MB'], ['Quay', '2 MB'], ['Pier', ''], ['Beacon', '1,500 MB']];
  const long = Array.from({ length: 12 }, (_, i) => [`Dock ${i}`, `${i} MB`]);
  const body = markTables(`<div class="bp-paper-surface">${table(rows)}${table(long)}</div>`);
  const dom = new JSDOM(`<!doctype html><html lang="en"><body>${body}</body></html>`, { runScripts: 'outside-only' });
  const { document } = dom.window;
  const [plans, docks] = document.querySelectorAll('table');
  assert.equal(plans.querySelector('button'), null, 'nothing before the script runs');
  dom.window.eval(TABLE_SCRIPT);
  const buttons = plans.querySelectorAll('th > button.pd-sort[type="button"]');
  assert.deepEqual([...buttons].map((b) => b.textContent), ['Plan', 'Storage']);
  assert.equal(plans.getAttribute('role'), null, 'read as a data table');
  const column = (t, i) => [...t.tBodies[0].rows].map((r) => r.cells[i].textContent);
  buttons[1].click();
  assert.equal(buttons[1].parentElement.getAttribute('aria-sort'), 'ascending');
  assert.deepEqual(column(plans, 1), ['2 MB', '10 MB', '1,500 MB', ''], 'numbers by value, empty last');
  buttons[1].click();
  assert.equal(buttons[1].parentElement.getAttribute('aria-sort'), 'descending');
  assert.deepEqual(column(plans, 1), ['1,500 MB', '10 MB', '2 MB', '']);
  buttons[0].click();
  assert.equal(buttons[1].parentElement.getAttribute('aria-sort'), null, 'one sorted column at a time');
  assert.deepEqual(column(plans, 0), ['Beacon', 'Harbour', 'Pier', 'Quay']);
  const bar = docks.previousElementSibling;
  assert.equal(bar.hidden, false, 'the script shows the filter box');
  const input = bar.querySelector('input');
  input.value = 'DOCK 1';
  input.dispatchEvent(new dom.window.Event('input'));
  assert.deepEqual([...docks.tBodies[0].rows].filter((r) => !r.classList.contains('pd-out')).map((r) => r.cells[0].textContent), ['Dock 1', 'Dock 10', 'Dock 11']);
  assert.equal(bar.querySelector('[role="status"]').textContent, '3 of 12 rows shown');
  assert.match(TABLE_STYLE, /@media screen \{ tr\.pd-out \{ display: none; \} \}/, 'print shows every row');
  assert.match(TABLE_STYLE, /@media print \{ \.pd-table-filter \{ display: none !important; \}/, 'and no filter box');
  assert.doesNotThrow(() => new Function(TABLE_SCRIPT), 'the script parses as a classic script');
});

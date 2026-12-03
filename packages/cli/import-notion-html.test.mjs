// SPDX-License-Identifier: Apache-2.0
// import of Notion's HTML export folder: callouts, toggles, to-dos, databases as tables, properties as
// meta, names without id hashes and links between pages to their docs; a hostile page cut by the meter.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { readHtml } from '@portable-doc/text';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isNotionHtml, notionHtml } from './import-notion.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-notion-html-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (rel, text) => {
  const file = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
const readDoc = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const SETUP = 'Setup 0123456789abcdef0123456789abcdef';
const GUIDE = 'Guide fedcba9876543210fedcba9876543210';
const enc = (name) => name.replace(/ /g, '%20');
// A page as Notion's HTML export writes it: its header (icon, title, properties) and its page-body.
const page = (title, header, body) => `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"/><title>${title}</title><style>.callout > div { margin: 0 }</style></head><body><article id="a-${title}" class="page sans"><header><div class="page-header-icon undefined"><span class="icon">\u{1F6E0}️</span></div><h1 class="page-title">${title}</h1><p class="page-description"></p>${header}</header><div class="page-body">${body}</div></article></body></html>`;

const PROPS = '<table class="properties"><tbody><tr class="property-row property-row-select"><th><span class="icon property-icon"></span>Status</th><td><span class="selected-value select-value-color-green">Done</span></td></tr><tr class="property-row property-row-multi_select"><th>Tags</th><td><span class="selected-value">guide</span><span class="selected-value">setup</span></td></tr></tbody></table>';
const SETUP_BODY = [
  '<figure class="block-color-gray_background callout" style="white-space:pre-wrap;display:flex" id="c1"><div style="font-size:1.5em"><span class="icon">\u{1F4A1}</span></div><div style="width:100%">Run the installer first.</div></figure>',
  '<ul id="t1" class="toggle"><li><details open=""><summary>More steps</summary><ul id="b1" class="bulleted-list"><li style="list-style-type:disc">Restart</li></ul></details></li></ul>',
  '<ul id="d1" class="to-do-list"><li><div class="checkbox checkbox-on"></div> <span class="to-do-children-checked">Download</span><div class="indented"></div></li></ul>',
  '<ul id="d2" class="to-do-list"><li><div class="checkbox checkbox-off"></div> <span class="to-do-children-unchecked">Install</span><div class="indented"></div></li></ul>',
  '<div id="db" class="collection-content"><h4 class="collection-title">Tasks</h4><table class="collection-content"><thead><tr><th>Name</th><th>Status</th></tr></thead><tbody><tr id="r1"><td class="cell-title">Write</td><td><span class="selected-value">Done</span></td></tr></tbody></table></div>',
  `<p id="p1">Next: <a href="${enc(GUIDE)}.html">Guide</a>.</p>`,
].join('\n');
put(`export/${SETUP}.html`, page('Setup', PROPS, SETUP_BODY));
put(`export/${GUIDE}.html`, page('Guide', '', `<p id="p2">Back to <a href="${enc(SETUP)}.html">Setup</a>.</p>`));

test('a Notion HTML export imports with callouts, toggles, to-dos, tables, meta, names and links as the Markdown one does', async () => {
  const out = path.join(tmp, 'docs');
  const r = await call(['import', path.join(tmp, 'export'), '-o', out, '--json']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const json = JSON.parse(r.stdout);
  assert.deepEqual(json.files.map((f) => path.relative(out, f.output)).sort(), ['guide.json', 'setup.json']);

  const setup = readDoc(path.join(out, 'setup.json'));
  assert.equal(setup.title, 'Setup');
  assert.deepEqual(setup.meta, { status: 'Done', tags: ['guide', 'setup'] });
  assert.deepEqual(setup.blocks[0], { type: 'heading', level: 1, content: [{ type: 'text', value: 'Setup' }] });
  const of = (type) => setup.blocks.filter((b) => b.type === type);
  assert.deepEqual(of('callout'), [{ type: 'callout', tone: 'info', content: [{ type: 'text', value: 'Run the installer first.' }] }]);
  const [toggle] = of('expandable');
  assert.equal(toggle.summary, 'More steps');
  assert.equal(toggle.blocks[0].type, 'list');
  assert.match(JSON.stringify(toggle.blocks), /Restart/);
  const todos = of('list').filter((b) => b.task);
  assert.equal(todos.length, 1, 'the to-dos are one checklist');
  assert.deepEqual(todos[0].items.map((it) => [JSON.stringify(it.content).match(/Download|Install/)?.[0], it.checked]), [['Download', true], ['Install', false]]);
  const [table] = of('table');
  assert.ok(table.head, 'the database keeps its head row');
  assert.match(JSON.stringify(table.head), /Name/);
  assert.match(JSON.stringify(table.rows), /Write/);

  const text = JSON.stringify(setup);
  assert.match(text, /"href":"\.\/guide\.json"/);
  assert.doesNotMatch(text, /[0-9a-f]{32}/);
  assert.doesNotMatch(text, /\u{1F6E0}|\u{1F4A1}/u, 'the header icon and the callout emoji are dropped');
  assert.match(JSON.stringify(readDoc(path.join(out, 'guide.json'))), /"href":"\.\/setup\.json"/);

  const checked = await call(['validate', out]);
  assert.equal(checked.status, 0, checked.stdout);
});

test('a warning emoji makes a warning callout; a page Notion did not write is not rewritten', () => {
  const warn = notionHtml('<div class="page-body"><figure class="callout"><div><span class="icon">⚠️</span></div><div>Mind the gap.</div></figure></div>');
  assert.equal(warn.html, '<div class="page-body"><div class="admonition warning"><div>Mind the gap.</div></div></div>');
  assert.equal(isNotionHtml('<p class="callout">plain</p>'), false);
  assert.equal(isNotionHtml(SETUP_BODY), false);
  assert.equal(isNotionHtml(page('Setup', '', '')), true);
});

test('a hostile Notion page, 10,000 nested callouts, toggles and to-dos, is cut by the work meter under 1 s', () => {
  const n = 10_000;
  const open = '<figure class="callout"><div><span class="icon">\u{1F4A1}</span></div><ul class="toggle"><li><ul class="to-do-list"><li><div class="checkbox checkbox-on">';
  const hostile = `<div class="page-body">${open.repeat(n)}deep words${'</ul></ul><ul class="to-do-list"></figure>'.repeat(n)}<table class="properties"><tr><th>${'<td>'.repeat(n)}</table></div>`;
  const got = underBudget(1000, () => {
    const page = notionHtml(hostile, { limits: { budget: hostile.length } });
    return readHtml(page.html, { limits: page.meter });
  });
  assert.ok(got.notices.some((x) => x.code === 'import_work_spent'), 'the meter cut the page');
  assert.match(JSON.stringify(got.blocks), /deep words/);
});

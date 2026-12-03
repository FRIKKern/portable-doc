import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { meterFor } from '@portable-doc/text';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isSidebarSite, readSitePage, relinkSite, sidebarOf } from './sidebar-site-import.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-sidebar-site-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const site = (name, files) => {
  const root = path.join(tmp, name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
};
const written = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json')).sort();
const hrefs = (index) => index.blocks[0].items.map((item) => item[0].href);

// A Docsify site: index.html setting window.$docsify, the home README, two pages and its navigation files.
const docsify = site('docsify', {
  'index.html': '<div id="app"></div><script>window.$docsify = { loadSidebar: true, loadNavbar: true }</script>\n',
  'README.md': '# Welcome\n\nRead [the guide](guide.md) or [the API](/api).\n',
  'guide.md': '# Guide\n\n::: tip\nStart small.\n:::\n\nBack [home](/).\n',
  'api.md': '# API\n\nSee [setup](#/guide?id=setup) and [far](https://example.com/x).\n',
  '_sidebar.md': '- [API](api.md)\n- [Guide](/guide)\n- [Home](/)\n',
  '_navbar.md': '- [Home](/)\n',
  '_coverpage.md': '# Cover\n',
});

test('a Docsify or VuePress site is told by its index.html or .vuepress config; a folder of notes is not', () => {
  assert.equal(isSidebarSite(docsify), true);
  assert.equal(isSidebarSite(site('notes', { 'README.md': '# Notes\n', '_sidebar.md': '- [x](x.md)\n', 'index.html': '<p>no script</p>\n' })), false);
  assert.equal(isSidebarSite(site('vp-top', { '.vuepress/config.ts': 'export default {}\n', 'README.md': 'Hi\n' })), true);
  assert.equal(isSidebarSite(path.join(docsify, 'README.md')), false, 'a file is no site, not a thrown error');
});

test('a Docsify site imports three docs in sidebar order with links to their docs, an index and a tip callout, its navigation left out', () => {
  const out = path.join(tmp, 'docsify-out');
  const got = run(['import', docsify, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  const report = JSON.parse(got.stdout);
  assert.deepEqual(report.files.map((f) => f.file), ['README.md', 'api.md', 'guide.md', '_sidebar.md']);
  assert.deepEqual(report.notices.map((n) => [n.code, n.path]), [['site_page_left_out', '_coverpage.md'], ['site_page_left_out', '_navbar.md'], ['site_page_left_out', '_sidebar.md']]);
  assert.deepEqual(written(out), ['README.json', 'api.json', 'guide.json', 'index.json']);

  const home = json(path.join(out, 'README.json'));
  assert.equal(home.title, 'Home');
  assert.deepEqual(home.meta, { order: 3 });
  assert.deepEqual(home.blocks[1].content, [t('Read '), link('./guide.json', 'the guide'), t(' or '), link('./api.json', 'the API'), t('.')]);
  const api = json(path.join(out, 'api.json'));
  assert.equal(api.meta.order, 1);
  assert.deepEqual(api.blocks[1].content.slice(0, 4), [t('See '), link('./guide.json', 'setup'), t(' and '), link('https://example.com/x', 'far')]);
  const guide = json(path.join(out, 'guide.json'));
  assert.equal(guide.meta.order, 2);
  assert.deepEqual([guide.blocks[1].type, guide.blocks[1].tone, guide.blocks[1].content], ['callout', 'success', [t('Start small.')]]);
  assert.deepEqual(guide.blocks[2].content[1], link('./README.json', 'home'));

  assert.deepEqual(hrefs(json(path.join(out, 'index.json'))), ['./api.json', './guide.json', './README.json']);
  for (const name of written(out)) assert.equal(run(['validate', path.join(out, name)]).status, 0, name);
});

test('a VuePress site under docs/ takes the order of its literal sidebar, [path, title] pairs and children too', () => {
  const vuepress = site('vuepress', {
    'docs/.vuepress/config.js': "module.exports = {\n  themeConfig: {\n    // the reading order\n    sidebar: [\n      '/',\n      ['/setup', 'Setup'],\n      { title: \"More\", children: ['/more/deep.md', 'missing', ], },\n    ],\n  },\n};\n",
    'docs/README.md': '# Start\n',
    'docs/setup.md': '# Setup\n',
    'docs/about.md': '# About\n',
    'docs/more/deep.md': '# Deep\n\nBack to [setup](../setup.html#install).\n',
  });
  const out = path.join(tmp, 'vuepress-out');
  const got = run(['import', vuepress, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout).notices, []);
  assert.deepEqual(written(out), ['README.json', 'about.json', 'index.json', path.join('more', 'deep.json'), 'setup.json']);
  assert.deepEqual(hrefs(json(path.join(out, 'index.json'))), ['./README.json', './setup.json', './more/deep.json']);
  assert.equal(json(path.join(out, 'setup.json')).meta.order, 2);
  assert.equal(json(path.join(out, 'about.json')).meta, undefined, 'a page the sidebar does not list has no order');
  const deep = json(path.join(out, 'more', 'deep.json'));
  assert.equal(deep.meta.order, 3);
  assert.deepEqual(deep.blocks[1].content[1], link('../setup.json#install', 'setup'));
});

test('a config whose sidebar is no literal falls back to the folder order with a notice and is never run', () => {
  const code = site('vuepress-code', {
    '.vuepress/config.js': "require('node:fs').writeFileSync(__dirname + '/ran.txt', 'ran');\nconst pages = ['/b'];\nmodule.exports = { themeConfig: { sidebar: [...pages, '/a'] } };\n",
    'b.md': '# B\n',
    'a.md': '# A\n',
    'README.md': '# Home\n',
  });
  const out = path.join(tmp, 'vuepress-code-out');
  const got = run(['import', code, '-o', out, '--json']);
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout).notices.map((n) => [n.code, n.path]), [['site_sidebar_unread', '.vuepress/config.js']]);
  assert.deepEqual(hrefs(json(path.join(out, 'index.json'))), ['./README.json', './a.json', './b.json']);
  assert.equal(fs.existsSync(path.join(code, '.vuepress', 'ran.txt')), false, 'the config was not run');
  assert.equal(sidebarOf("sidebar: getSidebar(), x: ['/a']", meterFor()), undefined);
  assert.equal(sidebarOf("sidebar: 'auto'", meterFor()), undefined);
});

test('a hostile config, a page of 100,000 links and the link rewriting are cut by the meter under 1 s', () => {
  const brackets = `sidebar: ${'['.repeat(300_000)}`;
  assert.equal(underBudget(1000, () => sidebarOf(brackets, meterFor({ budget: 100_000 }))), undefined);
  const items = `sidebar: [${"'/a',".repeat(100_000)}]`;
  assert.equal(underBudget(1000, () => sidebarOf(items, meterFor()))?.length, 100_000);
  const text = `${'[x](/a) '.repeat(100_000)}\n\n${'[x]('.repeat(50_000)}\n\nafter`;
  const got = underBudget(1000, () => readSitePage(text, 'page.md', new Set(['a.md']), { budget: Math.round(text.length * 1.5) }));
  assert.ok(got.notices.some((n) => n.code === 'import_work_spent'), 'the meter cut the page');
  assert.match(JSON.stringify(got.doc.blocks), /after/);
  const doc = { blocks: [{ type: 'paragraph', content: Array.from({ length: 50 }, () => link('/a', 'x')) }] };
  const notices = relinkSite(doc, 'page.md', new Set(['a.md']), meterFor({ budget: 20 }));
  assert.match(notices[0].fix, /links past/);
  assert.equal(doc.blocks[0].content.at(-1).href, '/a', 'links past the budget kept as written');
});

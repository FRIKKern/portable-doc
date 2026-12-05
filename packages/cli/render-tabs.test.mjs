// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: tabs and code-tabs blocks with the same labels, or the same syncKey, switch
// together when the reader picks a tab; the choice is kept in the reader's browser under the group's key and restored
// on the next visit, a throwing storage is ignored, the strip keeps its roles, aria-selected and arrow keys, and the
// page's markup is unchanged, so with scripts off every panel shows in order.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TABS_SCRIPT, TABS_STYLE, tabBlocks, wireTabSync } from './render-tabs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const page = (doc) => spawnSync(process.execPath, [bin, 'render', '--format', 'html', '--standalone'], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

// The renderer's markup for a tabs and a code-tabs block, as the script finds them on the page.
const TABS = (labels) =>
  `<div class="bp-tabs"><div class="bp-tabs__strip" role="tablist">${labels.map((l, i) => `<button type="button" class="bp-tabs__tab${i ? '' : ' bp-tabs__tab--active'}" role="tab" aria-selected="${i === 0}" data-tab-index="${i}">${l}</button>`).join('')}</div>` +
  `<div class="bp-tabs__panels">${labels.map((l, i) => `<div class="bp-tabs__panel" data-tab-index="${i}"><p>Use ${l}.</p></div>`).join('')}</div></div>`;
const CODE = (labels, key) =>
  `<div class="bp-code-tabs"${key ? ` data-sync-key="${key}"` : ''}><div class="bp-code-tabs__strip" role="tablist">${labels.map((l, i) => `<button type="button" class="bp-code-tabs__tab${i ? '' : ' bp-code-tabs__tab--active'}" role="tab" aria-selected="${i === 0}" data-lang="sh">${l}</button>`).join('')}</div>` +
  `<div class="bp-code-tabs__panels">${labels.map((l) => `<div class="bp-code-tabs__panel" data-lang="sh"><pre><code>${l} install</code></pre></div>`).join('')}</div></div>`;
const PMS = ['npm', 'pnpm', 'yarn'];

/** A storage like the browser's, its items in a Map. */
const memory = () => {
  const items = new Map();
  return { items, getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => items.set(k, `${v}`), removeItem: (k) => items.delete(k) };
};
const fakePage = async (body) => {
  const { JSDOM } = await import('jsdom');
  return new JSDOM(`<!doctype html><body>${body}</body>`).window.document;
};
const blocksOf = (document) => [...document.querySelectorAll('div.bp-tabs, div.bp-code-tabs')];
const tabsOf = (block) => [...block.querySelectorAll('[role="tab"]')];
/** The label of the block's selected tab, after checking only that tab is selected and only its panel shows. */
const shown = (block) => {
  const tabs = tabsOf(block);
  const panels = [...block.querySelectorAll('[role="tabpanel"]')];
  assert.equal(panels.length, tabs.length, 'every panel is a tabpanel');
  const on = tabs.filter((t) => t.getAttribute('aria-selected') === 'true');
  assert.equal(on.length, 1, 'one tab selected');
  const at = tabs.indexOf(on[0]);
  assert.deepEqual(panels.map((p) => p.hidden), panels.map((_, i) => i !== at), 'only its panel shows');
  assert.equal(panels[at].getAttribute('aria-labelledby'), on[0].id);
  assert.equal(on[0].getAttribute('aria-controls'), panels[at].id);
  assert.deepEqual(tabs.map((t) => t.tabIndex), tabs.map((_, i) => (i === at ? 0 : -1)), 'only the selected tab is in the Tab order');
  return on[0].textContent;
};

test('choosing yarn in one block switches every block with the same labels; a block with other labels stays', async () => {
  const store = memory();
  const document = await fakePage(`${TABS(PMS)}<p>later</p>${CODE(PMS)}${CODE(['macOS', 'Linux'])}`);
  wireTabSync(document, () => store);
  const [prose, code, os] = blocksOf(document);
  assert.deepEqual([shown(prose), shown(code), shown(os)], ['npm', 'npm', 'macOS'], 'the first tab shows at first');
  tabsOf(code)[2].click();
  assert.deepEqual([shown(prose), shown(code), shown(os)], ['yarn', 'yarn', 'macOS']);
  assert.ok(tabsOf(prose)[2].classList.contains('bp-tabs__tab--active') && !tabsOf(prose)[0].classList.contains('bp-tabs__tab--active'));
  assert.deepEqual([...store.items], [['pd-tabs:labels:npm\npnpm\nyarn', 'yarn']]);
  tabsOf(os)[1].click();
  assert.deepEqual([shown(prose), shown(code), shown(os)], ['yarn', 'yarn', 'Linux']);
});

test('a syncKey groups code tabs whose labels differ in order or number; blocks without it keep to their labels', async () => {
  const document = await fakePage(`${CODE(['yarn', 'npm'], 'pm')}${CODE(['npm', 'pnpm', 'yarn'], 'pm')}${CODE(['yarn', 'npm'])}`);
  wireTabSync(document, memory);
  const [a, b, plain] = blocksOf(document);
  tabsOf(b)[2].click();
  assert.deepEqual([shown(a), shown(b), shown(plain)], ['yarn', 'yarn', 'yarn'], 'both keyed blocks show yarn; the plain one was on yarn already');
  tabsOf(a)[1].click();
  assert.deepEqual([shown(a), shown(b), shown(plain)], ['npm', 'npm', 'yarn'], 'the plain block is not in the key\'s group');
  tabsOf(b)[1].click();
  assert.deepEqual([shown(a), shown(b)], ['npm', 'pnpm'], 'a keyed block without the label keeps its tab');
});

test('the stored choice is restored on the next visit; an unknown one is ignored; a throwing storage still switches', async () => {
  const store = memory();
  store.items.set('pd-tabs:labels:npm\npnpm\nyarn', 'pnpm');
  const again = await fakePage(`${CODE(['Yarn', 'npm', 'pnpm'])}${TABS(PMS)}`);
  wireTabSync(again, () => store);
  assert.deepEqual(blocksOf(again).map(shown), ['pnpm', 'pnpm'], 'labels match in any order and case');

  store.items.set('pd-tabs:labels:npm\npnpm\nyarn', 'bun');
  const unknown = await fakePage(TABS(PMS));
  wireTabSync(unknown, () => store);
  assert.deepEqual(blocksOf(unknown).map(shown), ['npm']);

  const blocked = () => {
    throw new Error('SecurityError');
  };
  for (const s of [blocked, () => ({ getItem: blocked, setItem: blocked, removeItem: blocked })]) {
    const document = await fakePage(`${TABS(PMS)}${CODE(PMS)}`);
    assert.doesNotThrow(() => wireTabSync(document, s));
    tabsOf(blocksOf(document)[0])[2].click();
    assert.deepEqual(blocksOf(document).map(shown), ['yarn', 'yarn']);
  }
});

test('arrow keys, Home and End move the selection and the focus, and the group follows', async () => {
  const { JSDOM } = await import('jsdom');
  const { document, KeyboardEvent } = new JSDOM(`<!doctype html><body>${TABS(PMS)}${CODE(PMS)}</body>`).window;
  wireTabSync(document, memory);
  const [prose, code] = blocksOf(document);
  const press = (el, key) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  press(tabsOf(prose)[0], 'ArrowRight');
  assert.deepEqual([shown(prose), shown(code)], ['pnpm', 'pnpm']);
  assert.equal(document.activeElement, tabsOf(prose)[1]);
  press(tabsOf(prose)[1], 'End');
  assert.deepEqual([shown(prose), shown(code)], ['yarn', 'yarn']);
  press(tabsOf(prose)[2], 'ArrowRight');
  assert.equal(shown(code), 'npm', 'ArrowRight wraps to the first tab');
  press(tabsOf(code)[0], 'ArrowLeft');
  assert.equal(shown(prose), 'yarn', 'ArrowLeft wraps to the last');
  press(tabsOf(code)[2], 'Home');
  assert.equal(shown(prose), 'npm');
  assert.equal(press(tabsOf(code)[0], 'a'), true, 'other keys are left alone');
});

test('the script holds no doc text and cannot close its element; tabBlocks counts both kinds', () => {
  assert.equal(tabBlocks(`${TABS(PMS)}${CODE(PMS)}${CODE(PMS, 'pm')}`), 3);
  assert.equal(tabBlocks('<div class="bp-tabs__panel"></div><div class="bp-code-tabs__strip"></div>'), 0);
  assert.doesNotMatch(TABS_SCRIPT, /<\/script|<!--|yarn|npm/i);
  assert.doesNotThrow(() => new Function(TABS_SCRIPT), 'the script parses as a classic script');
  assert.match(TABS_STYLE, /\.bp-tabs__panel\[hidden\], \.bp-code-tabs__panel\[hidden\] \{ display: none; \}/);
});

test('render --standalone adds the script to a page with tabs, which syncs and remembers in the page; no tabs, no script', async () => {
  const doc = {
    title: 'Install',
    blocks: [
      { type: 'tabs', tabs: PMS.map((label) => ({ label, blocks: [{ type: 'paragraph', text: `Install with ${label}.` }] })) },
      { type: 'code-tabs', tabs: PMS.map((label) => ({ label, language: 'sh', value: `${label} add tide` })) },
    ],
  };
  const on = page(doc);
  assert.equal(on.status, 0, on.stderr);
  const body = on.stdout.slice(on.stdout.indexOf('<main>', on.stdout.indexOf('</head>')), on.stdout.indexOf('</main>'));
  assert.equal((body.match(/class="bp-tabs__panel"/g) || []).length, 3, 'the markup is as before: every panel, none hidden');
  assert.doesNotMatch(body, /hidden|role="tabpanel"/);
  assert.ok(on.stdout.includes(TABS_STYLE));
  const scripts = scriptsOf(on.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the tabs script');
  assert.equal(scripts[1], TABS_SCRIPT);

  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM(on.stdout, {
    url: 'https://docs.example/install.html',
    runScripts: 'dangerously',
    beforeParse(window) {
      window.matchMedia = () => ({ matches: false, addEventListener() {} });
    },
  });
  const { document, localStorage } = dom.window;
  assert.deepEqual(blocksOf(document).map(shown), ['npm', 'npm']);
  tabsOf(blocksOf(document)[0])[2].click();
  assert.deepEqual(blocksOf(document).map(shown), ['yarn', 'yarn']);
  assert.equal(localStorage.getItem('pd-tabs:labels:npm\npnpm\nyarn'), 'yarn');
  dom.window.close();

  const plain = page({ title: 'Tides', blocks: [{ type: 'paragraph', text: 'No tabs here.' }] });
  assert.equal(plain.status, 0, plain.stderr);
  assert.ok(!plain.stdout.includes(TABS_STYLE), 'nor its style');
  assert.equal(scriptsOf(plain.stdout).length, 1, 'only the theme script');
});

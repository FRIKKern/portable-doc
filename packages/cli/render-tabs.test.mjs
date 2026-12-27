// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: tabs and code-tabs blocks with the same labels, or the same syncKey, switch
// together when the reader picks a tab; the choice is kept in the reader's browser under the group's key and restored
// on the next visit, a throwing storage is ignored, the strip keeps its roles, aria-selected and arrow keys, and the
// page's markup is unchanged, so with scripts off every panel shows in order. Print shows every panel with its tab's
// name, and an #anchor or a #link into a closed tab opens it, the tabs and <details> around it too, before the scroll.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { foldSections, wireFolds } from './render-collapsible.js';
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

test('print shows every panel under its tab\'s name, over the surface\'s own rule, and leaves the chosen tab alone', async () => {
  const print = TABS_STYLE.match(/@media print \{\n([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(print, /\.bp-tabs__panel\[hidden\], \.bp-code-tabs__panel\[hidden\] \{ display: block !important; \}/, 'closed panels print; !important beats .bp-paper-surface\'s longer selector');
  assert.match(print, /\.bp-tabs__panel\[data-pd-tab\]::before, \.bp-code-tabs__panel\[data-pd-tab\]::before \{ content: attr\(data-pd-tab\);/, 'each under its name');
  assert.ok(!TABS_STYLE.replace(print, '').includes('data-pd-tab'), 'the name is print only');

  const document = await fakePage(`${TABS([' Tide\n table ', 'Rope &amp; sail'])}${CODE(PMS)}`);
  wireTabSync(document, memory);
  const [prose, code] = blocksOf(document);
  const names = (block) => [...block.querySelectorAll('[role="tabpanel"]')].map((p) => p.getAttribute('data-pd-tab'));
  assert.deepEqual([names(prose), names(code)], [['Tide table', 'Rope & sail'], PMS]);
  tabsOf(code)[1].click();
  const win = document.defaultView;
  for (const type of ['beforeprint', 'afterprint']) {
    win.dispatchEvent(new win.Event(type));
    assert.equal(shown(code), 'pnpm', type);
  }
});

// Tabs whose panels hold headings: a <details> and another tabs block inside the second tab, its labels the outer's own.
const strip = (labels) => `<div class="bp-tabs__strip" role="tablist">${labels.map((l, i) => `<button type="button" class="bp-tabs__tab${i ? '' : ' bp-tabs__tab--active'}" role="tab" aria-selected="${i === 0}">${l}</button>`).join('')}</div>`;
const nest = (labels, panels) => `<div class="bp-tabs">${strip(labels)}<div class="bp-tabs__panels">${panels.map((p) => `<div class="bp-tabs__panel">${p}</div>`).join('')}</div></div>`;
const DEEP = nest(['Quay', 'Pier'], [
  '<h3 id="quay-rules">Quay rules</h3><a id="over" href="#n%C3%B8dhavn">over</a>',
  `<h3 id="pier-rules">Pier rules</h3><details id="fold"><summary>More</summary>${nest(['Quay', 'Pier'], ['<h4 id="nødhavn">Nødhavn</h4>', '<h4 id="low-tide">Low tide</h4>'])}</details>`,
]);
const deepPage = async (hash = '', body = `<a id="top" href="#low-tide">low</a>${DEEP}${TABS(['Pier', 'Quay'])}`) => {
  const { JSDOM } = await import('jsdom');
  const win = new JSDOM(`<!doctype html><body>${body}</body>`, { url: `https://docs.example/a.html${hash}` }).window;
  const scrolled = [];
  // Whether the element was in view when the page scrolled to it: nothing closed around it.
  win.Element.prototype.scrollIntoView = function scrollIntoView() {
    scrolled.push([this.id, !this.closest('[hidden]') && !this.closest('details:not([open])')]);
  };
  const store = memory();
  wireTabSync(win.document, () => store);
  const open = () => blocksOf(win.document).map((b) => [...b.children[0].children].find((t) => t.getAttribute('aria-selected') === 'true').textContent);
  return { win, document: win.document, store, open, scrolled };
};

test('an #anchor in the address opens the tab, the tabs inside it and the <details> around it, then scrolls', async () => {
  const deep = await deepPage('#n%C3%B8dhavn');
  assert.deepEqual(deep.open(), ['Pier', 'Quay', 'Pier'], 'both blocks around the heading; the inner one, with the same labels, does not pull the outer back');
  assert.equal(deep.document.getElementById('fold').open, true);
  assert.deepEqual(deep.scrolled, [['nødhavn', true]], 'scrolled once, with the heading in view');
  assert.equal(deep.store.items.size, 0, 'a link is not the reader\'s choice: nothing is kept');

  const seen = await deepPage('#quay-rules');
  assert.deepEqual([seen.open(), seen.scrolled], [['Quay', 'Quay', 'Pier'], []], 'already open: the browser\'s own scroll stands');
  for (const hash of ['', '#', '#no-such', '#%E0%A4%A']) {
    const none = await deepPage(hash);
    assert.deepEqual([none.open(), none.scrolled], [['Quay', 'Quay', 'Pier'], []], `"${hash}" opens nothing`);
  }
});

test('an #anchor opens its tab over the kept choice, and the kept choice stays', async () => {
  const { JSDOM } = await import('jsdom');
  const win = new JSDOM(`<!doctype html><body>${DEEP}</body>`, { url: 'https://docs.example/a.html#quay-rules' }).window;
  const store = memory();
  store.items.set('pd-tabs:labels:pier\nquay', 'pier');
  wireTabSync(win.document, () => store);
  assert.equal(win.document.getElementById('quay-rules').closest('[hidden]'), null);
  assert.deepEqual([...store.items], [['pd-tabs:labels:pier\nquay', 'pier']]);
});

test('a click on a #link opens the tab before the browser scrolls, and a new #anchor does too', async () => {
  const { win, document, open, scrolled } = await deepPage();
  const click = (id, init = {}, before = () => {}) => {
    const e = new win.MouseEvent('click', { bubbles: true, cancelable: true, ...init });
    before(e);
    document.getElementById(id).dispatchEvent(e);
    return e;
  };
  click('over', { ctrlKey: true });
  click('over', { metaKey: true });
  click('over', {}, (e) => e.preventDefault());
  assert.deepEqual(open(), ['Quay', 'Quay', 'Pier'], 'a link opened elsewhere, or one another script handled, changes nothing here');
  assert.equal(click('top').defaultPrevented, false, 'the browser still follows the link');
  assert.deepEqual([open(), document.getElementById('fold').open], [['Pier', 'Pier', 'Pier'], true]);

  tabsOf(blocksOf(document)[0])[0].click();
  assert.equal(open()[0], 'Quay', 'the strip works as before');
  scrolled.length = 0;
  win.history.replaceState(null, '', '#pier-rules');
  win.dispatchEvent(new win.Event('hashchange'));
  assert.equal(open()[0], 'Pier');
  assert.deepEqual(scrolled, [['pier-rules', true]]);
  win.dispatchEvent(new win.Event('hashchange'));
  assert.equal(scrolled.length, 1, 'nothing left to open: no second scroll');
});

test('two tabs of one name, a code tab and a folded section: the one asked for opens, and no other block follows', async () => {
  const twins = await deepPage('#second', nest(['Kai', 'Kai'], ['<p>One.</p>', '<h3 id="second">Two</h3>']));
  assert.deepEqual(twins.scrolled, [['second', true]]);

  const { document } = await deepPage('', `${TABS(PMS)}${CODE(PMS)}`);
  const [prose, code] = blocksOf(document);
  code.querySelectorAll('pre')[2].dispatchEvent(new document.defaultView.Event('pd-reveal', { bubbles: true }));
  assert.deepEqual([shown(prose), shown(code)], ['npm', 'yarn']);

  // --collapsible: its own script runs first, then the tabs script, and the last scroll finds the heading in view.
  const { JSDOM } = await import('jsdom');
  const folded = foldSections(`<div class="bp-paper-surface"><h2 id="pay">Pay</h2>${nest(['Card', 'Cash'], ['<p>Tap.</p>', '<h3 id="change">Change</h3>'])}</div>`, 2).html;
  const win = new JSDOM(`<!doctype html><body>${folded}</body>`, { url: 'https://docs.example/a.html#change' }).window;
  const inView = [];
  win.Element.prototype.scrollIntoView = function scrollIntoView() {
    inView.push(!this.closest('[hidden]') && !this.closest('details:not([open])'));
  };
  wireFolds(win.document, win);
  wireTabSync(win.document, memory);
  assert.equal(inView.at(-1), true);
  assert.equal(win.document.querySelector('details.pd-fold').open, true);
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

// Every playground pane works by keyboard and screen reader. Each component a pane file in
// scripts/playground exports (the .jsx files; main.jsx only starts the page, so its own panes wait for
// their own file) renders to static markup through React's server renderer, and the markup meets every
// rule in RULES: named controls, clicks only on controls, tab and dialog roles, alt text, headings in
// order, no tabindex above 0, unique ids. The JSX is built with a factory that marks each element given
// an onClick (data-a11y-click), since static markup drops handlers. A pane that fails a rule goes on
// EXCUSED with why; that list only shrinks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { browserBuildSync as buildSync } from './playground/build.mjs';
import { JSDOM } from 'jsdom';
import { checkTabOf } from './playground/check.js';
import { readSettings } from './playground/settings.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const dir = path.join(root, 'scripts/playground');
const FILES = fs.readdirSync(dir).filter((f) => f.endsWith('.jsx') && f !== 'main.jsx').sort();

// Two panes that break a rule on purpose, built with the same factory as the real ones.
const PLANTED = `
export const IconButton = () => <section aria-label="Icons"><button type="button">↕</button> <button type="button" aria-label="Sort by column 1">↕</button></section>;
export const ClickDiv = () => <section aria-label="Clicks"><div onClick={() => {}}>Tides</div></section>;
`;

function bundle() {
  const entry = [
    "import { createElement, Fragment } from 'react';",
    "import { renderToStaticMarkup } from 'react-dom/server';",
    ...FILES.map((f, i) => `import * as m${i} from './scripts/playground/${f}';`),
    'function h(type, props) {',
    '  const args = Array.prototype.slice.call(arguments);',
    "  if (typeof type === 'string' && props && typeof props.onClick === 'function') args[1] = Object.assign({}, props, { 'data-a11y-click': '' });",
    '  return createElement.apply(null, args);',
    '}',
    'globalThis.__a11y = { h, F: Fragment };',
    PLANTED,
    `export const panes = Object.assign({ IconButton, ClickDiv }, ${FILES.map((_, i) => `m${i}`).join(', ')});`,
    'export const render = (name, props) => renderToStaticMarkup(createElement(panes[name], props));',
  ].join('\n');
  const { outputFiles } = buildSync({
    absWorkingDir: root,
    stdin: { contents: entry, resolveDir: root, loader: 'jsx' },
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'transform',
    jsxFactory: 'globalThis.__a11y.h',
    jsxFragment: 'globalThis.__a11y.F',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    logLevel: 'silent',
  });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-a11y-'));
  try {
    const file = path.join(tmp, 'panes.cjs');
    fs.writeFileSync(file, outputFiles[0].contents);
    return createRequire(import.meta.url)(file);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const WORDY = /[\p{L}\p{N}]/u;
const said = (text) => (WORDY.test(text ?? '') ? text.trim() : '');
const CONTROL = 'button, input:not([type="hidden"]), select, textarea';
const all = (from, selector) => Array.from(from.querySelectorAll(selector));

/** A label's own words: its text without the controls inside it (a select's options are not its name). */
function labelText(label) {
  const copy = label.cloneNode(true);
  for (const inner of all(copy, CONTROL)) inner.remove();
  return copy.textContent;
}

/** `el`'s accessible name, '' for none: aria-labelledby, aria-label, a button's text, a label for it or around it. */
function nameOf(el, doc) {
  const by = el.getAttribute('aria-labelledby');
  if (by) return said(by.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? '').join(' '));
  if (said(el.getAttribute('aria-label'))) return said(el.getAttribute('aria-label'));
  if (!el.matches(CONTROL)) return '';
  if (el.tagName === 'BUTTON') return said(el.textContent);
  const label = (el.id && all(doc, 'label').find((l) => l.htmlFor === el.id)) || el.closest('label');
  return label ? said(labelText(label)) : '';
}

function tabProblems(doc) {
  const bad = [];
  for (const list of all(doc, '[role="tablist"]')) {
    const tabs = all(list, '[role="tab"]');
    if (tabs.length === 0 || all(list, CONTROL).some((el) => el.getAttribute('role') !== 'tab')) bad.push(list);
    if (tabs.filter((t) => t.getAttribute('aria-selected') === 'true').length !== 1) bad.push(list);
  }
  for (const tab of all(doc, '[role="tab"]')) {
    const panel = doc.getElementById(tab.getAttribute('aria-controls') ?? '');
    if (!tab.closest('[role="tablist"]') || !['true', 'false'].includes(tab.getAttribute('aria-selected')) || panel?.getAttribute('role') !== 'tabpanel') bad.push(tab);
  }
  for (const panel of all(doc, '[role="tabpanel"]')) if (nameOf(panel, doc) === '') bad.push(panel);
  return bad;
}

const CLICKABLE = new Set(['A', 'BUTTON', 'INPUT', 'LABEL', 'SELECT', 'SUMMARY', 'TEXTAREA']);
// A role a screen reader announces as a control; the listbox's options take their keys from its combobox.
const WIDGET = new Set(['button', 'checkbox', 'link', 'menuitem', 'option', 'switch', 'tab']);
const level = (h) => Number(h.tagName[1]);

/** Each rule: what it holds, and the elements of a pane's markup that break it. */
const RULES = [
  { rule: 'name', says: 'every button, input, select and textarea has a name: words, aria-label, aria-labelledby or a label', bad: (doc) => all(doc, CONTROL).filter((el) => !el.hidden && nameOf(el, doc) === '') },
  { rule: 'click', says: 'a click handler sits on a button, link or form control, or an element with a widget role', bad: (doc) => all(doc, '[data-a11y-click]').filter((el) => !CLICKABLE.has(el.tagName) && !WIDGET.has(el.getAttribute('role'))) },
  { rule: 'tabs', says: 'a tablist holds only role=tab, one aria-selected, each aria-controls a role=tabpanel its tab names', bad: tabProblems },
  { rule: 'dialog', says: 'a dialog is aria-modal and has a name', bad: (doc) => all(doc, 'dialog, [role="dialog"], [role="alertdialog"]').filter((el) => el.getAttribute('aria-modal') !== 'true' || nameOf(el, doc) === '') },
  { rule: 'alt', says: 'an image has alt text (alt="" when it only decorates)', bad: (doc) => all(doc, 'img').filter((el) => !el.hasAttribute('alt')) },
  { rule: 'headings', says: 'a heading is at most one level below the one before it', bad: (doc) => all(doc, 'h1, h2, h3, h4, h5, h6').filter((h, i, hs) => i > 0 && level(h) > level(hs[i - 1]) + 1) },
  { rule: 'landmark', says: 'a section has a name, so it is a region a screen reader lists', bad: (doc) => all(doc, 'section').filter((el) => nameOf(el, doc) === '') },
  { rule: 'order', says: 'no tabindex above 0: focus follows the page order', bad: (doc) => all(doc, '[tabindex]').filter((el) => Number(el.getAttribute('tabindex')) > 0) },
  { rule: 'ids', says: 'ids are unique', bad: (doc) => all(doc, '[id]').filter((el, i, list) => list.findIndex((o) => o.id === el.id) !== i) },
];

const describe = (el) => (el.id ? `${el.tagName.toLowerCase()}#${el.id}` : `${el.tagName.toLowerCase()} "${(nameOf(el, el.ownerDocument) || el.textContent).trim().slice(0, 40)}"`);
const docOf = (html) => new JSDOM(`<!doctype html><html lang="en"><body>${html}</body></html>`).window.document;
const failuresOf = (pane, html) => {
  const doc = docOf(html);
  return [...new Set(RULES.flatMap(({ rule, bad }) => bad(doc).map((el) => `${pane}: ${rule}: ${describe(el)}`)))];
};

// Breaks of a rule that stay for now, each with why. Only ever remove a row.
const EXCUSED = {
  'Outputs: click: div#pg-panel-render':
    "the Render panel catches clicks on the rendered doc's own links (a folder link opens that doc, the rest a new tab); each is an <a> that takes focus, and Enter's click bubbles here",
};

const text = (value) => [{ type: 'text', value }];
const DOC = {
  title: 'Harbour',
  blocks: [
    { type: 'paragraph', content: text('The harbour, tide by tide.') },
    { type: 'heading', level: 2, id: 'tides', content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: [{ type: 'link', href: '#nowhere', children: text('See the chart') }] },
    { type: 'table', head: ['Port', 'High water'], rows: [['Bergen', '06:10'], ['Oslo', [{ type: 'link', href: 'https://example.com', children: text('chart') }]]] },
  ],
};
const JSON_TEXT = JSON.stringify(DOC, null, 2);
const view = { doc: DOC, html: '<p>The harbour, tide by tide.</p>', markdown: 'The harbour.', text: 'The harbour.', stale: false, outline: [] };
const found = checkTabOf(DOC);
const nothing = () => null;
const SETTINGS_TEXT = '{ "lint": { "headingCase": "sentence", "words": ["harbour"] } }';
const BAD_SETTINGS = '{ "lint": ';

/** Each exported pane with props that show its controls; `page: false` when it is part of another row's markup. */
const PANES = [
  { pane: 'Outputs', props: { view, json: JSON_TEXT, say: nothing, onRenderClick: nothing, onJump: nothing, onFix: nothing } },
  { pane: 'Changes', props: { base: JSON.stringify({ blocks: DOC.blocks.slice(1) }), view, compare: { other: null, setOther: nothing, swapped: false, setSwapped: nothing }, say: nothing }, page: false },
  { pane: 'Blocks', props: { view, onJump: nothing }, page: false },
  { pane: 'Lint', props: { view, json: JSON_TEXT, onJump: nothing, onFix: nothing }, page: false },
  { pane: 'Check', props: { view, found, fresh: new Set(found.rows.slice(0, 1)), onJump: nothing, onFix: nothing }, page: false },
  { pane: 'Readability', props: { view, onJump: nothing }, page: false },
  { pane: 'MarkdownBox', props: { onDoc: nothing, onHtml: nothing, onClose: nothing } },
  { pane: 'FindPane', props: { doc: DOC, onJump: nothing, onReplace: () => ({ replaced: 0 }) } },
  { pane: 'ShortcutsPanel', props: { onClose: nothing } },
  { pane: 'GotoPalette', props: { view, onJump: nothing, onClose: nothing } },
  { pane: 'CommandPalette', props: { recent: ['download:markdown'], onRun: nothing, onClose: nothing } },
  { pane: 'LinkPicker', props: { targets: [{ kind: 'heading', label: 'Tides', detail: '#tides', href: '#tides' }, { kind: 'doc', label: 'Ports', detail: './ports.json', href: './ports.json' }], words: 'tide', onPick: nothing, onClose: nothing } },
  { pane: 'ImportNotices', props: { notes: { name: 'harbour.html', source: '<p>one</p>\n<blink>two</blink>\n', notices: [{ code: 'dropped', path: '/blocks/0', line: 2 }, { code: 'dropped', path: '/blocks/1' }] }, onJump: nothing } },
  { pane: 'SettingsPane', props: { text: SETTINGS_TEXT, settings: readSettings(SETTINGS_TEXT), onText: nothing, say: nothing } },
  { pane: 'SettingsPane', as: 'not read', props: { text: BAD_SETTINGS, settings: readSettings(BAD_SETTINGS), onText: nothing, say: nothing }, page: false },
  { pane: 'CitePane', props: { style: 'numeric', onStyle: nothing, pasted: '', onPasted: nothing, references: { from: 'references.json' } } },
  { pane: 'Present', props: { doc: DOC, render: () => '<p>The harbour, tide by tide.</p>', startSlide: 1 } },
  { pane: 'ReadAloud', props: { doc: DOC, headings: [{ text: 'Tides', path: '/blocks/1' }], onBlock: nothing } },
  { pane: 'VersionsPane', props: { versions: { list: [{ title: 'Harbour', at: 1_700_000_000_000, why: 'download', json: JSON_TEXT }] }, title: 'Harbour', onCompare: nothing, onRestore: nothing } },
  { pane: 'RecentPane', props: { recent: [{ id: 2, at: 1_700_000_000_000, title: 'Harbour', excerpt: 'The harbour, tide by tide.', text: JSON_TEXT }, { id: 1, at: 1_600_000_000_000, title: 'Tides', excerpt: '', path: 'notes/tides.md' }], note: 'Not added to Recent: the doc is over 2 MB.', onOpen: nothing, onRemove: nothing, onClear: nothing } },
  { pane: 'ImagesPane', props: { doc: { blocks: [{ type: 'image', src: 'https://example.com/harbour.png', alt: 'IMG_01.png', width: 640, height: 480 }, { type: 'figure', caption: 'The harbour at noon', child: { type: 'image', src: 'pics/boats.png' } }] }, onSetAlt: nothing, onPick: nothing } },
  { pane: 'BlockForm', props: { doc: DOC, path: '/blocks/4', onSet: nothing, onChange: nothing, onJump: nothing } },
  { pane: 'TableGrid', props: { block: DOC.blocks[4], path: '/blocks/4', onChange: nothing, onJump: nothing }, page: false },
  { pane: 'CompareOutputs', props: { view, storage: null } },
  { pane: 'ChartGrid', props: { block: { type: 'chart', kind: 'line', caption: 'Tides', axes: { xLabels: ['Mon', 'Tue'] }, series: [{ label: 'Bergen', points: [1.2, 1.4] }, { label: 'Oslo', points: [0.3] }] }, path: '/blocks/5', onChange: nothing } },
];

// Read aloud shows its buttons only where the browser can speak.
const had = { speechSynthesis: globalThis.speechSynthesis, SpeechSynthesisUtterance: globalThis.SpeechSynthesisUtterance };
globalThis.speechSynthesis = { speak() {}, cancel() {}, getVoices: () => [] };
globalThis.SpeechSynthesisUtterance = class {};
after(() => Object.assign(globalThis, had));

const { panes, render } = bundle();
const rendered = PANES.map((row) => ({ ...row, label: row.as ? `${row.pane} (${row.as})` : row.pane, html: render(row.pane, row.props) }));
const failures = rendered.flatMap((row) => failuresOf(row.label, row.html));

test('every component a pane file exports has a row, and every row names one', () => {
  const exported = FILES.flatMap((f) => Array.from(fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^export function ([A-Z]\w*)/gm), (m) => m[1])).sort();
  assert.deepEqual([...new Set(PANES.map((row) => row.pane))].sort(), exported, 'add a PANES row, with props that show its controls, for a new pane');
  for (const name of exported) assert.equal(typeof panes[name], 'function', name);
});

test('every pane renders and meets each rule, or is excused with why', () => {
  for (const row of rendered) assert.ok(row.html.length > 0, `${row.label} renders nothing with its props`);
  const rules = RULES.map((r) => `${r.rule}: ${r.says}`).join('\n');
  assert.deepEqual(failures.filter((f) => !Object.hasOwn(EXCUSED, f)), [], `the rules:\n${rules}`);
});

test('each EXCUSED row excuses a case in the run, with why', () => {
  for (const [key, why] of Object.entries(EXCUSED)) {
    assert.ok(failures.includes(key), `${key} no longer fails: remove its EXCUSED row`);
    assert.ok(why.length > 20, `${key} says why`);
  }
});

test('the paste box says beside its field that pasted text is shown as it is, and a screen reader says it first', () => {
  const doc = docOf(rendered.find((row) => row.pane === 'MarkdownBox').html);
  const field = doc.querySelector('textarea');
  const [note, ...rest] = field.getAttribute('aria-describedby').split(' ').map((id) => doc.getElementById(id));
  assert.equal(note.textContent, 'Pasted text is shown as it is. Look it over for passwords and keys before you share the page. Sharing the page shares it too.');
  assert.ok(note.compareDocumentPosition(field) & 4, 'the note stands before the field');
  assert.ok(!note.closest('[hidden], [aria-hidden]'));
  assert.ok(rest.length === 1 && rest[0].textContent.startsWith('GitHub Markdown'), 'the hint is said after it');
});

test('ids are unique across the panes on one page', () => {
  const page = rendered.filter((row) => row.page !== false).map((row) => row.html).join('');
  assert.deepEqual(failuresOf('page', page).filter((f) => f.startsWith('page: ids: ')), []);
});

test('an unlabelled icon button fails, naming the pane and the button; its labelled twin passes', () => {
  assert.deepEqual(failuresOf('IconButton', render('IconButton', {})), ['IconButton: name: button "↕"']);
});

test('a div with onClick fails, naming the pane and the div', () => {
  assert.deepEqual(failuresOf('ClickDiv', render('ClickDiv', {})), ['ClickDiv: click: div "Tides"']);
});

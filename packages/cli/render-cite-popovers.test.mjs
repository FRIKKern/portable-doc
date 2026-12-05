// SPDX-License-Identifier: Apache-2.0
// render --cite --format html --standalone: each [1] or (Knuth 1984) marker links to its References entry and is
// described by a hidden role="tooltip" copy of that entry written into the page; the bibliography stays, the script
// holds no doc text, print hides the popovers, and --no-cite-popovers leaves plain links to the entries.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CITE_SCRIPT, CITE_STYLE, entryAttributes, linkEntries, markEntries } from './render-cite-popovers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cite-popovers-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const text = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content });
const REFS = {
  title: 'References',
  blocks: [
    { id: 'knuth1984', ...para(text('Knuth, D. (1984) Literate programming. '), { type: 'link', href: 'https://example.org/lp', children: [text('Online')] }) },
    { id: 'lamport1994', ...para(text('Lamport, L. (1994) A document preparation system.')) },
  ],
};
const DOC = { title: 'Tide sources', blocks: [para(text('Tides were charted early '), { type: 'code', value: '[@knuth1984]' }, text(' and later '), { type: 'code', value: '[@lamport1994; @knuth1984]' }, text('.'))] };
fs.mkdirSync(path.join(tmp, '.git'));
fs.writeFileSync(path.join(tmp, 'doc.json'), JSON.stringify(DOC));
fs.writeFileSync(path.join(tmp, 'refs.json'), JSON.stringify(REFS));

const run = (args) => spawnSync(process.execPath, [bin, 'render', 'doc.json', ...args], { cwd: tmp, encoding: 'utf8' });
const CITE = ['--cite', 'numeric', '--references', 'refs.json'];
const page = (args = []) => run(['--format', 'html', '--standalone', ...CITE, ...args]);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const entriesOf = (html) => Object.fromEntries([...html.matchAll(/<p id="(ref-[^"]+)">([\s\S]*?)<\/p>/g)].map((m) => [m[1], m[2]]));

test('--standalone with --cite describes each marker by a hidden copy of its entry, equal to the bibliography entry; the script holds no doc text', () => {
  const r = page();
  assert.equal(r.status, 0, r.stderr);
  const refs = [...r.stdout.matchAll(/<a class="pd-cite-ref" href="#([^"]+)" aria-describedby="([^"]+)">(\d)<\/a>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(refs, [['ref-knuth1984', 'pd-cite-tip-1', '1'], ['ref-lamport1994', 'pd-cite-tip-2', '2'], ['ref-knuth1984', 'pd-cite-tip-1', '1']]);
  const entries = entriesOf(r.stdout);
  assert.deepEqual(Object.keys(entries), ['ref-knuth1984', 'ref-lamport1994'], 'the bibliography is still rendered, each entry the link target');
  assert.match(r.stdout, /<h2[^>]*>References<\/h2>/);
  for (const [n, id] of [[1, 'ref-knuth1984'], [2, 'ref-lamport1994']]) {
    const tip = new RegExp(`<div id="pd-cite-tip-${n}" class="pd-cite-tip" role="tooltip" hidden>([\\s\\S]*?)</div>`).exec(r.stdout);
    assert.ok(tip, `popover ${n} is in the page, hidden`);
    assert.equal(tip[1], entries[id], `popover ${n} is the bibliography's entry`);
  }
  assert.match(entries['ref-knuth1984'], /^\[1\] Knuth, D\. \(1984\) Literate programming\. <a href="https:\/\/example\.org\/lp"[^>]*>Online<\/a>$/, 'its link stays a link');
  assert.ok(r.stdout.includes(CITE_STYLE));
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the citation script');
  assert.equal(scripts[1], CITE_SCRIPT);
  for (const words of ['Knuth', 'Lamport', 'Literate', 'example.org', 'Tide', 'knuth1984']) assert.ok(!CITE_SCRIPT.includes(words), `no "${words}" in the script`);
  assert.doesNotMatch(CITE_SCRIPT, /fetch|XMLHttpRequest|import\(/, 'nothing is fetched');
  assert.doesNotThrow(() => new Function(CITE_SCRIPT), 'the script parses as a classic script');
});

test('--no-cite-popovers keeps plain links to the entries and no script; plain html links them too; it is only for --cite on a standalone html page', () => {
  const off = page(['--no-cite-popovers']);
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /pd-cite-ref|pd-cite-tip|aria-describedby/);
  assert.match(off.stdout, /<a href="#ref-knuth1984">1<\/a>/);
  assert.deepEqual(Object.keys(entriesOf(off.stdout)), ['ref-knuth1984', 'ref-lamport1994']);
  assert.equal(scriptsOf(off.stdout).length, 1, 'only the theme script');
  const plain = run(['--format', 'html', ...CITE]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /pd-cite|data-pd-cite-entry/);
  assert.deepEqual(Object.keys(entriesOf(plain.stdout)), ['ref-knuth1984', 'ref-lamport1994'], 'a marker lands on its entry in any html');
  for (const args of [['--format', 'html', '--standalone', '--no-cite-popovers'], ['--format', 'html', ...CITE, '--no-cite-popovers'], ['--format', 'markdown', ...CITE, '--no-cite-popovers']]) assert.equal(run(args).status, 2, `${args.join(' ')} is a usage error`);
});

test('the entry marks: only the last blocks, ids kept in order; a copy drops its own ids and an unlinked entry gets none', () => {
  const doc = { blocks: [{ type: 'paragraph', text: 'a' }, { type: 'heading', text: 'References' }, { id: 'ref-a', type: 'paragraph', text: 'A' }, { id: 'ref-b', type: 'paragraph', text: 'B' }] };
  const marked = markEntries(doc, 2);
  assert.deepEqual(marked.ids, ['ref-a', 'ref-b']);
  assert.deepEqual(marked.doc.blocks.map(entryAttributes), [null, null, { 'data-pd-cite-entry': 1 }, { 'data-pd-cite-entry': 2 }]);
  assert.equal(JSON.stringify(marked.doc), JSON.stringify(doc), 'the doc itself is unchanged');
  const html = '<p>See [<a href="#ref-a">1</a>] and <a href="#elsewhere">x</a>.</p><p data-pd-cite-entry="1">[1] A <span id="own">a</span></p><p data-pd-cite-entry="2">[2] B</p>';
  const out = linkEntries(html, marked.ids, { popovers: true });
  assert.equal(out.count, 1);
  assert.equal(out.html, '<p>See [<a class="pd-cite-ref" href="#ref-a" aria-describedby="pd-cite-tip-1">1</a>] and <a href="#elsewhere">x</a>.</p><p id="ref-a">[1] A <span id="own">a</span></p><p id="ref-b">[2] B</p><div class="pd-cite-tips"><div id="pd-cite-tip-1" class="pd-cite-tip" role="tooltip" hidden>[1] A <span>a</span></div></div>');
  assert.equal(linkEntries(html, marked.ids).html, '<p>See [<a href="#ref-a">1</a>] and <a href="#elsewhere">x</a>.</p><p id="ref-a">[1] A <span id="own">a</span></p><p id="ref-b">[2] B</p>');
});

test('print hides the popovers', () => {
  assert.match(CITE_STYLE, /@media print \{ \.pd-cite-tip \{ display: none !important; \} \}/);
  assert.match(CITE_STYLE, /\.pd-cite-tip\[hidden\] \{ display: none; \}/);
});

test('in the page, focus shows the marker\'s own popover; Escape and a press elsewhere close it; a first tap opens it', async () => {
  const { JSDOM } = await import('jsdom');
  const body = linkEntries('<p>Early [<a href="#ref-a">1</a>] and late [<a href="#ref-b">2</a>].</p><p id="away">Elsewhere</p><p data-pd-cite-entry="1">[1] Alpha.</p><p data-pd-cite-entry="2">[2] Beta.</p>', ['ref-a', 'ref-b'], { popovers: true }).html;
  const dom = new JSDOM(`<!doctype html><html lang="en"><body>${body}</body></html>`, { runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;
  window.eval(CITE_SCRIPT);
  const [first, second] = document.querySelectorAll('a.pd-cite-ref');
  const tipOf = (ref) => document.getElementById(ref.getAttribute('aria-describedby'));
  assert.equal(tipOf(first).getAttribute('role'), 'tooltip');
  const send = (target, type, extra = {}) => {
    const e = new window.MouseEvent(type, { bubbles: true, cancelable: true });
    for (const [k, v] of Object.entries(extra)) Object.defineProperty(e, k, { value: v });
    target.dispatchEvent(e);
    return e;
  };
  first.focus();
  first.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  assert.equal(tipOf(first).hidden, false, 'focus opens the popover');
  assert.equal(tipOf(first).textContent, '[1] Alpha.');
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(tipOf(first).hidden, true, 'Escape closes it');
  send(second, 'pointerover', { pointerType: 'mouse' });
  assert.equal(tipOf(second).hidden, false, 'hover opens the other reference');
  assert.equal(tipOf(first).hidden, true, 'one popover at a time');
  send(document.getElementById('away'), 'pointerdown', { pointerType: 'mouse' });
  assert.equal(tipOf(second).hidden, true, 'a press elsewhere closes it');
  send(first, 'pointerdown', { pointerType: 'touch' });
  assert.equal(send(first, 'click').defaultPrevented, true, 'a first tap opens the reference instead of jumping');
  assert.equal(tipOf(first).hidden, false);
  send(first, 'pointerdown', { pointerType: 'touch' });
  assert.equal(send(first, 'click').defaultPrevented, false, 'a second tap follows the link to the bibliography');
});

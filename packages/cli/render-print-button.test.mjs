// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: a "Print or save as PDF" button, named by its words with an aria-hidden printer
// icon, hidden until the page's one script shows it and wires it to window.print(), hidden in print; the script is
// one fixed line with no doc text, so the policy still allows one script by its hash; --no-print-button leaves it out.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PRINT_BUTTON, PRINT_BUTTON_STYLE, PRINT_SCRIPT } from './render-print-button.js';
import { standalonePage } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const EVIL = 'Tides </script><script>alert(1)</script> & <!-- notes';
const DOC = { title: EVIL, blocks: [{ type: 'heading', level: 2, text: 'Harbour notes' }, { type: 'paragraph', text: EVIL }] };
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const BAR = '<div class="pd-print-bar" id="pd-print" hidden><button type="button">';

test('the page with printButton holds the named button, its icon hidden from screen readers, and print CSS hiding it', () => {
  const page = standalonePage({ title: EVIL, css: '', body: '<p>x</p>', printButton: true });
  assert.match(page, /<body>\n<div class="pd-print-bar" id="pd-print" hidden><button type="button"><svg aria-hidden="true" focusable="false"[^>]*>[\s\S]*?<\/svg> Print or save as PDF<\/button><\/div>\n<main>/);
  assert.equal(page.split(BAR).length, 2, 'one button');
  assert.ok(page.includes(PRINT_BUTTON_STYLE), 'its stylesheet is inline');
  assert.match(PRINT_BUTTON_STYLE, /@media print \{ \.pd-print-bar \{ display: none !important; \} \}/);
  assert.match(PRINT_BUTTON_STYLE, /\.pd-print-bar\[hidden\] \{ display: none; \}/);
  assert.doesNotMatch(PRINT_BUTTON, /<script|on[a-z]+=/i, 'no inline handler: the policy would block it');
});

test('the script is one fixed line in the page\'s one script, with no doc text, allowed by its hash', () => {
  assert.equal(PRINT_SCRIPT.trim().split('\n').length, 1);
  assert.doesNotMatch(PRINT_SCRIPT, /<\/script|<!--/i);
  const page = standalonePage({ title: EVIL, css: '', body: `<p>${EVIL.replace(/[<>&]/g, '')}</p>`, printButton: true });
  const scripts = scriptsOf(page);
  assert.equal(scripts.length, 1, 'still one inline script: the theme, with the print line');
  assert.ok(scripts[0].endsWith(PRINT_SCRIPT));
  assert.doesNotMatch(scripts[0], /Tides|alert|notes/);
  assert.ok(page.includes(`script-src ${hash(scripts[0])};`), 'the policy allows that one script by its hash');
  const plain = standalonePage({ title: EVIL, css: '', body: '<p>x</p>' });
  assert.doesNotMatch(plain, /pd-print-bar/, 'without printButton no bar and no style');
  assert.deepEqual(scriptsOf(plain), scripts, 'the same script either way, so the policy is the same');
});

test('in the page, the script shows the bar and a click calls window.print()', async () => {
  const { JSDOM } = await import('jsdom');
  let printed = 0;
  const html = standalonePage({ title: 'Harbour', css: '', body: '<p>x</p>', printButton: true });
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(window) {
      window.matchMedia = () => ({ matches: false, addEventListener() {} });
      window.print = () => { printed += 1; };
    },
  });
  const { document } = dom.window;
  if (document.readyState === 'loading') await new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve));
  const bar = document.getElementById('pd-print');
  assert.equal(bar.hidden, false, 'shown once the script runs');
  const button = bar.querySelector('button');
  assert.equal(button.textContent.trim(), 'Print or save as PDF', 'its accessible name');
  button.click();
  assert.equal(printed, 1);
  dom.window.close();
});

test('render --standalone has the button by default; --no-print-button leaves it out', () => {
  const on = run(['--format', 'html', '--standalone'], DOC);
  assert.equal(on.status, 0, on.stderr);
  assert.equal(on.stdout.split(BAR).length, 2, 'one button');
  assert.ok(on.stdout.includes(PRINT_BUTTON_STYLE));
  const scripts = scriptsOf(on.stdout);
  assert.equal(scripts.length, 1);
  assert.ok(scripts[0].endsWith(PRINT_SCRIPT), 'the fixed line, no doc text');
  const off = run(['--format', 'html', '--standalone', '--no-print-button'], DOC);
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /pd-print-bar/);
  assert.equal(off.stdout, on.stdout.replace(`${PRINT_BUTTON}\n`, '').replace(`<style>\n${PRINT_BUTTON_STYLE}\n</style>\n`, ''), 'only the bar and its style differ');
});

test('--no-print-button needs --format html --standalone, exit 2', () => {
  for (const args of [['--format', 'html', '--no-print-button'], ['--format', 'markdown', '--no-print-button']]) {
    const r = run(args, DOC);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /--no-print-button is for --format html --standalone/);
    assert.equal(r.stdout, '');
  }
});

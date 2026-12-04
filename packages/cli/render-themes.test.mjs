// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --theme light|dark|auto|print and --css <file>: the page's colours as
// --pd-* properties, a light and a dark set, each text and background pair readable (4.5:1 or more), and a
// team stylesheet inlined after the built-in ones, from the doc's folder or the working folder only.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PAIRS, PALETTES, THEMES, pageTheme } from './page-theme.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-themes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const DOC = JSON.stringify({
  title: 'Harbour notes',
  blocks: [
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'paragraph', text: 'The tide turns at noon.' },
    { type: 'code', language: 'sh', code: 'tide --today' },
  ],
});
const styles = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);
const themeSheet = (page) => styles(page).find((s) => s.includes('--pd-bg'));

// WCAG 2's contrast ratio, worked out here rather than taken from the module under test.
const channel = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
// The --pd-* colours a :root block declares, read from the CSS the page gets.
const colours = (block) => Object.fromEntries([...block.matchAll(/--pd-([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));

test('every text and background pair of the light and the dark theme has a contrast of at least 4.5:1', () => {
  for (const name of ['light', 'dark']) {
    const set = colours(pageTheme(name).css);
    assert.deepEqual(set, PALETTES[name], `${name}: the sheet declares the palette`);
    for (const [fg, bg] of PAIRS) {
      assert.ok(set[fg] && set[bg], `${name}: ${fg} and ${bg} are declared`);
      const r = ratio(set[fg], set[bg]);
      assert.ok(r >= 4.5, `${name}: --pd-${fg} ${set[fg]} on --pd-${bg} ${set[bg]} is ${r.toFixed(2)}:1`);
    }
  }
  // Each background the rules paint text on is in a pair, and so is each text colour.
  const named = new Set(PAIRS.flat());
  for (const key of Object.keys(PALETTES.light).filter((k) => k !== 'rule')) assert.ok(named.has(key), `--pd-${key} is in a checked pair`);
});

test('--theme dark writes the dark properties with no media query, fixes the page dark and drops the theme script', () => {
  const r = run(['--format', 'html', '--standalone', '--theme', 'dark'], DOC);
  assert.equal(r.status, 0, r.stderr);
  const sheet = themeSheet(r.stdout);
  assert.ok(sheet, 'a <style> holds the theme');
  assert.doesNotMatch(sheet, /prefers-color-scheme/);
  assert.match(sheet, /^:root \{\n {2}--pd-bg: #16181c;/);
  assert.doesNotMatch(sheet, /--pd-bg: #ffffff/);
  assert.match(r.stdout, /<html lang="en" data-theme="dark">/);
  assert.match(r.stdout, /<meta name="color-scheme" content="dark">/);
  assert.doesNotMatch(r.stdout, /<script>/);
  const light = run(['--format', 'html', '--standalone', '--theme', 'light'], DOC);
  assert.equal(light.status, 0, light.stderr);
  assert.match(themeSheet(light.stdout), /^:root \{\n {2}--pd-bg: #ffffff;/);
  assert.match(light.stdout, /data-theme="light"/);
});

test('auto, the default, writes both sets: light, then dark under prefers-color-scheme, and keeps the script', () => {
  const r = run(['--format', 'html', '--standalone'], DOC);
  assert.equal(r.status, 0, r.stderr);
  const sheet = themeSheet(r.stdout);
  assert.equal(sheet, themeSheet(run(['--format', 'html', '--standalone', '--theme', 'auto'], DOC).stdout));
  const [light, dark] = sheet.split('@media (prefers-color-scheme: dark) {');
  assert.ok(dark, 'the dark set sits under prefers-color-scheme');
  assert.deepEqual(colours(light), PALETTES.light);
  assert.deepEqual(colours(dark), PALETTES.dark);
  assert.match(r.stdout, /<meta name="color-scheme" content="light dark">/);
  assert.doesNotMatch(r.stdout, /data-theme=/);
  assert.equal(r.stdout.match(/<script>/g)?.length, 1);
});

test('code blocks, callouts, tables and the contents list read only the custom properties', () => {
  const sheet = pageTheme('light').css;
  for (const what of ['code, pre, .bp-codeblock', '.bp-callout', 'th, .bp-table__th', 'td, .bp-table__td', 'nav :is(ul, ol, li)']) {
    const rule = sheet.split('\n').find((line) => line.includes(what) && line.includes('{'));
    assert.ok(rule, `a rule for ${what}`);
    const values = [...rule.matchAll(/(?:color|background|border-color): ([^;]+);/g)].map((m) => m[1]);
    assert.ok(values.length, `${what} sets a colour`);
    for (const v of values) assert.match(v, /^(var\(--pd-[\w-]+\)|transparent)$/, `${what}: ${v}`);
  }
});

test('--theme print is light with the print rules on screen too; --theme with a bad value or no page is a usage error', () => {
  const r = run(['--format', 'html', '--standalone', '--theme', 'print'], DOC);
  assert.equal(r.status, 0, r.stderr);
  const sheet = themeSheet(r.stdout);
  assert.match(sheet, /@media all \{\n {2}body \{ padding: 0; background: #fff; color: #000; \}/);
  assert.match(sheet, /main h1, main h2 \{ break-before: page;/);
  assert.match(r.stdout, /data-theme="light"/);
  assert.deepEqual(THEMES, ['light', 'dark', 'auto', 'print']);
  for (const [args, words] of [
    [['--format', 'html', '--standalone', '--theme', 'sepia'], '--theme must be light, dark, auto or print, not "sepia"'],
    [['--format', 'html', '--theme', 'dark'], '--theme is for --format html with --standalone or --template'],
    [['--format', 'markdown', '--css', 'team.css'], '--css is for --format html with --standalone or --template'],
  ]) {
    const bad = run(args, DOC);
    assert.equal(bad.status, 2, args.join(' '));
    assert.equal(bad.stdout, '');
    assert.ok(bad.stderr.includes(words), bad.stderr);
  }
});

test('--css adds the file after the built-in sheets, and a template gets the theme and the team sheet as {{themeCss}}', () => {
  const folder = path.join(tmp, 'team');
  fs.mkdirSync(folder);
  const doc = path.join(folder, 'notes.json');
  fs.writeFileSync(doc, DOC);
  fs.writeFileSync(path.join(folder, 'team.css'), ':root { --pd-link: #7a1fa2; }\n');
  const r = run([doc, '--format', 'html', '--standalone', '--print', '--css', path.join(folder, 'team.css')]);
  assert.equal(r.status, 0, r.stderr);
  const all = styles(r.stdout);
  assert.equal(all.at(-1), ':root { --pd-link: #7a1fa2; }', 'the team sheet is the last one');
  assert.ok(all.indexOf(themeSheet(r.stdout)) < all.length - 1);
  assert.ok(all.findIndex((s) => s.includes('.pd-cover')) < all.length - 1, 'after the print rules too');
  const template = path.join(folder, 'page.html');
  fs.writeFileSync(template, '<style>{{themeCss}}</style><main>{{body}}</main>\n');
  const t = run([doc, '--format', 'html', '--template', template, '--theme', 'dark', '--css', path.join(folder, 'team.css')]);
  assert.equal(t.status, 0, t.stderr);
  assert.ok(t.stdout.startsWith(`<style>${pageTheme('dark').css}\n:root { --pd-link: #7a1fa2; }</style><main>`), t.stdout.slice(0, 200));
});

test('a --css file holding </style is refused, and one outside the doc\'s and the working folder exits 2', () => {
  const folder = path.join(tmp, 'docs');
  const elsewhere = path.join(tmp, 'elsewhere');
  fs.mkdirSync(folder);
  fs.mkdirSync(elsewhere);
  const doc = path.join(folder, 'notes.json');
  fs.writeFileSync(doc, DOC);
  fs.writeFileSync(path.join(folder, 'bad.css'), 'p { color: red; }\n</STYLE><script>alert(1)</script>\n');
  const bad = run([doc, '--format', 'html', '--standalone', '--css', path.join(folder, 'bad.css')]);
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, '');
  assert.match(bad.stderr, /bad\.css: holds <\/style, which would end the page's stylesheet early; take it out\n$/);
  fs.writeFileSync(path.join(elsewhere, 'team.css'), 'p { color: red; }\n');
  const outside = run([doc, '--format', 'html', '--standalone', '--css', path.join(elsewhere, 'team.css')]);
  assert.equal(outside.status, 2);
  assert.equal(outside.stdout, '');
  assert.match(outside.stderr, /team\.css: --css takes a stylesheet inside the doc's folder or the working folder\n$/);
  fs.symlinkSync(path.join(elsewhere, 'team.css'), path.join(folder, 'linked.css'));
  assert.equal(run([doc, '--format', 'html', '--standalone', '--css', path.join(folder, 'linked.css')]).status, 2, 'a link out of the folder counts as outside');
  const missing = run([doc, '--format', 'html', '--standalone', '--css', path.join(folder, 'none.css')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /none\.css: cannot read: /);
  assert.doesNotMatch(missing.stderr, /\n\s+at /, 'no stack trace');
});

// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --theme <t> --css <file>: the built-in themes as CSS custom properties,
// readable in both colour sets, and a team stylesheet inlined after them.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PALETTES, TEXT_PAIRS, THEMES, themeCss } from './page-theme.js';
import { fillTemplate } from './render-template.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-themes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const DOC = JSON.stringify({ title: 'Harbour notes', blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'paragraph', text: 'The tide turns at noon.' }] });
const styles = (page) => [...page.matchAll(/<style>\n([\s\S]*?)\n<\/style>/g)].map((m) => m[1]);
const docIn = (folder) => {
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'notes.json');
  fs.writeFileSync(file, DOC);
  return file;
};

// WCAG 2 relative luminance and contrast ratio of two #rrggbb colours.
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('every text and background pair in the light, dark and print sets has contrast of at least 4.5:1', () => {
  for (const [name, palette] of Object.entries(PALETTES)) {
    for (const [fg, bg] of TEXT_PAIRS) {
      assert.match(palette[fg], /^#[0-9a-f]{6}$/, `${name} ${fg}`);
      assert.match(palette[bg], /^#[0-9a-f]{6}$/, `${name} ${bg}`);
      const ratio = contrast(palette[fg], palette[bg]);
      assert.ok(ratio >= 4.5, `${name}: ${fg} ${palette[fg]} on ${bg} ${palette[bg]} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('--theme dark writes the dark properties without a media query; light the light ones', () => {
  const dark = themeCss('dark');
  assert.doesNotMatch(dark, /@media/);
  assert.match(dark, /color-scheme: dark;/);
  assert.ok(dark.includes(`--pd-bg: ${PALETTES.dark.bg};`) && dark.includes(`--pd-ink: ${PALETTES.dark.ink};`));
  assert.ok(!dark.includes(`--pd-ink: ${PALETTES.light.ink};`));
  const light = themeCss('light');
  assert.doesNotMatch(light, /@media/);
  assert.ok(light.includes(`--pd-bg: ${PALETTES.light.bg};`) && !light.includes(`--pd-bg: ${PALETTES.dark.bg};`));
});

test('auto writes the light set, then the dark one under prefers-color-scheme: dark', () => {
  const css = themeCss('auto');
  const media = css.indexOf('@media (prefers-color-scheme: dark)');
  assert.ok(media > 0);
  assert.ok(css.indexOf(`--pd-bg: ${PALETTES.light.bg};`) < media);
  assert.ok(css.indexOf(`--pd-bg: ${PALETTES.dark.bg};`) > media);
  assert.equal(themeCss(), css, 'auto is the default');
});

test('print uses the print rules on screen too; code, callouts, tables and contents read only the properties', () => {
  const print = themeCss('print');
  assert.match(print, /@media screen, print \{/);
  assert.match(print, /table, pre, figure \{ break-inside: avoid;/);
  for (const theme of THEMES) {
    const css = themeCss(theme);
    const rules = css.slice(css.indexOf('body {'), theme === 'print' ? css.indexOf('@page') : undefined);
    assert.doesNotMatch(rules, /#[0-9a-f]{3,8}\b/i, `${theme}: a rule names a colour of its own`);
    for (const sel of ['.bp-paper-surface pre', '--bp-tone-info-bg: var(--pd-info-bg)', '.bp-paper-surface th', '.pd-contents a']) assert.ok(rules.includes(sel), `${theme}: ${sel}`);
  }
});

test('a template gets the theme sheet as {{themeCss}}, unescaped', () => {
  const page = fillTemplate('<style>{{themeCss}}</style>{{body}}', { doc: { blocks: [] }, title: 't', body: '', themeCss: themeCss('dark') });
  assert.equal(page, `<style>${themeCss('dark')}</style>`);
});

test('render --standalone --theme dark puts the dark sheet in the page; --css adds the file after it', () => {
  const file = docIn(path.join(tmp, 'css-ok'));
  const team = path.join(tmp, 'css-ok', 'team.css');
  fs.writeFileSync(team, ':root { --pd-accent: #0b3d91; }');
  const r = run([file, '--format', 'html', '--standalone', '--theme', 'dark', '--css', team]);
  assert.equal(r.status, 0, r.stderr);
  const sheets = styles(r.stdout);
  assert.equal(sheets.at(-1), ':root { --pd-accent: #0b3d91; }', 'the team stylesheet is the last one');
  assert.equal(sheets.at(-2), themeCss('dark'), 'right after the built-in theme');
  const plain = run([file, '--format', 'html', '--standalone']);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(styles(plain.stdout).at(-1), themeCss('auto'), 'auto, the default, with no team sheet');
});

test('a --css file holding </style> is refused, exit 2, nothing written', () => {
  const file = docIn(path.join(tmp, 'css-bad'));
  const team = path.join(tmp, 'css-bad', 'team.css');
  fs.writeFileSync(team, 'p { color: red; }</STYLE><script>alert(1)</script>');
  const r = run([file, '--format', 'html', '--standalone', '--css', team]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /team\.css: not inlined, it holds <\/style>/);
  assert.equal(r.stdout, '');
});

test('a --css path outside the doc\'s folder and the working folder exits 2', () => {
  const file = docIn(path.join(tmp, 'docs'));
  fs.mkdirSync(path.join(tmp, 'elsewhere'), { recursive: true });
  const team = path.join(tmp, 'elsewhere', 'team.css');
  fs.writeFileSync(team, 'p { color: red; }');
  for (const css of [team, path.join(tmp, 'docs', '..', 'elsewhere', 'team.css'), path.join(tmp, 'docs', 'missing.css')]) {
    const r = run([file, '--format', 'html', '--standalone', '--css', css]);
    assert.equal(r.status, 2, css);
    assert.match(r.stderr, /--css takes a stylesheet that exists inside the doc's folder or the working folder/);
    assert.equal(r.stdout, '');
  }
});

test('--theme takes light, dark, auto, print or contrast, and both flags need --format html with --standalone or --template', () => {
  for (const [args, said] of [
    [['--format', 'html', '--standalone', '--theme', 'sepia'], /--theme must be light, dark, auto, print or contrast, not "sepia"/],
    [['--format', 'html', '--theme', 'dark'], /--theme is for --format html with --standalone or --template/],
    [['--format', 'markdown', '--css', 'team.css'], /--css is for --format html with --standalone or --template/],
  ]) {
    const r = run(args, DOC);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, said);
    assert.equal(r.stdout, '');
  }
});

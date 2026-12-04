// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --standalone --theme light|dark|auto|print`: the page's colours,
// fonts and spacing as CSS custom properties (--pd-*), a light and a dark set. auto switches with the
// reader's prefers-color-scheme, light and dark force one, print is light with the print rules (as
// --print writes them) on screen too. Code blocks, callouts, tables and the contents list read only
// these properties, so a team's --css overrides any of them. PAIRS names each text and background pair
// the rules put together; render-themes.test.mjs holds each to a contrast of at least 4.5:1.

import fs from 'node:fs';
import path from 'node:path';
import { printRules } from './print-page.js';
import { readWords } from './shared.js';
import { shown } from './shown.js';

export const THEMES = ['light', 'dark', 'auto', 'print'];

export const PALETTES = {
  light: { bg: '#ffffff', fg: '#1f2328', soft: '#57606a', link: '#0b57d0', rule: '#d0d7de', 'code-bg': '#f3f4f6', 'code-fg': '#1f2328', 'callout-bg': '#eef3fb', 'callout-fg': '#1f2328', 'head-bg': '#f3f4f6', 'head-fg': '#1f2328' },
  dark: { bg: '#16181c', fg: '#e6e8eb', soft: '#a8b0ba', link: '#8ab4f8', rule: '#3a4048', 'code-bg': '#22262c', 'code-fg': '#e6e8eb', 'callout-bg': '#1c2533', 'callout-fg': '#e6e8eb', 'head-bg': '#22262c', 'head-fg': '#e6e8eb' },
};

/** Each [text, background] pair of palette names the rules below put together. */
export const PAIRS = [
  ['fg', 'bg'], ['soft', 'bg'], ['link', 'bg'],
  ['code-fg', 'code-bg'], ['link', 'code-bg'],
  ['callout-fg', 'callout-bg'], ['soft', 'callout-bg'], ['link', 'callout-bg'],
  ['head-fg', 'head-bg'], ['soft', 'head-bg'],
];

const SHARED = {
  'font-body': '"Iowan Old Style", "Palatino Linotype", Charter, Georgia, serif',
  'font-mono': 'ui-monospace, Menlo, Consolas, monospace',
  space: '1rem',
};

const props = (set) => Object.entries(set).map(([k, v]) => `  --pd-${k}: ${v};`).join('\n');
const root = (palette) => `:root {\n${props({ ...palette, ...SHARED })}\n}`;

// The rules that read the properties. :root:root outweighs the renderer's own html[data-theme] .bp-paper-surface
// tokens, which it maps onto ours, so the paper surface follows the theme too.
const RULES = `body { background: var(--pd-bg); color: var(--pd-fg); font-family: var(--pd-font-body); padding: calc(var(--pd-space) * 2) var(--pd-space); }
:root:root .bp-paper-surface {
  --paper-bg: var(--pd-bg); --paper-bg-deep: var(--pd-code-bg); --paper-ink: var(--pd-fg); --paper-ink-soft: var(--pd-soft);
  --paper-rule: var(--pd-rule); --paper-chrome-border: var(--pd-rule); --paper-chrome-bg: var(--pd-head-bg);
  --paper-accent: var(--pd-link); --paper-reading-accent: var(--pd-link);
  --paper-font-serif: var(--pd-font-body); --paper-font-mono: var(--pd-font-mono);
  background: var(--pd-bg); color: var(--pd-fg);
}
:root:root a { color: var(--pd-link); }
:root:root .bp-paper-surface :is(code, pre, .bp-codeblock) { background: var(--pd-code-bg); color: var(--pd-code-fg); font-family: var(--pd-font-mono); border-color: var(--pd-rule); }
:root:root .bp-paper-surface pre code { background: transparent; }
:root:root .bp-paper-surface .bp-callout { background: var(--pd-callout-bg); color: var(--pd-callout-fg); border-color: var(--pd-rule); }
:root:root .bp-paper-surface :is(th, .bp-table__th) { background: var(--pd-head-bg); color: var(--pd-head-fg); border-color: var(--pd-rule); }
:root:root .bp-paper-surface :is(td, .bp-table__td) { color: var(--pd-fg); border-color: var(--pd-rule); }
:root:root nav :is(ul, ol, li) { color: var(--pd-fg); }`;

/**
 * The theme's stylesheet: its properties, then the rules that read them. `scheme` is the one colour
 * scheme a forced theme sets on the page (light for print), or undefined for auto, which follows the reader.
 */
export function pageTheme(theme = 'auto') {
  if (theme === 'dark') return { css: `${root(PALETTES.dark)}\n${RULES}`, scheme: 'dark' };
  if (theme === 'light') return { css: `${root(PALETTES.light)}\n${RULES}`, scheme: 'light' };
  if (theme === 'print') return { css: `${root(PALETTES.light)}\n${RULES}\n@media all {\n${printRules(2)}\n}`, scheme: 'light' };
  return { css: `${root(PALETTES.light)}\n@media (prefers-color-scheme: dark) {\n${root(PALETTES.dark).replace(/^/gm, '  ')}\n}\n${RULES}`, scheme: undefined };
}

/** The relative luminance of a #rrggbb colour, as WCAG 2 defines it. */
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The WCAG 2 contrast ratio of two #rrggbb colours, from 1 to 21. */
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const inside = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/**
 * --css <file>: its text, added after the built-in sheets, or { failure } in words. The file must sit inside
 * the doc's folder (`docFile`'s, unless it is '-') or the working folder, links followed. A </style in it is
 * refused, not escaped: CSS has no safe way to hold it inside a <style> element.
 */
export function readTeamCss(file, docFile) {
  let real;
  try {
    real = fs.realpathSync(file);
  } catch (error) {
    return { failure: `${shown(file)}: cannot read: ${readWords(error)}` };
  }
  const folders = [process.cwd(), ...(docFile && docFile !== '-' ? [path.dirname(path.resolve(docFile))] : [])].map((f) => {
    try {
      return fs.realpathSync(f);
    } catch {
      return path.resolve(f);
    }
  });
  if (!folders.some((f) => inside(f, real))) return { failure: `${shown(file)}: --css takes a stylesheet inside the doc's folder or the working folder` };
  let css;
  try {
    css = fs.readFileSync(real, 'utf8');
  } catch (error) {
    return { failure: `${shown(file)}: cannot read: ${readWords(error)}` };
  }
  if (/<\/style/i.test(css)) return { failure: `${shown(file)}: holds </style, which would end the page's stylesheet early; take it out` };
  return { css: css.trimEnd() };
}

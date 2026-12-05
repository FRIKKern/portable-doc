// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --standalone --theme <t> --css <file>`: the page's colours, fonts and
// spacing as CSS custom properties (--pd-*), a light and a dark set. auto follows the reader's
// prefers-color-scheme, light and dark force one, print is the light set with the print rules (as --print
// writes them) on screen too, contrast is black on white at 7:1 or more with underlined links, bordered code
// and callouts and thick focus outlines; auto turns to it under prefers-contrast: more, and under
// forced-colors: active every page takes the system's colours. Code blocks, callouts, tables and the contents list read only the properties,
// so a team stylesheet (--css, inlined after this sheet) overrides any of them. --template pages get the
// same sheet as {{themeCss}}.

import fs from 'node:fs';
import path from 'node:path';
import { printStyle } from './print-page.js';
import { readWords } from './shared.js';
import { shown } from './words.js';

export const THEMES = ['light', 'dark', 'auto', 'print', 'contrast'];

const TONES = ['info', 'success', 'warning', 'danger', 'neutral'];

/** Each theme's colours, by property name without its --pd- prefix. */
export const PALETTES = {
  light: {
    bg: '#ffffff', 'bg-deep': '#eef2f0', ink: '#15211d', 'ink-soft': '#4f5d58', accent: '#1e5347', rule: '#c9d3cf', 'code-bg': '#eef2f0', 'code-ink': '#15211d',
    'info-bg': '#e9eff7', 'info-fg': '#2d5e8f', 'success-bg': '#e7f2ec', 'success-fg': '#1e6b52', 'warning-bg': '#f7f0df', 'warning-fg': '#8a6420',
    'danger-bg': '#f7e9e6', 'danger-fg': '#a63a2e', 'neutral-bg': '#edf0ee', 'neutral-fg': '#4a544f', 'target-bg': '#fbf1cf',
  },
  dark: {
    bg: '#0e1614', 'bg-deep': '#18231f', ink: '#e7ede9', 'ink-soft': '#9aaaa3', accent: '#45b394', rule: '#34423d', 'code-bg': '#18231f', 'code-ink': '#e7ede9',
    'info-bg': '#172032', 'info-fg': '#9db8ff', 'success-bg': '#12241c', 'success-fg': '#5fcf9c', 'warning-bg': '#2a2210', 'warning-fg': '#e3b661',
    'danger-bg': '#2a1614', 'danger-fg': '#f08a80', 'neutral-bg': '#23211e', 'neutral-fg': '#c9c2b6', 'target-bg': '#2a2812',
  },
  print: {
    bg: '#ffffff', 'bg-deep': '#f2f2f2', ink: '#000000', 'ink-soft': '#3d3d3d', accent: '#1a1a80', rule: '#999999', 'code-bg': '#f2f2f2', 'code-ink': '#000000',
    'info-bg': '#ffffff', 'info-fg': '#000000', 'success-bg': '#ffffff', 'success-fg': '#000000', 'warning-bg': '#ffffff', 'warning-fg': '#000000',
    'danger-bg': '#ffffff', 'danger-fg': '#000000', 'neutral-bg': '#ffffff', 'neutral-fg': '#000000', 'target-bg': '#f2f2f2',
  },
  contrast: {
    bg: '#ffffff', 'bg-deep': '#ffffff', ink: '#000000', 'ink-soft': '#000000', accent: '#00008b', rule: '#000000', 'code-bg': '#ffffff', 'code-ink': '#000000',
    'info-bg': '#ffffff', 'info-fg': '#000000', 'success-bg': '#ffffff', 'success-fg': '#000000', 'warning-bg': '#ffffff', 'warning-fg': '#000000',
    'danger-bg': '#ffffff', 'danger-fg': '#000000', 'neutral-bg': '#ffffff', 'neutral-fg': '#000000',
  },
};

/** Each [text, background] pair the sheet puts together; each must keep a contrast of 4.5:1 or more. */
export const TEXT_PAIRS = [
  ['ink', 'bg'], ['ink-soft', 'bg'], ['accent', 'bg'], ['ink', 'bg-deep'], ['accent', 'bg-deep'], ['code-ink', 'code-bg'],
  // target-bg: the fade behind a linked-to heading or block (target-highlight.js), under its text and links.
  ['ink', 'target-bg'], ['ink-soft', 'target-bg'], ['accent', 'target-bg'],
  ...TONES.flatMap((t) => [[`${t}-fg`, `${t}-bg`], ['ink', `${t}-bg`]]),
];

const SHARED = `  --pd-font: "Iowan Old Style", "Palatino Linotype", Palatino, Charter, Georgia, serif;
  --pd-font-mono: ui-monospace, Menlo, monospace;
  --pd-measure: 48rem;
  --pd-space: 2rem;
  --pd-gutter: 1rem;`;

const props = (palette, indent = '  ') => Object.entries(palette).map(([k, v]) => `${indent}--pd-${k}: ${v};`).join('\n');

// What reads the properties: the page, the renderer's own tokens, code, callouts, tables and a contents list.
const RULES = `body { margin: 0; padding: var(--pd-space) var(--pd-gutter); background: var(--pd-bg); color: var(--pd-ink); font-family: var(--pd-font); }
main { max-width: var(--pd-measure); margin: 0 auto; }
html .bp-paper-surface, html[data-theme] .bp-paper-surface {
  --paper-bg: var(--pd-bg); --paper-bg-deep: var(--pd-bg-deep); --paper-ink: var(--pd-ink); --paper-ink-soft: var(--pd-ink-soft);
  --paper-ink-faint: var(--pd-ink-soft); --paper-rule: var(--pd-rule); --paper-accent: var(--pd-accent); --paper-reading-accent: var(--pd-accent);
  --paper-font-serif: var(--pd-font); --paper-font-mono: var(--pd-font-mono);
${TONES.map((t) => `  --bp-tone-${t}-bg: var(--pd-${t}-bg); --bp-tone-${t}-fg: var(--pd-${t}-fg);`).join('\n')}
  background: var(--pd-bg); color: var(--pd-ink);
}
.bp-paper-surface pre, .bp-paper-surface code, .bp-paper-surface .bp-codeblock { background: var(--pd-code-bg); color: var(--pd-code-ink); font-family: var(--pd-font-mono); }
.bp-paper-surface a, nav a, .pd-contents a { color: var(--pd-accent); }
.bp-paper-surface table, .bp-paper-surface th, .bp-paper-surface td { border-color: var(--pd-rule); color: var(--pd-ink); }
.bp-paper-surface th { background: var(--pd-bg-deep); }
nav, .pd-contents { color: var(--pd-ink); font-family: var(--pd-font); }`;

// The contrast theme's rules on top: links underlined, code, callouts and tables bordered rather than tinted,
// focus outlines thick.
const CONTRAST_RULES = `.bp-paper-surface a, nav a, .pd-contents a { text-decoration: underline; text-decoration-thickness: 0.12em; text-underline-offset: 0.18em; }
.bp-paper-surface pre, .bp-paper-surface .bp-codeblock, .bp-paper-surface .bp-callout { border: 2px solid var(--pd-rule); background: var(--pd-bg); color: var(--pd-ink); }
.bp-paper-surface th { background: var(--pd-bg); }
:focus-visible, a:focus, button:focus, summary:focus { outline: 3px solid var(--pd-ink); outline-offset: 2px; }`;

const indented = (css) => css.replace(/^/gm, '  ');

// Under forced colours the system's colours come through: the properties name system colour keywords, and
// no background image stays behind the text.
const SYSTEM = {
  bg: 'Canvas', 'bg-deep': 'Canvas', ink: 'CanvasText', 'ink-soft': 'CanvasText', accent: 'LinkText', rule: 'CanvasText', 'code-bg': 'Canvas', 'code-ink': 'CanvasText',
  ...Object.fromEntries(TONES.flatMap((t) => [[`${t}-bg`, 'Canvas'], [`${t}-fg`, 'CanvasText']])),
};
const FORCED = `@media (forced-colors: active) {\n  :root {\n${props(SYSTEM, '    ')}\n  }\n  * { background-image: none !important; }\n${indented(CONTRAST_RULES)}\n}`;

/**
 * The theme's stylesheet: the properties (for auto, dark under prefers-color-scheme and contrast under
 * prefers-contrast: more), then the rules reading them; contrast and auto end with the forced-colors block.
 */
export function themeCss(theme = 'auto', breakAt = 2) {
  const set = theme === 'auto' ? 'light' : theme;
  const scheme = theme === 'dark' ? 'dark' : 'light';
  let css = `:root {\n  color-scheme: ${scheme};\n${SHARED}\n${props(PALETTES[set])}\n}\n`;
  if (theme === 'auto') css += `@media (prefers-color-scheme: dark) {\n  :root {\n    color-scheme: dark;\n${props(PALETTES.dark, '    ')}\n  }\n}\n`;
  if (theme === 'auto') css += `@media (prefers-contrast: more) {\n  :root {\n    color-scheme: light;\n${props(PALETTES.contrast, '    ')}\n  }\n}\n`;
  css += RULES;
  if (theme === 'contrast') css += `\n${CONTRAST_RULES}`;
  if (theme === 'auto') css += `\n@media (prefers-contrast: more) {\n${indented(CONTRAST_RULES)}\n}`;
  if (theme === 'auto' || theme === 'contrast') css += `\n${FORCED}`;
  // print: the rules --print writes for paper, on screen as well; the cover still only where --print puts one.
  if (theme === 'print') css += `\n${printStyle(breakAt).replace(/^@media screen \{[^}]*\}\s*\}\n/, '').replace('@media print {', '@media screen, print {')}`;
  return css;
}

/** The usage error --theme or --css makes, or null. */
export function themeError(opts, format) {
  const given = opts.theme !== undefined ? '--theme' : opts.css !== undefined ? '--css' : null;
  if (given === null) return null;
  if (format !== 'html' || (!opts.standalone && opts.template === undefined)) return `${given} is for --format html with --standalone or --template`;
  if (opts.theme !== undefined && !THEMES.includes(opts.theme)) return `--theme must be light, dark, auto, print or contrast, not "${shown(opts.theme)}"`;
  return null;
}

const inside = (folder, file) => {
  try {
    const rel = path.relative(fs.realpathSync(folder), fs.realpathSync(file));
    return rel !== '' && rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel);
  } catch {
    return false;
  }
};

/**
 * The --css file's text: { css } or { usage } (exit 2 as a usage error) or { failure } (exit 2). Only a file
 * inside the doc's folder or the working folder; one holding </style> is refused, as CSS cannot hold it safely.
 */
export function teamCss(file, docFile) {
  const folders = [process.cwd(), ...(docFile && docFile !== '-' ? [path.dirname(path.resolve(docFile))] : [])];
  if (!folders.some((folder) => inside(folder, file))) return { usage: `--css takes a stylesheet that exists inside the doc's folder or the working folder, not "${shown(file)}"` };
  let css;
  try {
    css = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { failure: `${shown(file)}: cannot read: ${readWords(error)}` };
  }
  if (/<\/style/i.test(css)) return { failure: `${shown(file)}: not inlined, it holds </style>, which would end the page's stylesheet` };
  return { css };
}

// SPDX-License-Identifier: Apache-2.0
// `portable-doc render --format html --standalone --theme <t> --css <file>`: the page's colours, fonts and
// spacing as CSS custom properties (--pd-*), a light and a dark set. auto follows the reader's
// prefers-color-scheme, light and dark force one, print is the light set with the print rules (as --print
// writes them) on screen too, contrast is black and white at 7:1 or more (white on black under a dark
// scheme) with links underlined and callouts and code bordered, not tinted; auto and contrast take the
// contrast set under prefers-contrast: more, and under forced-colors: active the system colours. Code blocks, callouts, tables and the contents list read only the properties,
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
    'danger-bg': '#f7e9e6', 'danger-fg': '#a63a2e', 'neutral-bg': '#edf0ee', 'neutral-fg': '#4a544f',
  },
  dark: {
    bg: '#0e1614', 'bg-deep': '#18231f', ink: '#e7ede9', 'ink-soft': '#9aaaa3', accent: '#45b394', rule: '#34423d', 'code-bg': '#18231f', 'code-ink': '#e7ede9',
    'info-bg': '#172032', 'info-fg': '#9db8ff', 'success-bg': '#12241c', 'success-fg': '#5fcf9c', 'warning-bg': '#2a2210', 'warning-fg': '#e3b661',
    'danger-bg': '#2a1614', 'danger-fg': '#f08a80', 'neutral-bg': '#23211e', 'neutral-fg': '#c9c2b6',
  },
  print: {
    bg: '#ffffff', 'bg-deep': '#f2f2f2', ink: '#000000', 'ink-soft': '#3d3d3d', accent: '#1a1a80', rule: '#999999', 'code-bg': '#f2f2f2', 'code-ink': '#000000',
    'info-bg': '#ffffff', 'info-fg': '#000000', 'success-bg': '#ffffff', 'success-fg': '#000000', 'warning-bg': '#ffffff', 'warning-fg': '#000000',
    'danger-bg': '#ffffff', 'danger-fg': '#000000', 'neutral-bg': '#ffffff', 'neutral-fg': '#000000',
  },
  contrast: {
    bg: '#ffffff', 'bg-deep': '#ffffff', ink: '#000000', 'ink-soft': '#000000', accent: '#00006b', rule: '#000000', 'code-bg': '#ffffff', 'code-ink': '#000000',
    ...Object.fromEntries(TONES.flatMap((t) => [[`${t}-bg`, '#ffffff'], [`${t}-fg`, '#000000']])),
  },
  'contrast-dark': {
    bg: '#000000', 'bg-deep': '#000000', ink: '#ffffff', 'ink-soft': '#ffffff', accent: '#ffff66', rule: '#ffffff', 'code-bg': '#000000', 'code-ink': '#ffffff',
    ...Object.fromEntries(TONES.flatMap((t) => [[`${t}-bg`, '#000000'], [`${t}-fg`, '#ffffff']])),
  },
};

/** The contrast the contrast sets keep for every text pair (WCAG AAA). */
export const CONTRAST_MIN = 7;

/** Each [text, background] pair the sheet puts together; each must keep a contrast of 4.5:1 or more. */
export const TEXT_PAIRS = [
  ['ink', 'bg'], ['ink-soft', 'bg'], ['accent', 'bg'], ['ink', 'bg-deep'], ['accent', 'bg-deep'], ['code-ink', 'code-bg'],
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

// High contrast: links underlined, callouts and code bordered on the page's own background, focus outlines thick.
const CONTRAST_RULES = `.bp-paper-surface a, nav a, .pd-contents a { text-decoration: underline; text-decoration-thickness: 0.125em; text-underline-offset: 0.2em; }
.bp-paper-surface .bp-callout, .bp-paper-surface pre, .bp-paper-surface .bp-codeblock { background: var(--pd-bg); border: 2px solid var(--pd-ink); }
:focus-visible { outline: 3px solid var(--pd-ink); outline-offset: 2px; }`;

// The system's forced colours (Windows high contrast): the properties become system colour keywords.
const SYSTEM = { bg: 'Canvas', 'bg-deep': 'Canvas', ink: 'CanvasText', 'ink-soft': 'CanvasText', accent: 'LinkText', rule: 'CanvasText', 'code-bg': 'Canvas', 'code-ink': 'CanvasText', ...Object.fromEntries(TONES.flatMap((t) => [[`${t}-bg`, 'Canvas'], [`${t}-fg`, 'CanvasText']])) };

const nested = (text) => text.replace(/^/gm, '  ');

/** The theme's stylesheet: the properties (dark under prefers-color-scheme for auto), then the rules reading them. */
export function themeCss(theme = 'auto', breakAt = 2) {
  const set = theme === 'auto' ? 'light' : theme;
  const scheme = theme === 'dark' ? 'dark' : 'light';
  const contrast = theme === 'contrast' || theme === 'auto';
  const dark = (palette, when) => `@media ${when} {\n  :root {\n    color-scheme: dark;\n${props(palette, '    ')}\n  }\n}\n`;
  let css = `:root {\n  color-scheme: ${scheme};\n${SHARED}\n${props(PALETTES[set])}\n}\n`;
  if (theme === 'auto') css += dark(PALETTES.dark, '(prefers-color-scheme: dark)');
  if (theme === 'auto') css += `@media (prefers-contrast: more) {\n  :root {\n${props(PALETTES.contrast, '    ')}\n  }\n}\n`;
  if (theme === 'contrast') css += dark(PALETTES['contrast-dark'], '(prefers-color-scheme: dark)');
  if (theme === 'auto') css += dark(PALETTES['contrast-dark'], '(prefers-contrast: more) and (prefers-color-scheme: dark)');
  css += RULES;
  if (theme === 'contrast') css += `\n${CONTRAST_RULES}`;
  if (theme === 'auto') css += `\n@media (prefers-contrast: more) {\n${nested(CONTRAST_RULES)}\n}`;
  if (contrast) css += `\n@media (forced-colors: active) {\n  :root {\n${props(SYSTEM, '    ')}\n  }\n  * { background-image: none !important; }\n${theme === 'auto' ? nested(CONTRAST_RULES) + '\n' : ''}}`;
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

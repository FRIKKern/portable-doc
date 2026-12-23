import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderPortableDocument } from '@portable-doc/react';
import { bundlePlayground } from './build.mjs';
import { DUAL_CSS } from './dual-view.js';
import { playgroundExamples } from './examples.mjs';
import { PRINT_CSS } from './print.mjs';
import { THEME_CSS } from './theme.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export const style = `<style>${THEME_CSS}  html > body > header, html > body > main { width: min(1440px, calc(100% - 32px)); }
  main > h1 { font-size: clamp(1.8rem, 4vw, 2.6rem); margin: 8px 0 4px; } main > .lede { margin: 0 0 8px; font-size: 1rem; }
  .pg-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0; }
  .pg-bar select, .pg-bar button, .pg-link, .pg-find { font: inherit; font-size: .92rem; padding: 7px 12px; border: 1px solid var(--pg-line); border-radius: 8px; background: var(--pg-field); color: var(--pg-ink); }
  .pg-bar button { cursor: pointer; } .pg-bar button:hover, .pg-bar select:hover { border-color: var(--pg-muted); }
  .pg-pick { display: flex; gap: 8px; align-items: center; } .pg-pick select { max-width: min(320px, 70vw); }
  .pg-open { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin-right: 12px; }
  .pg-status, .pg-undo, .pg-open-note { font-size: .88rem; color: var(--pg-muted); overflow-wrap: anywhere; }
  .pg-link { display: block; width: 100%; margin: 0 0 12px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .8rem; }
  .pg-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  @media (max-width: 880px) { .pg-grid { grid-template-columns: minmax(0, 1fr); } }
  .pg-column { display: grid; gap: 16px; min-width: 0; } .pg-pane { min-width: 0; }
  .pg-pane > h2 { margin: 0 0 8px; font-size: .8rem; letter-spacing: .08em; text-transform: uppercase; color: var(--pg-muted); display: flex; gap: 8px; align-items: center; }
  .pg-stale { text-transform: none; letter-spacing: 0; font-weight: 600; padding: 1px 8px; border-radius: 99px; background: var(--pg-bad-bg); color: var(--pg-bad); }
  .pg-editor { display: block; width: 100%; height: 50vh; min-height: 300px; resize: vertical; padding: 12px 14px; border: 1px solid var(--pg-line); border-radius: 12px; background: var(--pg-field); color: var(--pg-ink); font: .84rem/1.5 ui-monospace, SFMono-Regular, Consolas, monospace; tab-size: 2; white-space: pre; overflow: auto; }
  .pg-hint { margin: 6px 0 0; font-size: .8rem; color: var(--pg-muted); } .pg-hint[data-state="folder-left-out"] { overflow-wrap: anywhere; }
  .pg-rules { max-height: 16rem; overflow: auto; margin: 8px 0; } .pg-rules table { border-collapse: collapse; font-size: .82rem; } .pg-rules td, .pg-rules th { padding: 2px 8px; text-align: left; } .pg-rules tr[data-changed] { background: var(--pg-bad-bg); } .pg-rules tr[data-changed] td:last-child { font-weight: 600; } .pg-severity[data-severity="error"] { color: var(--pg-bad); font-style: normal; font-weight: 600; }
  .pg-banner { padding: 10px 14px; border-radius: 10px; line-height: 1.45; overflow-wrap: anywhere; }
  .pg-ok { background: var(--pg-ok-bg); color: var(--pg-ok); } .pg-bad { background: var(--pg-bad-bg); color: var(--pg-bad); }
  .pg-banner + .pg-banner { margin-top: 8px; }
  .pg-show { margin-left: 4px; padding: 2px 10px; border: 1px solid currentColor; border-radius: 8px; background: none; color: inherit; font: inherit; cursor: pointer; }
  .pg-errors { margin: 10px 0 0; padding-left: 22px; line-height: 1.45; } .pg-errors li + li { margin-top: 10px; } .pg-error-text { display: block; margin: 4px 0 0; overflow-wrap: anywhere; }
  .pg-jump { display: block; width: 100%; margin: -4px 0 0 -6px; padding: 4px 6px; border: 1px solid transparent; border-radius: 8px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; } .pg-jump:hover { border-color: var(--pg-line); }
  .pg-notices small { display: block; } .pg-notice-line { font-weight: 600; } .pg-notice-group > summary { cursor: pointer; font-family: ui-monospace, monospace; font-size: .85rem; } .pg-source { max-height: 16rem; overflow: auto; margin: 8px 0 0; padding: 6px 0; border: 1px solid var(--pg-line); border-radius: 8px; font-size: .8rem; white-space: pre-wrap; overflow-wrap: anywhere; } .pg-source-line { display: block; padding: 0 8px; } .pg-source-line.pg-marked { background: var(--pg-bad-bg); color: var(--pg-bad); } .pg-source-at { display: inline-block; min-width: 3.5em; color: var(--pg-muted); user-select: none; }
  .pg-outline { margin: 0; padding: 0; list-style: none; line-height: 1.45; } .pg-outline li + li { margin-top: 4px; } .pg-outline .pg-jump { overflow-wrap: anywhere; } .pg-export { margin: 2px 0 0; font: inherit; font-size: 12px; } .pg-outline li.pg-selected > .pg-jump { font-weight: 600; } .pg-move button { font: inherit; font-size: 12px; } .pg-outline li[draggable="true"] { cursor: grab; }
  .pg-size { font-size: 12px; color: var(--pg-muted); } .pg-size[data-budget="near"] { color: var(--pg-warn); font-weight: 600; } .pg-size[data-budget="over"] { color: var(--pg-bad); font-weight: 600; } .pg-size[data-outsized] { font-weight: 600; }
  .pg-chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 0 0 8px; } .pg-chips button[aria-pressed="true"] { border-color: currentColor; font-weight: 600; }
  .pg-find { display: block; width: 100%; box-sizing: border-box; margin: 0 0 8px; }
  .pg-grid { margin: 0 0 10px; overflow-x: auto; } .pg-grid-table { border-collapse: collapse; } .pg-grid-table td, .pg-grid-table th { padding: 2px; vertical-align: top; white-space: nowrap; } .pg-grid-head .pg-cell { font-weight: 600; } .pg-grid .pg-cell { margin: 0; min-width: 6em; } .pg-cell-json { font-style: italic; }
  .pg-fields .pg-find { margin: 4px 0 0; } .pg-fields select { font: inherit; } .pg-fields .pg-banner { display: block; margin-top: 4px; }
  .pg-link-bad { margin-right: 6px; font-size: .75rem; text-transform: uppercase; letter-spacing: .06em; color: var(--pg-bad); } .pg-link-bad[role="alert"] { font-size: .88rem; text-transform: none; letter-spacing: 0; overflow-wrap: anywhere; }
  .pg-error-code, .pg-error-path { font-size: .82rem; padding: 1px 6px; border-radius: 6px; background: var(--pg-chip); overflow-wrap: anywhere; } .pg-error-code { font-weight: 700; color: var(--pg-bad); } .pg-errors > li > .pg-error-code { display: inline-block; margin: 0 0 6px; } a.pg-error-code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; text-decoration: underline dotted; }
  .pg-tabbar { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; margin: 0 0 8px; } .pg-download { margin-left: auto; font: inherit; font-size: .8rem; padding: 4px 12px; border: 1px solid var(--pg-line); border-radius: 8px; background: var(--pg-field); color: var(--pg-ink); cursor: pointer; } .pg-download + .pg-download { margin-left: 0; } .pg-tabs { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .pg-tabs [role=tab] { font: inherit; font-size: .8rem; letter-spacing: .08em; text-transform: uppercase; padding: 5px 12px; border: 1px solid transparent; border-radius: 99px; background: none; color: var(--pg-muted); cursor: pointer; }
  .pg-tabs [role=tab]:hover { border-color: var(--pg-line); } .pg-tabs [role=tab][aria-selected=true] { border-color: var(--pg-line); background: var(--pg-chip); color: var(--pg-ink); font-weight: 700; }
  .pg-source { border: 1px solid var(--pg-line); border-radius: 12px; overflow: auto; max-height: 82vh; background: var(--pg-field); }
  .pg-source > pre { margin: 0; padding: 14px 16px; color: var(--pg-ink); font: .82rem/1.5 ui-monospace, SFMono-Regular, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
  .pg-round-trip { display: block; margin: 0; padding: 8px 16px; font-size: .8rem; color: var(--pg-muted); } ul.pg-lost { padding-left: 34px; color: var(--pg-ink); }
  .pg-compare-bar button { font: inherit; padding: 3px 10px; border: 1px solid var(--pg-line); border-radius: 8px; background: var(--pg-field); color: var(--pg-ink); cursor: pointer; } .pg-compare-box { display: grid; gap: 6px; margin: 8px 0 0; } .pg-compare-box .pg-editor { height: 8rem; min-height: 0; } .pg-compare-box > button { justify-self: start; }
  .pg-compare { padding: 0 16px 8px; color: var(--pg-ink); } .pg-compare h2 { margin: 8px 0 0; font-size: .95rem; overflow-wrap: anywhere; } .pg-compare .counts { margin: 0; font-size: .8rem; color: var(--pg-muted); } .pg-compare article { border: 1px solid var(--pg-line); border-left-width: 4px; border-radius: 6px; padding: 6px 10px; margin: 8px 0; } .pg-compare article.added { border-left-color: var(--pg-ok); } .pg-compare article.removed { border-left-color: var(--pg-bad); } .pg-compare h3 { margin: 0 0 4px; font-size: .88rem; overflow-wrap: anywhere; } .pg-compare .fields { list-style: none; margin: 0; padding: 0; } .pg-compare .path { color: var(--pg-muted); margin-right: 6px; } .pg-compare .text, .pg-compare .whole { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; margin: 0; } .pg-compare del { background: var(--pg-bad-bg); color: var(--pg-bad); } .pg-compare ins { background: var(--pg-ok-bg); color: var(--pg-ok); text-decoration: none; }
  .pg-paste { margin: 0 0 16px; } .pg-paste > h2 { margin: 0 0 8px; font-size: .8rem; letter-spacing: .08em; text-transform: uppercase; color: var(--pg-muted); }
  .pg-paste-note { margin: 0 0 8px; font-size: .88rem; color: var(--pg-ink); overflow-wrap: anywhere; }
  .pg-paste .pg-markdown { height: 28vh; min-height: 180px; white-space: pre-wrap; }
  .pg-bar button:disabled { opacity: .5; cursor: default; }
  .pg-shortcuts { max-width: 560px; max-height: 80vh; border: 1px solid var(--pg-line); border-radius: 12px; background: var(--pg-field); color: var(--pg-ink); } .pg-shortcuts::backdrop { background: var(--pg-backdrop); } .pg-shortcuts h2 { margin: 0 0 8px; font-size: 1rem; } .pg-shortcuts h3 { margin: 12px 0 4px; font-size: .8rem; letter-spacing: .08em; text-transform: uppercase; color: var(--pg-muted); } .pg-shortcuts table { border-collapse: collapse; font-size: .88rem; } .pg-shortcuts td { padding: 2px 12px 2px 0; vertical-align: top; } .pg-shortcuts kbd { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .8rem; white-space: nowrap; } .pg-shortcuts button { margin-top: 12px; }
  .pg-present { position: fixed; inset: 0; z-index: 100; box-sizing: border-box; overflow: auto; display: flex; flex-direction: column; justify-content: center; padding: 6vh 8vw; background: var(--pg-field); color: var(--pg-ink); } .pg-present:focus { outline: none; } .pg-present-number { position: fixed; right: 16px; bottom: 12px; margin: 0; font-size: .9rem; color: var(--pg-muted); } .pg-present-note { position: fixed; left: 16px; bottom: 12px; margin: 0; font-size: .9rem; color: var(--pg-bad); }
  .pg-presenter { display: grid; grid-template-columns: 3fr 2fr; gap: 12px 20px; padding: 16px; color: var(--pg-ink); } .pg-presenter-bar { grid-column: 1 / -1; margin: 0; font-size: 1.2rem; font-variant-numeric: tabular-nums; } .pg-presenter-now, .pg-presenter-next { border: 1px solid var(--pg-line); border-radius: 8px; padding: 12px; overflow: auto; max-height: 45vh; } .pg-presenter-next { font-size: .8em; } .pg-presenter-notes { grid-column: 1 / -1; font-size: 1.1rem; }
  .pg-goto { width: min(560px, 90vw); } .pg-goto input { width: 100%; box-sizing: border-box; } .pg-goto li { cursor: pointer; }
  .pg-render { border: 1px solid var(--pg-line); border-radius: 12px; overflow: auto; max-height: 82vh; }
  .pg-render > .bp-paper-surface { padding: 20px 24px; min-height: 200px; background: var(--paper-bg); color: var(--paper-ink); }
  .pg-render .pg-picked { outline: 2px solid var(--pg-ok); outline-offset: 4px; border-radius: 2px; }
  .pg-move { opacity: 0; margin-right: 4px; padding: 0 2px; border: 0; background: none; color: var(--pg-muted); font: inherit; cursor: grab; } li:hover > .pg-move, tr:hover .pg-move, .pg-move:focus { opacity: 1; } .pg-render .pg-moving { opacity: .6; } .pg-render .pg-move-to { outline: 2px dashed var(--pg-ok); outline-offset: 2px; }
  @media (max-width: 880px) { .pg-editor { height: 46vh; } .pg-render { max-height: none; } .pg-render > .bp-paper-surface { padding: 16px; } }${DUAL_CSS}${PRINT_CSS}</style>`;

const json = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');

// The first example's doc, drawn at build time inside the paper surface, where the script mounts the
// playground. A slow connection, a search engine and a reader without JavaScript see a real doc; the
// script replaces it. Pure: same examples, same HTML. The renderer escapes the doc's text.
export function fallbackHtml(examples) {
  return `<div class="pg-render"><div class="bp-paper-surface bp-paper-article">${renderPortableDocument(examples[0].doc)}</div></div>`;
}

// Write playground.html and its files into the staging folder; return the build-manifest entry.
export function writePlayground(staging, { page, stamp, bundle: withBundle = true }) {
  const bundle = withBundle ? bundlePlayground() : '// The playground bundle is left out of this build.\n';
  const css = fs.readFileSync(path.join(root, 'packages', 'react', 'paper-surface.css'));
  const examples = playgroundExamples();
  fs.mkdirSync(path.join(staging, 'playground'));
  fs.writeFileSync(path.join(staging, 'playground', 'playground.js'), bundle);
  fs.writeFileSync(path.join(staging, 'playground', 'paper-surface.css'), css);
  const head = `<link rel="stylesheet" href="playground/paper-surface.css">${style}<script src="playground/playground.js" defer></script>`;
  const body = `<h1>Playground</h1><p class="lede">Write a PortableDoc document as JSON, or paste Markdown to start one. It renders with <code>@portable-doc/react</code>, shows as HTML, email HTML, Markdown and text, downloads as an EPUB book, and is checked with <code>@portable-doc/validate</code> as you type. Nothing leaves this page.</p><div id="playground">${fallbackHtml(examples)}</div><noscript><p>Above is the tour doc the playground opens on; editing it needs JavaScript.</p></noscript><script type="application/json" id="pd-examples">${json(examples)}</script>`;
  const html = page('Playground', stamp, body, { head });
  fs.writeFileSync(path.join(staging, 'playground.html'), html);
  return {
    page: { file: 'playground.html', sha256: sha256(html) },
    bundle: { file: 'playground/playground.js', sha256: sha256(bundle), bytes: bundle.length },
    css: { file: 'playground/paper-surface.css', source: 'packages/react/paper-surface.css', sha256: sha256(css) },
    examples: examples.map((example) => example.id),
  };
}

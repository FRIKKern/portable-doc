// SPDX-License-Identifier: Apache-2.0
// `portable-doc graph --html`: one offline page drawing which docs link to which. Docs are boxes in a
// column per folder and a row per doc in input order, links are lines (thicker for more links), orphans
// are outlined in a warning colour. One small script runs, by its hash: hovering a box lights its links,
// clicking it shows the list of its links with their words. The same docs always give the same bytes.

import crypto from 'node:crypto';
import path from 'node:path';
import { label } from './graph-map.js';

/** Past this many docs, graph --html lists the docs instead and points to --dot. */
export const HTML_MAX = 2000;

const BOX = { w: 190, h: 34, gapX: 110, gapY: 16, top: 48, side: 24 };

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// A box's words: the label, cut to 26 characters (code points, so no half pairs) with an ellipsis.
const clip = (s) => {
  const chars = Array.from(s);
  return chars.length > 26 ? `${chars.slice(0, 25).join('')}…` : s;
};

/** The page's one script: hover lights a box's links, a click (or Enter) shows its list of links. */
export const SCRIPT = `
const lines = document.querySelectorAll('path.link');
const lists = document.querySelectorAll('section.links');
const light = (i, on) => { for (const l of lines) if (l.dataset.from === i || l.dataset.to === i) l.classList.toggle('hi', on); };
const show = (i) => { for (const s of lists) s.hidden = s.dataset.i !== i; };
for (const box of document.querySelectorAll('g.doc')) {
  const i = box.dataset.i;
  box.addEventListener('mouseenter', () => light(i, true));
  box.addEventListener('mouseleave', () => light(i, false));
  box.addEventListener('focus', () => light(i, true));
  box.addEventListener('blur', () => light(i, false));
  box.addEventListener('click', () => show(i));
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(i); } });
}
`;

/** As render --standalone's policy: only the page's script runs (by its hash), inline styles apply, nothing loads. */
export const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;

const STYLE = `
body { margin: 0; padding: 1rem; font: 14px/1.4 system-ui, sans-serif; background: Canvas; color: CanvasText; }
svg { display: block; max-width: none; }
.folder { font-weight: 600; fill: currentColor; }
g.doc { cursor: pointer; }
g.doc rect { fill: Canvas; stroke: GrayText; stroke-width: 1.5; }
g.doc text { fill: currentColor; pointer-events: none; }
g.doc:hover rect, g.doc:focus rect { stroke: Highlight; stroke-width: 2.5; }
g.orphan rect { stroke: #d97706; stroke-width: 2.5; stroke-dasharray: 6 3; }
g.root rect { stroke-width: 3.5; }
g.focus rect { stroke: Highlight; stroke-width: 3.5; }
g.dim { opacity: 0.35; }
path.link { fill: none; stroke: GrayText; opacity: 0.6; }
path.link.hi { stroke: Highlight; opacity: 1; }
path.link.dim { opacity: 0.15; }
.warn { color: #d97706; }
`;

/** Each linked pair once, in edge order, with its links: [{ from, to, links }]. */
function pairs(list) {
  const seen = new Map();
  for (const e of list) {
    const key = JSON.stringify([e.from, e.to]);
    if (seen.has(key)) seen.get(key).links.push(e);
    else seen.set(key, { from: e.from, to: e.to, links: [e] });
  }
  return [...seen.values()];
}

// The folder every doc sits in, as path segments.
function commonFolder(files) {
  const all = files.map((f) => path.dirname(path.resolve(f)).split(path.sep));
  const first = all[0] ?? [];
  let n = 0;
  while (n < first.length && all.every((p) => p[n] === first[n])) n++;
  return first.slice(0, n).join(path.sep) || path.sep;
}

/**
 * The page for `docs` ([{ file, doc }]) and their edges (graph's `edges`). `root` is the doc readers
 * start from (no orphan, marked); `to` dims every doc but it and its backlinks; `orphans` dims all but the orphans.
 */
export function graphPage(docs, list, { root, to, orphans: onlyOrphans = false } = {}) {
  const files = docs.map((d) => d.file);
  const index = new Map(files.map((f, i) => [f, i]));
  const base = commonFolder(files);
  const folders = [];
  const place = files.map((f) => {
    const folder = path.relative(base, path.dirname(path.resolve(f))).split(path.sep).join('/') || '.';
    let col = folders.findIndex((c) => c.name === folder);
    if (col < 0) col = folders.push({ name: folder, rows: 0 }) - 1;
    return { col, row: folders[col].rows++ };
  });
  const x = (i) => BOX.side + place[i].col * (BOX.w + BOX.gapX);
  const y = (i) => BOX.top + place[i].row * (BOX.h + BOX.gapY);
  const width = BOX.side * 2 + folders.length * BOX.w + Math.max(0, folders.length - 1) * BOX.gapX;
  const height = BOX.top + folders.reduce((m, c) => Math.max(m, c.rows), 0) * (BOX.h + BOX.gapY) + BOX.side;
  const linked = new Set(list.map((e) => e.to));
  const isOrphan = (f) => f !== root && !linked.has(f);
  const near = to === undefined ? null : new Set([to, ...list.filter((e) => e.to === to).map((e) => e.from)]);
  const dim = (f) => (near !== null ? !near.has(f) : onlyOrphans && !isOrphan(f));

  const lines = pairs(list).map(({ from, to: target, links }) => {
    const a = index.get(from);
    const b = index.get(target);
    const ya = y(a) + BOX.h / 2;
    const yb = y(b) + BOX.h / 2;
    let d;
    if (place[a].col === place[b].col) {
      const edge = x(a) + BOX.w;
      d = `M${edge} ${ya} C${edge + 48} ${ya} ${edge + 48} ${yb} ${edge} ${yb}`;
    } else {
      const right = place[a].col < place[b].col;
      const xa = right ? x(a) + BOX.w : x(a);
      const xb = right ? x(b) : x(b) + BOX.w;
      const mid = (xa + xb) / 2;
      d = `M${xa} ${ya} C${mid} ${ya} ${mid} ${yb} ${xb} ${yb}`;
    }
    const faint = dim(from) && dim(target) ? ' dim' : '';
    return `<path class="link${faint}" data-from="${a}" data-to="${b}" d="${d}" stroke-width="${1.5 + Math.min(links.length - 1, 4)}" marker-end="url(#arrow)"><title>${esc(`${links.length} link${links.length === 1 ? '' : 's'}`)}</title></path>\n`;
  });

  const boxes = docs.map((d, i) => {
    const f = d.file;
    const kind = `${isOrphan(f) ? ' orphan' : ''}${f === root ? ' root' : ''}${f === to ? ' focus' : ''}${dim(f) ? ' dim' : ''}`;
    const name = `${f === root ? '★ ' : ''}${label(d)}`;
    return `<g class="doc${kind}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(name)}"><title>${esc(`${label(d)}\n${f}`)}</title><rect x="${x(i)}" y="${y(i)}" width="${BOX.w}" height="${BOX.h}" rx="6"/><text x="${x(i) + 10}" y="${y(i) + BOX.h / 2 + 5}">${esc(clip(name))}</text></g>\n`;
  });

  const heads = folders.map((c, n) => `<text class="folder" x="${BOX.side + n * (BOX.w + BOX.gapX)}" y="${BOX.top - 16}">${esc(c.name === '.' ? './' : `${c.name}/`)}</text>\n`);

  const item = (e, other) => `<li>${esc(label(docs[index.get(other)]))} <small>${esc(other)}</small>: ${e.text === '' ? '(no words)' : `“${esc(e.text)}”`} <small>at ${esc(e.path)}</small></li>\n`;
  const lists = docs.map((d, i) => {
    const out = list.filter((e) => e.from === d.file);
    const back = list.filter((e) => e.to === d.file);
    const part = (title, items) => `<h3>${title} (${items.length})</h3>\n${items.length ? `<ul>\n${items.join('')}</ul>\n` : '<p>none</p>\n'}`;
    return `<section class="links" data-i="${i}"${d.file === to ? '' : ' hidden'}>\n<h2>${esc(label(d))}</h2>\n<p><small>${esc(d.file)}</small>${isOrphan(d.file) ? ' <span class="warn">orphan: no doc links here</span>' : ''}</p>\n${part('Links out', out.map((e) => item(e, e.to)))}${part('Links in', back.map((e) => item(e, e.from)))}</section>\n`;
  });

  const orphanCount = files.filter(isOrphan).length;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>Doc links</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Doc links</h1>
<p>${files.length} doc${files.length === 1 ? '' : 's'}, ${list.length} link${list.length === 1 ? '' : 's'}, <span class="warn">${orphanCount} orphan${orphanCount === 1 ? '' : 's'}</span> (dashed)${root === undefined ? '' : ', ★ the root doc'}. Hover a doc to light its links; click it to list them.</p>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Doc links">
<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="GrayText"/></marker></defs>
${heads.join('')}${lines.join('')}${boxes.join('')}</svg>
<section class="links" data-i=""${to === undefined ? '' : ' hidden'}><p>Click a doc to list its links.</p></section>
${lists.join('')}<script>${SCRIPT}</script>
</body>
</html>
`;
}

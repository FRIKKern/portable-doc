// SPDX-License-Identifier: Apache-2.0
// `portable-doc graph --html <file>`: the links between docs as one offline page. Each doc is a box in
// its folder's column, in the order the docs were read; each linked pair a line, thicker for more
// links. A fixed grid, so the same folder gives the same bytes. One small inline script, run under a
// Content-Security-Policy by its hash, highlights a doc's links on hover and lists them on click.

import crypto from 'node:crypto';
import path from 'node:path';
import { label, orphansOf } from './graph-map.js';

/** Past this many docs the page would not help; graph --html lists them and points to --dot. */
export const MAX_DOCS = 2000;

const W = 200;
const H = 36;
const COL = W + 90;
const ROW = H + 22;
const TOP = 56;
const PAD = 24;

export const SCRIPT = `(()=>{const d=JSON.parse(document.getElementById('graph-data').textContent)
const svg=document.querySelector('svg.graph'),docs=[...svg.querySelectorAll('g.doc')],lines=[...svg.querySelectorAll('path.link')],info=document.getElementById('info')
const mark=(i)=>{svg.classList.toggle('hovering',i!==null);lines.forEach((l)=>l.classList.toggle('hot',i!==null&&(+l.dataset.from===i||+l.dataset.to===i)))}
const el=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e}
const show=(i)=>{const n=d.nodes[i];info.replaceChildren(el('h2',n.label),el('p',n.file))
for(const [head,k,o] of [['Links out',0,1],['Links in',1,0]]){const list=d.edges.filter((e)=>e[k]===i);info.append(el('h3',head+' ('+list.length+')'))
if(!list.length){info.append(el('p','none'));continue}const ul=document.createElement('ul')
for(const e of list)ul.append(el('li',d.nodes[e[o]].label+' ('+d.nodes[e[o]].file+') at '+e[3]+': '+(e[2]===''?'(no text)':e[2])))
info.append(ul)}}
docs.forEach((g)=>{const i=+g.dataset.i;g.addEventListener('mouseenter',()=>mark(i));g.addEventListener('mouseleave',()=>mark(null))
g.addEventListener('focus',()=>mark(i));g.addEventListener('blur',()=>mark(null));g.addEventListener('click',()=>show(i))
g.addEventListener('keydown',(e)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();show(i)}})})})()`;

/** The page's policy, as render --standalone's: only SCRIPT runs (by its hash), inline styles apply, nothing loads. */
export const POLICY = `default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'; style-src 'unsafe-inline'; img-src * data: blob:; media-src *; frame-src *; object-src 'none'; base-uri 'none'; form-action 'none'`;

const STYLE = `:root{color-scheme:light dark;--fg:#1d1d1f;--bg:#fff;--box:#f4f4f6;--line:#8a8f98;--hot:#0b62d6;--warn:#c4560a;--root:#2b8a3e}
@media (prefers-color-scheme:dark){:root{--fg:#ececef;--bg:#16171a;--box:#24262b;--line:#7b818c;--hot:#5ea2ff;--warn:#ff9548;--root:#5fd07a}}
body{margin:0;font:14px/1.4 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
header,#info{padding:12px 24px}h1{font-size:18px;margin:0 0 4px}.key span{margin-right:16px}
.graph{display:block}.folder{font-weight:600;fill:var(--fg)}
.doc rect{fill:var(--box);stroke:var(--line);stroke-width:1}.doc text{fill:var(--fg);font-size:12px}.doc{cursor:pointer;outline:none}
.doc.orphan rect{stroke:var(--warn);stroke-width:2;stroke-dasharray:5 3}.doc.root rect{stroke:var(--root);stroke-width:3}
.doc.focus rect{stroke:var(--hot);stroke-width:3}.doc:hover rect,.doc:focus rect{fill:var(--bg);stroke:var(--hot)}.doc.dim{opacity:.35}
.link{fill:none;stroke:var(--line);opacity:.7}.link.hot{stroke:var(--hot);opacity:1}.hovering .link:not(.hot){opacity:.12}`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slash = (f) => f.split(path.sep).join('/');
const clip = (s) => (Array.from(s).length > 28 ? `${Array.from(s).slice(0, 27).join('')}…` : s);

// The folder all `dirs` sit under.
function commonDir(dirs) {
  let base = dirs[0];
  while (!dirs.every((d) => d === base || d.startsWith(base.endsWith(path.sep) ? base : base + path.sep))) base = path.dirname(base);
  return base;
}

/**
 * The page for `docs` ([{ file, doc }]) and their edges (graph's edges()). `root` a doc file marked as the
 * one readers start from; `to` a doc whose backlinks are highlighted; `orphans` true dims every linked doc.
 */
export function graphPage(docs, list, { root, to, orphans: onlyOrphans = false } = {}) {
  const files = docs.map((d) => d.file);
  const index = new Map(files.map((f, i) => [f, i]));
  const base = files.length ? commonDir(files.map((f) => path.dirname(path.resolve(f)))) : '';
  const folders = [];
  const spot = files.map((f) => {
    const name = slash(path.relative(base, path.dirname(path.resolve(f)))) || '.';
    let col = folders.findIndex((c) => c.name === name);
    if (col < 0) col = folders.push({ name, rows: 0 }) - 1;
    return { x: PAD + col * COL, y: TOP + folders[col].rows++ * ROW };
  });
  const lonely = new Set(orphansOf(files, list).filter((f) => f !== root));
  const sources = new Set(list.filter((e) => e.to === to).map((e) => e.from));
  const pairs = new Map();
  for (const e of list) {
    const key = `${index.get(e.from)} ${index.get(e.to)}`;
    pairs.set(key, (pairs.get(key) ?? 0) + 1);
  }
  const lines = [...pairs].map(([key, count]) => {
    const [a, b] = key.split(' ').map(Number);
    const [p, q] = [spot[a], spot[b]];
    const [x1, y1] = [p.x + W / 2, p.y + H / 2];
    const [x2, y2] = [q.x + W / 2, q.y + H / 2];
    // A bow to the right of the line, so links both ways and links within a column stay apart.
    const [cx, cy] = [(x1 + x2) / 2 + (y2 - y1) / 4 + (x1 === x2 ? W / 2 + 30 : 0), (y1 + y2) / 2 - (x2 - x1) / 4];
    const hot = to !== undefined && files[b] === to ? ' hot' : '';
    return `<path class="link${hot}" data-from="${a}" data-to="${b}" stroke-width="${Math.min(count, 6)}" d="M${x1} ${y1}Q${cx} ${cy} ${x2} ${y2}"><title>${count} link${count === 1 ? '' : 's'}</title></path>`;
  });
  const boxes = docs.map((d, i) => {
    const kind = [lonely.has(d.file) && 'orphan', d.file === root && 'root', d.file === to && 'focus', ((onlyOrphans && !lonely.has(d.file)) || (to !== undefined && d.file !== to && !sources.has(d.file))) && 'dim'].filter(Boolean);
    const name = label(d);
    const words = `${name}${d.file === root ? ' (root)' : ''}${lonely.has(d.file) ? ' (orphan)' : ''}`;
    return `<g class="doc${kind.map((k) => ` ${k}`).join('')}" data-i="${i}" tabindex="0" role="button" aria-label="${esc(words)}" transform="translate(${spot[i].x} ${spot[i].y})"><title>${esc(`${words}\n${slash(d.file)}`)}</title><rect width="${W}" height="${H}" rx="6"/><text x="10" y="${H / 2 + 4}">${esc(clip((d.file === root ? '★ ' : '') + name))}</text></g>`;
  });
  const heads = folders.map((c, i) => `<text class="folder" x="${PAD + i * COL}" y="${TOP - 16}">${esc(clip(`${c.name}/`))}</text>`);
  const width = PAD * 2 + Math.max(folders.length, 1) * COL - (COL - W);
  const height = TOP + folders.reduce((most, c) => Math.max(most, c.rows), 0) * ROW + PAD;
  const data = { nodes: docs.map((d) => ({ file: slash(d.file), label: label(d) })), edges: list.map((e) => [index.get(e.from), index.get(e.to), e.text, e.path]) };
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  const title = `Links between ${files.length} doc${files.length === 1 ? '' : 's'}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
${STYLE}
</style>
</head>
<body>
<header><h1>${title}</h1>
<p class="key"><span>${pairs.size} linked pair${pairs.size === 1 ? '' : 's'}, ${list.length} link${list.length === 1 ? '' : 's'}</span><span>${lonely.size} orphan${lonely.size === 1 ? '' : 's'}: dashed outline</span>${root === undefined ? '' : '<span>★ root doc</span>'}<span>Hover a doc to light its links; click it to list them.</span></p></header>
<svg class="graph" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${heads.join('\n')}
${lines.join('\n')}
${boxes.join('\n')}
</svg>
<section id="info" aria-live="polite"></section>
<script type="application/json" id="graph-data">${json}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

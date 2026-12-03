// The Outline's Export section: one top-level heading and the blocks under it, cut as the writers'
// section option and the MCP section tool cut it (packages/text/section.js), as a doc of its own,
// titled by the heading, with each #link that leaves the section pointed back at the original doc.
// Plain functions, so the tests run them without a browser; the editor's doc is never changed.
import { toPlainText } from '@portable-doc/text';
import { sectionOf } from '../../packages/text/section.js';
import { anchors } from '../../packages/cli/anchors.js';
import { eachBlock } from '../../packages/cli/block-walk.js';
import { addresses } from '../../packages/cli/link-list.js';
import { TEXT_FORMATS } from '../../packages/cli/text-formats.js';
import { headingsOf } from './outline.js';
import { blocksOf } from './parse.js';
import { downloadOf, emailHtmlOf, nameOf, outputsOf, textTabsOf, writerRowsOf } from './outputs.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The top-level block a path (/blocks/2/..., or /2/... in a bare array) sits in.
const topOf = (path) => Number(/^(?:\/blocks)?\/([0-9]+)/.exec(path)?.[1] ?? -1);
// A #link's name, %-escapes decoded where they decode.
function nameOfHref(href) {
  try {
    return decodeURIComponent(href.slice(1));
  } catch {
    return href.slice(1);
  }
}
// An anchor as a #link: spaces, % and parentheses percent-encoded, as outline --markdown writes them.
const hash = (id) => `#${id.replace(/[\s%]/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))}`;

/** Can the heading at `path` (an Outline path) be exported: a heading among the doc's top-level blocks. */
export const isExportable = (path) => /^(?:\/blocks)?\/[0-9]+$/.test(path);

/**
 * The section the top-level heading at `path` starts as a doc of its own: { doc, from, to, links, notes },
 * or null when no top-level heading is there. The doc keeps `doc`'s other keys, is titled by the
 * heading's text (no title when it has none) and holds copies of the section's blocks. A #link in it
 * whose target (a heading anchor or block id of `doc`) is outside the section becomes
 * `./<file>#anchor` (the writers keep no bare file name), `file` the original doc's file name; with
 * no `file`, or one the section's own download would also take, it is left as it was, with a note.
 * A #link to a heading inside whose anchor changes in the new doc follows it.
 * `links` lists each rewrite: { path, from, to }, path into the new doc.
 */
export function sectionDoc(doc, path, file = null) {
  if (!isExportable(path)) return null;
  const all = blocksOf(doc);
  const textOf = (b) => toPlainText([b]).trim();
  const cut = sectionOf(all, `/blocks/${topOf(path)}`, textOf);
  if (cut.blocks.length === 0) return null;
  const from = cut.from;
  const to = from + cut.blocks.length;
  const inside = (p) => topOf(p) >= from && topOf(p) < to;
  // Every #name of the original: heading anchors first, then block ids; the first one wins.
  const heads = headingsOf(doc);
  const where = new Map();
  anchors(heads).forEach((name, i) => where.has(name) || where.set(name, { path: heads[i].path, heading: i }));
  eachBlock(all, (b, p) => void (typeof b.id === 'string' && b.id.trim() !== '' && !where.has(b.id) && where.set(b.id, { path: p })));
  const rest = isMap(doc) ? { ...doc } : {};
  delete rest.title;
  delete rest.blocks;
  const title = textOf(cut.blocks[0]).replace(/\s+/g, ' ');
  const out = { ...(title ? { title } : {}), ...rest, blocks: structuredClone(cut.blocks) };
  // The anchors the section's headings take in the new doc, by their index in the original's.
  const own = heads.map((h, i) => [i, h]).filter(([, h]) => inside(h.path));
  const renamed = new Map(anchors(own.map(([, h]) => h)).map((name, k) => [own[k][0], name]));
  const home = file !== null && file !== `${nameOf(out).slug}.json` ? file : null;
  const links = [];
  const notes = [];
  for (const a of addresses(out.blocks)) {
    if (!a.href.startsWith('#')) continue;
    const name = nameOfHref(a.href);
    const target = name === '' ? undefined : where.get(name);
    if (target === undefined) continue;
    let next = null;
    if (inside(target.path)) {
      const now = target.heading === undefined ? name : renamed.get(target.heading);
      if (now !== name) next = hash(now);
    } else if (home !== null) next = `./${home}${hash(name)}`;
    else notes.push(`${a.href} points outside the section and was left as it is: the original doc has no file name of its own to link to.`);
    if (next === null) continue;
    for (const set of a.sets) set(next);
    links.push({ path: a.path, from: a.href, to: next });
  }
  return { doc: out, from, to, links, notes };
}

/** The formats a section exports to, [name, label] each: JSON, HTML, then every text tab, as the Download button offers them. */
export const EXPORT_FORMATS = [['render', 'JSON'], ['html', 'HTML'], ...textTabsOf()];

/**
 * The file an export of `doc` (a section doc) in `format` saves: { name, type, text } as the
 * Download button writes the same tab for a whole doc (downloadOf), or null. `html` is the doc's
 * render, which needs the React renderer, so the page passes it in; `stylesheet` as for downloadOf.
 */
export function exportFileOf(format, doc, html = '', stylesheet = undefined, rows = TEXT_FORMATS) {
  const view = { html, ...outputsOf(doc), email: format === 'email' ? emailHtmlOf(doc) : '' };
  for (const row of writerRowsOf(rows)) if (row.name === format) view[row.name] = row.write(doc);
  return downloadOf(format, view, `${JSON.stringify(doc, null, 2)}\n`, stylesheet, doc, rows);
}

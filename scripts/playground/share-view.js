// A share link's view: what the writer was looking at, so a reviewer opens the same place. It rides
// in the URL fragment (never sent to a server) as `&view=pane:lint,format:markdown,block:/blocks/3,top:/blocks/5`
// after the other fields, before a `&slide-n`: the open output pane (Render or a list tab), the output
// format tab (HTML, Markdown, Text and the rest), the selected block's path and the block at the
// preview's top. Each part is checked on load: an unknown pane or format, or a path the doc no longer
// has, is left out, so the page opens as it would without it. Plain functions, for tests without a browser.
import { overCap } from './share.js';

const FIELD = '&view=';
// The output tabs that are not a format: the live render and the tabs that list the doc.
export const VIEW_PANES = ['render', 'changes', 'blocks', 'lint', 'check', 'readability'];
// A block path: /blocks/3, /blocks/2/items/0/blocks/1, at most eight steps deep.
const PATH = /^(\/[a-z]{1,20}\/(0|[1-9][0-9]{0,5})){1,8}$/;
const NAME = /^[a-z0-9-]{1,40}$/;

const known = (name, list) => (typeof name === 'string' && NAME.test(name) && list.includes(name) ? name : undefined);
const pathOf = (path) => (typeof path === 'string' && PATH.test(path) ? path : undefined);

/** `view` ({ pane, format, block, top }) with only its valid parts; `formats` the format tab ids the page has. */
export function cleanView(view, formats) {
  const out = { pane: known(view?.pane, VIEW_PANES), format: known(view?.format, formats), block: pathOf(view?.block), top: pathOf(view?.top) };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined));
}

/** The open output tab as a view's { pane } or { format }: a format tab is the format, any other tab the pane. */
export const tabView = (tab, formats) => (known(tab, formats) ? { format: tab } : { pane: known(tab, VIEW_PANES) });

/** The output tab a view opens: its pane, else its format, else Render. */
export const viewTab = (view) => view?.pane ?? view?.format ?? 'render';

// What a page opens on with no view, left out of the field so a link on the default view stays as it was.
const DEFAULTS = { pane: 'render', top: '/blocks/0' };

/** The field `view` adds to a hash, '' when it has nothing valid that differs from the defaults. */
export function viewField(view, formats) {
  const parts = Object.entries(cleanView(view, formats)).flatMap(([key, value]) => (DEFAULTS[key] === value ? [] : [`${key}:${value}`]));
  return parts.length ? `${FIELD}${parts.join(',')}` : '';
}

/**
 * `hash` with `view` as its last field, unless `include` is off or the whole link (`base`, the page's
 * address before the hash, then the hash) would pass `limit` characters: then the view is dropped first.
 */
export function withView(hash, view, { formats, include = true, base = '', limit = Infinity }) {
  const field = include ? viewField(view, formats) : '';
  if (!field || overCap(base.length + hash.length + field.length, limit)) return hash;
  return `${hash}${field}`;
}

/** A hash split into the rest and its view: { hash, view }, view null when it has none, else its valid parts. */
export function splitView(hash, formats) {
  const at = hash.lastIndexOf(FIELD);
  if (at === -1) return { hash, view: null };
  const view = {};
  for (const part of hash.slice(at + FIELD.length).split(',')) {
    const colon = part.indexOf(':');
    if (colon > 0) view[part.slice(0, colon)] = part.slice(colon + 1);
  }
  return { hash: hash.slice(0, at), view: cleanView(view, formats) };
}

/** `path` when `doc` still has a block there (an object with a type), else null. */
export function blockIn(doc, path) {
  if (!pathOf(path)) return null;
  let node = doc;
  for (const step of path.split('/').slice(1)) {
    if (node === null || typeof node !== 'object') return null;
    node = Array.isArray(node) ? (/^\d+$/.test(step) ? node[Number(step)] : undefined) : Object.hasOwn(node, step) ? node[step] : undefined;
  }
  return node && typeof node === 'object' && !Array.isArray(node) && typeof node.type === 'string' ? path : null;
}

/** The view's parts that still hold in `doc`: a block or top path gone since is dropped. */
export function viewIn(view, doc) {
  if (!view) return {};
  const { block, top, ...rest } = view;
  return { ...rest, ...(blockIn(doc, block) ? { block } : {}), ...(blockIn(doc, top) ? { top } : {}) };
}

/** The top-level index of a /blocks/n path, or null. */
export const topIndexOf = (path) => {
  const m = /^\/blocks\/(\d+)/.exec(path ?? '');
  return m ? Number(m[1]) : null;
};

// SPDX-License-Identifier: Apache-2.0
// `portable-doc new --save-template NAME --from DOC`: a doc a team got right (a runbook, an RFC) as a
// template for `new --template NAME`: its headings kept with their words, every other block kept as its
// type with its words swapped for a short hint (or kept, keepWords), block ids, meta.date, meta.author
// and checklist ticks taken out, and the named values written as {{name}} in the title, meta and headings.

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isBlock = (v) => isMap(v) && typeof v.type === 'string';
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** A link to another doc: an address with no scheme that is not only #anchor. */
const docHref = (href) => typeof href === 'string' && href !== '' && !href.startsWith('#') && !SCHEME.test(href);
const plain = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n?.value === 'string' ? n.value : plain(n?.children ?? n?.content))).join('') : '');
const CODE = new Set(['code', 'terminal', 'diff', 'equation', 'diagram']);

/** The links to other docs in an inline run, link nodes and text with a link mark both, as they were. */
function docLinks(nodes, out = []) {
  if (!Array.isArray(nodes)) return out;
  for (const n of nodes) {
    if (!isMap(n)) continue;
    if (n.type === 'link' && docHref(n.href)) out.push(n);
    else if (Array.isArray(n.marks) && n.marks.some((m) => m?.type === 'link' && docHref(m.href))) out.push(n);
    else docLinks(n.children ?? n.content, out);
  }
  return out;
}

/** An inline run as the hint, then each link to another doc it held. */
function hinted(nodes, hint) {
  const run = [{ type: 'text', value: hint }];
  for (const link of docLinks(nodes)) run.push({ type: 'text', value: ' ' }, link);
  return run;
}

/** A table cell, row or value emptied: strings to "", arrays to [], a map's values each (its type kept). */
function emptied(v) {
  if (typeof v === 'string' || typeof v === 'number') return '';
  if (Array.isArray(v)) return [];
  return isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' ? x : emptied(x)])) : v;
}

/**
 * `doc` as a team template: { doc, kept: { headings, blocks }, removed: { ids, checks, meta } }. A block's
 * text becomes a hint naming the heading it sits under ([Write the problem here]) when `english`, else
 * an empty run; `placeholders` maps a {{name}} to the words it replaces in the title, meta and headings.
 */
export function toTemplate(doc, { keepWords = false, placeholders = new Map(), english = false } = {}) {
  const kept = { headings: 0, blocks: 0 };
  const removed = { ids: 0, checks: 0, meta: [] };
  let under = '';
  const hint = () => (english ? `[Write ${under ? `the ${under.toLowerCase()}` : 'it'} here]` : '');
  // Longest value first, so a value inside another (a name in the title) does not split it.
  const swaps = [...placeholders].sort((a, b) => b[1].length - a[1].length);
  const swapped = (s) => swaps.reduce((t, [name, value]) => t.split(value).join(`{{${name}}}`), s);
  const named = (v) => (typeof v === 'string' ? swapped(v) : Array.isArray(v) ? v.map(named) : isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' || k === 'href' ? x : named(x)])) : v);

  function words(v) {
    if (keepWords) return v;
    if (typeof v === 'string') return hint();
    return Array.isArray(v) ? hinted(v, hint()) : v;
  }

  function item(it) {
    if (typeof it === 'string' || typeof it === 'number') return keepWords ? it : hint();
    if (Array.isArray(it)) return words(it);
    if (!isMap(it)) return it;
    const out = {};
    for (const [k, v] of Object.entries(it)) {
      if (k === 'id') removed.ids++;
      else if (k === 'checked') (v === true && removed.checks++), (out.checked = false);
      else if (k === 'content' || k === 'text') out[k] = words(v);
      else if (k === 'children') out[k] = blocks(v);
      else out[k] = v;
    }
    return out;
  }

  function block(b) {
    const out = {};
    if (b.type === 'heading') {
      kept.headings++;
      for (const [k, v] of Object.entries(b)) if (k === 'id') removed.ids++; else out[k] = k === 'content' || k === 'text' ? named(v) : v;
      under = (b.level ?? 1) > 1 ? plain(b.content).trim() || (typeof b.text === 'string' ? b.text.trim() : '') : '';
      return out;
    }
    kept.blocks++;
    for (const [k, v] of Object.entries(b)) {
      if (k === 'id') removed.ids++;
      else if (k === 'checked') (v === true && removed.checks++), (out.checked = false);
      else if (CODE.has(b.type) && ['value', 'code', 'text', 'content'].includes(k) && !keepWords) out[k] = typeof v === 'string' ? '' : [];
      else if (k === 'content' || k === 'text') out[k] = words(v);
      else if (k === 'items' && Array.isArray(v)) out[k] = v.map(item);
      else if (k === 'rows' && Array.isArray(v) && !keepWords) out[k] = v.map((row, i) => (i === 0 && b.header === true ? row : Array.isArray(row) ? row.map(emptied) : emptied(row)));
      else if (Array.isArray(v) && v.some(isBlock)) out[k] = blocks(v);
      else if (isMap(v) && Object.values(v).some((x) => Array.isArray(x) && x.some(isBlock))) out[k] = Object.fromEntries(Object.entries(v).map(([s, x]) => [s, Array.isArray(x) && x.some(isBlock) ? blocks(x) : x]));
      else out[k] = v;
    }
    return out;
  }

  function blocks(list) {
    return list.map((b) => (isBlock(b) ? block(b) : b));
  }

  const made = {};
  for (const [k, v] of Object.entries(doc)) {
    if (k === 'title') made.title = named(v);
    else if (k === 'meta' && isMap(v)) {
      const meta = {};
      for (const [key, value] of Object.entries(v)) {
        if ((key === 'date' || key === 'author') && !placeholders.has(key)) removed.meta.push(`meta.${key}`);
        else meta[key] = placeholders.has(key) && typeof value === 'string' ? `{{${key}}}` : named(value);
      }
      if (Object.keys(meta).length) made.meta = meta;
    } else if (k === 'blocks' && Array.isArray(v)) made.blocks = blocks(v);
    else made[k] = v;
  }
  return { doc: made, kept, removed };
}

/** The words each named placeholder stands for in `doc`: the title for title, else meta.NAME; { values } or { missing } naming the first with none. */
export function placeholderValues(doc, names) {
  const values = new Map();
  for (const name of names) {
    const value = name === 'title' ? doc?.title : doc?.meta?.[name];
    if (typeof value !== 'string' || value.trim() === '') return { missing: name };
    values.set(name, value);
  }
  return { values };
}

/** One summary line for a saved template. */
export function savedLine(file, { kept, removed }, { keepWords, names }) {
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const gone = [plural(removed.ids, 'id'), plural(removed.checks, 'checked item'), ...removed.meta];
  const marks = names.length ? `; placeholders ${names.map((n) => `{{${n}}}`).join(', ')}` : '';
  return `${file}: kept ${plural(kept.headings, 'heading')} and ${plural(kept.blocks, 'block')}${keepWords ? ' with their words' : ' as hints'}; removed ${gone.join(', ')}${marks}\n`;
}

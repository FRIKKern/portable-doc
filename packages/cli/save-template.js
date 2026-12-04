// SPDX-License-Identifier: Apache-2.0
// `portable-doc new --save-template NAME --from DOC`: a doc as a team template for `new --template NAME`.
// Every heading keeps its words; every other block keeps its type with its words replaced by a hint
// (unless --keep-words); ids, meta.date, meta.author and checklist ticks go; links to other docs stay;
// each --placeholders name becomes {{name}} where its value appears in the title, meta and headings.

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const plain = (nodes) => (Array.isArray(nodes) ? nodes.map((n) => (typeof n === 'string' ? n : typeof n?.value === 'string' ? n.value : plain(n?.content))).join('') : '');
const isDocHref = (href) => typeof href === 'string' && href !== '' && !href.startsWith('#') && !/^[a-z][a-z0-9+.-]*:/i.test(href);
/** The inline nodes in `nodes` that link to another doc, kept as they are. */
const docLinks = (nodes) => (Array.isArray(nodes) ? nodes.filter((n) => isMap(n) && Array.isArray(n.marks) && n.marks.some((m) => m?.type === 'link' && isDocHref(m.href))) : []);

/** `nodes` (inline words) emptied to `hint`, keeping links to other docs after it. */
function emptied(nodes, hint) {
  const links = docLinks(nodes);
  if (!links.length) return hint ? [{ type: 'text', value: hint }] : [];
  return hint ? [{ type: 'text', value: `${hint} ` }, ...links] : links;
}

/** A table cell emptied: a string cell to '', an inline one to its doc links. */
const cell = (c) => (typeof c === 'string' ? '' : Array.isArray(c) ? emptied(c, '') : c);

/**
 * `doc` as a template: { template, kept: { headings, blocks }, removed: { ids, meta: [keys], checks, emptied }, placeholders },
 * or { missing } naming a placeholder whose value the title and meta do not hold.
 */
export function saveTemplate(doc, { keepWords = false, placeholders = [] } = {}) {
  const english = typeof doc.meta?.lang === 'string' && /^en\b/i.test(doc.meta.lang);
  const counts = { headings: 0, blocks: 0, ids: 0, checks: 0, emptied: 0 };
  let section = '';
  const hint = () => (english ? `[Write ${section ? `the ${section.toLowerCase()}` : 'this'} here]` : '');

  const item = (it) => {
    if (Array.isArray(it)) return keepWords ? it : emptied(it, hint());
    if (!isMap(it)) return it;
    const out = { ...it };
    if (out.checked === true) (out.checked = false), counts.checks++;
    if (!keepWords && Array.isArray(out.content)) out.content = emptied(out.content, hint());
    if (Array.isArray(out.items)) out.items = out.items.map(item);
    if (Array.isArray(out.blocks)) out.blocks = out.blocks.map(block);
    return out;
  };

  function block(b) {
    if (!isMap(b)) return b;
    const out = { ...b };
    if ('id' in out) delete out.id, counts.ids++;
    if (b.type === 'heading') {
      counts.headings++;
      section = plain(b.content).trim() || (typeof b.text === 'string' ? b.text.trim() : '');
      return out;
    }
    counts.blocks++;
    if (b.type === 'toc') delete out.items;
    let changed = false;
    if (!keepWords) {
      if (Array.isArray(out.content)) (out.content = emptied(out.content, hint())), (changed = true);
      if (typeof out.code === 'string' && out.code !== '') (out.code = ''), (changed = true);
      if (Array.isArray(out.rows)) (out.rows = out.rows.map((row) => (Array.isArray(row) ? row.map(cell) : row))), (changed = true);
      if (Array.isArray(out.head)) (out.head = out.head.map(cell)), (changed = true);
    }
    if (Array.isArray(out.items)) {
      out.items = out.items.map(item);
      changed ||= !keepWords;
    }
    for (const key of ['blocks', 'children']) if (Array.isArray(out[key])) out[key] = out[key].map(block);
    if (changed) counts.emptied++;
    return out;
  }

  const template = { title: doc.title, ...(isMap(doc.meta) ? { meta: { ...doc.meta } } : {}), blocks: (doc.blocks ?? []).map(block) };
  const removedMeta = [];
  for (const key of ['date', 'author', 'authors']) if (template.meta && key in template.meta) delete template.meta[key], removedMeta.push(`meta.${key}`);

  // Each named value to {{name}}, the longest value first so one inside another is not split.
  const values = [];
  for (const name of placeholders) {
    const value = name === 'title' ? doc.title : doc.meta?.[name];
    if (typeof value !== 'string' || value.trim() === '') return { missing: name };
    values.push([name, value]);
  }
  values.sort((a, b) => b[1].length - a[1].length);
  const fill = (s) => values.reduce((t, [name, value]) => t.split(value).join(`{{${name}}}`), s);
  if (typeof template.title === 'string') template.title = fill(template.title);
  if (template.meta) for (const [key, v] of Object.entries(template.meta)) if (typeof v === 'string') template.meta[key] = fill(v);
  for (const [name] of values) if (name !== 'title' && isMap(doc.meta) && name in doc.meta) template.meta[name] = `{{${name}}}`;
  const fillHeadings = (blocks) => {
    for (const b of blocks) {
      if (!isMap(b)) continue;
      if (b.type === 'heading' && Array.isArray(b.content)) b.content = b.content.map((n) => (isMap(n) && typeof n.value === 'string' ? { ...n, value: fill(n.value) } : n));
      for (const key of ['blocks', 'children']) if (Array.isArray(b[key])) fillHeadings(b[key]);
    }
  };
  if (values.length) fillHeadings(template.blocks);
  if (template.meta && !Object.keys(template.meta).length) delete template.meta;

  return {
    template,
    kept: { headings: counts.headings, blocks: counts.blocks },
    removed: { ids: counts.ids, meta: removedMeta, checks: counts.checks, emptied: counts.emptied },
    placeholders: placeholders.map((n) => `{{${n}}}`),
  };
}

const n = (count, one) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** The one summary line new prints for a saved template at `where`. */
export function summaryLine(where, { kept, removed, placeholders }, keepWords) {
  const gone = [n(removed.ids, 'id'), ...removed.meta, n(removed.checks, 'check')];
  const words = keepWords ? 'kept the words' : `emptied the words of ${n(removed.emptied, 'block')}`;
  return `${where}: kept ${n(kept.headings, 'heading')} and ${n(kept.blocks, 'other block')}; ${words}; removed ${gone.join(', ')}; placeholders ${placeholders.length ? placeholders.join(', ') : 'none'}`;
}

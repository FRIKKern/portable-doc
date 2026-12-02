// SPDX-License-Identifier: Apache-2.0
// fromWikitext: a MediaWiki page's wikitext (MediaWiki, Fandom and many company wikis export it)
// as a doc. Headings, '' and ''' marks, [[wikilinks]] (so links --check and graph read an imported
// wiki), File: images, external links, * # ; : lists, {| tables |}, <ref> footnotes, code and
// dividers read as their blocks; a template {{…}} keeps its name and plain arguments as text, one
// notice per name; [[Category:…]] links become meta.tags. Never throws.

import { MAX_DEPTH } from '@portable-doc/validate';
import { numberText } from './number-text.js';
import { safeUrl, str } from './util.js';

/** The code of the notice that a template was kept as its name and arguments in text. */
export const TEMPLATE_KEPT_AS_TEXT = 'template_kept_as_text';

const text = (value) => ({ type: 'text', value });
const at = (n) => `/blocks/${numberText(n)}`;
const HELD = /\uE000(\d+)\uE001/g;
const LONE = /^\uE000(\d+)\uE001$/;
// Pieces read before the lines: comments (dropped), <nowiki>, code tags and refs, each held as a
// mark the lines cannot break. Self-closing refs before paired ones, so <ref name=a/> is not opened.
const PROTECT = /<!--[\s\S]*?(?:-->|$)|<nowiki\s*>([\s\S]*?)<\/nowiki\s*>|<nowiki\s*\/>|<(syntaxhighlight|source|pre)\b([^>]*)>([\s\S]*?)<\/\2\s*>|<ref\b([^>]*?)\/>|<ref\b([^>]*)>([\s\S]*?)<\/ref\s*>/gi;
const CATEGORY = /\[\[\s*Category\s*:\s*([^\]|]*?)\s*(?:\|[^\]]*)?\]\]/gi;
const TOKEN = /\uE000(\d+)\uE001|('{2,})|(\[\[)|\[((?:https?:|ftp:|mailto:|\/\/)[^\s\]]*)(?:[ \t]+([^\]]*))?\]|((?:https?|ftp):\/\/[^\s<>[\]"{}|]+)|<(code|tt)\b[^>]*>([\s\S]*?)<\/\7\s*>|<(\/?)(b|strong|i|em|s|del|strike)\s*>|<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>|&(#\d+|#x[0-9a-f]+|[a-z]+);/gi;
const ENTITIES = { nbsp: '\u00a0', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—' };
const IMAGE_OPTION = /^(?:frameless|border|left|right|center|centre|none|baseline|sub|super|top|text-top|middle|bottom|text-bottom|upright(?:=.*)?|\d*x?\d+px|(?:link|page|class|lang|loop|start|end)=.*)$/i;
const CELL_ATTRS = /^\s*[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s|]+)(?:\s+[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s|]+))*\s*\|(?!\|)/i;
const attrOf = (attrs, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s/>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]).trim() : '';
};

// Each `open` in `s` to its matching `close`, as a stack pairs them, in one pass.
function pairs(s, open, close) {
  const out = new Map();
  const stack = [];
  for (let i = 0; i < s.length - 1; i++) {
    if (s.startsWith(open, i)) stack.push(i++);
    else if (s.startsWith(close, i) && stack.length) out.set(stack.pop(), i++);
  }
  return out;
}

// `s` cut at each | outside [[ ]] and {{ }}.
function splitTop(s) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === '[[' || two === '{{') (depth++, i++);
    else if ((two === ']]' || two === '}}') && depth) (depth--, i++);
    else if (s[i] === '|' && !depth) (parts.push(s.slice(from, i)), (from = i + 1));
  }
  parts.push(s.slice(from));
  return parts;
}

const hold = (ctx, h) => `\uE000${numberText(ctx.holds.push(h) - 1)}\uE001`;

function protect(s, ctx) {
  return s.replace(PROTECT, (m, nowiki, tag, attrs, code, lone, attrs2, ref) => {
    if (nowiki !== undefined) return hold(ctx, { kind: 'text', value: nowiki });
    if (tag !== undefined) {
      const value = code.replace(/^\n/, '').replace(/\s+$/, '');
      return hold(ctx, { kind: 'code', value, lang: tag.toLowerCase() === 'pre' ? '' : attrOf(attrs, 'lang') });
    }
    if (lone === undefined && ref === undefined) return '';
    // A named ref keeps the number it first had; its text is the one place it is given.
    const name = attrOf(lone ?? attrs2, 'name');
    let n = name ? ctx.named.get(name) : undefined;
    if (n === undefined) {
      n = ctx.notes.push({ src: '' });
      if (name) ctx.named.set(name, n);
    }
    if (ref !== undefined && ctx.notes[n - 1].src === '') ctx.notes[n - 1].src = ref;
    return hold(ctx, { kind: 'ref', n });
  });
}

// Each top-level {{…}} as a held mark: its name and its plain arguments, nested ones first.
function templates(s, ctx) {
  const match = pairs(s, '{{', '}}');
  const walk = (from, to, level) => {
    let out = '';
    let i = from;
    while (i < to) {
      const j = s.indexOf('{{', i);
      if (j === -1 || j >= to) return out + s.slice(i, to);
      const end = match.get(j);
      if (end === undefined || end + 2 > to || level >= MAX_DEPTH) {
        out += s.slice(i, j + 2);
        i = j + 2;
        continue;
      }
      out += s.slice(i, j) + template(walk(j + 2, end, level + 1), ctx);
      i = end + 2;
    }
    return out;
  };
  return walk(0, s.length, 0);
}

function template(inner, ctx) {
  const names = [];
  const sub = { ...ctx, seen: (ns) => ns.forEach((n) => names.push(n)) };
  const parts = splitTop(inner);
  const name = plain(parts[0], sub);
  if (/^(?:reflist|references)$/i.test(name)) return hold(ctx, { kind: 'refs' });
  if (name === '') return '';
  names.unshift(name);
  const args = parts.slice(1).map((a) => plain(a, sub)).filter(Boolean);
  return hold(ctx, { kind: 'template', value: args.length ? `${name} (${args.join('; ')})` : name, names });
}

// A held mark's text, as written: code and nowiki as typed, a ref its [n], a template its text.
function restore(s, ctx) {
  return s.replace(HELD, (m, i) => {
    const h = ctx.holds[Number(i)];
    if (h.kind === 'template') ctx.seen(h.names);
    return h.kind === 'ref' ? `[${numberText(h.n)}]` : h.kind === 'refs' ? '' : h.value;
  });
}

// Adjacent text joined, empty text dropped.
function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.type === 'text' && n.value === '') continue;
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') out[out.length - 1] = text(last.value + n.value);
    else out.push(n);
  }
  return out;
}

const flat = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : flat(n.children ?? []))).join('');
const plain = (s, ctx) => flat(inline(s, ctx)).replace(/\s+/g, ' ').trim();

// [[File:x.png|thumb|alt=…|caption]]: its source, whether framed (thumb or frame), alt and caption.
function fileOf(inner, ctx) {
  const parts = splitTop(inner);
  const src = parts[0].replace(/^\s*:?\s*(?:File|Image)\s*:\s*/i, '').trim();
  let framed = false;
  let alt = '';
  let caption = '';
  for (const p of parts.slice(1).map((x) => x.trim())) {
    if (/^(?:thumb|thumbnail|frame|framed)$/i.test(p) || /^thumb(?:nail)?=/i.test(p)) framed = true;
    else if (/^alt=/i.test(p)) alt = plain(p.slice(4), ctx);
    else if (!IMAGE_OPTION.test(p)) caption = plain(p, ctx);
  }
  return { src, framed, alt, caption };
}

function imageBlock({ src, framed, alt, caption }) {
  const said = alt || caption;
  const image = { type: 'image', src, ...(said ? { alt: said } : {}) };
  return framed && caption ? { type: 'figure', child: image, caption } : image;
}

const isFile = (inner) => /^\s*(?:File|Image)\s*:/i.test(inner);

/** A line's inline content: marks, links, wikilinks, code and held marks; past MAX_DEPTH calls inside one another, its text. */
function inline(s, ctx) {
  if (ctx.calls.n >= MAX_DEPTH) return s ? [text(s)] : [];
  ctx.calls.n++;
  try {
    return readInline(s, ctx);
  } finally {
    ctx.calls.n--;
  }
}

function readInline(s, ctx) {
  const leaves = [];
  const style = { b: false, i: false, s: false };
  const put = (node) => leaves.push({ node, b: style.b, i: style.i, s: style.s });
  const words = (t) => t && put(text(t));
  const links = pairs(s, '[[', ']]');
  const re = new RegExp(TOKEN.source, 'gi');
  let from = 0;
  let m;
  while ((m = re.exec(s))) {
    words(s.slice(from, m.index));
    from = re.lastIndex;
    if (m[1] !== undefined) {
      const h = ctx.holds[Number(m[1])];
      if (h.kind === 'code') put({ type: 'code', value: h.value });
      else words(restore(m[0], ctx));
    } else if (m[2]) {
      let n = m[2].length;
      if (n === 4 || n > 5) {
        words("'".repeat(n === 4 ? 1 : n - 5));
        n = n === 4 ? 3 : 5;
      }
      if (n !== 3) style.i = !style.i;
      if (n !== 2) style.b = !style.b;
    } else if (m[3]) {
      const end = links.get(m.index);
      if (end === undefined) {
        words('[[');
        continue;
      }
      const inner = s.slice(m.index + 2, end);
      // [[Page]]s: letters right after the link are its words too.
      const tail = /^[a-z]*/.exec(s.slice(end + 2, end + 66))[0];
      re.lastIndex = from = end + 2 + tail.length;
      if (isFile(inner)) {
        const f = fileOf(inner, ctx);
        const href = safeUrl(f.src);
        if (href) put({ type: 'link', href, children: [text(f.caption || f.alt || f.src)] });
        else words(f.caption || f.alt || f.src);
        continue;
      }
      const [target, ...rest] = splitTop(inner.replace(/^\s*:/, ''));
      const label = rest.length ? plain(rest.join('|'), ctx) : '';
      const page = plain(target, ctx);
      if (page === '') words(`[[${inner}]]`);
      else put({ type: 'wikilink', target: page, children: [text((label || page) + tail)] });
    } else if (m[4] !== undefined || m[6] !== undefined) {
      let url = m[4] ?? m[6];
      if (m[6] !== undefined) {
        const cut = /[.,;:!?)'"]+$/.exec(url);
        if (cut) (url = url.slice(0, cut.index), (re.lastIndex = from -= cut[0].length));
      }
      const href = safeUrl(url.startsWith('//') ? `https:${url}` : url);
      const label = m[5] ? plain(m[5], ctx) : url;
      if (href) put({ type: 'link', href, children: [text(label || url)] });
      else words(m[0]);
    } else if (m[7]) put({ type: 'code', value: restore(m[8], ctx) });
    else if (m[10]) {
      const key = { b: 'b', strong: 'b', i: 'i', em: 'i' }[m[10].toLowerCase()] ?? 's';
      style[key] = m[9] !== '/';
    } else if (m[11]) {
      const e = m[11].toLowerCase();
      const code = e[0] === '#' ? Number(e[1] === 'x' ? `0${e.slice(1)}` : e.slice(1)) : NaN;
      words(Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ENTITIES[e] ?? m[0]);
    } else if (/^<br\b/i.test(m[0])) words('\n');
  }
  words(s.slice(from));
  return wrap(leaves);
}

// Leaves of one style run as one mark node over them: strong over em over strikethrough.
function wrap(leaves) {
  const out = [];
  for (let k = 0; k < leaves.length; ) {
    const { b, i, s } = leaves[k];
    const run = [];
    while (k < leaves.length && leaves[k].b === b && leaves[k].i === i && leaves[k].s === s) run.push(leaves[k++].node);
    let nodes = merge(run);
    if (nodes.length && s) nodes = [{ type: 'strikethrough', children: nodes }];
    if (nodes.length && i) nodes = [{ type: 'em', children: nodes }];
    if (nodes.length && b) nodes = [{ type: 'strong', children: nodes }];
    for (const n of nodes) out.push(n);
  }
  return merge(out);
}

// The : that ends a ; term, outside [[ ]] and not a URL's.
function defCut(s) {
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    if (s.startsWith('[[', k)) depth++;
    else if (s.startsWith(']]', k) && depth) depth--;
    else if (s[k] === ':' && !depth && !s.startsWith('//', k + 1)) return k;
  }
  return -1;
}

const kindOf = (c) => (c === '#' || c === '*' ? c : ':');

// Entries ({ m: markers, content }) whose markers are longer than `level`, as lists at that level.
function listsOf(entries, level) {
  const lists = [];
  let k = 0;
  while (k < entries.length) {
    const kind = kindOf(entries[k].m[level]);
    const items = [];
    while (k < entries.length && kindOf(entries[k].m[level]) === kind) {
      let content = [];
      if (entries[k].m.length === level + 1) content = entries[k++].content;
      const start = k;
      while (k < entries.length && entries[k].m.length > level + 1 && kindOf(entries[k].m[level]) === kind) k++;
      const children = start < k ? listsOf(entries.slice(start, k), level + 1) : [];
      if (children.length) items.push({ content, children });
      else if (content.length) items.push(content);
    }
    if (items.length) lists.push({ type: 'list', ordered: kind === '#', items });
  }
  return lists;
}

function list(lines, ctx) {
  const entries = [];
  for (const l of lines) {
    const [, marks, rest] = /^([*#;:]+)[ \t]*(.*)$/.exec(l);
    const m = marks.slice(0, MAX_DEPTH / 2);
    const last = entries.at(-1);
    if (m.at(-1) === ';') {
      const cut = defCut(rest);
      const term = inline((cut === -1 ? rest : rest.slice(0, cut)).trim(), ctx);
      const def = cut === -1 ? [] : inline(rest.slice(cut + 1).trim(), ctx);
      const bold = term.length ? [{ type: 'strong', children: term }] : [];
      entries.push({ m, content: merge(bold.concat(bold.length && def.length ? [text(' ')] : [], def)), open: cut === -1 });
    } else if (m.at(-1) === ':' && last?.open && last.m.slice(0, -1) === m.slice(0, -1)) {
      last.content = merge(last.content.concat([text(' ')], inline(rest.trim(), ctx)));
      last.open = false;
    } else entries.push({ m, content: inline(rest.trim(), ctx) });
  }
  return listsOf(entries, 0);
}

function table(lines, ctx) {
  const rows = [];
  const captions = [];
  let row = null;
  const cells = (t, head) => {
    if (!row) rows.push((row = []));
    for (const c of t.split(head ? /!!|\|\|/ : /\|\|/)) row.push({ head, src: c.replace(CELL_ATTRS, '') });
  };
  for (const line of lines) {
    const t = line.trim();
    if (t.startsWith('{|') || t.startsWith('|}')) continue;
    if (t.startsWith('|+')) captions.push(t.slice(2).replace(CELL_ATTRS, ''));
    else if (t.startsWith('|-')) row = null;
    else if (t.startsWith('!')) cells(t.slice(1), true);
    else if (t.startsWith('|')) cells(t.slice(1), false);
    else if (t && row?.length) row.at(-1).src += ` ${t}`;
  }
  const read = (r) => r.map((c) => inline(c.src.trim(), ctx));
  const full = rows.filter((r) => r.length);
  const headed = full.length > 0 && full[0].every((c) => c.head);
  const out = captions.map((c) => ({ type: 'paragraph', content: inline(c.trim(), ctx) })).filter((p) => p.content.length);
  if (full.length) out.push({ type: 'table', ...(headed ? { head: read(full[0]) } : {}), rows: full.slice(headed ? 1 : 0).map(read) });
  return out;
}

function footnotes(ctx) {
  if (ctx.placed || !ctx.notes.length) return;
  ctx.placed = true;
  ctx.at = at(ctx.blocks.length);
  const notes = ctx.notes.map((n) => ({ text: plain(templates(protect(n.src, ctx), ctx), ctx) }));
  ctx.blocks.push({ type: 'footnote', notes });
}

const HEADING = /^(={1,6})(.+?)(={1,6})[ \t]*$/;
const REFS = /^<references\b[^>]*?(\/?)>(?:.*<\/references\s*>)?$/i;

function blocksOf(src, ctx) {
  const out = ctx.blocks;
  const lines = src.split('\n');
  let para = [];
  const add = (b) => {
    ctx.at = at(out.length);
    const got = b();
    for (const x of Array.isArray(got) ? got : [got]) out.push(x);
  };
  const flush = () => {
    if (!para.length) return;
    const said = para;
    para = [];
    // A paragraph that is one [[File:…]] is an image, or a figure when framed with a caption.
    const one = said.length === 1 ? said[0].trim() : '';
    if (one.startsWith('[[') && pairs(one, '[[', ']]').get(0) === one.length - 2 && isFile(one.slice(2, -2))) return add(() => imageBlock(fileOf(one.slice(2, -2), ctx)));
    add(() => {
      const content = merge(said.flatMap((l, k) => (k ? [text(' ')] : []).concat(inline(l.trim(), ctx))));
      return content.length ? { type: 'paragraph', content } : [];
    });
  };
  // The lines from `i` on that `ok` takes, and the index of the last.
  const run = (i, ok) => {
    let j = i;
    while (j < lines.length && ok(lines[j])) j++;
    return [lines.slice(i, j), j - 1];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    const held = LONE.exec(t);
    const h = held ? ctx.holds[Number(held[1])] : null;
    const refs = REFS.exec(t);
    let m;
    if (t === '') flush();
    else if (h?.kind === 'code') (flush(), add(() => (h.lang ? { type: 'code', value: h.value, lang: h.lang } : { type: 'code', value: h.value })));
    else if (h?.kind === 'refs' || refs) {
      flush();
      footnotes(ctx);
      // <references>…</references> around list-defined refs: their text is read already.
      if (refs && refs[1] !== '/' && !/<\/references/i.test(t)) {
        while (i + 1 < lines.length && !/^\s*<\/references\s*>/i.test(lines[i + 1])) i++;
        i++;
      }
    } else if ((m = HEADING.exec(line))) {
      flush();
      const level = Math.min(m[1].length, m[3].length);
      const said = '='.repeat(m[1].length - level) + m[2] + '='.repeat(m[3].length - level);
      add(() => {
        const content = inline(said.trim(), ctx);
        return content.length ? { type: 'heading', level, content } : [];
      });
    } else if (/^-{4,}\s*$/.test(line)) (flush(), add(() => ({ type: 'divider' })));
    else if (t === '__TOC__') (flush(), add(() => ({ type: 'toc' })));
    else if (t.startsWith('{|')) {
      flush();
      // To the |} that closes it; a table inside keeps its cells' words in this one's.
      let open = 0;
      let j = i;
      for (; j < lines.length; j++) {
        const lt = lines[j].trim();
        if (lt.startsWith('{|')) open++;
        else if (lt.startsWith('|}') && --open === 0) break;
      }
      const body = lines.slice(i, j + 1);
      i = j;
      add(() => table(body, ctx));
    } else if (/^[*#;:]/.test(line)) {
      flush();
      const [body, end] = run(i, (l) => /^[*#;:]/.test(l));
      i = end;
      add(() => list(body, ctx));
    } else if (line[0] === ' ') {
      flush();
      const [body, end] = run(i, (l) => l[0] === ' ' && l.trim() !== '');
      i = end;
      add(() => ({ type: 'code', value: body.map((l) => restore(l.slice(1), ctx)).join('\n') }));
    } else para.push(line.replace(/__TOC__/g, ''));
  }
  flush();
}

/**
 * MediaWiki wikitext as { doc, notices }: doc's blocks pass validate; its title is the page's one
 * level-1 (= Title =) heading when it has just one; meta.tags its [[Category:…]] names. One
 * template_kept_as_text notice per template name, at the block that first holds it. Never throws.
 */
export function fromWikitext(wikitext) {
  const notices = [];
  const noticed = new Set();
  const ctx = { holds: [], notes: [], named: new Map(), blocks: [], at: '/blocks/0', placed: false, calls: { n: 0 } };
  ctx.seen = (names) => {
    for (const name of names) {
      if (noticed.has(name)) continue;
      noticed.add(name);
      notices.push({ code: TEMPLATE_KEPT_AS_TEXT, path: ctx.at, name, fix: `write what {{${name}}} shows as blocks` });
    }
  };
  const tags = [];
  let s = protect(str(wikitext).replace(/\r\n?/g, '\n').replace(/[\uE000\uE001]/g, ''), ctx);
  s = s.replace(CATEGORY, (m, name) => {
    if (name && !tags.includes(name)) tags.push(name);
    return '';
  });
  s = templates(s, ctx).replace(/__([A-Z]+)__/g, (m, w) => (w === 'TOC' ? m : ''));
  blocksOf(s, ctx);
  footnotes(ctx);
  const h1 = ctx.blocks.filter((b) => b.type === 'heading' && b.level === 1);
  const title = h1.length === 1 ? flat(h1[0].content).trim() : '';
  const doc = { ...(title ? { title } : {}), ...(tags.length ? { meta: { tags } } : {}), blocks: ctx.blocks };
  return { doc, notices };
}

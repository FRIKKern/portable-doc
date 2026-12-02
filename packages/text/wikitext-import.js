// SPDX-License-Identifier: Apache-2.0
// fromWikitext: a MediaWiki page's wikitext as a doc. Read line by line:
//   = to ======                       headings, level from the = count; a lone = Title = is the doc's title
//   '' ''' '''''                      italic, bold, both
//   [[Page]] [[Page|words]]           wikilinks; [[File:x.png|thumb|caption]] an image or figure
//   [https://x words], bare URLs      links
//   * # *# ; :                        lists nested by marker count; ;term : text as a bold term then text
//   {| |- ! !! | || |}                tables, a first row of ! cells the head
//   <ref>…</ref>, <references/>       [n] markers and one footnote block where <references/> stands
//   <syntaxhighlight lang>, <source>  code with lang; <pre> and leading-space lines code
//   <nowiki>, ----, __TOC__           literal text, a divider, a toc block
// A template {{…}} keeps its name and plain arguments as text, one notice per name;
// [[Category:X]] goes to meta.tags. Comments are dropped. Never throws.

import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const HEADING = /^(={1,6})(.+?)(={1,6})[ \t]*$/;
const CODE_TAG = /^[ \t]*<(syntaxhighlight|source|pre)\b([^>]*)>(.*)$/i;
const REFERENCES = /^[ \t]*(?:<references\b[^>]*\/>|<references\b[^>]*>.*<\/references>|\{\{\s*reflist\b[^}]*\}\})[ \t]*$/i;
const FILE = /^(?:file|image):/i;
const FILE_OPTION = /^(?:thumb|thumbnail|frame|framed|frameless|border|left|right|center|centre|none|upright(?:=.*)?|baseline|middle|sub|super|top|text-top|bottom|text-bottom|\d*(?:x\d+)?px|link=.*|page=.*|class=.*|lang=.*)$/i;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '\u2013', mdash: '\u2014' };
const entities = (s) => s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

function merge(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type !== 'text' || n.value !== '') out.push(n);
  }
  return out;
}
/** Nodes with runs of space made one and the ends trimmed. */
function tidy(nodes) {
  const out = merge(nodes).map((n) => (n.type === 'text' ? text(n.value.replace(/[ \t\n]+/g, ' ')) : n));
  if (out[0]?.type === 'text') out[0].value = out[0].value.trimStart();
  if (out.at(-1)?.type === 'text') out.at(-1).value = out.at(-1).value.trimEnd();
  return out.filter((n) => n.type !== 'text' || n.value !== '');
}
const plainOf = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plainOf(n.children ?? []))).join('');

/** The index just past the `close` matching the `open` at s[i], nesting counted, or -1. */
function closeOf(s, i, open, close) {
  let depth = 0;
  for (let k = i; k < s.length - 1; k++) {
    if (s.startsWith(open, k)) [depth, k] = [depth + 1, k + 1];
    else if (s.startsWith(close, k)) {
      [depth, k] = [depth - 1, k + 1];
      if (depth === 0) return k + 1;
    }
  }
  return -1;
}
/** Parts split at each | outside [[ ]] and {{ }}. */
function parts(s) {
  const out = [''];
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const two = s.slice(k, k + 2);
    if (two === '[[' || two === '{{') [depth, out[out.length - 1], k] = [depth + 1, out.at(-1) + two, k + 1];
    else if ((two === ']]' || two === '}}') && depth > 0) [depth, out[out.length - 1], k] = [depth - 1, out.at(-1) + two, k + 1];
    else if (s[k] === '|' && depth === 0) out.push('');
    else out[out.length - 1] += s[k];
  }
  return out;
}

function template(inner, c) {
  const [name, ...args] = parts(inner).map((p) => p.trim());
  if (name === '!') return [text('|')];
  const key = name.toLowerCase();
  if (!c.seen.has(key)) {
    c.seen.add(key);
    c.notices.push({ code: 'wikitext_template_kept_as_text', path: `/blocks/${c.top}`, line: c.line, fix: `the ${name || 'unnamed'} template has no doc block; its name and plain arguments are kept as text` });
  }
  return [text(' '), ...inline([name, ...args.filter((a) => a !== '' && !/^[^=[{]*=/.test(a))].join(' '), c), text(' ')];
}

/** [[…]] split at its | marks: a category to meta.tags, a file's caption as words, else a wikilink. */
function wikilink([target, ...words], c) {
  const page = target.trim().replace(/^:/, '');
  if (/^category:/i.test(target.trim())) {
    const tag = page.slice(9).trim();
    if (tag && !c.tags.includes(tag)) c.tags.push(tag);
    return [];
  }
  if (FILE.test(target.trim())) {
    const caption = words.filter((w) => !FILE_OPTION.test(w.trim()) && !/^alt=/i.test(w.trim())).at(-1);
    return caption ? inline(caption, c) : [];
  }
  if (page === '') return [];
  const label = words.length ? tidy(inline(words.join('|'), c)) : [];
  return [{ type: 'wikilink', target: page, children: label.length ? label : [text(page)] }];
}

// Sticky forms read at the scan's place.
const NOWIKI = /<nowiki>/iy;
const REF = /<ref\b([^>]*?)(\/)?>/iy;
const INLINE_CODE = /<(code|tt|kbd)>/iy;
const SKIP = /<br\s*\/?>|<nowiki\s*\/>|<\/?(?:span|small|big|sup|sub|u|s|del|ins|div|center|font|abbr|mark|b|i|em|strong|cite|q|p)\b[^>]*>/iy;
const EXTERNAL = /\[((?:https?:|ftp:)?\/\/[^\s\]]+|mailto:[^\s\]]+)(?:[ \t]+([^\]]*))?\]/iy;
const BARE = /(?:https?|ftp):\/\/[^\s<>[\]{}"|]+/iy;
const NAME = /name\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s/>]+))/i;

/** One run of wikitext as inline nodes. */
function inline(s, c) {
  const segs = [{ b: false, i: false, nodes: [] }];
  const low = s.toLowerCase();
  const open = new Set(); // what has no closer past here, so a run of unclosed ones costs one scan
  let plain = '';
  const flush = () => {
    if (plain) segs.at(-1).nodes.push(text(entities(plain)));
    plain = '';
  };
  const put = (ns) => {
    flush();
    for (const n of ns) segs.at(-1).nodes.push(n);
  };
  const toggle = (b, i) => (flush(), segs.push({ b: segs.at(-1).b !== b, i: segs.at(-1).i !== i, nodes: [] }));
  const at = (re, i) => ((re.lastIndex = i), re.exec(s));
  /** The end of the closing tag after `from`, and where it starts, or null. */
  const closing = (tag, from) => {
    const k = open.has(tag) ? -1 : low.indexOf(`</${tag}>`, from);
    if (k === -1) open.add(tag);
    return k === -1 ? null : [k, k + tag.length + 3];
  };
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    let m;
    let end;
    if (ch === "'" && s[i + 1] === "'") {
      let n = 2;
      while (s[i + n] === "'") n++;
      if (n >= 5) (plain += "'".repeat(n - 5)), toggle(true, true);
      else if (n === 4) (plain += "'"), toggle(true, false);
      else toggle(n === 3, n === 2);
      i += n;
    } else if (ch === '<' && (m = at(NOWIKI, i)) && (end = closing('nowiki', i))) {
      plain += s.slice(i + m[0].length, end[0]);
      i = end[1];
    } else if (ch === '<' && (m = at(REF, i))) {
      const name = NAME.exec(m[1]);
      const key = name ? (name[1] ?? name[2] ?? name[3]) : null;
      i += m[0].length;
      if (!m[2]) {
        const close = closing('ref', i) ?? [s.length, s.length];
        const words = plainOf(tidy(inline(s.slice(i, close[0]), c)));
        if (!(key && c.numbers.has(key))) {
          c.notes.push(words);
          if (key) c.numbers.set(key, c.notes.length);
        }
        i = close[1];
      }
      const n = key ? c.numbers.get(key) : m[2] ? 0 : c.notes.length;
      if (n) put([text(`[${n}]`)]);
    } else if (ch === '<' && (m = at(INLINE_CODE, i)) && (end = closing(m[1].toLowerCase(), i))) {
      put([{ type: 'code', value: entities(s.slice(i + m[0].length, end[0])) }]);
      i = end[1];
    } else if (ch === '<' && (m = at(SKIP, i))) {
      if (/^<br/i.test(m[0])) plain += ' ';
      i += m[0].length;
    } else if ((ch === '[' && s[i + 1] === '[') || (ch === '{' && s[i + 1] === '{')) {
      const two = s.slice(i, i + 2);
      end = open.has(two) ? -1 : closeOf(s, i, two, two === '[[' ? ']]' : '}}');
      if (end === -1) {
        open.add(two);
        plain += two;
        i += 2;
        continue;
      }
      if (two === '{{') put(template(s.slice(i + 2, end - 2), c));
      else put(wikilink(parts(s.slice(i + 2, end - 2)), c));
      i = end;
    } else if (ch === '[' && (m = at(EXTERNAL, i))) {
      const href = safeUrl(m[1].startsWith('//') ? `https:${m[1]}` : m[1]);
      const words = m[2] ? tidy(inline(m[2], c)) : [];
      const label = words.length ? words : [text(m[1])];
      put(href === null ? label : [{ type: 'link', href, children: label }]);
      i += m[0].length;
    } else if (/[hf]/i.test(ch) && (i === 0 || !/\w/.test(s[i - 1])) && (m = at(BARE, i))) {
      const url = m[0].replace(/[.,;:!?)']+$/, '');
      put([safeUrl(url) === null ? text(url) : { type: 'link', href: url, children: [text(url)] }]);
      i += url.length;
    } else plain += s[i++];
  }
  flush();
  // Group runs: bold runs as strong, italic runs inside them as em.
  const out = [];
  for (let k = 0; k < segs.length;) {
    const b = segs[k].b;
    const inner = [];
    while (k < segs.length && segs[k].b === b) {
      const it = segs[k].i;
      const nodes = [];
      for (; k < segs.length && segs[k].b === b && segs[k].i === it; k++) for (const n of segs[k].nodes) nodes.push(n);
      const got = merge(nodes);
      if (got.length && it) inner.push({ type: 'em', children: got });
      else for (const n of got) inner.push(n);
    }
    if (inner.length && b) out.push({ type: 'strong', children: inner });
    else for (const n of inner) out.push(n);
  }
  return merge(out);
}

/* ── blocks ── */

const opens = (l) => /^(?:[ \t]*$|=|[*#:;]|\{[|{]|-{4}|__[A-Z]+__[ \t]*$| \S)/.test(l) || CODE_TAG.test(l) || REFERENCES.test(l) || fileLine(l) !== null;

const braces = (l) => l.split('{{').length - l.split('}}').length;
/** Where a ;term line's text starts: its first : outside [[ ]], or -1. */
function defCut(s) {
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    if (s.startsWith('[[', k) || s.startsWith('{{', k)) depth++, k++;
    else if ((s.startsWith(']]', k) || s.startsWith('}}', k)) && depth > 0) depth--, k++;
    else if (s[k] === ':' && depth === 0 && !/^\/\//.test(s.slice(k + 1, k + 3))) return k;
  }
  return -1;
}
/** A line that is one [[File:…]] alone: its parts, else null. */
function fileLine(l) {
  const t = l.trim();
  if (!t.startsWith('[[') || !FILE.test(t.slice(2)) || closeOf(t, 0, '[[', ']]') !== t.length) return null;
  return parts(t.slice(2, -2)).map((p) => p.trim());
}

function image(ps, c) {
  const [name, ...opts] = ps;
  // A file name is relative to the doc: ./x.png.
  const src = safeUrl(`./${name.replace(/^[^:]*:/, '').trim().replace(/ /g, '_')}`);
  if (src === null) return null;
  const size = /^(\d*)(?:x(\d+))?px$/i.exec(opts.find((o) => /^\d*(?:x\d+)?px$/i.test(o)) ?? '');
  const alt = opts.find((o) => /^alt=/i.test(o))?.slice(4).trim();
  const words = opts.filter((o) => !FILE_OPTION.test(o) && !/^alt=/i.test(o)).at(-1);
  const caption = words ? plainOf(tidy(inline(words, c))) : '';
  const framed = opts.some((o) => /^(?:thumb|thumbnail|frame|framed)$/i.test(o));
  const said = alt || (framed ? '' : caption);
  const img = { type: 'image', src, ...(said ? { alt: said } : {}), ...(size?.[1] ? { width: Number(size[1]) } : {}), ...(size?.[2] ? { height: Number(size[2]) } : {}) };
  return framed && caption ? { type: 'figure', child: img, caption } : img;
}

/** The {| table whose first line is lines[i]: { blocks, next }. */
function table(lines, i, c) {
  const rows = [];
  let row = null;
  let caption = '';
  let depth = 0;
  let k = i + 1;
  const cell = (raw, head) => {
    const ps = parts(raw);
    const body = ps.length > 1 && /=/.test(ps[0]) ? ps.slice(1).join('|') : raw;
    if (!row) rows.push((row = []));
    row.push({ head, words: body });
  };
  for (; k < lines.length; k++) {
    const l = lines[k].trim();
    if (depth === 0 && l.startsWith('|}')) break;
    if (l.startsWith('{|')) depth++;
    else if (l.startsWith('|}')) depth--;
    if (depth > 0 || l.startsWith('|}')) {
      if (row?.length) row.at(-1).words += ` ${l}`;
    } else if (l.startsWith('|+')) caption = l.slice(2);
    else if (l.startsWith('|-')) row = null;
    else if (l.startsWith('!')) for (const p of l.slice(1).split(/!!|\|\|/)) cell(p, true);
    else if (l.startsWith('|')) for (const p of l.slice(1).split('||')) cell(p, false);
    else if (row?.length) row.at(-1).words += `\n${l}`;
  }
  const cells = (r) => r.map((x) => tidy(inline(x.words, c)));
  const all = rows.filter((r) => r.length);
  const head = all[0]?.every((x) => x.head) && all.length > 1 ? all.shift() : null;
  const blocks = [];
  if (caption.trim()) blocks.push({ type: 'paragraph', content: tidy(inline(caption, c)) });
  if (all.length || head) blocks.push({ type: 'table', ...(head ? { head: cells(head) } : {}), rows: all.map(cells) });
  return { blocks, next: k + 1 };
}

/** List entries [{ m, content }] as list blocks, nested by marker count from depth d. */
function lists(entries, d) {
  const out = [];
  let cur = null;
  for (let k = 0; k < entries.length;) {
    const ch = entries[k].m[d];
    if (cur?.ch !== ch) out.push((cur = { ch, items: [] }));
    const item = { content: [], kids: [] };
    if (entries[k].m.length === d + 1) item.content = entries[k++].content;
    const start = k;
    while (k < entries.length && entries[k].m.length > d + 1 && entries[k].m[d] === ch) k++;
    if (k > start) item.kids = lists(entries.slice(start, k), d + 1);
    cur.items.push(item);
  }
  return out.map((l) => ({ type: 'list', ordered: l.ch === '#', items: l.items.map((it) => (it.kids.length ? { content: it.content, children: it.kids } : it.content)) }));
}

/**
 * MediaWiki wikitext as { doc, notices }: the doc { title?, meta?, blocks } and one
 * wikitext_template_kept_as_text notice { code, path, line, fix } per template name.
 */
export function fromWikitext(wikitext) {
  const src = (typeof wikitext === 'string' ? wikitext : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = src.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, '')).split('\n');
  const c = { notices: [], seen: new Set(), notes: [], numbers: new Map(), tags: [], close: {}, top: 0, line: 1 };
  const blocks = [];
  let refsAt = -1;
  let title;
  // The one level-1 heading, when it is the page's first heading, is its title.
  const levels = lines.map((l) => HEADING.exec(l)).map((m) => (m ? Math.min(m[1].length, m[3].length) : 0));
  const titleAt = levels.filter((l) => l === 1).length === 1 && levels.find((l) => l > 0) === 1 ? levels.indexOf(1) : -1;
  const push = (bs) => {
    for (const b of bs) if (b && (b.type !== 'paragraph' || b.content.length)) blocks.push(b);
  };
  const add = (entry, words) => (entry.content = tidy([...entry.content, text(' '), ...inline(words, c)]));
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    [c.top, c.line] = [blocks.length, i + 1];
    let m;
    if (/^[ \t]*$/.test(line)) i++;
    else if ((m = HEADING.exec(line))) {
      const level = levels[i];
      const content = tidy(inline(`${'='.repeat(m[1].length - level)}${m[2]}${'='.repeat(m[3].length - level)}`, c));
      if (i === titleAt) title = plainOf(content);
      else push([{ type: 'heading', level, content }]);
      i++;
    } else if (/^-{4,}[ \t]*$/.test(line)) push([{ type: 'divider' }]), i++;
    else if (/^__(?:FORCE)?TOC__[ \t]*$/.test(line)) push([{ type: 'toc' }]), i++;
    else if (/^__[A-Z]+__[ \t]*$/.test(line)) i++;
    else if (REFERENCES.test(line)) (refsAt = blocks.length), i++;
    else if ((m = fileLine(line))) push([image(m, c)]), i++;
    else if (line.startsWith('{|')) {
      const got = table(lines, i, c);
      push(got.blocks);
      i = got.next;
    } else if ((m = CODE_TAG.exec(line)) && c.close[m[1].toLowerCase()] !== false) {
      // <syntaxhighlight lang>, <source lang> or <pre> to its closing tag; with none below, no later one closes either.
      const tag = m[1].toLowerCase();
      const body = [m[3]];
      let k = i;
      while (k < lines.length && !body.at(-1).toLowerCase().includes(`</${tag}>`)) body.push(lines[++k] ?? '');
      if (k >= lines.length) {
        c.close[tag] = false;
        continue;
      }
      body[body.length - 1] = body.at(-1).slice(0, body.at(-1).toLowerCase().indexOf(`</${tag}>`));
      const value = body.join('\n').replace(/^\n/, '').replace(/\n$/, '');
      const lang = /\blang\s*=\s*["']?([\w+#.-]+)/i.exec(m[2])?.[1];
      push([{ type: 'code', value: tag === 'pre' ? entities(value.replace(/<\/?nowiki>/gi, '')) : value, ...(lang ? { lang } : {}) }]);
      i = k + 1;
    } else if (/^ \S/.test(line)) {
      const body = [];
      while (i < lines.length && /^ /.test(lines[i]) && lines[i].trim() !== '') body.push(lines[i++].slice(1));
      push([{ type: 'code', value: entities(body.join('\n').replace(/<\/?nowiki>/gi, '')) }]);
    } else if (/^[*#:;]/.test(line)) {
      // * and # nest by count (six at most); ;term : text is a bold term then text, a : after it more text.
      const entries = [];
      for (; i < lines.length && /^[*#:;]/.test(lines[i]); i++) {
        [c.top, c.line] = [blocks.length, i + 1];
        const [, marks, words] = /^([*#:;]+)[ \t]*(.*)$/.exec(lines[i]);
        const run = /^[*#]*/.exec(marks)[0];
        const list = run.slice(0, 6);
        const last = entries.at(-1);
        if (run && run.length < marks.length && last) add(last, words);
        else if (list) entries.push({ m: list, content: tidy(inline(words, c)) });
        else if (marks[0] === ';') {
          const cut = defCut(words);
          const def = cut === -1 ? [] : [text(' '), ...inline(words.slice(cut + 1), c)];
          entries.push({ m: '*', term: true, content: tidy([{ type: 'strong', children: tidy(inline(cut === -1 ? words : words.slice(0, cut), c)) }, ...def]) });
        } else if (last?.term) add(last, words);
        else {
          // A : line with no term is an indented paragraph.
          if (entries.length) push(lists(entries.splice(0), 0));
          c.top = blocks.length;
          push([{ type: 'paragraph', content: tidy(inline(words, c)) }]);
        }
      }
      if (entries.length) push(lists(entries, 0));
    } else {
      // A paragraph runs to a line that opens something else; inside a {{ template }} only a blank
      // line ends it, and a paragraph that is one template ends where the template does.
      const words = [line];
      let depth = braces(line);
      for (i++; i < lines.length && !/^[ \t]*$/.test(lines[i]) && (depth > 0 || !opens(lines[i])); i++) {
        words.push(lines[i]);
        depth += braces(lines[i]);
        if (depth <= 0 && line.startsWith('{{') && lines[i].trimEnd().endsWith('}}')) {
          i++;
          break;
        }
      }
      push([{ type: 'paragraph', content: tidy(inline(words.join('\n'), c)) }]);
    }
  }
  if (c.notes.length) blocks.splice(refsAt === -1 ? blocks.length : refsAt, 0, { type: 'footnote', notes: c.notes.map((t) => ({ text: t })) });
  const doc = { ...(title ? { title } : {}), ...(c.tags.length ? { meta: { tags: c.tags } } : {}), blocks };
  return { doc, notices: c.notices };
}

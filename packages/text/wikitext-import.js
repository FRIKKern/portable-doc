// SPDX-License-Identifier: Apache-2.0
// fromWikitext: a MediaWiki page's wikitext as a doc. First one pass over the whole text:
//   <!-- … -->                           dropped
//   <nowiki>…</nowiki>                   held as literal text
//   <ref>…</ref>, <ref name=a />         [n] in the text, its words a note of the footnote block
//   <references/>, {{reflist}}, __TOC__  where the footnote block and a toc block go
//   {{Name|a|k=v}}                       "Name: a; k=v" as text, one notice per template name
//   [[Category:Docs]]                    meta.tags
// Then line by line:
//   = … = to ====== … ======             headings (a lone = heading, the first one, is the title)
//   * # ; : and *# nestings              lists nested by marker count; ; term : text a bold term then text
//   {| |+ ! !! |- | || |}                a table, a first row of ! cells its head, |+ its caption
//   <syntaxhighlight lang>, <source>     code with lang; <pre> and leading-space lines code too
//   [[File:x.png|thumb|caption]]         alone on a line, an image, or a figure with its caption
//   ----                                 a divider
// and inline: '' '' ''' ''' ''''' ''''' marks, [[Page]] and [[Page|words]] wikilinks,
// [https://x words] and bare URLs links, <code> code, <b> <i> <u> <s> marks.

import { safeUrl } from './util.js';

export const WIKITEXT_TEMPLATE_KEPT_AS_TEXT = 'wikitext_template_kept_as_text';

const text = (value) => ({ type: 'text', value });
const OPEN = /<!--|<(nowiki|pre|syntaxhighlight|source|ref|references)\b([^>\n]{0,300}?)(\/?)>|\{\{|\[\[[ \t]*Category[ \t]*:([^\]|\n]*)(?:\|[^\]\n]*)?\]\]|__([A-Z]+)__/gi;
const CODE_TAGS = new Set(['pre', 'syntaxhighlight', 'source']);
const REFLIST = /^(?:reflist|references|notelist)$/i;
// Private-use marks in the first pass's text: a held nowiki literal's number between two NOWIKI,
// and alone on a line, where <references/> and __TOC__ stood.
const [NOWIKI, REFS, TOC] = ['\uE000', '\uE004', '\uE005'];
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00A0', ndash: '–', mdash: '—', hellip: '…' };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|nbsp|ndash|mdash|hellip);/g, (_, e) => ENTITIES[e]);

/** `s` split at each top-level `sep`: one inside [[ ]] or {{ }} does not split. */
function splitTop(s, sep) {
  const parts = [];
  let [depth, from] = [0, 0];
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === '[[' || two === '{{') [depth, i] = [depth + 1, i + 1];
    else if ((two === ']]' || two === '}}') && depth > 0) [depth, i] = [depth - 1, i + 1];
    else if (depth === 0 && s.startsWith(sep, i)) {
      parts.push(s.slice(from, i));
      from = i + sep.length;
      i = from - 1;
    }
  }
  parts.push(s.slice(from));
  return parts;
}

/** Each {{'s index mapped to the index just past its }}, paired in one pass, so unclosed ones cost nothing more. */
function templateEnds(s) {
  const ends = new Map();
  const open = [];
  for (let k = 0; k + 1 < s.length; k++) {
    if (s[k] === '{' && s[k + 1] === '{') open.push(k++);
    else if (s[k] === '}' && s[k + 1] === '}' && open.length) ends.set(open.pop(), 2 + k++);
  }
  return ends;
}

const attr = (attrs, name) => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s/>]+))`, 'i').exec(attrs ?? '');
  return m ? (m[1] ?? m[2] ?? m[3]).trim() : '';
};

/**
 * The first pass: the text with comments, nowiki, refs, templates and categories taken out,
 * with the notes, tags, held nowiki literals and the templates met (each name's first line).
 */
function prepass(src) {
  const lower = src.toLowerCase();
  const ends = templateEnds(src);
  const closeAt = new Map();
  // The next `</tag` at or after `from`, remembered so openers that never close cost one search.
  const closer = (tag, from) => {
    const last = closeAt.get(tag);
    if (last !== undefined && (last === -1 || last >= from)) return last;
    const at = lower.indexOf(`</${tag}`, from);
    closeAt.set(tag, at);
    return at;
  };
  // `line` counts the source's lines, `outLine` the lines of `out` so far.
  const st = { out: '', line: 1, outLine: 0, notes: [], names: new Map(), tags: [], held: [], templates: [] };
  const emit = (s) => {
    st.out += s;
    for (const c of s) if (c === '\n') st.outLine++;
  };
  const skip = (a, b) => {
    for (let k = a; k < b; k++) if (src[k] === '\n') st.line++;
  };
  const copy = (a, b) => {
    for (let k = a; k < b; k++) if (src[k] === '\n') [st.line, st.outLine] = [st.line + 1, st.outLine + 1];
    st.out += src.slice(a, b);
  };
  let pos = 0;
  OPEN.lastIndex = 0;
  for (let m; (m = OPEN.exec(src));) {
    const at = m.index;
    let end = at + m[0].length;
    const tag = m[1]?.toLowerCase();
    copy(pos, at);
    if (m[0] === '<!--') {
      const close = src.indexOf('-->', end);
      end = close === -1 ? src.length : close + 3;
      skip(at, end);
    } else if (tag && CODE_TAGS.has(tag)) {
      const close = m[3] ? -1 : closer(tag, end);
      if (close !== -1) end = src.indexOf('>', close) + 1 || src.length;
      copy(at, end);
    } else if (tag === 'nowiki') {
      const close = m[3] ? -1 : closer(tag, end);
      if (close !== -1) {
        st.held.push(src.slice(end, close).replace(/\n/g, ' '));
        emit(`${NOWIKI}${st.held.length - 1}${NOWIKI}`);
        end = src.indexOf('>', close) + 1 || src.length;
      }
      skip(at, end);
    } else if (tag === 'ref') {
      const close = m[3] ? -1 : closer(tag, end);
      const name = attr(m[2], 'name');
      const words = close === -1 ? '' : src.slice(end, close);
      if (close !== -1) end = src.indexOf('>', close) + 1 || src.length;
      let n = name ? st.names.get(name) : undefined;
      if (n === undefined) {
        st.notes.push('');
        n = st.notes.length;
        if (name) st.names.set(name, n);
      }
      if (words.trim()) st.notes[n - 1] ||= words.replace(/\{\{([\s\S]*?)\}\}/g, (_, x) => template(x, st, st.line, st.outLine));
      emit(`[${n}]`);
      skip(at, end);
    } else if (tag === 'references') {
      const close = m[3] ? -1 : closer(tag, end);
      if (close !== -1) end = src.indexOf('>', close) + 1 || src.length;
      emit(REFS);
      skip(at, end);
    } else if (m[0] === '{{') {
      end = ends.get(at) ?? -1;
      if (end === -1) {
        end = at + 2;
        copy(at, end);
      } else {
        // A template alone on its line(s), as an infobox is, stays a paragraph of its own.
        const alone = (at === 0 || src[at - 1] === '\n') && (end === src.length || src[end] === '\n');
        emit(template(src.slice(at + 2, end - 2), st, st.line, st.outLine) + (alone ? '\n' : ''));
        skip(at, end);
      }
    } else if (m[4] !== undefined) {
      const tagName = m[4].trim();
      if (tagName && !st.tags.includes(tagName)) st.tags.push(tagName);
      skip(at, end);
    } else if (m[5] === 'TOC') emit(TOC);
    else if (m[5] !== undefined && m[5] !== m[5].toUpperCase()) copy(at, end);
    else if (m[5] !== undefined && !/^(?:NOTOC|FORCETOC|NOEDITSECTION|NEWSECTIONLINK|NOGALLERY|HIDDENCAT|INDEX|NOINDEX|DISAMBIG)$/.test(m[5])) copy(at, end);
    else skip(at, end);
    pos = end;
    OPEN.lastIndex = Math.max(end, at + 1);
  }
  copy(pos, src.length);
  return st;
}

// A template as "Name: a; k = v", its own templates read the same way; a reflist the footnotes' place.
function template(inner, st, line, outLine) {
  const [head, ...args] = splitTop(inner, '|');
  const name = head.trim().replace(/\s+/g, ' ');
  if (REFLIST.test(name)) return REFS;
  if (!st.templates.some((t) => t.name === name)) st.templates.push({ name, line, outLine });
  const plain = (s) => s.replace(/\{\{([\s\S]*?)\}\}/g, (_, x) => template(x, st, line, outLine)).replace(/\s+/g, ' ').trim();
  const words = args.map(plain).filter(Boolean);
  return words.length ? `${name}: ${words.join('; ')}` : name;
}

/* ── inline ── */

const MARK_TAGS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', u: 'underline', ins: 'underline', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };
const FILE = /^(?:File|Image)[ \t]*:/i;
const BARE = /(?:https?|ftp):\/\/[^\s<>[\]"{}|]+/iy;
const TICKS = /'{2,}/y;
const HELD = new RegExp(`${NOWIKI}(\\d+)${NOWIKI}`, 'y');
const WIKI = /\[\[([^[\]\n]+)\]\]([a-z]*)/y;
const EXT = /\[((?:https?|ftp):\/\/[^\s\]]+|\/\/[^\s\]]+)(?:[ \t]+([^\]\n]*))?\]/iy;
const CODE = /<(code|tt)>(.{0,2000}?)<\/\1>/iy;
const TAG = /<(\/?)([a-z]+)\b[^>\n]{0,300}?(\/?)>/iy;
const unhold = (s, held) => s.replace(new RegExp(`${NOWIKI}(\\d+)${NOWIKI}`, 'g'), (_, k) => held[Number(k)] ?? '');

function clean(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.children) n.children = n.type === 'link' || n.type === 'wikilink' ? n.children : clean(n.children);
    const last = out.at(-1);
    if (n.type === 'text' && last?.type === 'text') last.value += n.value;
    else if (n.type === 'text' ? n.value !== '' : !n.children || n.children.length) out.push(n);
  }
  return out;
}

/** One line of wikitext as inline nodes; `held` the nowiki literals. */
function wikiInline(s, held = []) {
  const root = [];
  const stack = [{ type: 'root', children: root }];
  const add = (n) => stack.at(-1).children.push(n);
  const open = (type) => {
    const node = { type, children: [] };
    add(node);
    stack.push(node);
  };
  const close = (type) => {
    const k = stack.findLastIndex((f) => f.type === type);
    if (k < 1) return;
    const reopen = stack.splice(k).slice(1).map((f) => f.type);
    for (const t of reopen) open(t);
  };
  const toggle = (type) => (stack.some((f) => f.type === type) ? close(type) : open(type));
  let i = 0;
  const at = (re) => {
    re.lastIndex = i;
    return re.exec(s);
  };
  while (i < s.length) {
    if (!"'[<hHfF".includes(s[i]) && s[i] !== NOWIKI) {
      add(text(s[i++]));
      continue;
    }
    const ticks = at(TICKS)?.[0].length ?? 0;
    if (ticks) {
      const n = ticks === 4 ? 3 : Math.min(ticks, 5);
      if (ticks > n) add(text("'".repeat(ticks - n)));
      if (n === 5) {
        const both = stack.filter((f) => f.type === 'strong' || f.type === 'em').map((f) => f.type);
        if (both.length === 2) for (const t of both.reverse()) close(t);
        else if (both.length === 1) [both[0], both[0] === 'em' ? 'strong' : 'em'].forEach(toggle);
        else (open('strong'), open('em'));
      } else toggle(n === 3 ? 'strong' : 'em');
      i += ticks;
      continue;
    }
    const held1 = at(HELD);
    if (held1) {
      add(text(held[Number(held1[1])] ?? ''));
      i += held1[0].length;
      continue;
    }
    const wiki = at(WIKI);
    if (wiki) {
      const [target, ...words] = splitTop(wiki[1].replace(/^:/, ''), '|');
      const said = (words.length ? words.at(-1) : target).trim() || target.trim();
      if (FILE.test(target)) add(safeUrl(fileName(target)) ? { type: 'link', href: safeUrl(fileName(target)), children: [text(said)] } : text(said));
      else if (target.trim()) add({ type: 'wikilink', target: target.trim(), children: [text(said + wiki[2])] });
      else add(text(wiki[0]));
      i += wiki[0].length;
      continue;
    }
    const ext = at(EXT);
    const bare = !ext && (i === 0 || !/\w/.test(s[i - 1])) ? at(BARE) : null;
    if (ext || bare) {
      const url = ext ? ext[1] : bare[0].replace(/[.,;:!?)]+$/, '');
      const href = safeUrl(url);
      const words = ext?.[2]?.trim() ? wikiInline(ext[2].trim(), held) : [text(url)];
      if (href === null) for (const w of words) add(w);
      else add({ type: 'link', href, children: words });
      i += ext ? ext[0].length : url.length;
      continue;
    }
    const code = at(CODE);
    if (code) {
      add({ type: 'code', value: decode(unhold(code[2], held)) });
      i += code[0].length;
      continue;
    }
    const tag = at(TAG);
    if (tag) {
      const name = tag[2].toLowerCase();
      if (name === 'br') add(text(' '));
      else if (Object.hasOwn(MARK_TAGS, name)) (tag[1] ? close : (t) => !stack.some((f) => f.type === t) && open(t))(MARK_TAGS[name]);
      else if (!['span', 'small', 'big', 'center', 'font', 'div', 'sup', 'sub', 'abbr', 'cite', 'p'].includes(name)) add(text(tag[0]));
      i += tag[0].length;
      continue;
    }
    add(text(s[i]));
    i++;
  }
  const decoded = (nodes) => nodes.map((n) => (n.type === 'text' ? text(decode(n.value)) : n.children && n.type !== 'link' && n.type !== 'wikilink' ? { ...n, children: decoded(n.children) } : n));
  return decoded(clean(root));
}

const plainOf = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : plainOf(n.children ?? []))).join('');
const fileName = (target) => `./${target.replace(FILE, '').trim().replace(/ /g, '_')}`;
const OPTION = /^(?:thumb|thumbnail|frame|framed|frameless|border|left|right|center|centre|none|upright(?:\s*=?\s*[\d.]+)?|baseline|middle|sub|super|top|text-top|bottom|text-bottom|\d*(?:x\d+)?px|(?:alt|link|page|class|lang)\s*=.*)$/i;

// [[File:x.png|thumb|200px|alt=A|caption]] as an image, or a figure when it has a caption.
function fileBlock(inner, held) {
  const [target, ...opts] = splitTop(inner, '|').map((p) => p.trim());
  const src = safeUrl(fileName(target));
  if (!src) return null;
  const caption = opts.filter((o) => !OPTION.test(o)).at(-1);
  const said = caption ? plainOf(wikiInline(caption, held)) : '';
  const alt = opts.map((o) => /^alt\s*=(.*)$/i.exec(o)?.[1].trim()).find(Boolean) ?? said;
  const width = opts.map((o) => /^(\d+)(?:x\d+)?px$/i.exec(o)?.[1]).find(Boolean);
  const image = { type: 'image', src, ...(alt ? { alt } : {}), ...(width ? { width: Number(width) } : {}) };
  return said ? { type: 'figure', child: image, caption: said } : image;
}

/* ── blocks ── */

const HEADING = /^(={1,6})(.+?)\1[ \t]*$/;
const LIST = /^([*#;:]+)[ \t]*(.*)$/;
const CODE_OPEN = /^[ \t]*<(pre|syntaxhighlight|source)\b([^>]*)>(.*)$/i;
const opens = (l) => !l.trim() || HEADING.test(l) || LIST.test(l) || /^[ \t]*(?:\{\||-{4,}|<(?:pre|syntaxhighlight|source)\b)/i.test(l) || /^ /.test(l) || l.trim() === REFS || l.trim() === TOC;

// A list's lines as list blocks, nested by marker: * unordered, # ordered, ; and : a bold term then its text.
function listBlocks(entries, d, held) {
  const lists = [];
  const kindOf = (m) => (m[d] === '#' ? '#' : m[d] === '*' ? '*' : ';');
  for (let k = 0; k < entries.length;) {
    const kind = kindOf(entries[k].marks);
    const items = [];
    for (; k < entries.length && kindOf(entries[k].marks) === kind; k++) {
      const { marks, words } = entries[k];
      if (marks.length > d + 1) {
        const sub = [];
        while (k < entries.length && entries[k].marks.length > d + 1 && kindOf(entries[k].marks) === kind) sub.push(entries[k++]);
        k--;
        if (!items.length) items.push({ content: [], children: [] });
        items.at(-1).children.push(...listBlocks(sub, d + 1, held));
        continue;
      }
      const content = wikiInline(words, held);
      if (marks[d] === ';') items.push({ content: content.length ? [{ type: 'strong', children: content }] : [], children: [] });
      else if (marks[d] === ':' && items.length && kind === ';' && !items.at(-1).children.length) {
        const last = items.at(-1);
        last.content.push(text(last.content.length && last.defined ? '; ' : last.content.length ? ': ' : ''), ...content);
        last.defined = true;
      } else items.push({ content, children: [] });
    }
    lists.push({ type: 'list', ordered: kind === '#', items: items.map((it) => (it.children.length ? { content: clean(it.content), children: it.children } : clean(it.content))) });
  }
  return lists;
}

// A {| … |} table's lines as a table, in a figure when it has a |+ caption.
function tableBlock(lines, held) {
  const rows = [];
  let caption = '';
  let depth = 0;
  const cell = (s) => {
    const parts = splitTop(s, '|');
    return wikiInline((parts.length > 1 ? parts.slice(1).join('|') : s).trim(), held);
  };
  for (const raw of lines.slice(1, -1)) {
    const line = raw.trim();
    if (line.startsWith('{|')) depth++;
    if (depth > 0) {
      if (line.startsWith('|}')) depth--;
      continue;
    }
    if (line.startsWith('|+')) caption = plainOf(wikiInline(line.slice(2).trim(), held));
    else if (line.startsWith('|-')) rows.push([]);
    else if (line.startsWith('!') || line.startsWith('|')) {
      if (!rows.length) rows.push([]);
      const head = line[0] === '!';
      const cells = splitTop(line.slice(1), head ? '!!' : '||').flatMap((c) => (head ? splitTop(c, '||') : [c]));
      rows.at(-1).push(...cells.map((c) => ({ head, content: cell(c) })));
    } else if (rows.at(-1)?.length) {
      const last = rows.at(-1).at(-1);
      last.content = clean([...last.content, text(' '), ...wikiInline(line, held)]);
    }
  }
  const full = rows.filter((r) => r.length);
  const hasHead = full.length > 1 && full[0].every((c) => c.head);
  const out = { type: 'table', ...(hasHead ? { head: full[0].map((c) => c.content) } : {}), rows: full.slice(hasHead ? 1 : 0).map((r) => r.map((c) => c.content)) };
  return caption ? { type: 'figure', child: out, caption } : out;
}

/** The lines as top-level blocks, `starts[k]` the line block k began on. */
function readBlocks(lines, st, footnote) {
  const blocks = [];
  const starts = [];
  const push = (b, i) => b && (blocks.push(b), starts.push(i));
  const closers = new Map();
  const closeLine = (tag, i) => {
    if (!closers.has(tag)) {
      const next = new Array(lines.length + 1).fill(-1);
      for (let k = lines.length - 1; k >= 0; k--) next[k] = lines[k].toLowerCase().includes(`</${tag}`) ? k : next[k + 1];
      closers.set(tag, next);
    }
    return closers.get(tag)[i];
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    const start = i;
    const h = HEADING.exec(line);
    const code = CODE_OPEN.exec(line);
    if (!line.trim()) i++;
    else if (line.trim() === REFS || line.trim() === TOC) {
      push(line.trim() === TOC ? { type: 'toc' } : footnote(), i);
      i++;
    } else if (h && h[2].trim()) {
      push({ type: 'heading', level: h[1].length, content: wikiInline(h[2].trim(), st.held) }, i++);
    } else if (/^-{4,}[ \t]*$/.test(line)) push({ type: 'divider' }, i++);
    else if (code && closeLine(code[1].toLowerCase(), i) !== -1) {
      const end = closeLine(code[1].toLowerCase(), i);
      const body = [code[3], ...lines.slice(i + 1, end + 1)].join('\n');
      const value = body.slice(0, body.toLowerCase().lastIndexOf(`</${code[1].toLowerCase()}`)).replace(/^\n/, '').replace(/\n$/, '');
      const lang = attr(code[2], 'lang');
      push({ type: 'code', value: code[1].toLowerCase() === 'pre' ? decode(value) : value, ...(lang ? { lang } : {}) }, i);
      i = end + 1;
    } else if (/^[ \t]*\{\|/.test(line)) {
      let depth = 0;
      let end = i;
      for (; end < lines.length; end++) {
        if (/^[ \t]*\{\|/.test(lines[end])) depth++;
        if (/^[ \t]*\|\}/.test(lines[end]) && --depth === 0) break;
      }
      push(tableBlock(lines.slice(i, end + 1).concat(end === lines.length ? ['|}'] : []), st.held), i);
      i = end + 1;
    } else if (LIST.test(line)) {
      const entries = [];
      for (; i < lines.length && LIST.test(lines[i]); i++) {
        const [, marks, words] = LIST.exec(lines[i]);
        const def = marks.endsWith(';') ? splitTop(words, ':') : [words];
        entries.push({ marks, words: def[0].trim() });
        if (def.length > 1) entries.push({ marks: `${marks.slice(0, -1)}:`, words: def.slice(1).join(':').trim() });
      }
      for (const b of listBlocks(entries, 0, st.held)) push(b, start);
    } else if (/^ /.test(line)) {
      const body = [];
      for (; i < lines.length && /^ /.test(lines[i]) && lines[i].trim(); i++) body.push(lines[i].slice(1));
      push({ type: 'code', value: unhold(body.join('\n'), st.held) }, start);
    } else if (/^\[\[(?:File|Image)[ \t]*:[^\n]*\]\]$/i.test(line.trim()) && !line.trim().slice(2, -2).includes(']]')) {
      push(fileBlock(line.trim().slice(2, -2), st.held), i++);
    } else {
      const words = [];
      for (; i < lines.length && (i === start || !opens(lines[i])); i++) words.push(wikiInline(lines[i].trim(), st.held));
      const content = clean(words.flatMap((w, k) => (k ? [text(' '), ...w] : w)));
      if (content.length) push({ type: 'paragraph', content }, start);
    }
  }
  return { blocks, starts };
}

/**
 * A MediaWiki page's wikitext as { doc, notices }: the doc { title?, meta?, blocks }, and one
 * wikitext_template_kept_as_text notice { code, path, line, fix } for each template name.
 */
export function fromWikitext(wikitext) {
  const src = (typeof wikitext === 'string' ? wikitext : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const st = prepass(src);
  const notes = st.notes.map((n) => ({ text: plainOf(wikiInline(n.replace(/\s+/g, ' ').trim(), st.held)) }));
  let placed = false;
  const footnote = () => (placed || !notes.length ? null : ((placed = true), { type: 'footnote', notes }));
  const { blocks, starts } = readBlocks(st.out.split('\n'), st, footnote);
  if (!placed && notes.length) {
    blocks.push(footnote());
    starts.push(Infinity);
  }
  let title;
  const tops = blocks.flatMap((b, k) => (b.type === 'heading' && b.level === 1 ? [k] : []));
  if (tops.length === 1 && blocks.findIndex((b) => b.type === 'heading') === tops[0]) {
    title = plainOf(blocks[tops[0]].content);
    blocks.splice(tops[0], 1);
    starts.splice(tops[0], 1);
  }
  const notices = st.templates.map(({ name, line, outLine }) => {
    const k = Math.max(starts.findLastIndex((s) => s <= outLine), 0);
    return { code: WIKITEXT_TEMPLATE_KEPT_AS_TEXT, path: `/blocks/${k}`, line, fix: `{{${name}}} has no doc block; its name and arguments are kept as text` };
  });
  const meta = st.tags.length ? { tags: st.tags } : undefined;
  return { doc: { ...(title ? { title } : {}), ...(meta ? { meta } : {}), blocks }, notices };
}

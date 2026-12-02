// SPDX-License-Identifier: Apache-2.0
// fromWikitext: a MediaWiki page's wikitext as a doc, the reverse of toWikitext. Read line by line:
//   = to ======                     headings by the = count; a lone level-1 heading is the title
//   ''i'' '''b''' '''''both'''''    marks; <code>, <b>, <i>, <u>, <s> too
//   [[Page]] [[Page|words]]         wikilinks; [[File:x.png|thumb|caption]] an image, a figure when framed
//   [https://x words], bare URLs    links
//   * # ; : and *#                  lists nested by marker count; ; term : text as a bold term then text
//   {| |- ! || |}                   a table, a first row of ! cells its head
//   <ref>…</ref> <references/>      [n] markers and one footnote block where <references/> stands
//   <syntaxhighlight lang> <source> <pre> and leading-space lines   code
//   <nowiki>, ----, __TOC__         literal text, a divider, a toc block
// A template {{name|a|k=v}} keeps its name and arguments as words, one notice per name;
// [[Category:X]] goes to meta.tags; comments and other __MAGIC__ words are dropped.

import { inlineText } from './inline.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  const n = e[0] === '#' ? (e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : NaN;
  if (Number.isInteger(n) && n > 0 && n <= 0x10ffff) return String.fromCodePoint(n);
  return ENTITIES[e.toLowerCase()] ?? m;
});
/** Text with its <nowiki> runs put back and its template markers noticed and dropped. */
const unhold = (s, ctx) => s.replace(/([\uE000\uE004])(\d+)\1/g, (_, c, n) => (c === '\uE000' ? ctx.nowikis[n] : (ctx.seen(Number(n)), '')));
const lineAt = (src, at) => (at < 0 ? 1 : src.slice(0, at).split('\n').length);

/** `s` split on | outside [[ ]] and {{ }}. */
function splitTop(s) {
  const out = [''];
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    const step = two === '[[' || two === '{{' ? 1 : (two === ']]' || two === '}}') && depth ? -1 : 0;
    if (step) [depth, out[out.length - 1], i] = [depth + step, out.at(-1) + two, i + 1];
    else if (s[i] === '|' && depth === 0) out.push('');
    else out[out.length - 1] += s[i];
  }
  return out;
}

/** The index just past the ]] that closes the [[ at s[i], or -1. */
function closeLink(s, i) {
  let depth = 0;
  for (let k = i; k < s.length - 1; k++) {
    const two = s.slice(k, k + 2);
    if (two !== '[[' && two !== ']]') continue;
    depth += two === '[[' ? 1 : -1;
    if (depth === 0) return k + 2;
    k++;
  }
  return -1;
}

/* ── inline ── */

const TAGS = { b: 'strong', strong: 'strong', i: 'em', em: 'em', u: 'underline', s: 'strikethrough', del: 'strikethrough', strike: 'strikethrough' };
const TAG = /<(code|tt|b|strong|i|em|u|s|del|strike)>([\s\S]*?)<\/\1\s*>/iy;
const EXTERNAL = /\[((?:https?|ftp|mailto):[^\s\]]+|\/\/[^\s\]]+)(?:\s+([^\]]*))?\]/iy;
const BARE = /(?:https?|ftp):\/\/[^\s<>[\]"'{}|\uE000-\uE005]+/iy;
const HELD_INLINE = /[\uE000\uE004](\d+)[\uE000\uE004]/y;
const SKIP = /^(?:thumb|thumbnail|frame|framed|frameless|border|left|right|center|centre|none|upright|baseline|middle|sub|super|top|text-top|bottom|text-bottom)$/i;

/** A [[File:…]]'s parts as an image, or a figure when framed with a caption. */
function fileBlock(parts, ctx) {
  const name = parts[0].replace(/^\s*(?:file|image)\s*:\s*/i, '').trim().replace(/ /g, '_');
  let framed = false;
  let alt = '';
  let width;
  let caption = '';
  for (const p of parts.slice(1).map((x) => x.trim())) {
    if (/^(?:thumb|thumbnail|frame|framed)$/i.test(p)) framed = true;
    else if (/^\d*(?:x\d+)?\s*px$/i.test(p)) width = Number(/^\d+/.exec(p)?.[0]) || undefined;
    else if (/^alt\s*=/i.test(p)) alt = p.replace(/^alt\s*=\s*/i, '');
    else if (!SKIP.test(p) && !/^\w+\s*=/.test(p)) caption = inlineText(inline(p, ctx));
  }
  const image = { type: 'image', src: safeUrl(`./${name}`) ?? '', ...(alt || caption ? { alt: alt || caption } : {}), ...(width ? { width } : {}) };
  return framed && caption ? { type: 'figure', child: image, caption } : image;
}

/** The run of apostrophes at s[i]: its length. */
const runAt = (s, i) => {
  let k = i;
  while (s[k] === "'") k++;
  return k - i;
};

/** Where the run of exactly `k` apostrophes closing a run opened before `from` starts (any longer run if none), or -1. */
function closeQuotes(s, from, k) {
  let longer = -1;
  for (let j = s.indexOf("''", from); j !== -1; j = s.indexOf("''", j)) {
    const r = runAt(s, j);
    if (r === k) return j;
    if (r > k && longer === -1) longer = j;
    j += r;
  }
  return longer;
}

/** One run of wikitext as inline nodes; a [[File:…]] is a { type: 'file', block } node the caller places. */
function inline(s, ctx) {
  const out = [];
  let plain = '';
  const push = (...nodes) => {
    if (plain) out.push(text(decode(plain)));
    plain = '';
    out.push(...nodes);
  };
  const at = (re, i) => ((re.lastIndex = i), re.exec(s));
  const last = s.lastIndexOf(']]');
  for (let i = 0; i < s.length;) {
    const c = s[i];
    const held = c === '\uE000' || c === '\uE004' ? at(HELD_INLINE, i) : null;
    if (held) {
      if (c === '\uE000') plain += ctx.nowikis[held[1]];
      else ctx.seen(Number(held[1]));
      i += held[0].length;
      continue;
    }
    if (c === "'" && s[i + 1] === "'") {
      const r = runAt(s, i);
      let k = r >= 5 ? 5 : r === 4 ? 0 : r;
      let j = k ? closeQuotes(s, i + r, k) : -1;
      if (j === -1 && k === 5) [k, j] = [2, closeQuotes(s, i + 2, 2)];
      if (j === -1) {
        plain += r === 4 ? "'" : s.slice(i, i + r);
        i += r === 4 ? 1 : r;
        continue;
      }
      const inner = inline(s.slice(i + k, j), ctx);
      push(k === 5 ? { type: 'em', children: [{ type: 'strong', children: inner }] } : { type: k === 3 ? 'strong' : 'em', children: inner });
      i = j + k;
      continue;
    }
    const end = c === '[' && s[i + 1] === '[' && i < last ? closeLink(s, i) : -1;
    if (end !== -1) {
      const [target, ...rest] = splitTop(s.slice(i + 2, end - 2));
      if (/^\s*(?:file|image)\s*:/i.test(target)) push({ type: 'file', block: fileBlock([target, ...rest], ctx) });
      else {
        const page = target.replace(/^\s*:/, '').trim();
        const words = rest.join('|').trim();
        push({ type: 'wikilink', target: page, children: words ? inline(words, ctx) : [text(page)] });
      }
      i = end;
      continue;
    }
    const m = c === '[' ? at(EXTERNAL, i) : c === '<' ? at(TAG, i) : /[hfHF]/.test(c) && !/\w/.test(s[i - 1] ?? '') ? at(BARE, i) : null;
    if (m && c === '<') {
      const tag = m[1].toLowerCase();
      push(tag === 'code' || tag === 'tt' ? { type: 'code', value: decode(unhold(m[2], ctx)) } : { type: TAGS[tag], children: inline(m[2], ctx) });
      i += m[0].length;
      continue;
    }
    const url = m && c !== '[' ? m[0].replace(/[.,;:!?)]+$/, '') : m?.[1];
    const href = url ? safeUrl(url.startsWith('//') ? `https:${url}` : decode(url)) : null;
    if (href) {
      push({ type: 'link', href, children: m[2]?.trim() ? inline(m[2].trim(), ctx) : [text(url)] });
      i += c === '[' ? m[0].length : url.length;
      continue;
    }
    if (c === '<' && /^<br\s*\/?>/i.test(s.slice(i, i + 6))) {
      plain += ' ';
      i = s.indexOf('>', i) + 1;
      continue;
    }
    plain += c;
    i++;
  }
  push();
  const merged = [];
  for (const n of out) {
    if (n.type === 'text' && merged.at(-1)?.type === 'text') merged.at(-1).value += n.value;
    else merged.push(n);
  }
  return merged;
}

/** Inline nodes with any image put back as its words, for a place that holds no block. */
const words = (s, ctx) => inline(s, ctx).map((n) => (n.type === 'file' ? text(n.block.caption ?? n.block.alt ?? '') : n));

/* ── blocks ── */

const HEADING = /^(={1,6})(.+?)\1[ \t]*$/;
const ITEM = /^([*#:;]+)[ \t]*(.*)$/;
const HELD = /^\uE001(\d+)\uE001$/;
const blank = (l) => /^[ \t]*$/.test(l);
const opens = (l) => blank(l) || HEADING.test(l) || ITEM.test(l) || /^[ \t]*\{\|/.test(l) || /^-{4,}/.test(l) || /^ /.test(l) || /^[\uE001\uE003\uE005]/.test(l);

/** Items { m: markers, content } as list blocks, nested by marker count from depth `d`. */
function lists(items, d) {
  const out = [];
  for (let i = 0; i < items.length;) {
    const ordered = items[i].m[d] === '#';
    const same = (it) => (it.m[d] === '#') === ordered;
    const list = { type: 'list', ordered, items: [] };
    while (i < items.length && same(items[i])) {
      const content = items[i].m.length === d + 1 ? items[i++].content : [];
      let j = i;
      while (j < items.length && items[j].m.length > d + 1 && same(items[j])) j++;
      const children = lists(items.slice(i, j), d + 1);
      i = j;
      list.items.push(children.length ? { content, children } : content);
    }
    out.push(list);
  }
  return out;
}

function table(lines, ctx) {
  const rows = [];
  let row = null;
  const cell = (p) => {
    const attrs = /^[^|[\]]*=[^|[\]]*\|(?!\|)([\s\S]*)$/.exec(p);
    return (attrs ? attrs[1] : p).trim();
  };
  for (const l of lines) {
    const t = l.trim();
    if (t.startsWith('|+')) continue;
    if (t.startsWith('|-')) row = null;
    else if (t[0] === '!' || t[0] === '|') {
      if (!row) rows.push((row = { cells: [], head: true }));
      row.cells.push(...t.slice(1).split(t[0] === '!' ? /!!|\|\|/ : /\|\|/).map(cell));
      if (t[0] === '|') row.head = false;
    } else if (row?.cells.length) row.cells[row.cells.length - 1] += ` ${t}`;
  }
  const full = rows.filter((r) => r.cells.length).map((r) => ({ ...r, cells: r.cells.map((c) => words(c, ctx)) }));
  const head = full.length > 1 && full[0].head ? full.shift().cells : null;
  return { type: 'table', ...(head ? { head } : {}), rows: full.map((r) => r.cells) };
}

function readBlocks(lines, ctx) {
  const blocks = [];
  let footnotes = false;
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    ctx.path = `/blocks/${blocks.length}`;
    const h = HEADING.exec(line);
    const held = HELD.exec(line.trim());
    if (blank(line)) i++;
    else if (h) {
      const content = words(h[2].trim(), ctx);
      if (h[1].length === 1 && ctx.titled) ctx.title = inlineText(content).trim();
      else blocks.push({ type: 'heading', level: h[1].length, content });
      i++;
    } else if (held) {
      blocks.push(ctx.codes[held[1]]);
      i++;
    } else if (line.trim() === '\uE003' || line.trim() === '\uE005') {
      if (line.trim() === '\uE005') blocks.push({ type: 'toc' });
      else if (!footnotes && ctx.notes.length) blocks.push((footnotes = footnoteBlock(ctx)));
      i++;
    } else if (/^-{4,}/.test(line)) {
      blocks.push({ type: 'divider' });
      lines[i] = line.replace(/^-{4,}/, '');
      if (blank(lines[i])) i++;
    } else if (/^[ \t]*\{\|/.test(line)) {
      const body = [];
      let depth = 1;
      for (i++; i < lines.length; i++) {
        if (/^[ \t]*\{\|/.test(lines[i])) depth++;
        if (/^[ \t]*\|\}/.test(lines[i]) && --depth === 0) break;
        body.push(lines[i]);
      }
      i++;
      blocks.push(table(body, ctx));
    } else if (ITEM.test(line)) {
      const items = [];
      for (; i < lines.length && ITEM.test(lines[i]); i++) {
        const [, m, rest] = ITEM.exec(lines[i]);
        const prev = items.at(-1);
        const def = m.endsWith(';') ? /^(.*?)[ \t]*:[ \t]+(.*)$/.exec(rest) : null;
        if (m.endsWith(':') && prev?.term && prev.m.length === m.length) prev.content.push(...words(` ${rest}`, ctx));
        else if (m.endsWith(';')) items.push({ m, term: true, content: [{ type: 'strong', children: words(def ? def[1] : rest, ctx) }, ...(def ? words(` ${def[2]}`, ctx) : [])] });
        else items.push({ m, content: words(rest, ctx) });
      }
      blocks.push(...lists(items, 0));
    } else if (/^ /.test(line)) {
      const code = [];
      for (; i < lines.length && /^ /.test(lines[i]) && !blank(lines[i]); i++) code.push(lines[i].slice(1));
      blocks.push({ type: 'code', value: decode(unhold(code.join('\n'), ctx)) });
    } else {
      const run = [line.trim()];
      for (i++; i < lines.length && !opens(lines[i]); i++) run.push(lines[i].trim());
      const nodes = inline(run.join(' '), ctx);
      const content = nodes.filter((n) => n.type !== 'file');
      if (content.some((n) => n.type !== 'text' || n.value.trim())) blocks.push({ type: 'paragraph', content });
      for (const n of nodes) if (n.type === 'file') blocks.push(n.block);
    }
  }
  ctx.path = `/blocks/${blocks.length}`;
  if (!footnotes && ctx.notes.length) blocks.push(footnoteBlock(ctx));
  return blocks;
}

const footnoteBlock = (ctx) => ({ type: 'footnote', notes: ctx.notes.map((n) => ({ text: inlineText(words(n, ctx)).replace(/\s+/g, ' ').trim() })) });

/**
 * A MediaWiki page's wikitext as { doc, notices }: the doc { title?, meta?, blocks } and one
 * notice { code: 'wikitext_template_kept_as_text', name, path, line, fix } per template name.
 */
export function fromWikitext(wikitext) {
  const src = (typeof wikitext === 'string' ? wikitext : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[\uE000-\uE005]/g, '');
  const ctx = { nowikis: [], codes: [], notes: [], notices: [] };
  const templates = [];
  const tags = [];
  let s = src.replace(/<(syntaxhighlight|source|pre)(\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi, (_, tag, attrs = '', body) => {
    const lang = /\blang\s*=\s*["']?([\w+#.-]+)/i.exec(attrs)?.[1];
    const value = body.replace(/^\n/, '').replace(/\n$/, '');
    ctx.codes.push({ type: 'code', value: tag.toLowerCase() === 'pre' ? decode(value.replace(/<\/?nowiki\s*\/?>/gi, '')) : value, ...(lang ? { lang } : {}) });
    return `\n\uE001${ctx.codes.length - 1}\uE001\n`;
  });
  s = s.replace(/<nowiki\s*\/>|<nowiki>([\s\S]*?)<\/nowiki\s*>/gi, (_, t = '') => `\uE000${ctx.nowikis.push(t) - 1}\uE000`).replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  // Templates innermost first: each its name and arguments as words, after a marker for its notice.
  for (let before = ''; before !== s;) {
    before = s;
    s = s.replace(/\{\{((?:(?!\{\{|\}\})[\s\S])*)\}\}/g, (whole, inner, at, all) => {
      const [name, ...args] = splitTop(inner).map((p) => p.replace(/\s+/g, ' ').trim());
      const kept = args.filter(Boolean).map((a) => a.replace(/^([^=[\]]+?)\s*=\s*/, '$1: '));
      templates.push({ name, line: lineAt(src, src.indexOf(`{{${inner.split('|')[0]}`)) });
      const words = `\uE004${templates.length - 1}\uE004${name}${kept.length ? ` (${kept.join(', ')})` : ''}`;
      // A template on lines of its own, such as an infobox, stays a paragraph of its own.
      return (at === 0 || all[at - 1] === '\n') && /^(?:\n|$)/.test(all.slice(at + whole.length, at + whole.length + 1)) ? `\n${words}\n` : words;
    });
  }
  s = s.replace(/\[\[\s*category\s*:\s*([^\]|]+?)\s*(?:\|[^\]]*)?\]\]/gi, (_, t) => (tags.includes(t) || tags.push(t), ''));
  const numbers = new Map();
  s = s.replace(/<ref(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/ref\s*>)/gi, (_, attrs = '', body) => {
    const name = /\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'/>]+))/i.exec(attrs);
    const key = name ? name[1] ?? name[2] ?? name[3] : Symbol('ref');
    if (!numbers.has(key)) numbers.set(key, ctx.notes.push(body ?? ''));
    else if (body && !ctx.notes[numbers.get(key) - 1]) ctx.notes[numbers.get(key) - 1] = body;
    return `[${numbers.get(key)}]`;
  });
  s = s.replace(/<references(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/references\s*>)/gi, '\n\uE003\n').replace(/__TOC__/g, '\n\uE005\n').replace(/__[A-Z]+__/g, '');
  const noticed = new Set();
  ctx.seen = (k) => {
    const { name, line } = templates[k];
    if (noticed.has(name.toLowerCase())) return;
    noticed.add(name.toLowerCase());
    ctx.notices.push({ code: 'wikitext_template_kept_as_text', name, path: ctx.path, line, fix: `{{${name}}} has no doc form; its name and arguments are kept as words` });
  };
  const lines = s.split('\n');
  ctx.titled = lines.filter((l) => HEADING.exec(l)?.[1].length === 1).length === 1;
  const blocks = readBlocks(lines, ctx);
  const doc = { ...(ctx.title ? { title: ctx.title } : {}), ...(tags.length ? { meta: { tags } } : {}), blocks };
  return { doc, notices: ctx.notices };
}

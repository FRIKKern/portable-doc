// SPDX-License-Identifier: Apache-2.0
// MDX (Docusaurus, Nextra, Astro) rewritten, line by line, as Markdown the import reads: top-level
// import/export dropped (one notice); <Tabs> of <TabItem> as === "Label" tabs and <Admonition> as
// :::type[Title] (admonition-import.js); {/* comments */} dropped; other components' tags dropped,
// their children kept (one notice per name); {expressions} as inline code (one notice). A tag's
// children move left by their least indent, so JSX indentation is not code. Fences, inline code and
// lower-case HTML (<details>) stay as written; notices keep the page's lines.

import { frontMatter } from './front-matter.js';
import { readMarkdown } from './heading-attrs.js';

export const MDX_ESM_DROPPED = 'mdx_esm_dropped';
export const MDX_COMPONENT_KEPT_AS_WORDS = 'mdx_component_kept_as_words';
export const MDX_EXPRESSION_KEPT_AS_CODE = 'mdx_expression_kept_as_code';

const SPECIAL = /<\/(Tabs|TabItem|Admonition)\s*>\s*$/;
const TAG_LINES = 30; // a tag's attributes run over this many lines at most
const SCAN = 4000; // a tag or {expression} is at most this long, so a line of unclosed ones costs little
const MAX_NEST = 64;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;
const ESM = /^(?:import|export)(?=[\s{*])/;
const indentOf = (s) => /^[ \t]*/.exec(s)[0].length;
const blank = (s) => s.trim() === '';

// From a quote at text[i], the index of its closing quote, else -1.
const quoteEnd = (text, i) => text.indexOf(text[i], i + 1);

// The JSX tag at text[at] ('<') as { name, close, self, attrs, end }, `end` just past its '>'; else
// null. Quoted values and {expressions} are skipped, so a '>' in them does not end it. <> and </>
// are fragments, name ''. Lower-case tags are HTML, left to the Markdown import.
function tagAt(text, at) {
  const head = /<(\/?)(?:([A-Z][\w.]*)(?=[\s/>])|(?=>))/y;
  head.lastIndex = at;
  const m = head.exec(text);
  if (!m) return null;
  const from = head.lastIndex;
  let depth = 0;
  for (let i = from; i < text.length && i < at + SCAN; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || (c === '`' && depth > 0)) {
      i = quoteEnd(text, i);
      if (i < 0) return null;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth < 0) return null;
    else if (c === '>' && depth === 0) {
      const attrs = text.slice(from, i);
      return { name: m[2] ?? '', close: m[1] === '/', self: attrs.trimEnd().endsWith('/'), attrs, end: i + 1 };
    }
  }
  return null;
}

// The index of the '}' that closes the '{' at text[at], else -1.
function braceEnd(text, at) {
  let depth = 0;
  for (let i = at; i < text.length && i < at + SCAN; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      i = quoteEnd(text, i);
      if (i < 0) return -1;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  return -1;
}

// A tag's string attributes: name="v", name='v' or name={"v"}; others ''.
function attrsOf(src) {
  const out = {};
  for (const m of src.matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\}))?/g)) out[m[1]] ||= m[2] ?? m[3] ?? m[4] ?? m[5] ?? '';
  return out;
}

const codeSpan = (s) => (s.includes('`') ? `\`\` ${s} \`\`` : `\`${s}\``);

const named = (st, name, n) => name && !st.names.has(name) && st.names.set(name, n);

// A text line with its {/* comments */} dropped, {expressions} as inline code and component tags
// dropped (their words stay); code spans stay as written. `st.comment` carries an open comment on.
function inline(line, st, n) {
  let out = '';
  let i = 0;
  let j;
  const noClose = new Set(); // run lengths with no closing run later on the line
  if (st.comment) {
    const end = line.indexOf('*/}');
    if (end < 0) return '';
    st.comment = false;
    i = end + 3;
  }
  while (i < line.length) {
    const c = line[i];
    if (c === '\\') {
      out += line.slice(i, i + 2);
      i += 2;
    } else if (c === '`') {
      const ticks = /`+/y;
      ticks.lastIndex = i;
      const run = ticks.exec(line)[0];
      const end = noClose.has(run.length) ? -1 : line.indexOf(run, i + run.length);
      if (end < 0) noClose.add(run.length);
      j = end < 0 ? i + run.length : end + run.length;
      out += line.slice(i, j);
      i = j;
    } else if (line.startsWith('{/*', i)) {
      j = line.indexOf('*/}', i + 3);
      if (j < 0) {
        st.comment = true;
        break;
      }
      i = j + 3;
    } else if (c === '{' && line[i + 1] !== '#' && (j = braceEnd(line, i)) > 0) {
      const src = line.slice(i + 1, j).trim();
      const str = /^(?:"([^"]*)"|'([^']*)')$/.exec(src);
      if (str) out += str[1] ?? str[2];
      else if (src) {
        out += codeSpan(src);
        st.expr ??= { count: 0, first: n };
        st.expr.count++;
        st.expr.last = n;
      }
      i = j + 1;
    } else {
      const t = c === '<' && tagAt(line, i);
      if (t) named(st, t.name, n);
      out += t ? '' : c;
      i = t ? t.end : i + 1;
    }
  }
  return out;
}

// The page's lines as rows: front matter ('raw'), 'fence', 'esm', 'tag' (a whole-line tag, or
// Tabs, TabItem and Admonition split from the words beside them), 'blank' or 'text'.
function rowsOf(text, esm) {
  const lines = text.split('\n').map((t, n) => ({ text: t.replace(/\r$/, ''), n }));
  const skip = frontMatter(text).lines;
  const rows = [];
  let fence = null;
  let comment = false;
  for (let i = 0; i < lines.length; i++) {
    const { text: line, n } = lines[i];
    const prev = rows.at(-1);
    if (i < skip) rows.push({ text: line, n, kind: 'raw' });
    else if (fence) {
      rows.push({ text: line, n, kind: 'fence' });
      const m = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
    } else if (comment) {
      // A {/* comment */} over lines: its lines are words the read drops, never tags or ESM.
      rows.push({ text: line, n, kind: 'text' });
      comment = !line.includes('*/}');
    } else if (FENCE.test(line)) {
      fence = FENCE.exec(line)[1];
      rows.push({ text: line, n, kind: 'fence' });
    } else if (ESM.test(line) && (!prev || prev.kind === 'raw' || blank(prev.text))) {
      // Through the blank line that ends it, or past it while a bracket is still open.
      let depth = 0;
      let end = i;
      const firstBlank = lines.findIndex((l, j) => j > i && blank(l.text));
      for (; end < lines.length && end < i + 1000; end++) {
        const t = lines[end].text;
        if (end > i && depth <= 0 && blank(t)) break;
        const bare = t.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`/g, '');
        depth += (bare.match(/[({[]/g) ?? []).length - (bare.match(/[)}\]]/g) ?? []).length;
      }
      if (depth > 0 && firstBlank > 0) end = firstBlank;
      for (let k = i; k < end; k++) rows.push({ text: '', n: lines[k].n, kind: 'esm' });
      esm.count += lines.slice(i, end).filter((l) => ESM.test(l.text)).length;
      esm.first ??= n;
      esm.last = lines[end - 1].n;
      i = end - 1;
    } else {
      const lead = indentOf(line);
      const window = line[lead] === '<' ? lines.slice(i, i + TAG_LINES).map((l) => l.text).join('\n') : '';
      const t = window && tagAt(window, lead);
      const k = t ? i + (window.slice(0, t.end).match(/\n/g)?.length ?? 0) : i;
      const rest = t ? window.slice(t.end).split('\n')[0] : '';
      const special = SPECIAL.exec(line);
      if (t && (blank(rest) || /^(?:Tabs|TabItem|Admonition)$/.test(t.name))) {
        rows.push({ text: '', n, kind: 'tag', tag: t, indent: lead });
        if (blank(rest)) i = k;
        else {
          lines[k] = { text: ' '.repeat(lead) + rest.trimStart(), n: lines[k].n };
          i = k - 1;
        }
      } else if (special && !blank(line.slice(0, special.index))) {
        rows.push({ text: line.slice(0, special.index), n, kind: 'text' });
        rows.push({ text: '', n, kind: 'tag', tag: tagAt(special[0], 0), indent: lead });
      } else {
        rows.push({ text: line, n, kind: blank(line) ? 'blank' : 'text' });
        const o = line.lastIndexOf('{/*');
        comment = o >= 0 && !line.includes('*/}', o);
      }
    }
  }
  return rows;
}

// Each tag row opening or closing a pair, to its frame { at, name, tag, min, inner }: `min` the
// least indent of the lines inside, `inner` how many Admonitions deep it holds (for its colons).
function pairsOf(rows) {
  const frames = new Map();
  const stack = [];
  const least = (indent) => stack.length && (stack.at(-1).min = Math.min(stack.at(-1).min, indent));
  rows.forEach((row, r) => {
    if (row.kind !== 'tag') return row.kind === 'text' || row.kind === 'fence' ? least(indentOf(row.text)) : undefined;
    const t = row.tag;
    const d = t.close ? stack.findLastIndex((f) => f.name === t.name) : -1;
    if (!t.close || d < 0) {
      least(row.indent);
      if (!t.self && !t.close && stack.length < MAX_NEST) stack.push({ at: r, name: t.name, tag: t, min: Infinity, inner: 0 });
      return;
    }
    while (stack.length > d) {
      const f = stack.pop();
      const paired = stack.length === d;
      if (paired) frames.set(f.at, f).set(r, f);
      const up = stack.at(-1);
      if (up) {
        up.min = Math.min(up.min, f.min);
        up.inner = Math.max(up.inner, paired && f.name === 'Admonition' ? f.inner + 1 : f.inner);
      }
    }
    least(row.indent); // a closer's indent counts in the frame around it, not its own
  });
  return frames;
}

/**
 * An MDX page as { markdown, lines, notices }: Markdown the import reads, `lines[i]` the page's line
 * (from 0) that Markdown line i comes from, and the MDX notices by line. Exported for the tests.
 */
export function mdxToMarkdown(text) {
  const esm = { count: 0 };
  const rows = rowsOf(text, esm);
  const frames = pairsOf(rows);
  const st = { names: new Map(), comment: false };
  const out = [];
  const put = (line, n) => out.push([line, n]);
  const open = [];
  let tabs = 0;
  rows.forEach((row, r) => {
    const pad = ' '.repeat(4 * tabs);
    const f = frames.get(r);
    if (row.kind === 'tag' && !f) {
      named(st, row.tag.name, row.n);
      return put('', row.n);
    }
    if (f && f.at === r) {
      const a = attrsOf(f.tag.attrs);
      const up = open.at(-1);
      f.kind = f.name === 'Tabs' ? 'tabs' : f.name === 'TabItem' && up?.kind === 'tabs' ? 'tab' : f.name === 'Admonition' ? 'callout' : 'other';
      put('', row.n);
      if (f.kind === 'tab') {
        up.count = (up.count ?? 0) + 1;
        put(`${pad}=== "${(a.label || a.value || `Tab ${up.count}`).replace(/"/g, "'")}"`, row.n);
        tabs++;
      } else if (f.kind === 'callout') {
        const type = /^[A-Za-z][\w-]*$/.test(a.type ?? '') ? a.type : 'note';
        const title = (a.title ?? '').replace(/\s+/g, ' ').trim();
        put(`${pad}${':'.repeat(3 + f.inner)}${type}${title ? `[${title}]` : ''}`, row.n);
      } else if (f.kind === 'other') named(st, f.name, row.n);
      return void open.push(f);
    }
    if (f) {
      open.pop();
      if (f.kind === 'tab') tabs--;
      if (f.kind === 'callout') put(`${' '.repeat(4 * tabs)}${':'.repeat(3 + f.inner)}`, row.n);
      return put('', row.n);
    }
    if (row.kind === 'raw') return put(row.text, row.n);
    if (row.kind !== 'text' && row.kind !== 'fence') return put('', row.n);
    const strip = Number.isFinite(open.at(-1)?.min) ? open.at(-1).min : 0;
    const moved = pad + row.text.slice(Math.min(strip, indentOf(row.text)));
    put(row.kind === 'fence' ? moved : inline(moved, st, row.n), row.n);
  });
  const notices = [];
  if (esm.count) notices.push({ code: MDX_ESM_DROPPED, path: '/blocks', line: esm.first + 1, lines: esm.last - esm.first + 1, count: esm.count });
  for (const [name, n] of st.names) notices.push({ code: MDX_COMPONENT_KEPT_AS_WORDS, path: '/blocks', line: n + 1, lines: 1, name, fix: `write <${name}> as Markdown to keep more than its words` });
  if (st.expr) notices.push({ code: MDX_EXPRESSION_KEPT_AS_CODE, path: '/blocks', line: st.expr.first + 1, lines: st.expr.last - st.expr.first + 1, count: st.expr.count, fix: 'write the value each {expression} shows as text' });
  notices.sort((x, y) => x.line - y.line);
  return { markdown: out.map(([line]) => line).join('\n'), lines: out.map(([, n]) => n), notices };
}

/**
 * readMarkdown for an MDX page: { blocks, notices, work, front? } as readMarkdown gives, the MDX
 * notices first, every notice's line the page's own. Never throws.
 */
export function readMdx(mdx, limits) {
  const text = typeof mdx === 'string' ? mdx : '';
  let pre;
  try {
    pre = mdxToMarkdown(text);
  } catch {
    return readMarkdown(text, limits);
  }
  const read = readMarkdown(pre.markdown, limits);
  const at = (line) => (Number.isInteger(line) && pre.lines[line - 1] !== undefined ? pre.lines[line - 1] + 1 : line);
  return { ...read, notices: [...pre.notices, ...read.notices.map((n) => (n.line === undefined ? n : { ...n, line: at(n.line) }))] };
}

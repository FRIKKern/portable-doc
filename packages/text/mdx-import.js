// SPDX-License-Identifier: Apache-2.0
// MDX (Markdown with JSX, as Docusaurus, Nextra and Astro sites keep docs) read by the Markdown
// import. One pass over the lines, before the parse, writes the Markdown the import already reads:
//   import … from '…' / export …   at the top level, through the next blank line: left out
//   <Tabs> <TabItem value label>    MkDocs tabs, === "label" with the body four columns in (Tab, Tabs.Tab too)
//   <Admonition type title>         a ::: callout (Callout and Aside too); Docusaurus :::tip already is one
//   {/* comment */}                 left out
//   <Other …> … </Other>, <Other /> the tags left out, the children kept, one notice per name
//   {expression}                    its source kept as inline code, one notice
// Lowercase tags (<details>, <summary>, <br />) stay HTML. Nothing changes in a code fence or in
// inline code. Each written line keeps the source line it came from, so notices name source lines.

import { readMarkdown } from './heading-attrs.js';
import { COLON_OPEN } from './admonition-import.js';
import { workMeter } from './import-work.js';

export const MDX_ESM_DROPPED = 'mdx_esm_dropped';
export const MDX_COMPONENT_KEPT_AS_TEXT = 'mdx_component_kept_as_text';
export const MDX_EXPRESSION_KEPT_AS_CODE = 'mdx_expression_kept_as_code';

const TABS = new Set(['Tabs']);
const TAB = new Set(['TabItem', 'Tab', 'Tabs.Tab']);
const CALLOUT = new Set(['Admonition', 'Callout', 'Aside']);
// Components open at once; one past it is noticed and its tags left out, as any other's.
const MAX_OPEN = 64;
// Lines a tag's attributes may run over.
const TAG_LINES = 20;

const FENCE = /^[ \t]*(`{3,}|~{3,})/;
const ESM = /^(?:import|export)\b/;
const IMPORT = /^import\s*(?:['"]|[\s\S]*?\bfrom\s*['"])/;
const EXPORT = /^export\s+(?:const|let|var|function|async|class|default|\{|\*)/;
const NAME = /^<(\/?)([A-Za-z][\w-]*(?:\.[\w-]+)*)/;
const HEADING_ID = /^\{#[\w-]+\}\s*$/;

const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;

/** The index after the `}` that closes the `{` at `j`, quotes skipped; -1 when it never closes. */
function braceEnd(s, j) {
  let depth = 0;
  for (let k = j; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === "'" || c === '`') {
      const e = s.indexOf(c, k + 1);
      if (e < 0) return -1;
      k = e;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return k + 1;
  }
  return -1;
}

/** Open brackets less closed ones in `s`, quotes skipped. */
function bracketDepth(s) {
  let depth = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (c === '"' || c === "'" || c === '`') {
      const e = s.indexOf(c, k + 1);
      if (e < 0) return depth;
      k = e;
    } else if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c)) depth--;
  }
  return depth;
}

/** A JSX tag at `s[i]` as { close, name, attrs, self, end }, an attribute's value its string, or { expr } for {…}; else null. */
function tagAt(s, i) {
  const m = NAME.exec(s.slice(i));
  if (!m) return null;
  const close = m[1] === '/';
  const attrs = Object.create(null);
  let j = i + m[0].length;
  const space = () => {
    while (j < s.length && /\s/.test(s[j])) j++;
  };
  for (;;) {
    space();
    if (j >= s.length) return null;
    if (s[j] === '>') return { close, name: m[2], attrs, self: false, end: j + 1 };
    if (s.startsWith('/>', j)) return close ? null : { close, name: m[2], attrs, self: true, end: j + 2 };
    if (close) return null;
    if (s[j] === '{') {
      const e = braceEnd(s, j);
      if (e < 0) return null;
      j = e;
      continue;
    }
    const a = /^[A-Za-z_:][\w:.-]*/.exec(s.slice(j));
    if (!a) return null;
    j += a[0].length;
    let value = true;
    space();
    if (s[j] === '=') {
      j++;
      space();
      if (s[j] === '"' || s[j] === "'") {
        const e = s.indexOf(s[j], j + 1);
        if (e < 0) return null;
        value = s.slice(j + 1, e);
        j = e + 1;
      } else if (s[j] === '{') {
        const e = braceEnd(s, j);
        if (e < 0) return null;
        const src = s.slice(j + 1, e - 1).trim();
        const lit = /^(["'`])([^"'`]*)\1$/.exec(src);
        value = lit ? lit[2] : { expr: src };
        j = e;
      } else return null;
    }
    attrs[a[0]] = value;
  }
}

const isComponent = (name) => /^[A-Z]/.test(name);
const word = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
// The labels a Nextra <Tabs items={['a', 'b']}> gives its tabs, in order.
const itemLabels = (v) => (v && typeof v === 'object' ? [...v.expr.matchAll(/(["'`])([^"'`]*)\1/g)].map((x) => x[2]) : []);

/**
 * MDX as { markdown, from, notices }: the Markdown the import reads, `from[k]` the source line
 * (1-based) of its line k + 1, and the notices of what was left out or kept as text. `meter` is
 * the import's (import-work.js): the indent a tab adds is charged on it, and where it runs out the
 * rest stays as written and `meter.stop` is its first line in `markdown`.
 */
export function mdxToMarkdown(mdx, meter = null) {
  const lines = mdx.split(/\r?\n/);
  const out = [];
  const from = [];
  const notices = [];
  const named = new Set();
  const stack = [];
  let tabDepth = 0;
  let fence = null;
  let comment = false;
  let esm = null;
  let expressions = null;

  const pad = () => '    '.repeat(tabDepth);
  // A tab's indent is charged on the import's meter: up to MAX_OPEN × 4 columns a line, the bytes this pass adds.
  const emit = (s, at) => {
    const blank = s.trim() === '';
    out.push(blank ? '' : pad() + s);
    from.push(at + 1);
    if (!blank && tabDepth) meter?.spend(4 * tabDepth);
  };
  const notice = (name, at) => {
    if (named.has(name)) return;
    named.add(name);
    notices.push({ code: MDX_COMPONENT_KEPT_AS_TEXT, path: '/blocks', line: at + 1, name });
  };
  // The columns the innermost component's children are indented by, from its first line.
  const strip = (line) => {
    const top = stack.at(-1);
    if (!top || line.trim() === '') return line;
    top.strip ??= indentOf(line);
    return line.slice(Math.min(top.strip, indentOf(line)));
  };
  const closeCallout = (c, at) => {
    const colons = ':'.repeat(3 + c.height);
    const title = c.title ? `[${c.title.replace(/[\r\n]+/g, ' ')}]` : '';
    out[c.open] = `${c.pad}${colons}${c.type}${title}`;
    out.push(`${c.pad}${colons}`);
    from.push(at + 1);
    const parent = stack.findLast((s) => s.kind === 'callout');
    if (parent) parent.height = Math.max(parent.height, c.height + 1);
  };
  const pop = (to, at) => {
    while (stack.length > to) {
      const s = stack.pop();
      if (s.kind === 'tab') tabDepth--;
      if (s.kind === 'callout') closeCallout(s, at);
    }
  };

  const open = (tag, at) => {
    const { name, attrs } = tag;
    const parent = stack.at(-1);
    if (stack.length >= MAX_OPEN) return notice(name, at);
    if (TABS.has(name)) return void (tag.self || stack.push({ kind: 'tabs', name, labels: itemLabels(attrs.items), n: 0 }));
    if (TAB.has(name)) {
      if (tag.self) return;
      const n = parent?.kind === 'tabs' ? parent.n++ : 0;
      emit('', at);
      const label = word(attrs.label) || word(attrs.title) || word(parent?.labels?.[n]) || word(attrs.value) || `Tab ${n + 1}`;
      emit(`=== "${label.replace(/"/g, "'")}"`, at);
      stack.push({ kind: 'tab', name });
      tabDepth++;
      return;
    }
    if (CALLOUT.has(name)) {
      if (tag.self) return;
      emit('', at);
      emit('', at);
      const type = /^[A-Za-z][\w-]*$/.test(word(attrs.type)) ? word(attrs.type) : 'note';
      stack.push({ kind: 'callout', name, open: out.length - 1, pad: pad(), height: 0, type, title: word(attrs.title) });
      return;
    }
    notice(name, at);
    if (!tag.self) stack.push({ kind: 'other', name });
  };
  const close = (tag, at) => {
    const k = stack.findLastIndex((s) => s.name === tag.name);
    if (k < 0) return notice(tag.name, at);
    pop(k, at);
  };

  // Inline: JSX tags left out (lowercase HTML kept), {/* */} left out, {expression} as inline code.
  const inline = (s, at) => {
    let res = '';
    for (let j = 0; j < s.length; ) {
      const c = s[j];
      if (c === '`') {
        const run = /^`+/.exec(s.slice(j))[0];
        const e = s.indexOf(run, j + run.length);
        const end = e < 0 ? j + run.length : e + run.length;
        res += s.slice(j, end);
        j = end;
      } else if (c === '\\') {
        res += s.slice(j, j + 2);
        j += 2;
      } else if (s.startsWith('{/*', j)) {
        const e = s.indexOf('*/}', j + 3);
        if (e < 0) {
          comment = true;
          break;
        }
        j = e + 3;
      } else if (c === '{') {
        const e = braceEnd(s, j);
        if (e < 0 || (/^#{1,6}\s/.test(s) && HEADING_ID.test(s.slice(j)))) {
          res += s.slice(j);
          break;
        }
        const src = s.slice(j, e);
        const ticks = src.includes('`') ? '`` ' : '`';
        res += `${ticks}${src}${[...ticks].reverse().join('')}`;
        expressions ??= { code: MDX_EXPRESSION_KEPT_AS_CODE, path: '/blocks', line: at + 1, count: 0 };
        expressions.count++;
        j = e;
      } else if (s.startsWith('<>', j) || s.startsWith('</>', j)) {
        j += s[j + 1] === '/' ? 3 : 2;
      } else if (c === '<') {
        const tag = tagAt(s, j);
        if (tag && isComponent(tag.name)) {
          // Among words a tag goes and its words stay; a close of an open component leaves it to its own line.
          if (!tag.close || !stack.some((x) => x.name === tag.name)) notice(tag.name, at);
          j = tag.end;
        } else {
          const end = tag ? tag.end : j + 1;
          res += s.slice(j, end);
          j = end;
        }
      } else {
        res += c;
        j++;
      }
    }
    return res;
  };

  // A line outside a fence: leading tags are structure, the rest is text. The lines it used up past its own.
  const line = (s, at) => {
    let rest = s;
    let used = 0;
    let wrote = false;
    for (;;) {
      const t = rest.trimStart();
      if (t.startsWith('{/*')) {
        const e = t.indexOf('*/}');
        if (e < 0) {
          comment = true;
          rest = '';
          break;
        }
        rest = t.slice(e + 3);
      } else if (t.startsWith('<>') || t.startsWith('</>')) {
        rest = t.slice(t[1] === '/' ? 3 : 2);
      } else if (t[0] === '<' && isComponent(NAME.exec(t)?.[2] ?? '')) {
        let joined = t;
        let tag = tagAt(joined, 0);
        for (let k = 1; !tag && k <= TAG_LINES && at + used + k < lines.length; k++) {
          joined += `\n${lines[at + used + k]}`;
          tag = tagAt(joined, 0);
          if (tag) used += k;
        }
        if (!tag) break;
        const before = out.length;
        if (tag.close) close(tag, at);
        else open(tag, at);
        wrote ||= out.length > before;
        rest = joined.slice(tag.end);
      } else break;
    }
    // Text ending in the close of an open component: the text, then the close.
    const tail = /<\/([A-Z][\w-]*(?:\.[\w-]+)*)\s*>\s*$/.exec(rest);
    const closes = tail && stack.some((x) => x.name === tail[1]) ? tail : null;
    const text = closes ? rest.slice(0, closes.index) : rest;
    if (text.trim() !== '') {
      emit(inline(strip(text), at), at);
      wrote = true;
    }
    if (closes) close({ name: closes[1] }, at);
    if (!wrote) emit('', at);
    return used;
  };

  let i = 0;
  if (/^---[ \t]*$/.test(lines[0] ?? '')) {
    const end = lines.findIndex((l, k) => k > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(l));
    for (; end > 0 && i <= end; i++) emit(lines[i], i);
  }
  for (; i < lines.length && !meter?.over; i++) {
    let src = lines[i];
    if (fence) {
      const body = strip(src);
      emit(body, i);
      const m = FENCE.exec(body);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && body.trim() === m[1]) fence = null;
      continue;
    }
    if (comment) {
      const e = src.indexOf('*/}');
      if (e < 0) {
        emit('', i);
        continue;
      }
      comment = false;
      src = src.slice(e + 3);
    }
    if (!stack.length && ESM.test(src)) {
      // Through the next blank line, or past it while brackets stay open, when they close before the end.
      let blank = i;
      while (blank + 1 < lines.length && lines[blank + 1].trim() !== '') blank++;
      let end = i;
      let depth = bracketDepth(src);
      while (end + 1 < lines.length && (lines[end + 1].trim() !== '' || depth > 0)) depth += bracketDepth(lines[++end]);
      if (depth > 0) end = blank;
      const chunk = lines.slice(i, end + 1).join('\n');
      if (IMPORT.test(chunk) || EXPORT.test(chunk)) {
        esm ??= { code: MDX_ESM_DROPPED, path: '/blocks', line: i + 1, count: 0 };
        esm.count += chunk.split(/\n(?=(?:import|export)\b)/).length;
        for (; i <= end; i++) emit('', i);
        i = end;
        continue;
      }
    }
    const body = strip(src);
    const f = FENCE.exec(body);
    if (f) {
      fence = f[1];
      emit(body, i);
      continue;
    }
    const colons = COLON_OPEN.exec(body.trim());
    const callout = colons && stack.findLast((s) => s.kind === 'callout');
    if (callout) callout.height = Math.max(callout.height, colons[1].length - 2);
    i += line(src, i);
  }
  if (i < lines.length) {
    // The meter ran out: the rest as written, each line its own, and the parse keeps it as plain text from here.
    meter.stop = out.length;
    for (; i < lines.length; i++) {
      out.push(lines[i]);
      from.push(i + 1);
    }
  }
  // A callout never closed is no callout: its opener is left out and its body kept.
  for (const s of stack) if (s.kind === 'callout') out[s.open] = '';
  if (esm) notices.unshift(esm);
  if (expressions) notices.push(expressions);
  return { markdown: out.join('\n'), from, notices };
}

/**
 * MDX as readMarkdown reads Markdown, { blocks, notices, work, front? }, after mdxToMarkdown: its
 * notices first, then the import's, each line a line of the MDX. Never throws.
 */
export function readMdx(mdx, limits) {
  const text = typeof mdx === 'string' ? mdx : '';
  // One meter for the whole import, the MDX pass and the Markdown read after it; readMarkdown
  // reads the limits again where it catches, should reading them throw here.
  let meter;
  try {
    meter = workMeter(limits);
  } catch {
    return readMarkdown(text, limits);
  }
  let pass;
  try {
    pass = mdxToMarkdown(text, meter);
  } catch {
    return readMarkdown(text, workMeter(meter.limits));
  }
  const read = readMarkdown(pass.markdown, meter);
  // A notice's lines, as its first and last line of the MDX.
  const back = (n) => {
    const { from } = pass;
    if (typeof n.line !== 'number' || !from[n.line - 1]) return n;
    const line = from[n.line - 1];
    const last = typeof n.lines === 'number' ? from[Math.min(n.line + n.lines - 2, from.length - 1)] : undefined;
    return last >= line ? { ...n, line, lines: last - line + 1 } : { ...n, line };
  };
  return { ...read, notices: [...pass.notices, ...read.notices.map(back)] };
}

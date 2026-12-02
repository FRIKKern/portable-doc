// SPDX-License-Identifier: Apache-2.0
// MDX, Markdown with JSX as Docusaurus, Nextra and Astro keep docs, read as the Markdown the import
// already reads, before the Markdown parse. Line for line, so each notice keeps its source line:
//   import … from / export const …    top-level statements, multi-line too, left out (one notice)
//   <Tabs> <TabItem label value>       a tabs block: each item `=== "Label"` with its body indented
//   <Admonition type title>            a callout, as Docusaurus' :::type[Title] (which reads as is)
//   {/* comment */}                    left out
//   <Other …> … </Other>, <Other />    its tags left out and its children kept; one notice per name
//   {expression}                       kept as inline code of its source (one notice)
// Front matter and code fences are not changed, past the indent a tab's body needs.

import { frontMatter } from './front-matter.js';
import { readMarkdown } from './heading-attrs.js';
import { codeSpan } from './util.js';

export const MDX_STATEMENTS_DROPPED = 'mdx_statements_dropped';
export const MDX_COMPONENT_KEPT_AS_WORDS = 'mdx_component_kept_as_words';
export const MDX_EXPRESSIONS_KEPT_AS_CODE = 'mdx_expressions_kept_as_code';

const FENCE = /^\s*(`{3,}|~{3,})/;
const IMPORT = /^import\s*(?:["'{*]|[\w$]+\s*(?:,|from\b))/;
const EXPORT = /^export\s+(?:const|let|var|function|async\s+function|class|default)\b/;
const STRINGS = /(["'`])(?:\\.|(?!\1)[^\\])*\1/g;
const JSX_TAG = /^<(\/?)([A-Z][\w.]*)/;
const HTML_TAG = /^<\/?[a-z!]/;

// Open minus closed brackets in a line of code, its strings left out.
const balance = (line) => {
  const s = line.replace(STRINGS, '""');
  return (s.match(/[({[]/g) ?? []).length - (s.match(/[)}\]]/g) ?? []).length;
};
const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;

// The index just past the `>` that ends the tag at s[i], quotes and {…} skipped; -1 when it does not end.
function tagEnd(s, i) {
  let depth = 0;
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'" || (c === '`' && depth)) {
      const k = s.indexOf(c, j + 1);
      if (k < 0) return -1;
      j = k;
    } else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '>' && depth <= 0) return j + 1;
  }
  return -1;
}

// The index just past the `}` that closes the `{` at s[i], quotes skipped; -1 when none does.
function braceEnd(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'" || c === '`') {
      const k = s.indexOf(c, j + 1);
      if (k < 0) return -1;
      j = k;
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j + 1;
  }
  return -1;
}

// A string attribute's value: key="v", key='v' or key={"v"}; else undefined.
function attr(tag, key) {
  const m = new RegExp(String.raw`\s${key}\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)'|\x60([^\x60]*)\x60)\s*\})`).exec(tag);
  return m ? m.slice(1).find((v) => v !== undefined) : undefined;
}

// A line that is one tag alone, as { close, self, name, tag }; else null.
function loneTag(line) {
  const s = line.trim();
  const m = JSX_TAG.exec(s);
  if (!m || tagEnd(s, 0) !== s.length) return null;
  return { close: m[1] === '/', self: /\/\s*>$/.test(s), name: m[2], tag: s };
}

// Whether a line opens a tag or a {/* comment */} it does not end, so the next line belongs to it.
function unfinished(line) {
  const open = line.lastIndexOf('{/*');
  if (open >= 0 && line.indexOf('*/}', open) < 0) return true;
  const m = /<\/?[A-Z][\w.]*(?=[\s/>]|$)/.exec(line);
  return m !== null && tagEnd(line, m.index) < 0;
}

/**
 * MDX text as { markdown, notices }: the Markdown readMarkdown reads, one line for each of the
 * text's, and a notice for the statements left out, one for each component kept as its words (by
 * name, at its first line) and one for the expressions kept as code. Never throws.
 */
export function mdxMarkdown(mdx) {
  const lines = (typeof mdx === 'string' ? mdx : '').replace(/\r\n?/g, '\n').split('\n');
  const named = new Map();
  const dropped = { count: 0, lines: 0, line: 0 };
  const exprs = { count: 0, line: 0 };
  const stack = []; // the open tabs, tab items and admonitions, each { kind, dedent, colons }
  let fence = null;
  let statement = null;

  const prefix = () => '    '.repeat(stack.filter((c) => c.kind === 'item').length);
  const body = (line) => {
    if (!stack.length) return line;
    if (line.trim() === '') return '';
    const cut = Math.min(indentOf(line), stack.at(-1).dedent);
    return prefix() + line.slice(cut);
  };
  // The indent of the first line with words after `i`: what a tag's body is indented by.
  const dedentAfter = (i) => {
    for (let j = i + 1; j < lines.length; j++) if (lines[j].trim()) return indentOf(lines[j]);
    return 0;
  };
  const name = (n, i) => { if (!named.has(n)) named.set(n, i + 1); };

  // A line's words with its components' tags, comments and expressions turned to Markdown.
  const words = (line, i) => {
    let out = '';
    for (let j = 0; j < line.length;) {
      const c = line[j];
      const rest = line.slice(j);
      let end = -1;
      if (c === '\\') end = j + 2;
      else if (c === '`') {
        const run = /^`+/.exec(rest)[0];
        const k = line.indexOf(run, j + run.length);
        end = k < 0 ? j + run.length : k + run.length;
      } else if (c === '$') {
        const k = line.indexOf('$', j + 1);
        end = k < 0 ? j + 1 : k + 1;
      } else if (c === '<' && HTML_TAG.test(rest)) end = tagEnd(line, j);
      else if (c === '{' && /^\{[#.][\w-]/.test(rest)) end = braceEnd(line, j); // a heading's {#id}, as heading-attrs.js reads it
      else if (c === '<' && JSX_TAG.test(rest) && (end = tagEnd(line, j)) > 0) {
        name(JSX_TAG.exec(rest)[2], i);
        j = end;
        continue;
      } else if (c === '{' && rest.startsWith('{/*')) {
        const k = line.indexOf('*/}', j);
        j = k < 0 ? line.length : k + 3;
        continue;
      } else if (c === '{' && (end = braceEnd(line, j)) > 0) {
        if (!exprs.count++) exprs.line = i + 1;
        out += codeSpan(line.slice(j, end));
        j = end;
        continue;
      }
      if (end <= j) end = j + 1;
      out += line.slice(j, end);
      j = end;
    }
    return out.trim() === '' ? '' : out;
  };

  const front = frontMatter(lines.join('\n')).lines;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (i < front) {
      out.push(line);
      continue;
    }
    if (fence) {
      const close = FENCE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && line.trim() === close[1]) fence = null;
      out.push(body(line));
      continue;
    }
    if (statement !== null || (!stack.length && (IMPORT.test(line) || EXPORT.test(line)) && (i === front || !out.at(-1).trim()))) {
      if (statement === null) {
        statement = { depth: 0, import: IMPORT.test(line) };
        if (!dropped.count++) dropped.line = i + 1;
      }
      statement.depth += balance(line);
      dropped.lines++;
      out.push('');
      const ended = statement.import ? /(["'])[^"']*\1\s*;?\s*$/.test(line) : !/[=,(\[{+\-*/:?&|.]\s*$/.test(line);
      if (statement.depth <= 0 && (ended || line.trim() === '')) statement = null;
      continue;
    }
    const open = FENCE.exec(line);
    if (open) {
      fence = open[1];
      out.push(body(line));
      continue;
    }
    for (let k = i + 1; unfinished(line) && k < lines.length && k < i + 50; k++) {
      line = `${line} ${lines[k].trim()}`;
      lines[k] = '';
    }
    const tag = loneTag(line.replace(/\{\/\*[\s\S]*?\*\/\}/g, ''));
    const top = stack.at(-1);
    if (tag && !tag.self && !tag.close && tag.name === 'Tabs') {
      stack.push({ kind: 'tabs', dedent: indentOf(line), tabs: 0 });
      out.push('');
    } else if (tag && !tag.self && !tag.close && tag.name === 'TabItem' && top?.kind === 'tabs') {
      const label = attr(tag.tag, 'label') ?? attr(tag.tag, 'value') ?? `Tab ${top.tabs + 1}`;
      top.tabs++;
      out.push(`${prefix()}=== "${label.replace(/"/g, "'")}"`);
      stack.push({ kind: 'item', dedent: dedentAfter(i) });
    } else if (tag && !tag.self && !tag.close && tag.name === 'Admonition') {
      const colons = ':'.repeat(Math.max(3, 12 - stack.filter((c) => c.kind === 'admonition').length));
      const title = attr(tag.tag, 'title');
      out.push(`${prefix()}${colons}${attr(tag.tag, 'type') ?? 'note'}${title ? `[${title}]` : ''}`);
      stack.push({ kind: 'admonition', dedent: dedentAfter(i), colons });
    } else if (tag?.close && tag.name === 'TabItem' && top?.kind === 'item') {
      stack.pop();
      out.push('');
    } else if (tag?.close && tag.name === 'Tabs' && stack.some((c) => c.kind === 'tabs')) {
      while (stack.pop().kind !== 'tabs');
      out.push('');
    } else if (tag?.close && tag.name === 'Admonition' && top?.kind === 'admonition') {
      stack.pop();
      out.push(`${prefix()}${top.colons}`);
    } else out.push(body(words(line, i)));
  }

  const notices = [];
  if (dropped.count) notices.push({ code: MDX_STATEMENTS_DROPPED, path: '/blocks', line: dropped.line, lines: dropped.lines, count: dropped.count, fix: 'MDX import and export statements are code, not words' });
  for (const [n, line] of named) notices.push({ code: MDX_COMPONENT_KEPT_AS_WORDS, path: '/blocks', line, name: n, fix: `<${n}> kept as the Markdown of its children` });
  if (exprs.count) notices.push({ code: MDX_EXPRESSIONS_KEPT_AS_CODE, path: '/blocks', line: exprs.line, count: exprs.count, fix: 'write each {expression} as its value' });
  return { markdown: out.join('\n'), notices };
}

/** MDX text read as readMarkdown reads Markdown (mdxMarkdown first): { blocks, notices, work, front? }, the MDX notices first. Never throws. */
export function readMdx(mdx, limits) {
  try {
    const { markdown, notices } = mdxMarkdown(mdx);
    const read = readMarkdown(markdown, limits);
    return { ...read, notices: [...notices, ...read.notices] };
  } catch {
    return readMarkdown(mdx, limits);
  }
}

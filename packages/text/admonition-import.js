// SPDX-License-Identifier: Apache-2.0
// MkDocs Material and Docusaurus admonitions, and MkDocs content tabs, as markdown-it block rules,
// so a fence or indented code keeps them as code. The import reads them as callouts and a tabs
// block (from-markdown.js):
//   !!! type "Title"      a body indented four columns; `???` is collapsible and folded, `???+` open
//   :::type[Title]        up to a line of as many colons or more: an outer one with more colons
//   :::type Title         holds an inner one with fewer. One never closed is no admonition.
//   === "Label"           a run of them, each with a body indented four columns, is one tabs block
// A body is read as blocks by markdown-it's own tokenize, so the import's depth and work limits
// hold there as in a quote's (import-work.js counts the lines inside a ::: body one level deeper).

import { TONE_ALIASES } from './callout-tone.js';

const TONES = new Set(['info', 'success', 'warning', 'danger', 'neutral']);
/** A callout's tone from a marker's word, `> [!type]` and the admonitions alike: a tone, an alias of one, else info. */
export function toneOf(word) {
  const raw = word.toLowerCase();
  return TONES.has(raw) ? raw : Object.hasOwn(TONE_ALIASES, raw) ? TONE_ALIASES[raw] : 'info';
}

const MKDOCS = /^(!!!|\?\?\?\+?)[ \t]+([A-Za-z][\w-]*)(?:[ \t]+[\w-]+)*(?:[ \t]+"([^"]*)")?[ \t]*$/;
/** A Docusaurus opener: its colons, its type and the rest of the line. */
export const COLON_OPEN = /^(:{3,})[ \t]*([A-Za-z][\w-]*)(.*)$/;
/** A Docusaurus closer: only colons. */
export const COLON_CLOSE = /^(:{3,})[ \t]*$/;
const TAB = /^===([+!]?)[ \t]+"([^"]*)"[ \t]*$/;

const lineText = (state, l) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l]);

// A Docusaurus title from the rest of the opener's line: `[Title]`, ` Title`, or none before
// `{attributes}`; null when the line is no opener (`:::tipx!`).
function colonTitle(rest) {
  const r = rest.trim();
  if (r === '' || r.startsWith('{')) return '';
  if (r.startsWith('[')) return r.endsWith(']') ? r.slice(1, -1).trim() : null;
  return /^[ \t]/.test(rest) ? r : null;
}

// The end of a body indented to `indent` columns, from the line after `start`: a non-blank line
// indented less ends it, and blank lines at its end are not in it.
function bodyEnd(state, start, endLine, indent) {
  let end = start + 1;
  for (let l = start + 1; l < endLine; l++) {
    if (state.isEmpty(l)) continue;
    if (state.sCount[l] < indent) break;
    end = l + 1;
  }
  return end;
}

// Lines [from, to) as blocks at `indent`, by markdown-it's own tokenize (the import's wrapper).
function body(state, from, to, indent) {
  const { blkIndent, lineMax, parentType } = state;
  state.blkIndent = indent;
  state.lineMax = to;
  state.parentType = 'admonition';
  state.md.block.tokenize(state, from, to);
  state.blkIndent = blkIndent;
  state.lineMax = lineMax;
  state.parentType = parentType;
}

// A search for a closer that found none: within one tokenize call (one level, indent and end)
// every opener after it, up to where it stopped, with as many colons or more, finds none either.
// So unclosed openers cost one scan, not one each.
const misses = new WeakMap();
function closer(state, start, endLine, k) {
  const key = `${state.level}:${state.blkIndent}:${endLine}`;
  if (!misses.has(state)) misses.set(state, new Map());
  const memo = misses.get(state);
  const miss = memo.get(key);
  if (miss && k >= miss.k && start > miss.from && start < miss.stop) return -1;
  let l = start + 1;
  for (; l < endLine; l++) {
    if (state.isEmpty(l)) continue;
    if (state.sCount[l] < state.blkIndent) break;
    const m = COLON_CLOSE.exec(lineText(state, l));
    if (m && m[1].length >= k) return l;
  }
  if (!miss || k <= miss.k || start >= miss.stop) memo.set(key, { k, from: start, stop: l });
  return -1;
}

// A title's Markdown backslash escapes (\[ \* \\ and the rest of ASCII punctuation) as the
// characters they stand for, as both sites show them: toMarkdown writes a title's words escaped.
const unescape = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');

function open(state, meta, raw, map) {
  const title = unescape(raw);
  const tok = state.push('admonition_open', 'div', 1);
  tok.meta = { ...meta, title: title === '' ? null : title };
  tok.map = map;
  if (title) state.push('admonition_title', '', 0).content = title;
}

function admonition(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const line = lineText(state, startLine);
  const mk = MKDOCS.exec(line);
  if (mk) {
    if (silent) return true;
    const end = bodyEnd(state, startLine, endLine, state.blkIndent + 4);
    const fold = mk[1] === '???' ? { collapsible: true, collapsed: true } : mk[1] === '???+' ? { collapsible: true } : {};
    open(state, { tone: toneOf(mk[2]), fold }, mk[3]?.trim() ?? '', [startLine, end]);
    body(state, startLine + 1, end, state.blkIndent + 4);
    state.push('admonition_close', 'div', -1);
    state.line = end;
    return true;
  }
  const co = COLON_OPEN.exec(line);
  const title = co ? colonTitle(co[3]) : null;
  if (title === null) return false;
  const close = closer(state, startLine, endLine, co[1].length);
  if (close < 0) return false;
  if (silent) return true;
  open(state, { tone: toneOf(co[2]), fold: {} }, title, [startLine, close + 1]);
  body(state, startLine + 1, close, state.blkIndent);
  state.push('admonition_close', 'div', -1);
  state.line = close + 1;
  return true;
}

function tabs(state, startLine, endLine, silent) {
  const runs = [];
  for (let l = startLine; l < endLine && state.sCount[l] >= state.blkIndent && state.sCount[l] - state.blkIndent < 4;) {
    const m = TAB.exec(lineText(state, l));
    if (!m || (m[1] === '!' && runs.length)) break;
    const end = bodyEnd(state, l, endLine, state.blkIndent + 4);
    runs.push({ label: m[2], line: l, end });
    for (l = end; l < endLine && state.isEmpty(l);) l++;
  }
  if (!runs.length) return false;
  if (silent) return true;
  const last = runs.at(-1).end;
  state.push('tabs_open', 'div', 1).map = [startLine, last];
  for (const { label, line, end } of runs) {
    const tok = state.push('tab_open', 'div', 1);
    tok.meta = { label };
    tok.map = [line, end];
    state.push('tab_label', '', 0).content = label;
    body(state, line + 1, end, state.blkIndent + 4);
    state.push('tab_close', 'div', -1);
  }
  state.push('tabs_close', 'div', -1);
  state.line = last;
  return true;
}

/**
 * The rules, as a markdown-it plugin. None interrupts a paragraph: each starts after a blank line.
 * They come before setext headings, so `---` under a `:::tip` line makes no heading of it.
 */
export function admonitions(md) {
  md.block.ruler.before('lheading', 'admonition', admonition);
  md.block.ruler.before('lheading', 'content_tabs', tabs);
}

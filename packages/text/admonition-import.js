// SPDX-License-Identifier: Apache-2.0
// Callouts and tabs as MkDocs Material and Docusaurus write them, read as markdown-it block rules,
// so a fence or indented code holds them as code:
//   !!! type "Title"     an admonition, its body the lines after it indented four more columns;
//   ??? / ???+ type      the same, collapsible: folded, or open (+);
//   :::type[Title]       Docusaurus, to the next line of as many colons or more (`:::type Title`
//   ...                  too), so `::::` holds a `:::` one: nesting goes by colon count;
//   :::
//   === "Label"          a content tab, its body indented four more columns; a run of them is
//                        one tabs block, and `===!` starts a new run.
// Each is a callout or tabs block whose body is read as blocks, as a callout's body is
// (from-markdown.js convert), within the same depth and work limits.

import { inline, parser } from './from-markdown-inline.js';

const TONES = new Set(['info', 'success', 'warning', 'danger', 'neutral']);
const TONE_ALIASES = { note: 'info', important: 'info', tip: 'success', warn: 'warning', caution: 'danger', error: 'danger' };

/** A callout marker's word as its tone: a tone, an alias of one, else info. */
export function toneOf(word) {
  const raw = String(word).toLowerCase();
  return TONES.has(raw) ? raw : Object.hasOwn(TONE_ALIASES, raw) ? TONE_ALIASES[raw] : 'info';
}

const BANG = /^(!!!|\?\?\?\+?)[ \t]+([A-Za-z][\w-]*)(?:[ \t]+[A-Za-z][\w-]*)*(?:[ \t]+"([^"]*)")?[ \t]*$/;
const COLON = /^(:{3,})[ \t]*([A-Za-z][\w-]*)(?:\[([^\]]*)\]|[ \t]+(\S.*?))?[ \t]*$/;
const CLOSE = /^(:{3,})[ \t]*$/;
const TAB = /^===([+!]?)[ \t]+"([^"]*)"[ \t]*$/;

const lineText = (state, line) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
// Indented four or more columns past the block's own: indented code, never an opener.
const isCode = (state, line) => state.sCount[line] - state.blkIndent >= 4;

// The line after the last line of an indented body that starts after `line`: each line indented
// `indent` columns or more, blank lines between them kept.
function indentedEnd(state, line, endLine, indent) {
  let end = line + 1;
  for (let next = line + 1; next < endLine; next++) {
    if (state.isEmpty(next)) continue;
    if (state.sCount[next] < indent) break;
    end = next + 1;
  }
  return end;
}

// Lines `from` to `to` read as blocks, `indent` columns in.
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

// A container's tokens: `type`_open with `meta`, its title as a `type`_title leaf (so text read
// flat keeps it), what `read` adds, and `type`_close.
function container(state, type, meta, start, end, title, read) {
  const tok = state.push(`${type}_open`, 'div', 1);
  tok.meta = meta;
  tok.map = [start, end];
  if (title) {
    const leaf = state.push(`${type}_title`, '', 0);
    leaf.content = title;
    leaf.map = [start, start + 1];
  }
  read();
  state.push(`${type}_close`, 'div', -1);
  state.line = end;
}

function bang(state, startLine, endLine, silent) {
  if (isCode(state, startLine)) return false;
  const m = BANG.exec(lineText(state, startLine));
  if (!m) return false;
  if (silent) return true;
  const indent = state.sCount[startLine] + 4;
  const end = indentedEnd(state, startLine, endLine, indent);
  const fold = m[1] === '???' ? { collapsible: true, collapsed: true } : m[1] === '???+' ? { collapsible: true } : {};
  const title = (m[3] ?? '').trim();
  container(state, 'admonition', { tone: toneOf(m[2]), title, fold }, startLine, end, title, () => body(state, startLine + 1, end, indent));
  return true;
}

// The line that closes a `:::` opener of `colons` colons at `startLine`, else -1: a line of that
// many colons or more, outside any fence in the body. A miss is kept for the parse, so a run of
// openers never closed is scanned once, not once each.
function closing(state, startLine, endLine, colons) {
  const miss = state.env.colonMiss;
  if (miss && miss.src === state.src && miss.indent === state.blkIndent && startLine > miss.start && startLine < miss.end && colons >= miss.colons) return -1;
  let fence = null;
  let line = startLine + 1;
  for (; line < endLine; line++) {
    if (state.isEmpty(line)) continue;
    if (state.sCount[line] < state.blkIndent) break;
    if (isCode(state, line)) continue;
    const s = lineText(state, line);
    const run = /^(`{3,}|~{3,})/.exec(s)?.[1];
    if (fence) {
      if (run && run[0] === fence[0] && run.length >= fence.length && s.slice(run.length).trim() === '') fence = null;
      continue;
    }
    if (run && !(run[0] === '`' && s.indexOf('`', run.length) !== -1)) fence = run;
    else if ((CLOSE.exec(s)?.[1].length ?? 0) >= colons) return line;
  }
  state.env.colonMiss = { src: state.src, indent: state.blkIndent, start: startLine, end: line, colons };
  return -1;
}

function colon(state, startLine, endLine, silent) {
  if (isCode(state, startLine)) return false;
  const m = COLON.exec(lineText(state, startLine));
  if (!m) return false;
  const close = closing(state, startLine, endLine, m[1].length);
  if (close === -1) return false;
  if (silent) return true;
  const title = (m[3] ?? m[4] ?? '').trim();
  container(state, 'admonition', { tone: toneOf(m[2]), title, fold: {} }, startLine, close + 1, title, () => body(state, startLine + 1, close, state.blkIndent));
  return true;
}

function tabs(state, startLine, endLine, silent) {
  if (isCode(state, startLine)) return false;
  let m = TAB.exec(lineText(state, startLine));
  if (!m) return false;
  if (silent) return true;
  const base = state.sCount[startLine];
  const run = [];
  for (let line = startLine; ;) {
    const end = indentedEnd(state, line, endLine, base + 4);
    run.push({ line, end, label: m[2].trim() });
    let next = end;
    while (next < endLine && state.isEmpty(next)) next++;
    if (next >= endLine || state.sCount[next] !== base) break;
    m = TAB.exec(lineText(state, next));
    if (!m || m[1] === '!') break;
    line = next;
  }
  const last = run.at(-1).end;
  container(state, 'tabs', {}, startLine, last, '', () => {
    for (const tab of run) container(state, 'tab', { label: tab.label }, tab.line, tab.end, tab.label, () => body(state, tab.line + 1, tab.end, base + 4));
  });
  return true;
}

parser.block.ruler.before('fence', 'admonition_bang', bang);
// A `:::` opener ends a paragraph, as a fence does; `!!!` and `===` start a block of their own.
parser.block.ruler.before('fence', 'admonition_colon', colon, { alt: ['paragraph'] });
parser.block.ruler.before('fence', 'content_tabs', tabs);

// `read` with `state` moved `levels` value levels and one block down, into `path` of the block.
function inside(state, path, levels, read) {
  const { at, blocks } = state;
  state.depth++;
  state.level += levels;
  state.blocks = `${at}${path}`;
  const out = read();
  state.blocks = blocks;
  state.level -= levels;
  state.depth--;
  state.at = at;
  return out;
}

const own = (node) => node.children.filter((c) => !c.type.endsWith('_title'));

/**
 * An admonition node as [callout]: its tone, title and fold, its first paragraph the content and
 * every block after it read by `convert` into `slots.body`, as a `> [!type]` callout's are.
 */
export function admonition(node, state, convert) {
  const { tone, title, fold } = node.tok.meta;
  const children = own(node);
  const lead = children[0]?.type === 'paragraph' ? 1 : 0;
  if (lead) state.count.visits++;
  const content = lead ? inline(children[0].children, state.level + 1, state.past) : [];
  // The callout's slots, its body, and the body's blocks.
  const body = inside(state, '/slots/body', 3, () => convert(children.slice(lead), state));
  const callout = { type: 'callout', tone, ...(title ? { title } : {}), ...fold, content };
  return [body.length ? { ...callout, slots: { body } } : callout];
}

/** A run of content tabs as [tabs]: each tab's label, and its body read by `convert` as its blocks. */
export function contentTabs(node, state, convert) {
  const tabs = node.children
    .filter((c) => c.type === 'tab')
    // The tabs array, the tab, its blocks, and the blocks in it.
    .map((tab, k) => ({ label: tab.tok.meta.label, blocks: inside(state, `/tabs/${k}/blocks`, 4, () => convert(own(tab), state)) }));
  return [{ type: 'tabs', tabs }];
}

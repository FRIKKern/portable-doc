// SPDX-License-Identifier: Apache-2.0
// toMarp: a PortableDoc document as a Marp slide deck, the Markdown Marp turns into slides (in VS Code
// and on the command line). Front matter turns Marp on (marp: true, the doc's title, paginate: true).
// The doc is cut as render --format slides cuts it: each heading at the slide level or higher (the
// doc's top heading level unless `level` is given) starts a slide after a --- break, and the blocks
// before the first make a title slide under the doc's title, with meta's author and date. Each slide's
// blocks are the Markdown writer's (toMarkdown), so its escaping holds throughout: no text of the doc
// becomes a comment, a directive or a break, and a divider block, which Marp would read as one, is left out.
// An expandable titled Notes is an HTML comment, which Marp shows as the speaker notes; a slide past
// 12 list items or 120 words goes on under its heading marked (continued); an image the doc gives a
// width is ![alt w:N](src). Nothing is fetched or read.

import { codeSource } from './blocks-prose.js';
import { toMarkdown, toPlainText } from './index.js';
import { DIRECTIVE_NAMES } from './marp-import.js';
import { isHeading, levelOf } from './mjml.js';
import { fieldOf } from './read-aliases.js';
import { asList, isMap, nonblank, str } from './util.js';

const MAX_ITEMS = 12;
const MAX_WORDS = 120;
const LISTS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list']);

const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
// The Markdown without its last line ends, cut in one walk back from the end: /\n+$/ tried each line end of a
// run as a start, a square on code holding a long run of blank lines.
function md(blocks) {
  const s = toMarkdown(blocks);
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 10) end--;
  return s.slice(0, end);
}
const text = (value) => [{ type: 'text', value }];
const wordsOf = (b) => toPlainText([b]).split(/\s+/).filter(Boolean).length;
const itemsOf = (b) => (LISTS.has(b.type) ? asList(b.items).length : 0);
const isNotes = (b) => isMap(b) && b.type === 'expandable' && oneLine(str(b.summary)).toLowerCase() === 'notes';
// A heading with no words starts no slide, and a code block with no source shows nothing on one. A
// divider is left out: Marp reads the Markdown writer's --- as a slide break, and the breaks are the cut's.
const startsSlide = (b) => isHeading(b) && toPlainText([b]).trim() !== '';
const shown = (b) => isMap(b) && b.type !== 'divider' && !(b.type === 'code' && codeSource(b).trim() === '');

/** A width the doc gives an image, as Marp's w:N, a whole number of pixels; else ''. */
function width(b) {
  const w = str(b.width).trim();
  return /^[1-9]\d{0,4}(?:\.\d+)?$/.test(w) ? `w:${Math.round(Number(w))}` : '';
}

// What YAML lets come before a node on a line: a --- document start, then anchors (&a, ending at a
// space, a { or a [) and tags (!!map, ending at a space; one holding a flow sign is a YAML error).
const PROPS = '[ \\t]*(?:---[ \\t]+)?(?:&[^\\s{}[\\],]*(?:[ \\t]+|(?=[{[]))|![^\\s{}[\\],]*[ \\t]+)*';
// A line YAML reads as a mapping key that could name a directive: a word, maybe quoted or in a flow
// collection, or an alias, and the colon that ends it, which takes the backslash.
const YAML_KEY = new RegExp(`^(${PROPS})((?:(?:[[{"'][ \\t]*)*_?[A-Za-z][\\w-]*["'\\]}]*|\\*[^\\s\`<$]+)[ \\t]*):(?=[ \\t]|$)`);
// A line YAML reads as a flow mapping or a complex key: the { or ? takes the backslash.
const YAML_OPEN = new RegExp(`^(${PROPS})()[{?]`);
// A line Marp's loose YAML, and fromMarp, read as a directive though no space follows its colon: theme:gaia.
const DIRECTIVE_KEY = new RegExp(`^([ \\t]*)(_?(?:${DIRECTIVE_NAMES.join('|')})[ \\t]*):`);

// `line` with a backslash where `re` (two groups: the anchors and tags, then the rest of the key) says
// a key or flow mapping starts. A backtick, < or $ in an anchor or tag may open code, HTML or maths,
// where a backslash is no escape, so then the line's first sign (a &, ! or -) takes it instead: YAML
// reads the line as a plain string, and Markdown reads that backslash as nothing too.
function guard(line, re) {
  const m = re.exec(line);
  if (!m) return line;
  if (/[`<$]/.test(m[1])) return line.replace(/\S/, '\\$&');
  const at = m[1].length + m[2].length;
  return `${line.slice(0, at)}\\${line.slice(at)}`;
}

// A line led by a fence marker opens code, whose lines are left as written: a fence at the margin is no
// YAML key, so the comment is no mapping, and one in a list item is indented, its lines with it, so none
// of them is a key at the top, where a directive is. A backtick fence holds no other backtick on its line
// (CommonMark): ```x``y``` is code in the text, no fence.
const FENCE = /^[ \t]*(`{3,}|~{3,})/;

/**
 * The speaker notes: the Notes body as Markdown in an HTML comment. Marp reads a comment of YAML keys as
 * directives, so each line outside code that YAML could read as a key gets a backslash Markdown reads
 * as nothing: before the colon that ends the key, or before the { or ? that opens it. The notes read back
 * as written. A --> or --!> in the text cannot close the comment early.
 */
function notes(b) {
  let fence = null; // the open code fence's marker
  const said = md(asList(fieldOf(b, 'blocks')).filter(shown))
    .replace(/--(?=!?>)/g, '- -')
    .split('\n')
    .map((line) => {
      const m = FENCE.exec(line);
      const mark = m && !(m[1][0] === '`' && line.indexOf('`', m[0].length) !== -1) ? m[1] : null;
      if (fence) {
        if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null;
        return line;
      }
      if (mark) {
        fence = mark;
        return line;
      }
      return guard(guard(guard(line, YAML_OPEN), YAML_KEY), DIRECTIVE_KEY);
    })
    .join('\n');
  return said.trim() === '' ? '' : `<!--\n${said}\n-->`;
}

/** A slide's blocks as Markdown: runs through the Markdown writer, an image with a width rewritten, the notes last. */
function write(blocks) {
  const parts = [];
  const said = [];
  let run = [];
  const flush = () => (run.length && parts.push(md(run)), (run = []));
  for (const b of blocks) {
    if (isNotes(b)) said.push(notes(b));
    else if (b.type === 'image' && width(b)) {
      flush();
      parts.push(md([b]).replace(/^!\[((?:\\[\s\S]|[^\\\]])*)\]\(/, (_, alt) => `![${alt ? `${alt} ` : ''}${width(b)}](`));
    } else run.push(b);
  }
  flush();
  return [...parts, ...said].filter((p) => p.trim() !== '').join('\n\n');
}

/** A long list as lists of at most MAX_ITEMS items, a numbered one going on from its last number. */
function pieces(b) {
  const items = asList(b.items);
  if (!LISTS.has(b.type) || items.length <= MAX_ITEMS) return [b];
  const ordered = b.ordered === true || b.type === 'ordered-list' || b.type === 'numbered_list';
  const start = Number.isInteger(b.start) ? b.start : 1;
  // Each piece takes only the fields a list is written from (blocks-prose.js list: its type, ordered, task,
  // start and items), each as { ...b } would copy it: copying the whole block for every piece was a square
  // on a long list that also holds many other fields.
  const own = (k) => (Object.prototype.propertyIsEnumerable.call(b, k) ? b[k] : undefined);
  const [type, given, task, at] = [own('type'), own('ordered'), own('task'), own('start')];
  const out = [];
  for (let k = 0; k < items.length; k += MAX_ITEMS) out.push({ type, ordered: given, task, start: ordered ? start + k : at, items: items.slice(k, k + MAX_ITEMS) });
  return out;
}

/** One slide's content as slides that each hold at most MAX_ITEMS list items and MAX_WORDS words (a longer block stays whole). */
function split(blocks) {
  const slides = [[]];
  let words = 0;
  let items = 0;
  // Whether the slide holds a block that is not notes, kept as the blocks go in: asking the slide each time
  // read its notes again for every block after them, a square on a slide of many notes.
  let filled = false;
  for (const b of blocks.flatMap(pieces)) {
    if (isNotes(b)) {
      slides.at(-1).push(b);
      continue;
    }
    const [w, i] = [wordsOf(b), itemsOf(b)];
    if (filled && (words + w > MAX_WORDS || items + i > MAX_ITEMS)) {
      slides.push([]);
      [words, items] = [0, 0];
    }
    slides.at(-1).push(b);
    filled = true;
    [words, items] = [words + w, items + i];
  }
  return slides;
}

/** A heading's Markdown `line`, `(continued)` after its words on a slide that goes on from the one before. */
const headingOf = (line, continued) => (continued && line !== '' ? `${line} (continued)` : line);

/** Meta's author (a name, or a list of names or of { name }) and date, each as written. */
function byline(meta) {
  if (!isMap(meta)) return [];
  const names = (Array.isArray(meta.author) ? meta.author : [meta.author]).map((a) => oneLine(nonblank(isMap(a) ? a.name : a))).filter(Boolean);
  const date = oneLine(nonblank(meta.date));
  return [names.join(', '), date].filter(Boolean).map((t) => ({ type: 'paragraph', content: text(t) }));
}

/** The document as a Marp deck: front matter, a title slide, then a slide per section, `---` between them. */
export function toMarp(doc, { level } = {}) {
  const isDoc = isMap(doc);
  const all = (Array.isArray(doc) ? doc : isDoc && Array.isArray(doc.blocks) ? doc.blocks : []).filter(shown);
  const title = isDoc ? oneLine(nonblank(doc.title)) : '';
  const given = Number.isInteger(level) && level >= 1 && level <= 6;
  let top = given ? level : 6;
  if (!given) for (const b of all) if (startsSlide(b)) top = Math.min(top, levelOf(b));
  const starts = all.flatMap((b, i) => (startsSlide(b) && levelOf(b) <= top ? [i] : []));
  const before = all.slice(0, starts.length ? starts[0] : all.length);
  // The title slide says the title unless the doc's first block is a heading that says it.
  const said = isHeading(all[0]) && oneLine(toPlainText([all[0]])) === title;
  const head = title && !said ? { type: 'heading', level: 1, content: text(title) } : null;
  const sections = [[head, [...(isDoc ? byline(doc.meta) : []), ...before]]];
  starts.forEach((i, k) => sections.push([all[i], all.slice(i + 1, k + 1 < starts.length ? starts[k + 1] : all.length)]));
  // Each heading is written once, not once for every slide its section goes on to.
  const slides = sections.flatMap(([h, blocks]) => {
    const line = h ? md([h]) : '';
    return split(blocks).map((part, n) => [headingOf(line, n > 0), write(part)].filter(Boolean).join('\n\n'));
  });
  const front = ['---', 'marp: true', ...(title ? [`title: ${JSON.stringify(title)}`] : []), 'paginate: true', '---'].join('\n');
  const body = slides.filter((s) => s.trim() !== '');
  return `${front}\n${body.length ? `\n${body.join('\n\n---\n\n')}\n` : ''}`;
}

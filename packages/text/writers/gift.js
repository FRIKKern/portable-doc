// SPDX-License-Identifier: Apache-2.0
// render --format gift: a doc's quiz sections as Moodle GIFT questions. Its row of the render formats
// (formats.js); this file is the whole of it. A question is a heading that ends in "?" and the block
// under it: a task list is multiple choice (one checked item =right ~wrong, more each ~%n% with n
// 100 split evenly, to 5 decimals: Moodle's import takes only grades on its list, 33.33333 not 34 or
// 33), a task list of just True and False is {T} or {F}, a definition list (a bold
// term over its definition) is matching {=term -> definition}, and one paragraph alone is short answer
// {=paragraph}. A paragraph after the answers that starts with "Feedback:" is the question's general
// feedback (####). Each question is named ::the heading path::, and a change of parent section writes a
// $CATEGORY: line. Other blocks make no question and are left out. Every word of the doc goes through
// esc, so ~ = # { } : \ and < > & in doc text stay text. Nothing is fetched or read.
import { toPlainText } from '../index.js';
import { body, LIST_TYPES } from '../blocks-prose.js';
import { inlineText } from '../inline.js';
import { itemContent, listChildren } from '../confluence.js';
import { MAX_DEPTH, asList, isMap, str } from '../util.js';

const clean = (s) => str(s).replace(/\s+/g, ' ').trim();
const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
/** Doc text as GIFT text: one line, GIFT's own signs \-escaped, and HTML's < > & as entities, since Moodle reads GIFT text as HTML. */
const esc = (s) => clean(s).replace(/[~=#{}:\\]/g, (c) => `\\${c}`).replace(/[&<>]/g, (c) => HTML[c]);
// Moodle reads a $CATEGORY line as written (a \: would show as a placeholder), so a section name keeps
// its words on one line, with each / doubled, Moodle's way to keep a slash inside one category's name.
const categoryName = (s) => clean(s).replace(/\//g, '//');

const NO_QUESTIONS = '// No questions: GIFT questions come from a heading that ends in "?" over a task list, a definition list (a bold term over its definition) or one paragraph';

const typeOf = (b) => (isMap(b) ? str(b.type) : '');
const isList = (b) => LIST_TYPES.includes(typeOf(b));
const textOf = (b) => clean(inlineText(body(b)));
const levelOf = (b) => {
  const n = Number(b.level);
  return Number.isInteger(n) && n >= 1 && n <= 6 ? n : 2;
};

const BOLD = new Set(['bold', 'strong']);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) ? str(m.type) : '');
/** Inline nodes as [text, bold] runs. */
function runs(nodes, bold = false, depth = 0, out = []) {
  if (depth > MAX_DEPTH) return out;
  if (typeof nodes === 'string' || typeof nodes === 'number') return out.push([str(nodes), bold]), out;
  if (Array.isArray(nodes)) {
    for (const n of nodes) runs(n, bold, depth + 1, out);
    return out;
  }
  if (!isMap(nodes)) return out;
  const on = bold || BOLD.has(str(nodes.type)) || asList(nodes.marks).some((m) => BOLD.has(markName(m)));
  if (str(nodes.type) !== 'text' && Array.isArray(nodes.children)) return runs(nodes.children, on, depth + 1, out);
  return out.push([inlineText(nodes), on]), out;
}
/** A definition list item's term: its words when all are bold and a definition is under it, else null. */
function termOf(item) {
  const words = runs(itemContent(item)).filter(([t]) => t.trim() !== '');
  return words.length && words.every(([, bold]) => bold) && listChildren(item).length ? clean(words.map(([t]) => t).join('')) : null;
}

/** The answers of a question from the blocks under its heading, as the lines inside { }, or null when they make none. */
function answersOf(section) {
  const [first, next] = section;
  const said = typeOf(next) === 'paragraph' ? /^feedback:\s*(.*)$/is.exec(textOf(next)) : null;
  const feedback = said && clean(said[1]) !== '' ? `####${esc(said[1])}` : '';
  const items = isList(first) ? asList(first.items) : [];
  if (isList(first) && first.task === true) {
    const choices = items.map((it) => ({ text: clean(inlineText(itemContent(it))), right: isMap(it) && it.checked === true })).filter((c) => c.text !== '');
    const right = choices.filter((c) => c.right);
    if (!right.length) return null;
    const names = choices.map((c) => c.text.toLowerCase()).sort().join();
    if (names === 'false,true') return right.length === 1 ? [`${right[0].text.toLowerCase() === 'true' ? 'T' : 'F'}${feedback}`] : null;
    // Each right answer's even share of 100, to 5 decimals as Moodle's grade list writes it (33.33333, 16.66667,
    // 14.28571, 12.5): its import refuses a grade not on the list, so whole numbers such as 34 and 33 fail it.
    const share = Number((100 / right.length).toFixed(5));
    const weight = () => (right.length === 1 ? '=' : `~%${share}%`);
    return ['', ...choices.map((c) => (c.right ? weight() : '~') + esc(c.text)), ...(feedback ? [feedback] : []), ''];
  }
  if (isList(first) && first.ordered !== true && items.length && items.every((it) => termOf(it) !== null)) {
    const pairs = items.map((it) => `=${esc(termOf(it))} -> ${esc(toPlainText(listChildren(it)))}`);
    return ['', ...pairs, ...(feedback ? [feedback] : []), ''];
  }
  if (typeOf(first) === 'paragraph' && section.length === (said ? 2 : 1) && textOf(first) !== '') return [`=${esc(textOf(first))}${feedback}`];
  return null;
}

/** The doc's questions as GIFT text, with a $CATEGORY: line each time the parent section changes. */
function toGift(doc) {
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? asList(doc.blocks) : [];
  const out = [];
  const path = [];
  let category = '';
  for (let i = 0; i < blocks.length; i++) {
    if (typeOf(blocks[i]) !== 'heading') continue;
    const text = textOf(blocks[i]);
    const level = levelOf(blocks[i]);
    while (path.length && path.at(-1).level >= level) path.pop();
    if (text.endsWith('?')) {
      let end = i + 1;
      while (end < blocks.length && typeOf(blocks[end]) !== 'heading') end++;
      const answers = answersOf(blocks.slice(i + 1, end));
      if (answers) {
        const parent = path.map((p) => categoryName(p.text)).join('/');
        if (parent !== '' && parent !== category) out.push(`$CATEGORY: ${parent}`);
        category = parent || category;
        out.push(`::${esc([...path.map((p) => p.text), text].join(' / '))}::${esc(text)}{${answers.join('\n')}}`);
      }
    }
    if (text !== '') path.push({ level, text });
  }
  return `${(out.length ? out : [NO_QUESTIONS]).join('\n\n')}\n`;
}

export const writer = {
  order: 232,
  format: {
    // Not a playground tab yet.
    name: 'gift', writer: '@portable-doc/text toGift', about: 'Moodle GIFT quiz questions: a heading that ends in "?" over a task list, a definition list or one answer paragraph', key: 'gift', ending: 'gift', mcp: true, options: [], flags: [],
    write: (doc) => toGift(doc),
  },
};

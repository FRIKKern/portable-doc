// Every writer keeps every footnote: each [n] marker in the text stays at its place in reading
// order, and each note of the doc's footnote block is written once, labelled n as its markers name
// it, with its words and its addresses. A writer may write a marker as [n] (Markdown, plain text,
// HTML, email, chat, Confluence, a man page) or as LaTeX's \footnote[n] at the marker, with
// \footnotemark[n] for a second marker to a note and for one in a heading or a table cell, whose
// \footnotetext[n] follows the block; and a note as a numbered list item, a [^n]: definition, an
// [n] entry or that footnote. Each writer's output is read back to markers and labelled notes, then
// held to the doc's. The docs are each shared case and golden with a footnote block, and the hard
// cases below; the writers are those in the registry (scripts/lib/writers.mjs) and the email and
// chat writers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toChatMessages, toEmailHtml, toLatex } from './index.js';
import { isMap, str } from './util.js';

// Writers this test does not read yet, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012) has no footnote form: Barkpark writes it, so its notes are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012) has no footnote form: Barkpark writes it, so its notes are pinned there first",
};
// The email and chat writers are no registry writers (NOT_A_WRITER), but each writes a doc's footnotes.
const EXTRA = [
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  ...['slack', 'discord'].map((flavor) => ({ name: `${flavor} chat`, writes: flavor, write: (blocks) => ({ output: toChatMessages(blocks, { flavor }).join('\n\n') }) })),
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const notes = (...texts) => ({ type: 'footnote', notes: texts.map((text) => ({ text })) });
const LINKED = 'See **the price list** at [the shop](https://example.com/prices).';
// Markers every format has a way to lose, each in a doc of its own, then all in one.
const HARD = {
  'a marker in a table cell': [{ type: 'table', head: [[t('Item')], [t('Cost')]], rows: [[[t('Pens[1]')], [t('2')]]] }, notes('Prices are from March.')],
  'a marker in a heading': [{ type: 'heading', level: 2, content: [t('Plans[1]')] }, p('Body text.'), notes('The plan is new.')],
  'a marker in a list item': [{ type: 'list', items: [{ content: [t('Ship it[1]')] }, { content: [t('Then rest')] }] }, notes('Ship on Fridays only.')],
  'two markers to one note': [p('The board[1] moves, and moves again[1].'), notes('The board updates live.')],
  'a note with a link and bold words': [{ type: 'paragraph', content: [t('Read the '), t('price list', ['strong']), t('[1].')] }, notes(LINKED)],
  'a marker with no note': [p('Known[1] and unknown[2].'), notes('Only one note.')],
  'every place at once': [
    { type: 'heading', level: 2, content: [t('Plans[1]')] },
    p('The board[2] moves, and moves again[2].'),
    { type: 'list', items: [{ content: [t('Ship it[3]')] }] },
    { type: 'table', head: [[t('Item')], [t('Cost')]], rows: [[[t('Pens[4]')], [t('2')]]] },
    p('Known[1] and unknown[5].'),
    notes('The plan is new.', 'The board updates live.', 'Ship on Fridays only.', LINKED),
  ],
};

/* ── what a doc holds ── */

const MARKER = /\[(\d+)\]/g;
const ADDRESS = /https?:\/\/[^\s)\]>"<]+/g;

/** The text values of `x` in reading order, inline code left out: its [n] is no marker. */
function textsOf(x, out = []) {
  if (Array.isArray(x)) x.forEach((y) => textsOf(y, out));
  else if (isMap(x)) {
    const code = Array.isArray(x.marks) && x.marks.some((m) => (isMap(m) ? m.type : m) === 'code');
    if (x.type === 'text' && typeof x.value === 'string' && !code) out.push(x.value);
    else if (x.type !== 'code' && x.type !== 'footnote') Object.values(x).forEach((y) => textsOf(y, out));
  }
  return out;
}

/** A doc's footnotes: each [n] in its text in reading order, and each note's text by its number (blank: none). */
function footnotesOf(blocks) {
  const block = blocks.find((b) => isMap(b) && b.type === 'footnote');
  const texts = textsOf(blocks.filter((b) => b !== block));
  return {
    markers: texts.flatMap((s) => [...s.matchAll(MARKER)].map((m) => Number(m[1]))),
    notes: (Array.isArray(block?.notes) ? block.notes : []).map((n) => (isMap(n) ? str(n.text).trim() : '')),
  };
}

/** Each doc with a footnote block that has a note with words, as [where, blocks]. */
async function docs() {
  const out = [];
  const holds = (blocks) => Array.isArray(blocks) && blocks.some((b) => isMap(b) && b.type === 'footnote') && footnotesOf(blocks).notes.some(Boolean) && validate({ blocks }).ok;
  for (const { folder, name, blocks } of await fixtureCases()) if (holds(blocks)) out.push([`fixtures/${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && holds([input])) out.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, blocks] of Object.entries(HARD)) out.push([`this test: ${name}`, blocks]);
  return out;
}

/* ── reading an output back: each marker [n], each note's label as LABEL(n) ── */

const LABEL = (n) => `\uE003${n}\uE004`;
const LABELS = /\uE003(\d+)\uE004/g;
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescapeHtml = (s) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (e, dec, hex, name) => (dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITY[name] ?? e));
const textOf = (html) => unescapeHtml(html.replace(/<[^>]*>/g, ''));
// An ordered list item opening a line: in a footnote block's list, its note's label.
const listLabels = (s) => s.replace(/^[ \t>]*(\d+)[.)] /gm, (_, n) => LABEL(n));

function markdown(output) {
  const plain = output.replace(/\\([!-\/:-@[-`{-~])/g, '$1');
  return listLabels(plain.replace(/^\[\^(\d+)\]: /gm, (_, n) => LABEL(n)));
}

// The end of the {…} group that opens at `at`, an escaped \{ or \} not counted.
function groupEnd(s, at) {
  let depth = 0;
  for (let i = at; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

const UNTEX = { '\\textbackslash{}': '\uE010', '\\textasciitilde{}': '~', '\\textasciicircum{}': '^', '\\{': '\uE011', '\\}': '\uE012' };
/** LaTeX: \footnote[n]{note} the marker [n], its note after the text; \footnotemark[n] a marker; \footnotetext[n]{note} and \item[n.] a note. */
function latex(output) {
  const held = [];
  let s = output;
  for (let at; (at = s.search(/\\(?:protect\\)?footnote(?:text)?\[\d+\]\{/)) !== -1; ) {
    const [head, kind, n] = /^\\(?:protect\\)?footnote(text)?\[(\d+)\]/.exec(s.slice(at));
    const end = groupEnd(s, at + head.length);
    if (end === -1) break;
    held.push(`${LABEL(n)}${s.slice(at + head.length + 1, end)}`);
    s = s.slice(0, at) + (kind ? '' : `[${n}]`) + s.slice(end + 1);
  }
  s = `${s}\n${held.join('\n')}`
    .replace(/\\(?:protect\\)?footnotemark\[(\d+)\]/g, '[$1]')
    .replace(/\\item\[(\d+)\.\] /g, (_, n) => LABEL(n))
    .replace(/\\textbackslash\{\}|\\textasciitilde\{\}|\\textasciicircum\{\}|\\[{}]/g, (e) => UNTEX[e])
    .replace(/\\([#$%&_])/g, '$1')
    .replace(/\\[A-Za-z]+\*?/g, ' ')
    .replace(/[{}]/g, '');
  return s.replace(/\uE010/g, '\\').replace(/\uE011/g, '{').replace(/\uE012/g, '}');
}

/** HTML: each note of a bp-footnote list labelled by its place in that list. */
function html(output) {
  const lists = output.replace(/<ol class="bp-footnote">([\s\S]*?)<\/ol>/g, (_, inner) => {
    let n = 0;
    return `\n${inner.replace(/<li\b[^>]*class="bp-footnote__note"[^>]*>/g, () => `\n${LABEL(++n)}`)}\n`;
  });
  return textOf(lists.replace(/<\/(?:p|li|h\d|tr|div)>/g, '$&\n'));
}

const READ = {
  markdown,
  text: listLabels,
  latex,
  xml: (output) => textOf(output.replace(/<li>\[(\d+)\] /g, (_, n) => LABEL(n)).replace(/<\/(?:p|li|h\d|tr)>/g, '$&\n')),
  roff: (output) =>
    output
      .replace(/^\.IP "\[(\d+)\]" 4\n/gm, (_, n) => LABEL(n))
      .replace(/\\f\[[A-Z]*\]|\\&/g, '')
      .replace(/\\\[rs\]|\\\[dq\]|\\-/g, (e) => ({ '\\[rs]': '\\', '\\[dq]': '"', '\\-': '-' })[e]),
  html,
  email: (output) => textOf(output.replace(/<li value="(\d+)"[^>]*>/g, (_, n) => LABEL(n)).replace(/<\/(?:p|li|h\d|tr)>/g, '$&\n')),
  slack: (output) => listLabels(output.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')),
  discord: (output) => listLabels(output.replace(/\\([\\*_~`|[\]<>])/g, '$1')),
};

const wordsIn = (s) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const count = (s, part) => s.split(part).length - 1;
const times = (list, x) => list.filter((y) => y === x).length;
/** Whether `seq` holds `want` in order, other items between allowed. */
const inOrder = (want, seq) => {
  let i = 0;
  for (const x of seq) if (i < want.length && x === want[i]) i++;
  return i === want.length;
};

/** What is wrong with a read-back output against the doc's footnotes: [] when it keeps them all. */
function faults(read, { markers, notes }) {
  const out = [];
  const found = [...read.replace(LABELS, ' ').matchAll(MARKER)].map((m) => Number(m[1]));
  if (!inOrder(markers, found)) out.push(`markers [${markers}] read [${found}]`);
  const labels = [...read.matchAll(LABELS)].map((m) => Number(m[1]));
  notes.forEach((note, i) => {
    const n = i + 1;
    if (note === '') return;
    if (times(labels, n) !== 1) return void out.push(`note ${n} labelled ${times(labels, n)} times`);
    const at = read.indexOf(LABEL(n)) + LABEL(n).length;
    const next = read.slice(at).search(/\n|\uE003/);
    const own = read.slice(at, next === -1 ? undefined : at + next);
    const want = wordsIn(note);
    if (wordsIn(own).slice(0, want.length).join(' ') !== want.join(' ')) out.push(`note ${n} reads "${own.trim()}"`);
    for (const url of note.match(ADDRESS) ?? []) if (count(read, url) !== 1) out.push(`note ${n}'s address ${url} written ${count(read, url)} times`);
  });
  const stray = labels.filter((n) => !notes[n - 1]);
  if (stray.length) out.push(`labels with no note: ${stray}`);
  return out;
}

/** What `writer` loses of the doc's footnotes: none when its output, or the blocks it reads back as, keeps them. */
function loses(writer, blocks) {
  const want = footnotesOf(blocks);
  const { output, readBack } = writer.write(blocks);
  const wrong = faults(READ[writer.writes](output), want);
  if (!wrong.length || !readBack) return wrong;
  return JSON.stringify(footnotesOf(readBack)) === JSON.stringify(want) ? [] : wrong;
}

test('every writer keeps each footnote marker at its place and each note once, numbered as its markers, with its words and addresses', async () => {
  const all = await docs();
  // The golden's footnote block and each hard case (Z8: no skip-pass).
  assert.ok(all.length >= Object.keys(HARD).length + 1, `${all.length} docs with footnotes`);
  assert.ok(all.some(([, blocks]) => footnotesOf(blocks).markers.length === 0), 'a footnote block with no markers');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const wrong = [];
  for (const writer of ALL) {
    assert.ok(READ[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const [where, blocks] of all) for (const fault of loses(writer, blocks)) wrong.push(`${writer.name}, ${where}: ${fault}`);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} footnote faults`);
});

test('a marker with no note stays [n] as written, a footnote in no writer', () => {
  const doc = HARD['a marker with no note'];
  for (const writer of ALL) assert.ok(READ[writer.writes](writer.write(doc).output).includes('unknown[2]'), writer.name);
  assert.doesNotMatch(toLatex(doc, { body: true }), /footnote(?:mark|text)?\[2\]/);
});

test('LaTeX holds a table cell or heading marker as \\footnotemark[n], its \\footnotetext[n] after the block, and a second marker as \\footnotemark[n]', () => {
  const out = toLatex(HARD['every place at once'], { body: true });
  assert.ok(out.includes('\\subsection{Plans\\protect\\footnotemark[1]}\n\\footnotetext[1]{The plan is new.}'), out);
  assert.ok(out.includes('The board\\protect\\footnote[2]{The board updates live.} moves, and moves again\\protect\\footnotemark[2].'), out);
  assert.ok(out.includes('Ship it\\protect\\footnote[3]{Ship on Fridays only.}'), out);
  const table = out.slice(out.indexOf('\\begin{tabular}'), out.indexOf('\\end{tabular}'));
  assert.ok(table.includes('Pens\\protect\\footnotemark[4] & 2'), table);
  assert.doesNotMatch(table, /\\footnote[[{]|\\footnotetext/);
  assert.ok(out.includes('\\end{tabular}\n\\footnotetext[4]{See **the price list** at [the shop](https://example.com/prices).}'), out);
  assert.equal(count(out, 'The board updates live.'), 1);
  // The second [1], in a paragraph, is a mark: the note is written once.
  assert.ok(out.includes('Known\\protect\\footnotemark[1] and unknown[5].'), out);
  assert.doesNotMatch(out, /\\begin\{enumerate\}/, 'every note is placed at a marker, so no list of notes is left');
  // Structurally whole: every group closes, every mark has its text, no note is written twice.
  let depth = 0;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === '\\') i++;
    else if (out[i] === '{') depth++;
    else if (out[i] === '}') assert.ok(--depth >= 0, `a } closes nothing at ${i}`);
  }
  assert.equal(depth, 0, 'every { is closed');
  const placed = [...out.matchAll(/\\(?:footnote|footnotetext)\[(\d+)\]\{/g)].map((m) => Number(m[1]));
  assert.deepEqual([...placed].sort(), [1, 2, 3, 4]);
  for (const [, n] of out.matchAll(/\\footnotemark\[(\d+)\]/g)) assert.ok(placed.includes(Number(n)), `\\footnotemark[${n}] has a note`);
});

test('two markers to one note are one note in email and chat, numbered as the marker', () => {
  const doc = HARD['two markers to one note'];
  const email = toEmailHtml(doc);
  assert.match(email, /<ol [^>]*><li value="1" [^>]*>The board updates live\.<\/li><\/ol>/);
  assert.equal(count(email, 'The board updates live.'), 1);
  assert.equal(toChatMessages(doc, { flavor: 'slack' }).join('\n\n'), 'The board[1] moves, and moves again[1].\n\n1. The board updates live.');
});

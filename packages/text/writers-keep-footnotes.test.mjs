// Every writer keeps footnotes. A footnote block holds the doc's numbered notes, and each [n] in
// the text is a marker naming note n (footnote-import.js). Each shared case (fixtures/) and golden
// with a footnote block at the top, and the hard cases below, is written by every writer in the
// registry (scripts/lib/writers.mjs), and the output is read back: each marker must stand at its
// place, after the word it follows, in reading order; each note's words must be there once, and
// each safe address in a note once; and each note must keep its number, where the format writes
// one (a list's "2.", LaTeX's \footnote[2]), and its place in the order of the notes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { asList, isMap, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// What a writer may lose of a doc's footnotes, each with why: [writer, 'marker' | 'words' |
// 'address' | 'number', why]. This list only shrinks: each row must excuse a loss in this run.
const EXCUSED = [];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
};

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const owed = (text) => text.trim() !== '' && wordsIn(text).length > 0;

/** The doc's top-level footnote block's notes, as texts ('' where a note has none). */
const notesOf = (block) => asList(isMap(block) ? block.notes : []).map((n) => (isMap(n) ? str(n.text) : ''));
const noteBlockOf = (blocks) => blocks.find((b) => isMap(b) && b.type === 'footnote');

const SKIP_KEYS = new Set(['type', '_type', 'id', 'href', 'src']);
/** Every string of `x` a reader reads as text, in order. */
function stringsOf(x, key = '', out = []) {
  if (typeof x === 'string') {
    if (!SKIP_KEYS.has(key)) out.push(x);
  } else if (Array.isArray(x)) x.forEach((y) => stringsOf(y, key, out));
  else if (isMap(x)) for (const [k, v] of Object.entries(x)) stringsOf(v, k, out);
  return out;
}

/** The markers of the doc's text, in reading order: { word, n }, `word` the word right before it, if any. */
function markersOf(blocks) {
  const text = stringsOf(blocks.filter((b) => !(isMap(b) && b.type === 'footnote')));
  return text.flatMap((s) => [...s.matchAll(/(\p{L}[\p{L}\p{N}]*)?\[(\d+)\]/gu)].map((m) => ({ word: m[1] ?? '', n: Number(m[2]) })));
}

/** The safe addresses a note's words hold. */
const addressesIn = (text) => (text.match(/\bhttps?:\/\/[^\s<>()[\]"'`*]+/g) ?? []).map((a) => a.replace(/[.,;:!?]+$/, ''));

/* ── each format read back as text: markers as [n], escapes undone ── */

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const htmlText = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITY[e]);
const LATEX_WORDS = { '\\textasciitilde{}': '~', '\\textasciicircum{}': '^', '\\textbackslash{}': '\\' };
const NORMAL = {
  markdown: (s) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1'),
  text: (s) => s,
  html: htmlText,
  xml: htmlText,
  // A note's text after \footnotetext is the note, not a marker; \footnote[n]{ and \footnotemark[n] are the marker [n].
  latex: (s) =>
    s
      .replace(/\\footnotetext\[\d+\]\{/g, ' {')
      .replace(/(?:\\protect)?\\footnote(?:mark)?\[(\d+)\]/g, '[$1]')
      .replace(/\\textasciitilde\{\}|\\textasciicircum\{\}|\\textbackslash\{\}/g, (e) => LATEX_WORDS[e])
      .replace(/\\([#$%&_{}])/g, '$1'),
  roff: (s) => s.replace(/\\f\[[A-Z]*\]|\\&/g, '').replace(/\\-/g, '-').replace(/\\\[rs\]/g, '\\').replace(/\\\[dq\]/g, '"'),
};
// Where a format writes a note's number, what stands right before its words.
const LABEL = {
  markdown: (k) => `(?:^|\\n)[ \\t]*${k}[.)][ \\t]+`,
  text: (k) => `(?:^|\\n)[ \\t]*${k}[.)][ \\t]+`,
  latex: (k) => `\\\\footnote(?:text)?\\[${k}\\]\\{|\\\\item\\[${k}\\.\\] `,
  xml: (k) => `<li>\\[${k}\\] `,
  roff: (k) => `\\.IP "\\[${k}\\]" 4\\n`,
};

/** Where `seq` of words starts in `list`, each from `from`: every start. */
function starts(list, seq) {
  const out = [];
  const low = seq.map((w) => w.toLowerCase());
  for (let i = 0; i + low.length <= list.length; i++) if (low.every((w, j) => list[i + j] === w)) out.push(i);
  return out;
}

/**
 * What a writer loses of a doc's footnotes: [kind, what], kind 'marker', 'words', 'address' or
 * 'number'. A writer whose output reads back as blocks is read from those blocks.
 */
function losses(writer, blocks) {
  const notes = notesOf(noteBlockOf(blocks));
  const { output, readBack } = writer.write(blocks);
  let text;
  let back = null;
  if (readBack) {
    back = notesOf(noteBlockOf(readBack));
    text = [...stringsOf(readBack.filter((b) => !(isMap(b) && b.type === 'footnote'))), ...back].join('\n');
  } else text = NORMAL[writer.writes](output);
  const out = [];
  // Each marker at its place: after the word it follows, past the marker before it.
  let at = 0;
  for (const { word, n } of markersOf(blocks)) {
    const re = new RegExp(`${word ? `(?<![\\p{L}\\p{N}])${escRe(word)}` : ''}\\[${n}\\]`, 'giu');
    re.lastIndex = at;
    const m = re.exec(text);
    if (m) at = m.index + m[0].length;
    else out.push(['marker', `[${n}]${word ? ` after "${word}"` : ''}`]);
  }
  const list = wordsIn(text).map((w) => w.toLowerCase());
  const other = JSON.stringify(blocks.filter((b) => !(isMap(b) && b.type === 'footnote')));
  let last = -1;
  notes.forEach((note, i) => {
    const k = i + 1;
    if (!owed(note)) return;
    const found = starts(list, wordsIn(note));
    if (found.length !== 1) out.push(['words', `note ${k}, there ${found.length} times`]);
    for (const a of addressesIn(note)) {
      const times = text.split(a).length - 1;
      if (other.includes(a) ? times < 1 : times !== 1) out.push(['address', `${a} of note ${k}, there ${times} times`]);
    }
    // Its number: the note back at its place, its label before its words, and after the note before it.
    if (back) {
      if (back[i] !== note) out.push(['number', `note ${k} reads back as ${JSON.stringify(back[i])}`]);
    } else if (LABEL[writer.writes] && !new RegExp(`(?:${LABEL[writer.writes](k)})[^\\p{L}\\p{N}]*${escRe(wordsIn(note)[0])}`, 'u').test(output)) {
      out.push(['number', `note ${k} is not written as number ${k}`]);
    }
    if (found.length && !back) {
      if (found[0] < last) out.push(['number', `note ${k} stands before note ${k - 1}`]);
      last = found[0];
    }
  });
  return out;
}

const t = (value) => ({ type: 'text', value });
// The places a marker is hard to keep, in one doc: a heading, a list item and a table cell, a
// note with two and three markers, a note holding a link and bold words, a marker with no note,
// and a note first marked in a table.
const HARD = [
  { type: 'heading', level: 2, text: 'Sources and their notes[1]' },
  { type: 'paragraph', content: [t('The plan holds[1] and the guide says[2] so, as the first source said again[1]. A marker with no note stays[7].')] },
  { type: 'list', ordered: false, items: [[t('Every item keeps its mark[3]')]] },
  {
    type: 'table',
    head: [[t('Name')], [t('Remark')]],
    rows: [[[t('Cellar')], [t('A cell keeps its mark[2]')]], [[t('Attic')], [t('Measured first here[4]')]]],
  },
  {
    type: 'footnote',
    notes: [
      { text: 'Quoted from the yearly report.' },
      { text: 'See [the reading guide](https://example.com/guide) and **bold words** there.' },
      { text: 'Lists are numbered from one.' },
      { text: 'Taken in the spring survey.' },
    ],
  },
];

/** Every doc of the shared cases, the goldens and the hard case with a footnote at the top that holds a note, each once. */
async function footnoteDocs() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  docs.push(['this test: the hard cases', HARD]);
  const seen = new Set();
  return docs.filter(([, blocks]) => {
    const key = JSON.stringify(blocks);
    if (!Array.isArray(blocks) || seen.has(key) || !notesOf(noteBlockOf(blocks)).some(owed)) return false;
    seen.add(key);
    return true;
  });
}

test('every writer keeps each footnote marker in place and each note, its words, its addresses and its number, or a listed row excuses it', async () => {
  const docs = await footnoteDocs();
  assert.ok(docs.some(([where]) => where === 'goldens/blocks/footnote.golden.json'), 'the footnote golden is not read');
  assert.ok(docs.length >= 2, `${docs.length} docs with footnotes`);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = [];
  for (const writer of WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(writer.write([]).readBack || NORMAL[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const [where, blocks] of docs) {
      for (const [kind, what] of losses(writer, blocks)) {
        const row = EXCUSED.find(([w, k]) => w === writer.name && k === kind);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${kind} ${what} of ${where}`);
      }
    }
    read.push(writer.name);
  }
  assert.deepEqual(wrong, [], `${wrong.length} footnote losses`);
  // No skip-pass (Z8): every writer but the unread was read.
  assert.equal(read.length, WRITERS.length - Object.keys(UNREAD).length);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, k]) => `${w} ${k}`), [], 'excused rows no footnote needs: take them out');
});

test('the hard cases keep every marker and note in readable Markdown, round-trip Markdown, plain text, HTML and LaTeX', () => {
  assert.equal(validate({ blocks: HARD }).ok, true, 'the hard cases are a valid doc');
  // Markers to notes 1 to 4, three to one note, and one to no note.
  assert.deepEqual(markersOf(HARD).map((m) => m.n), [1, 1, 2, 1, 7, 3, 2, 4]);
  for (const name of ['readable Markdown', 'round-trip Markdown', 'plain text', 'LaTeX', ...HTML]) {
    const writer = WRITERS.find((w) => w.name === name);
    assert.deepEqual(losses(writer, HARD), [], name);
  }
});

test("the hard cases' LaTeX holds together: a heading's and a table's markers are \\footnotemark, each mark has its note's text once", () => {
  const latex = WRITERS.find((w) => w.name === 'LaTeX').write(HARD).output;
  // Braces pair up, the escaped ones left out.
  let depth = 0;
  for (const c of latex.replace(/\\[{}]/g, '')) {
    if (c === '{') depth++;
    if (c === '}') depth--;
    assert.ok(depth >= 0, 'a } closes no {');
  }
  assert.equal(depth, 0, 'a { is never closed');
  // \footnote in a section's title or a tabular is lost or moves: there each marker is \footnotemark.
  const headings = latex.split('\n').filter((l) => /^\\(?:sub)*section\{|^\\paragraph\{/.test(l));
  assert.equal(headings.length, 1);
  assert.match(headings[0], /notes\\protect\\footnotemark\[1\]\}$/);
  const tabular = /\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/.exec(latex)[0];
  assert.doesNotMatch(`${headings[0]}\n${tabular}`, /\\footnote[[{]/);
  assert.match(tabular, /mark\\protect\\footnotemark\[2\]/);
  assert.match(tabular, /here\\protect\\footnotemark\[4\]/);
  // A note first marked in the heading or the table follows it as \footnotetext.
  assert.match(latex, /\\footnotemark\[1\]\}\n\\footnotetext\[1\]\{Quoted from the yearly report\.\}/);
  assert.match(latex, /\\end\{tabular\}\n\\footnotetext\[4\]\{Taken in the spring survey\.\}/);
  // Each note's text once, numbered as the doc numbers it; each mark names a note so written.
  for (const n of [1, 2, 3, 4]) assert.equal(latex.match(new RegExp(`\\\\footnote(?:text)?\\[${n}\\]\\{`, 'g'))?.length, 1, `note ${n}`);
  assert.match(latex, /says\\protect\\footnote\[2\]\{See \[the reading guide\]\(https:\/\/example\.com\/guide\) and \*\*bold words\*\* there\.\}/);
  assert.equal(latex.match(/\\footnotemark\[(\d+)\]/g).length, 5);
  // The marker with no note stays as typed, and every note was placed at a marker: no list of notes is left.
  assert.match(latex, /stays\[7\]\./);
  assert.doesNotMatch(latex, /\\begin\{enumerate\}/);
});

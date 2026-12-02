// Every writer keeps every footnote: a footnote block holds the notes and the text holds [n]
// markers (footnote-import.js). Each doc with a footnote block in the shared cases (fixtures/), the
// goldens and the hard case below is written by every writer in the registry
// (scripts/lib/writers.mjs), and its output is read back to markers and notes: each marker must
// stand after its word, in reading order, in the writer's form ([n], \[n\], [^n], or in LaTeX
// \footnote[n] or \footnotemark[n]); each note's words must be in one note numbered as the doc
// numbers it; and each address a note holds must be written once. The word test
// (writers-keep-words.test.mjs) passes a writer that writes a note twice, numbers it anew or
// drops a footnote in a table cell; this one does not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { asList, isMap, str } from './util.js';

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// What a writer may lose of a doc's footnotes, each with why: [writer, 'marker' | 'note' |
// 'numbering' | 'address', why]. This list only shrinks: each row must excuse a loss in this run.
const EXCUSED = [];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
};

const t = (value) => ({ type: 'text', value });
// Markers every format has a way to lose: in a heading, a list item and a table cell, two to one
// note, one with no note, and a note holding bold words and a link.
const HARD = [
  { type: 'heading', level: 2, content: [t('Plan Alpha[1]')] },
  { type: 'paragraph', content: [t('Bravo[2] says it and Charlie[1] says it again.')] },
  { type: 'list', items: [{ content: [t('Delta[3] in a list')] }, { content: [t('Echo with none')] }] },
  { type: 'table', head: [[t('Name')], [t('Cost')]], rows: [[[t('Foxtrot[4]')], [t('5')]]] },
  { type: 'paragraph', content: [t('Golf[9] has no note.')] },
  {
    type: 'footnote',
    notes: [
      { text: 'Hotel note words.' },
      { text: 'India holds **bold words** and [a link](https://example.com/notes) here.' },
      { text: 'Juliet note words.' },
      { text: 'Kilo note from the table.' },
    ],
  },
];

const tokens = (s) => str(s).match(/[\p{L}\p{N}]+/gu) ?? [];
/** Whether `want` stands in `got` in order, other tokens (an escape's name) between them. */
function holds(got, want) {
  let i = 0;
  for (const g of got) if (i < want.length && g === want[i]) i++;
  return want.length > 0 && i === want.length;
}
const ADDRESS = /\bhttps?:\/\/[^\s)\]}>"'<]+/g;
const count = (s, part) => s.split(part).length - 1;

/** Every string of `x` outside footnote and code blocks and inline code, in reading order. */
function bodyText(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) x.forEach((y) => bodyText(y, out));
  else if (isMap(x) && x.type !== 'footnote' && x.type !== 'code') for (const [k, v] of Object.entries(x)) if (k !== 'type') bodyText(v, out);
  return out;
}

/** The first top-level footnote block's notes, as each writer numbers them: its nth note is [n]. */
const notesOf = (blocks) => asList(asList(blocks).find((b) => isMap(b) && b.type === 'footnote')?.notes).map((n) => (isMap(n) ? str(n.text) : ''));

/** A doc's footnotes: its notes, and each marker in its text after its word, as { word, n }. */
function footnotesOf(blocks) {
  const markers = bodyText(blocks).flatMap((s) => [...s.matchAll(/([\p{L}\p{N}]+)\[(\d+)\]/gu)].map((m) => ({ word: m[1], n: Number(m[2]) })));
  return { notes: notesOf(blocks), markers };
}

/* ── reading each format back: { text } to find markers and addresses in, { notes } as [n, words] ── */

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
// A tag parts words (a table's cells), so it reads as a space.
const htmlText = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITY[e]);
const pairs = (output, re) => [...output.matchAll(re)].map((m) => [Number(m[1] ?? m[2]), m[3] ?? m[2]]);

const READERS = {
  // An ordered list of notes (readable Markdown) or [^n]: definition lines (round-trip).
  markdown: (output) => ({ text: output, notes: [...output.matchAll(/^(?:\s*(\d+)[.)] |\[\^(\d+)\]: )(.*)$/gm)].map((m) => [Number(m[1] ?? m[2]), m[3]]) }),
  text: (output) => ({ text: output, notes: pairs(output, /^\s*(\d+)[.)] (.*)$/gm) }),
  // \footnote[n]{…} at its marker, \footnotetext[n]{…} after a heading or table, \item[n.] for a note no marker placed.
  latex: (output) => ({
    text: output,
    notes: [
      ...pairs(output, /\\footnote(?:text)?\[(\d+)\]\{((?:\\[{}]|\{\}|[^{}])*)\}/g),
      ...pairs(output, /^\\item\[(\d+)\.\] (.*)$/gm),
    ],
  }),
  xml: (output) => ({ text: htmlText(output), notes: pairs(output, /<li>\[(\d+)\] ([\s\S]*?)<\/li>/g).map(([n, s]) => [n, htmlText(s)]) }),
  roff: (output) => ({ text: output, notes: pairs(output, /^\.IP "\[(\d+)\]" 4\n(.*)$/gm) }),
  // The reader's notes are an <ol>: a note's number is its place.
  html: (output) => ({
    text: htmlText(output),
    notes: [...output.matchAll(/<ol class="bp-footnote">([\s\S]*?)<\/ol>/g)].flatMap(([, ol]) => [...ol.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m, i) => [i + 1, htmlText(m[1])])),
  }),
};

/** Read-back blocks: their text, and the notes of their first top-level footnote block. */
function readBlocks(blocks) {
  const notes = notesOf(blocks).map((s, i) => [i + 1, s]);
  return { text: [...bodyText(blocks), ...notes.map(([, s]) => s)].join('\n'), notes };
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A marker in a writer's form: LaTeX writes a note's marker as a command, every format else as [n] (escaped, or [^n]). */
const markOf = (latex, n) => (latex ? String.raw`\\protect\\footnote(?:mark)?\[${n}\]` : String.raw`\\?\[\\?\^?${n}\\?\]`);

/** What a writer loses of a doc's footnotes, as [kind, what]. */
function losses(writer, doc) {
  const { output, readBack } = writer.write(doc.blocks);
  const read = readBack ? readBlocks(readBack) : READERS[writer.writes](output);
  const { notes, markers } = doc;
  const lost = [];
  // Each marker after its word, in reading order.
  let at = 0;
  for (const { word, n } of markers) {
    const latex = !readBack && writer.writes === 'latex' && !!notes[n - 1];
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escRe(word)}(?:${markOf(latex, n)})`, 'gu');
    re.lastIndex = at;
    const m = re.exec(read.text);
    if (m) at = re.lastIndex;
    else lost.push(['marker', `${word}[${n}]`]);
  }
  // Each note's words in one note, under the doc's number; each address it holds written once.
  notes.forEach((text, i) => {
    if (text.trim() === '') return;
    const holding = read.notes.filter(([, s]) => holds(tokens(s), tokens(text)));
    if (holding.length !== 1) lost.push(['note', `note ${i + 1} (${holding.length} times)`]);
    else if (holding[0][0] !== i + 1) lost.push(['numbering', `note ${i + 1} written as ${holding[0][0]}`]);
    for (const url of text.match(ADDRESS) ?? []) if (count(read.text, url) !== 1) lost.push(['address', `${url} in note ${i + 1} (${count(read.text, url)} times)`]);
  });
  // No note under a number the doc gives another note, or none.
  for (const [n, s] of read.notes) if (!notes[n - 1] || !holds(tokens(s), tokens(notes[n - 1]))) lost.push(['numbering', `a note written as ${n}`]);
  return lost;
}

/** Every doc with a top-level footnote block in the shared cases, the goldens and the hard case, as { where, hard, blocks, notes, markers }. */
async function footnoteDocs() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their footnotes only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  docs.push(['this test: the hard case', HARD]);
  return docs
    .filter(([, blocks]) => Array.isArray(blocks) && blocks.some((b) => isMap(b) && b.type === 'footnote' && Array.isArray(b.notes)))
    .map(([where, blocks]) => ({ where, hard: blocks === HARD, blocks, ...footnotesOf(blocks) }));
}

test('every writer keeps each footnote marker after its word and each note once, numbered as the doc numbers it, or a listed row excuses it', async () => {
  const docs = await footnoteDocs();
  // The hard case and the footnote golden at least, and markers to read.
  assert.ok(docs.length >= 2, `${docs.length} docs with footnotes`);
  assert.ok(docs.some((d) => d.where.startsWith('goldens/')), 'no golden with a footnote');
  assert.ok(docs.reduce((n, d) => n + d.markers.length, 0) >= 6, 'too few markers to read');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(writer.write([]).readBack || READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    let n = 0;
    for (const doc of docs) {
      for (const [kind, what] of losses(writer, doc)) {
        const row = EXCUSED.find(([w, k]) => w === writer.name && k === kind);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses ${kind} ${what} of ${doc.where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} footnote losses`);
  // No skip-pass (Z8): each writer read every doc, and most writers were read.
  assert.deepEqual([...read].filter(([, n]) => n !== docs.length).map(([w]) => w), [], 'a writer read too few docs');
  assert.ok(read.size >= WRITERS.length - Object.keys(UNREAD).length && read.size >= 8, `${read.size} writers read`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, k]) => `${w} ${k}`), [], 'excused rows no footnote needs: take them out');
});

test('the hard case keeps every marker and note in readable Markdown, round-trip Markdown, plain text, HTML and LaTeX', async () => {
  assert.equal(validate({ blocks: HARD }).ok, true);
  const [hard] = (await footnoteDocs()).filter((d) => d.hard);
  assert.deepEqual(hard.markers.map(({ word, n }) => `${word}[${n}]`), ['Alpha[1]', 'Bravo[2]', 'Charlie[1]', 'Delta[3]', 'Foxtrot[4]', 'Golf[9]']);
  for (const name of ['readable Markdown', 'round-trip Markdown', 'plain text', 'LaTeX', ...HTML]) {
    const writer = WRITERS.find((w) => w.name === name);
    assert.deepEqual(losses(writer, hard), [], name);
  }
});

/** Whether TeX's braces and environments close in order: escaped braces and \\ row ends left out. */
function closes(tex) {
  let depth = 0;
  for (const ch of tex.replace(/\\[{}\\]/g, '')) {
    if (ch === '{') depth++;
    else if (ch === '}' && --depth < 0) return false;
  }
  const open = [];
  for (const [, side, name] of tex.matchAll(/\\(begin|end)\{([^}]*)\}/g)) {
    if (side === 'begin') open.push(name);
    else if (open.pop() !== name) return false;
  }
  return depth === 0 && open.length === 0;
}

test('LaTeX marks a footnote in a table cell or a heading with \\footnotemark and writes its \\footnotetext after the block; a note marked twice is written once', () => {
  const latex = WRITERS.find((w) => w.name === 'LaTeX').write(HARD).output;
  assert.ok(closes(latex), latex);
  const tabular = latex.slice(latex.indexOf('\\begin{tabular}'), latex.indexOf('\\end{tabular}'));
  assert.match(tabular, /Foxtrot\\protect\\footnotemark\[4\] & 5 \\\\/);
  assert.doesNotMatch(tabular, /\\footnote[[{]/);
  assert.ok(latex.includes('\\end{tabular}\n\\footnotetext[4]{Kilo note from the table.}'), latex);
  assert.ok(latex.includes('\\subsection{Plan Alpha\\protect\\footnotemark[1]}\n\\footnotetext[1]{Hotel note words.}'), latex);
  assert.ok(latex.includes('Bravo\\protect\\footnote[2]{India holds **bold words** and [a link](https://example.com/notes) here.} says'), latex);
  assert.ok(latex.includes('Charlie\\protect\\footnotemark[1] says'), latex);
  assert.ok(latex.includes('\\item Delta\\protect\\footnote[3]{Juliet note words.} in a list'), latex);
  assert.ok(latex.includes('Golf[9] has no note.'), latex);
  assert.equal(count(latex, 'Hotel'), 1);
  // Every note was placed at a marker, so no list of notes is left to write.
  assert.doesNotMatch(latex, /\\begin\{enumerate\}/);
});

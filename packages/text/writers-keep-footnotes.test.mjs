// Every writer keeps every footnote: each [n] marker in the text that names a note of the doc's
// footnote block (the first one at the top, as toLatex, toRst and toWikitext read it) stays in its
// place in reading order, and each note keeps its words, each safe address in it once, and its
// number. Each golden and shared case (fixtures/) with a footnote block, and the hard cases below,
// is written by each writer in the registry (scripts/lib/writers.mjs) and by the email and chat
// writers, and its output read back to markers and notes as its format holds them: [n] as written
// (Markdown, text, Confluence, roff, HTML, email, chat), \footnote, \footnotemark and \footnotetext
// (LaTeX), <ref> (wikitext), [#note-n]_ (rst), or the blocks a writer's output reads back as.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toChatMessages, toEmailHtml, toLatex, toMarkdown, toPlainText } from './index.js';
import { asList, isMap, safeUrl, str } from './util.js';

// What a writer may lose of a footnote, each with why: [writer, 'marker' | 'note' | 'number' |
// 'address', why]. This list only shrinks: each row must excuse a loss in this run.
const EXCUSED = [];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
};
// Shared-case folders whose footnotes this test does not read, each with why.
const FOLDERS_UNREAD = {
  'round-trip': "generated forms of each block with sample values, no markers a writer owes a note; round-trip.test.mjs reads each back",
};
// The email and chat writers are no registry writers (NOT_A_WRITER), but each writes a doc's notes.
const EXTRA = [
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  ...['slack', 'discord'].map((flavor) => ({ name: `${flavor} chat`, writes: 'chat', write: (blocks) => ({ output: toChatMessages(blocks, { flavor }).join('\n\n') }) })),
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

const t = (value) => ({ type: 'text', value });
const para = (s) => ({ type: 'paragraph', content: [t(s)] });
const notes = (...texts) => ({ type: 'footnote', notes: texts.map((text) => ({ text })) });
const LINKED = 'Surveyed at https://example.com/source by the **bold words** team.';
// Every place a marker can sit, out of the notes' order, a note named twice, and a marker with no note.
const MIXED = [
  { type: 'heading', level: 2, content: [t('Field results[2]')] },
  para('The count rose[1] and stayed high[1].'),
  { type: 'list', items: ['North field[3]', 'South field'] },
  { type: 'table', head: ['Site', 'Count'], rows: [['East[2]', '12'], ['West', '7[3]']] },
  para('A marker with no note[9] stays as typed.'),
  notes('Measured in spring.', LINKED, 'Counted twice at the north gate.'),
];
// Markers every format has a way to lose: each a doc of its own.
const HARD = {
  'a marker in a heading': [{ type: 'heading', level: 2, content: [t('Field results[1]')] }, notes('Measured in spring.')],
  'a marker in a list item': [{ type: 'list', items: ['North field[1]', 'South field'] }, notes('Counted twice at the north gate.')],
  'a marker in a table cell': [{ type: 'table', head: ['Site', 'Count'], rows: [['East[1]', '12']] }, notes('From the east gate.')],
  'two markers to one note': [para('The count rose[1] and stayed high[1].'), notes('Measured in spring.')],
  'a note with a link and bold words': [para('See the survey[1].'), notes(LINKED)],
  'a marker with no note': [para('A marker with no note[2] stays as typed[1].'), notes('Measured in spring.')],
  'every place at once': MIXED,
};

/** Every doc with a note in a footnote block at its top: the goldens', the shared cases' and the hard cases. */
async function allDocs() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their footnotes only to a valid doc.
      if (isMap(input) && footnotesOf([input]).notes.size && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) if (!Object.hasOwn(FOLDERS_UNREAD, folder) && footnotesOf(blocks).notes.size) docs.push([`${folder} ${name}`, blocks]);
  for (const [name, blocks] of Object.entries(HARD)) {
    assert.ok(validate({ blocks }).ok, name);
    docs.push([`this test: ${name}`, blocks]);
  }
  return docs;
}

/* ── a doc's own markers and notes ── */

const MARK = /\[(\d+)\]/g;
const numbersIn = (s, has) => [...s.matchAll(MARK)].map((m) => Number(m[1])).filter(has);

/**
 * The notes of the doc's first top-level footnote block, n to text (an empty note left out), each
 * [n] naming one, in reading order, and the block's path, as a writer's `lost` names it.
 */
function footnotesOf(blocks) {
  const at = blocks.findIndex((b) => isMap(b) && b.type === 'footnote');
  const block = blocks[at];
  const noteMap = new Map();
  if (block) asList(block.notes).forEach((note, i) => (isMap(note) && str(note.text).trim() !== '' ? noteMap.set(i + 1, str(note.text)) : null));
  const markers = [];
  const walk = (x, key) => {
    if (typeof x === 'string') return void (key !== 'type' && key !== 'id' && markers.push(...numbersIn(x, (n) => noteMap.has(n))));
    if (Array.isArray(x)) return x.forEach((y) => walk(y, key));
    // A footnote block's notes are no markers; code, inline or a block, keeps [n] as written.
    if (!isMap(x) || x.type === 'footnote' || x.type === 'code') return;
    for (const [k, v] of Object.entries(x)) walk(v, k);
  };
  walk(blocks, '');
  return { notes: noteMap, markers, path: `/blocks/${at}` };
}

/* ── how each format holds a marker and a note ── */

// A word of a note: letters and digits, which every format's escapes leave whole.
const words = (s) => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const holdsWords = (note, text) => {
  const have = new Set(words(text));
  return words(note).every((w) => have.has(w));
};
// A note as each format lists it, its number in front: [n] for Confluence, roff, email and chat, n. in Markdown, text and wikitext.
const LISTED = {
  markdown: /^[ \t]*(\d+)[.)] (.*)$/gm,
  text: /^[ \t]*(\d+)[.)] (.*)$/gm,
  xml: /<li>\[(\d+)\] ([\s\S]*?)<\/li>/g,
  roff: /^\.IP "\[(\d+)\]" 4\n(.*)$/gm,
  wikitext: /^(\d+)\. (.*)$/gm,
  rst: /^\.\. \[#note-(\d+)\] (.*)$/gm,
  latex: /^\\item\[(\d+)\.\] (.*)$/gm,
  email: /<p\b[^>]*>\[(\d+)\] ([\s\S]*?)<\/p>/g,
  chat: /^\[(\d+)\] (.*)$/gm,
};
// Markdown and Discord escape a bracket; read back, it is the bracket.
const unescape = (s) => s.replace(/\\([[\]])/g, '$1');
// A LaTeX argument, its escapes and one level of braces inside.
const ARG = String.raw`((?:\\.|[^{}\\]|\{[^{}]*\})*)`;
const LATEX = new RegExp(String.raw`\\footnote\{${ARG}\}|\\footnotemark(?:\[(\d+)\])?|\\footnotetext\[(\d+)\]\{${ARG}\}`, 'g');

/**
 * `out` read back as `{ markers, listed }`: each marker in reading order, as its note's number
 * ({ n }) or its note's text ({ text }), and each note the output holds, with the number it gives
 * it ({ n, text }) or, where the note sits at its marker, none ({ text }).
 */
function readBack(format, raw, has) {
  if (format === 'latex') {
    const markers = [];
    const printed = new Map();
    let count = 0;
    // \footnote and a bare \footnotemark take the next number; \footnotemark[k] and \footnotetext[k] name theirs.
    for (const m of raw.matchAll(LATEX)) {
      if (m[1] !== undefined) markers.push(printed.set(++count, m[1]) && count);
      else if (m[0].startsWith('\\footnotemark')) markers.push(m[2] === undefined ? ++count : Number(m[2]));
      else printed.set(Number(m[3]), m[4]);
    }
    const listed = [...printed.values()].map((text) => ({ text }));
    for (const m of raw.matchAll(LISTED.latex)) listed.push({ n: Number(m[1]), text: m[2] });
    return { markers: markers.map((k) => ({ text: printed.get(k) ?? '' })), listed };
  }
  if (format === 'wikitext') {
    const markers = [...raw.matchAll(/<ref name="fn-(\d+)"(?: \/>|>([\s\S]*?)<\/ref>)/g)].map((m) => ({ n: Number(m[1]), text: m[2] }));
    const listed = [...markers.filter((m) => m.text !== undefined), ...[...raw.matchAll(LISTED.wikitext)].map((m) => ({ n: Number(m[1]), text: m[2] }))];
    return { markers: markers.map(({ n }) => ({ n })), listed };
  }
  if (format === 'rst') {
    return { markers: [...raw.matchAll(/\[#note-(\d+)\]_/g)].map((m) => ({ n: Number(m[1]) })), listed: [...raw.matchAll(LISTED.rst)].map((m) => ({ n: Number(m[1]), text: m[2] })) };
  }
  // The rest write a marker as [n] in the text and list the notes, each under its number.
  const out = unescape(raw);
  if (format === 'html') {
    const lists = [...out.matchAll(/<ol class="bp-footnote">([\s\S]*?)<\/ol>/g)];
    const listed = lists.flatMap((l) => [...l[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((m, i) => ({ n: i + 1, text: m[1] })));
    const rest = lists.reduce((s, l) => s.replace(l[0], ''), out);
    return { markers: numbersIn(rest, has).map((n) => ({ n })), listed };
  }
  const found = [...out.matchAll(LISTED[format])];
  const rest = found.reduce((s, m) => s.replace(m[0], ''), out);
  return { markers: numbersIn(rest, has).map((n) => ({ n })), listed: found.map((m) => ({ n: Number(m[1]), text: m[2] })) };
}

/** The note a marker's text is: the one of the most words that it holds all of. */
const noteOfText = (text, noteMap) =>
  [...noteMap].filter(([, note]) => holdsWords(note, text)).sort((a, b) => words(b[1]).length - words(a[1]).length)[0]?.[0] ?? 0;

// A note's addresses: each http or https address in its words that the writers link.
const addressesOf = (note) => (note.match(/https?:\/\/[^\s<>"'\]]+/g) ?? []).map((u) => u.replace(/[.,;:!?)*]+$/, '')).filter((u) => safeUrl(u) !== null);
const count = (s, part) => s.split(part).length - 1;

/** What `writer` loses of the doc's footnotes: [what, detail], what 'marker', 'note', 'number' or 'address'. */
function losses(writer, blocks) {
  const want = footnotesOf(blocks);
  const { output, lost: listed = [], readBack: back } = writer.write(blocks);
  // A writer that lists the footnote block as lost says so itself, as writers-keep-words reads it:
  // round-trip Markdown cannot keep notes with ids ([^n]: lines drop them, a fence takes no footnote).
  if (listed.includes(want.path)) return [];
  let got;
  if (back) {
    // A writer whose output reads back as blocks is read as those blocks.
    const read = footnotesOf(back);
    got = { markers: read.markers.map((n) => ({ n })), listed: [...read.notes].map(([n, text]) => ({ n, text })) };
  } else got = readBack(writer.writes, output, (n) => want.notes.has(n));
  const lost = [];
  const markers = got.markers.map((m) => (m.n !== undefined ? m.n : noteOfText(m.text, want.notes)));
  if (JSON.stringify(markers) !== JSON.stringify(want.markers)) lost.push(['marker', `markers ${JSON.stringify(markers)}, not ${JSON.stringify(want.markers)}`]);
  for (const [n, note] of want.notes) {
    const holding = got.listed.filter((l) => holdsWords(note, l.text));
    if (!holding.length) lost.push(['note', `note ${n}`]);
    else if (!holding.some((l) => l.n === undefined || l.n === n)) lost.push(['number', `note ${n} listed as ${holding.map((l) => l.n).join(', ')}`]);
    for (const url of addressesOf(note)) if (count(output, url) !== 1) lost.push(['address', `${url} in note ${n} written ${count(output, url)} times`]);
  }
  return lost;
}

test('every writer keeps each footnote marker in its place and each note with its words, its address once and its number, or a listed row excuses it', async () => {
  const docs = await allDocs();
  // No skip-pass (Z8): the footnote golden and each hard case.
  assert.ok(docs.length >= Object.keys(HARD).length + 1, `${docs.length} docs`);
  assert.ok(docs.some(([where]) => where.startsWith('goldens/')), 'no golden with a footnote');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  for (const writer of ALL) {
    for (const [where, blocks] of docs) {
      for (const [what, detail] of losses(writer, blocks)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses a ${what} at ${where}: ${detail}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} footnotes lose a part`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no footnote needs: take them out');
});

/** Whether `tex`'s braces, its escaped ones aside, close in order. */
function bracesClose(tex) {
  let depth = 0;
  for (const ch of tex.replace(/\\[{}\\]/g, '')) {
    if (ch === '{') depth++;
    else if (ch === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

test("the hard doc keeps its markers and notes in Markdown, round-trip Markdown, plain text, HTML and LaTeX, LaTeX's \\footnotemark in a table and a heading with its \\footnotetext after", () => {
  const md = toMarkdown(MIXED);
  assert.ok(md.includes('## Field results\\[2\\]'), md);
  assert.match(md, /^2\. Surveyed at https:\/\/example\.com\/source by the /m);
  const { markdown } = toMarkdown(MIXED, { mode: 'round-trip' });
  assert.match(markdown, /^\[\^2\]: Surveyed at https:\/\/example\.com\/source by the \*\*bold words\*\* team\.$/m);
  assert.match(toPlainText(MIXED), /^2\. Surveyed at https:\/\/example\.com\/source by the \*\*bold words\*\* team\.$/m);
  const html = WRITERS.find((w) => w.name === 'HTML').write(MIXED).output;
  assert.ok(html.includes('Field results[2]</h2>') && html.includes(`<li class="bp-footnote__note">${LINKED}</li>`), html);

  // A \footnote in a tabular or a \section argument is lost or moves: there the marker is a
  // \footnotemark and its \footnotetext follows the block; a note named again is \footnotemark[k].
  const tex = toLatex(MIXED, { body: true });
  assert.ok(bracesClose(tex), tex);
  for (const env of new Set([...tex.matchAll(/\\begin\{(\w+\*?)\}/g)].map((m) => m[1]))) assert.equal(count(tex, `\\begin{${env}}`), count(tex, `\\end{${env}}`), env);
  assert.match(tex, /^\\subsection\{Field results\\protect\\footnotemark\{\}\}\n\\footnotetext\[1\]\{Surveyed at https:\/\/example\.com\/source by the \*\*bold words\*\* team\.\}$/m);
  assert.ok(tex.includes('The count rose\\protect\\footnote{Measured in spring.} and stayed high\\protect\\footnotemark[2].'), tex);
  const tabular = tex.slice(tex.indexOf('\\begin{tabular}'), tex.indexOf('\\end{tabular}'));
  assert.ok(tabular.includes('East\\protect\\footnotemark[1]') && tabular.includes('7\\protect\\footnotemark[3]'), tabular);
  assert.doesNotMatch(tabular, /\\footnote\{|\\footnotetext/);
  // Every note sits at a marker, so the notes block lists none.
  assert.doesNotMatch(tex, /\\item\[\d+\.\]/);
  assert.equal(count(tex, 'https://example.com/source'), 1, tex);

  const cell = toLatex(HARD['a marker in a table cell'], { body: true });
  assert.ok(bracesClose(cell), cell);
  assert.match(cell, /East\\protect\\footnotemark\{\} & 12 \\\\\n\\bottomrule\n\\end\{tabular\}\n\\footnotetext\[1\]\{From the east gate\.\}/);
});

test('email and chat write the notes at the end, each led by the [n] its markers name', () => {
  const mail = toEmailHtml(MIXED);
  assert.ok(mail.includes(`>[2] ${LINKED}</p>`) && mail.includes('Field results[2]</h2>'), mail);
  const slack = toChatMessages(MIXED, { flavor: 'slack' }).join('\n\n');
  assert.match(slack, /\n\[1\] Measured in spring\.\n\[2\] Surveyed at https:\/\/example\.com\/source by the \*\*bold words\*\* team\.\n\[3\] Counted twice at the north gate\.$/);
  const discord = toChatMessages(MIXED, { flavor: 'discord' }).join('\n\n');
  assert.ok(discord.includes('[2] Surveyed at https://example.com/source by the \\*\\*bold words\\*\\* team.'), discord);
});

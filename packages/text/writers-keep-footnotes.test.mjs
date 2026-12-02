// Every writer keeps a doc's footnotes: each [n] marker at its place in reading order, and each
// note of the footnote block (the first at the top, as import makes it) once, its words and
// addresses whole, under its own number. Each shared case (fixtures/) and golden with a footnote
// block, and the hard cases below (a marker in a heading, a list item and a table cell, two
// markers to one note, a note with an address and bold words, a marker with no note, notes cited
// out of order), is written by every writer in the registry (scripts/lib/writers.mjs) and read
// back: a marker is [n] in the text, a \footnote[n] or \footnotemark[n] in LaTeX; a note is an
// item of the last numbered list (Markdown, plain text), of <ol class="bp-footnote"> (HTML), an
// <li>[n] (Confluence), an .IP "[n]" (roff), a \footnote[n], \footnotetext[n] or \item[n.]
// (LaTeX), or a note of the read-back footnote block.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { asList, isMap, str } from './util.js';

// What a writer may lose of a doc's footnotes, each with why: [writer, 'markers' | 'notes' |
// 'numbering' | 'addresses', why]. This list only shrinks: each row must excuse a doc in this run.
const EXCUSED = [];
// Writers this test does not read yet, each with why.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its footnotes are pinned there first",
};

const norm = (s) => str(s).replace(/\s+/g, ' ').trim();
const markersIn = (s) => [...s.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
const ADDRESS = /\bhttps?:\/\/[^\s<>()]+/g;
const addressesIn = (s) => (s.match(ADDRESS) ?? []).map((a) => a.replace(/[.,;:!?]+$/, ''));

/** Every string under `x` in order, ids and types left out: the words a reader reads, in its order. */
function strings(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) strings(y, out);
  else if (isMap(x)) for (const [key, value] of Object.entries(x)) if (key !== 'type' && key !== 'id') strings(value, out);
  return out;
}

/** What blocks hold: { markers, notes: [[n, text]], stream }; the notes of the first top-level footnote block, each [n] in the other blocks. */
function footnotesOf(blocks) {
  const list = asList(blocks);
  const noteBlock = list.find((b) => isMap(b) && b.type === 'footnote');
  const notes = noteBlock ? asList(noteBlock.notes).map((n, i) => [i + 1, norm(isMap(n) ? n.text : '')]).filter(([, t]) => t !== '') : [];
  const stream = strings(list.filter((b) => !(isMap(b) && b.type === 'footnote'))).join('\n');
  return { markers: markersIn(stream), notes, stream };
}

/* ── reading footnotes back out of each format: { stream, notes: [[label | null, text]] } ── */

/** Markdown and plain text: the last run of numbered lines is the footnote list, n. its number. */
function readLines(output, unescape = (s) => s) {
  const lines = output.split('\n');
  let end = lines.length;
  while (end > 0 && !/^\d{1,9}\. /.test(lines[end - 1])) end--;
  let start = end;
  while (start > 0 && /^\d{1,9}\. /.test(lines[start - 1])) start--;
  const notes = lines.slice(start, end).map((l) => /^(\d{1,9})\. (.*)$/.exec(l)).map(([, n, t]) => [Number(n), norm(unescape(t))]);
  return { stream: unescape([...lines.slice(0, start), ...lines.slice(end)].join('\n')), notes };
}
const unMarkdown = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unHtml = (s) => s.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([0-9a-f]+));/gi, (e, name, dec, hex) => (name ? ENTITY[name.toLowerCase()] : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))));
const untag = (s) => unHtml(s.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, ''));

/** HTML: each <ol class="bp-footnote">'s items, numbered from 1; the rest of the body is the text. */
function readHtml(output) {
  const notes = [];
  const body = output.replace(/<head>[\s\S]*?<\/head>/i, '').replace(/<ol class="bp-footnote">([\s\S]*?)<\/ol>/g, (_, inner) => {
    [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].forEach((m, i) => notes.push([i + 1, norm(untag(m[1]))]));
    return '';
  });
  return { stream: untag(body), notes };
}

/** Confluence storage format: a note is an <li> that opens with its [n]. */
function readXml(output) {
  const notes = [];
  const body = output.replace(/<li>\[(\d+)\] ([^<]*)<\/li>/g, (_, n, t) => (notes.push([Number(n), norm(unHtml(t))]), ''));
  return { stream: untag(body), notes };
}

const ROFF = { '\\[rs]': '\\', '\\[dq]': '"', '\\-': '-', '\\&': '' };
const unRoff = (s) => s.replace(/\\\[rs\]|\\\[dq\]|\\-|\\&|\\f\[[A-Z]*\]/g, (e) => ROFF[e] ?? '');
/** roff: a note is an .IP "[n]" paragraph; a request's name is left out of the text. */
function readRoff(output) {
  const notes = [];
  const body = output.replace(/^\.IP "\[(\d+)\]" 4\n(.*)$/gm, (_, n, t) => (notes.push([Number(n), norm(unRoff(t))]), ''));
  return { stream: unRoff(body.replace(/^\.[A-Za-z]+[ \t]?/gm, '')), notes };
}

const TEX = { '\\textbackslash{}': '\\', '\\textasciitilde{}': '~', '\\textasciicircum{}': '^' };
const unTex = (s) => s.replace(/\\text(?:backslash|asciitilde|asciicircum)\{\}|\\([#$%&_{}])/g, (e, c) => c ?? TEX[e]);
/** A {group} of TeX opening at s[i]: its inside and the index after it, an escaped brace kept inside. */
function group(s, i) {
  if (s[i] !== '{') return ['', i];
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return [s.slice(i + 1), s.length];
}
/** LaTeX: \footnote[n]{note} is marker n and its note, \footnotemark[n] the marker, \footnotetext[n]{note} and \item[n.] note the note. */
function readLatex(output) {
  const notes = [];
  const CMD = /\\(?:protect\\)?(footnotemark|footnotetext|footnote)(?:\[(\d+)\])?/y;
  let stream = '';
  for (let i = 0; i < output.length; ) {
    CMD.lastIndex = i;
    const m = CMD.exec(output);
    if (!m) {
      stream += output[i];
      i++;
      continue;
    }
    const n = m[2] === undefined ? null : Number(m[2]);
    i = CMD.lastIndex;
    if (m[1] !== 'footnotemark') {
      const [inside, after] = group(output, i);
      notes.push([n, norm(unTex(inside))]);
      i = after;
    }
    if (m[1] !== 'footnotetext') stream += `[${n ?? '?'}]`;
  }
  stream = stream.replace(/^\\item\[(\d+)\.\] (.*)$/gm, (_, n, t) => (notes.push([Number(n), norm(unTex(t))]), ''));
  return { stream: unTex(stream), notes };
}

const READERS = { markdown: (o) => readLines(o, unMarkdown), text: (o) => readLines(o), html: readHtml, xml: readXml, roff: readRoff, latex: readLatex };

/** What a writer loses of a doc's footnotes: a Set of 'markers', 'notes', 'numbering' and 'addresses'. */
function losses(writer, blocks) {
  const want = footnotesOf(blocks);
  const { output, readBack } = writer.write(blocks);
  const got = readBack ? footnotesOf(readBack) : READERS[writer.writes](output);
  const lost = new Set();
  if (JSON.stringify(markersIn(got.stream)) !== JSON.stringify(want.markers)) lost.add('markers');
  if (got.notes.length !== want.notes.length) lost.add('notes');
  const all = [got.stream, ...got.notes.map(([, t]) => t)].join('\n');
  for (const [n, text] of want.notes) {
    const same = got.notes.filter(([, t]) => t === text);
    if (same.length !== 1) lost.add('notes');
    else if (same[0][0] !== null && same[0][0] !== n) lost.add('numbering');
    for (const a of addressesIn(text)) if (all.split(a).length - 1 !== 1) lost.add('addresses');
  }
  return lost;
}

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
// Footnotes every format has a way to drop: each must come back whole.
const HARD = {
  'markers in a heading, a list item and a table cell, two to one note, a note with an address and bold words, and a marker with no note': [
    { type: 'heading', level: 2, content: [t('Results[1]')] },
    para('First claim[1] and second[2], again[1].'),
    { type: 'list', items: [{ content: [t('An item with a note[3]')] }] },
    { type: 'table', head: [[t('Name')], [t('Value')]], rows: [[[t('Pen[4]')], [t('2')]]] },
    para('A marker with no note[9] stays as typed.'),
    {
      type: 'footnote',
      notes: [{ text: 'One source.' }, { text: 'Two sources.' }, { text: 'See **the guide** at https://example.com/guide for more.' }, { text: 'Four sources.' }],
    },
  ],
  'notes cited out of order': [para('Later[2] then earlier[1].'), { type: 'footnote', notes: [{ text: 'The first note.' }, { text: 'The second note.' }] }],
};
const HARD_DOC = HARD['markers in a heading, a list item and a table cell, two to one note, a note with an address and bold words, and a marker with no note'];

/** Every shared case and golden with a footnote block, and the hard cases, as { where, hard, blocks }. */
async function footnoteDocs() {
  const docs = (await fixtureCases()).filter(({ blocks }) => asList(blocks).some((b) => isMap(b) && b.type === 'footnote')).map(({ folder, name, blocks }) => ({ where: `${folder} ${name}`, hard: false, blocks }));
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their footnotes only to a valid doc.
      if (isMap(input) && input.type === 'footnote' && validate({ blocks: [input] }).ok) docs.push({ where: `goldens/${dir}/${file}`, hard: false, blocks: [input] });
    }
  }
  for (const [name, blocks] of Object.entries(HARD)) docs.push({ where: `this test: ${name}`, hard: true, blocks });
  return docs;
}

test("every writer keeps each footnote marker at its place and each note's words and addresses once under its number, or a listed row excuses it", async () => {
  const docs = await footnoteDocs();
  // The goldens' footnote at least, and the hard cases.
  assert.ok(docs.filter((d) => !d.hard).length >= 1, 'no shared case or golden holds a footnote block');
  assert.ok(docs.every((d) => footnotesOf(d.blocks).notes.length), 'a doc with no note to read');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  const read = new Map();
  for (const writer of WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name))) {
    assert.ok(writer.write([]).readBack || READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    let n = 0;
    for (const { where, blocks } of docs) {
      for (const what of losses(writer, blocks)) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name} loses the ${what} of ${where}`);
      }
      n++;
    }
    read.set(writer.name, n);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} footnote losses`);
  // No skip-pass (Z8): each writer read every doc.
  assert.deepEqual([...read].filter(([, n]) => n !== docs.length).map(([w]) => w), [], 'a writer read too few docs');
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no doc needs: take them out');
});

test('the hard-case doc keeps every marker and note in readable Markdown, round-trip Markdown, plain text, HTML and LaTeX', () => {
  const want = footnotesOf(HARD_DOC);
  assert.deepEqual(want.markers, [1, 1, 2, 1, 3, 4, 9]);
  for (const name of ['readable Markdown', 'round-trip Markdown', 'plain text', 'HTML', 'LaTeX']) {
    const writer = WRITERS.find((w) => w.name === name);
    assert.deepEqual([...losses(writer, HARD_DOC)], [], name);
  }
});

test('LaTeX writes a marker in a table cell or a heading as \\footnotemark[n], its \\footnotetext[n] after, a second marker as the mark alone, and holds together', () => {
  const latex = WRITERS.find((w) => w.name === 'LaTeX').write(HARD_DOC).output;
  const tabular = /\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/.exec(latex)[0];
  assert.match(tabular, /Pen\\protect\\footnotemark\[4\] & 2 \\\\/);
  assert.doesNotMatch(tabular, /\\footnote[[{]/);
  assert.match(latex, /\\end\{tabular\}\n\\footnotetext\[4\]\{Four sources\.\}/);
  assert.match(latex, /\\subsection\{Results\\protect\\footnotemark\[1\]\}\n\\footnotetext\[1\]\{One source\.\}/);
  assert.match(latex, /First claim\\protect\\footnotemark\[1\] and second\\protect\\footnote\[2\]\{Two sources\.\}, again\\protect\\footnotemark\[1\]\./);
  assert.match(latex, /no note\[9\] stays/);
  // Each note is written once, and no note list is left over: every note was placed at a marker.
  for (const note of ['One source.', 'Two sources.', 'Four sources.', 'https://example.com/guide']) assert.equal(latex.split(note).length - 1, 1, note);
  assert.doesNotMatch(latex, /\\begin\{enumerate\}/);
  // Structurally whole: braces balance outside escapes, and each \begin meets its \end.
  let depth = 0;
  for (let i = 0; i < latex.length; i++) {
    if (latex[i] === '\\') i++;
    else if (latex[i] === '{') depth++;
    else if (latex[i] === '}') assert.ok(--depth >= 0, `a } closes nothing at ${i}`);
  }
  assert.equal(depth, 0);
  const open = [];
  for (const [, kind, name] of latex.matchAll(/\\(begin|end)\{([^}]*)\}/g)) {
    if (kind === 'begin') open.push(name);
    else assert.equal(open.pop(), name);
  }
  assert.deepEqual(open, []);
});

// Every writer keeps every footnote: each [n] marker in the text (packages/text/footnote-import.js)
// is where it was in reading order, as its format writes one (Markdown's \[n\], LaTeX's
// \footnote[n] and \footnotemark[n], plain text's [n]), and each note of the doc's footnote block
// is written once, numbered n, with its words and its http, https and mailto addresses. A marker
// with no note stays [n]. Each writer in the registry (scripts/lib/writers.mjs) and the email and
// chat writers write each golden and shared case with a footnote block, and the hard cases below.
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
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012) has no footnote form: Barkpark writes it, so its footnotes are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012) has no footnote form: Barkpark writes it, so its footnotes are pinned there first",
};
// The email and chat writers are no registry writers (NOT_A_WRITER), but each writes a doc's footnotes.
const EXTRA = [
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  ...['slack', 'discord'].map((flavor) => ({ name: `${flavor} chat`, writes: flavor, write: (blocks) => ({ output: toChatMessages(blocks, { flavor }).join('\n\n') }) })),
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

const t = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
const notes = (...texts) => ({ type: 'footnote', notes: texts.map((text) => ({ text })) });
const LINKED = 'See **the report** at [the site](https://example.com/report) or https://example.org/b.';
// Places a marker can sit, each written alone with its notes after it.
const HARD = {
  'a marker in a paragraph': [para('Soil holds water[1].'), notes('Mostly in clay.')],
  'a marker in a heading': [{ type: 'heading', level: 2, content: [t('Results[1]')] }, para('Read on.'), notes('Measured in May.')],
  'a marker in a list item': [{ type: 'list', items: [{ content: [t('An item[1]')] }, { content: [t('Another')] }] }, notes('Listed once.')],
  'a marker in a table cell': [{ type: 'table', head: [[t('Name')], [t('Value[1]')]], rows: [[[t('pen')], [t('two[2]')]]] }, notes('In grams.', 'Rounded down.')],
  'two markers to one note': [para('First claim[1] and the same again[1].'), notes('One source for both.')],
  'a note with a link and bold words': [para('As reported[1].'), notes(LINKED)],
  'a marker with no note': [para('Kept[1] and dangling[9].'), notes('The only note.')],
  'markers out of order': [para('Later[2] then earlier[1].'), notes('Note one.', 'Note two.')],
};
// Every place at once: the doc the LaTeX structure test reads.
const WHOLE = [
  { type: 'heading', level: 2, content: [t('Results[1]')] },
  para('First claim[1] and second[2].'),
  { type: 'list', items: [{ content: [t('An item[2]')] }] },
  { type: 'table', head: [[t('Name')], [t('Value[3]')]], rows: [[[t('pen')], [t('two[1]')]]] },
  para('No note here[9].'),
  notes('The first source.', LINKED, 'A third note.'),
];
HARD['every place at once'] = WHOLE;

/* ── what a doc holds ── */

// Fields that hold no words a reader sees as text.
const NOT_TEXT = new Set(['type', 'id', 'href', 'src', 'lang', 'align', 'anchor', 'level', 'tone']);
/** Each [n] in the doc's text outside its footnote blocks, in reading order: a table's head before its rows. */
function markersIn(x, out = []) {
  if (typeof x === 'string') for (const [, n] of x.matchAll(/\[(\d+)\]/g)) out.push(Number(n));
  else if (Array.isArray(x)) x.forEach((y) => markersIn(y, out));
  else if (isMap(x) && x.type !== 'footnote') {
    const keys = Object.keys(x).filter((k) => !NOT_TEXT.has(k) && k !== 'head');
    if (Object.hasOwn(x, 'head')) keys.unshift('head');
    keys.forEach((k) => markersIn(x[k], out));
  }
  return out;
}
/** The notes of the doc's first top-level footnote block with words, as [n, text]. */
const notesIn = (blocks) => {
  const block = blocks.find((b) => isMap(b) && b.type === 'footnote');
  return block ? (Array.isArray(block.notes) ? block.notes : []).map((n, i) => [i + 1, isMap(n) ? str(n.text).trim() : '']).filter(([, s]) => s !== '') : [];
};

const wordsIn = (s) => (s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? []).map((w) => w.toLowerCase());
const addressesIn = (s) => (s.match(/\b(?:https?:\/\/|mailto:)[^\s()<>[\]"']+/g) ?? []).map((a) => a.replace(/[.,;:!?]+$/, ''));

/** Each doc with a footnote: the goldens', the shared cases' (one footnote block, last) and the hard cases. */
async function docs() {
  const out = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && input.type === 'footnote' && validate({ blocks: [input] }).ok) out.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const c of await fixtureCases()) {
    const blocks = c.blocks;
    if (!Array.isArray(blocks) || !isMap(blocks.at(-1)) || blocks.at(-1).type !== 'footnote') continue;
    if ((JSON.stringify(blocks).match(/"type":"footnote"/g) ?? []).length !== 1 || !validate({ blocks }).ok) continue;
    out.push([`${c.folder}/${c.name}`, blocks]);
  }
  for (const [name, blocks] of Object.entries(HARD)) out.push([`this test: ${name}`, blocks]);
  return out;
}

/* ── how each format holds markers and notes: { markers: [n…], notes: [[n, text]…], text } ── */

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", nbsp: '\u00a0' };
const unescapeHtml = (s) => s.replace(/&(amp|lt|gt|quot|#39|#x27|nbsp);/g, (_, e) => ENTITY[e]);
const textOf = (html) => unescapeHtml(html.replace(/<[^>]*>/g, ' '));
const markersOf = (text) => [...text.matchAll(/\[(\d+)\]/g)].map(([, n]) => Number(n));

/** Notes `re` finds (n, then the note's markup), taken out of `output`; the markers of what is left, as `plain` reads it. */
function take(output, re, plain, noteText = plain) {
  const found = [...output.matchAll(re)].map(([, n, s]) => [Number(n), noteText(s)]);
  const rest = plain(output.replace(re, ' '));
  return { markers: markersOf(rest), notes: found, text: plain(output) };
}

/** Markdown and plain text: the notes a numbered list that ends the output, n. note. */
function listed(output, plain) {
  const chunks = output.trimEnd().split(/\n{2,}/);
  const last = chunks.at(-1).split('\n');
  const item = /^(\d+)[.)] (.*)$/;
  const isNotes = last.every((l) => item.test(l));
  const notes = isNotes ? last.map((l) => item.exec(l)).map(([, n, s]) => [Number(n), plain(s)]) : [];
  const rest = isNotes ? chunks.slice(0, -1).join('\n\n') : output;
  return { markers: markersOf(plain(rest)), notes, text: plain(output) };
}
const unmarkdown = (s) => s.replace(/\\(.)/g, '$1');

const LATEX_TEXT = { textbackslash: '\\', textasciitilde: '~', textasciicircum: '^' };
const unlatex = (s) => s.replace(/\\(textbackslash|textasciitilde|textasciicircum)\{\}/g, (_, k) => LATEX_TEXT[k]).replace(/\\([#$%&_{}])/g, '$1');
/** The group that opens at s[i] ({), to its balanced close: its inside and where it ends. */
function group(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return { inside: s.slice(i + 1, j), end: j + 1 };
  }
  return { inside: s.slice(i + 1), end: s.length };
}
/** LaTeX: \footnote[n]{note} a marker and its note, \footnotemark[n] a marker, \footnotetext[n]{note} a note, \item[n.] note a note of the list after the text, [n] a marker left as text. */
function readLatex(output) {
  const re = /\\footnote\[(\d+)\]\{|\\footnotemark\[(\d+)\]|\\footnotetext\[(\d+)\]\{|\\item\[(\d+)\.\] ([^\n]*)|\[(\d+)\]/g;
  const markers = [];
  const found = [];
  let m;
  while ((m = re.exec(output))) {
    if (m[1] !== undefined || m[3] !== undefined) {
      const g = group(output, re.lastIndex - 1);
      found.push([Number(m[1] ?? m[3]), unlatex(g.inside)]);
      if (m[1] !== undefined) markers.push(Number(m[1]));
      re.lastIndex = g.end;
    } else if (m[2] !== undefined) markers.push(Number(m[2]));
    else if (m[4] !== undefined) found.push([Number(m[4]), unlatex(m[5])]);
    else markers.push(Number(m[6]));
  }
  return { markers, notes: found, text: unlatex(output) };
}

const unroff = (s) => s.replace(/\\f\[[A-Z]+\]/g, '').replace(/\\\[rs\]/g, '\\').replace(/\\\[dq\]/g, '"').replace(/\\-/g, '-').replace(/\\&/g, '');
/** HTML: the notes the li of the footnote's list, numbered in order; head, styles and scripts hold none of the doc's text. */
function readHtml(output) {
  const page = output.replace(/<(head|style|script)\b[\s\S]*?<\/\1>/g, ' ');
  const list = /<ol class="bp-footnote">([\s\S]*?)<\/ol>/.exec(page);
  const notes = list ? [...list[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, s], i) => [i + 1, textOf(s)]) : [];
  return { markers: markersOf(textOf(list ? page.replace(list[0], ' ') : page)), notes, text: textOf(page) };
}
// Each chat platform's escapes, read back.
const UNCHAT = {
  slack: (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
  discord: (s) => s.replace(/\\([\\*_~`|[\]<>])/g, '$1'),
};

const READ = {
  markdown: (output) => listed(output, unmarkdown),
  text: (output) => listed(output, (s) => s),
  latex: readLatex,
  xml: (output) => take(output, /<li>\[(\d+)\] ([\s\S]*?)<\/li>/g, textOf),
  roff: (output) => take(output, /^\.IP "\[(\d+)\]" 4\n(.*)$/gm, unroff),
  html: readHtml,
  email: (output) => take(output, /<li value="(\d+)"[^>]*>([\s\S]*?)<\/li>/g, textOf),
  slack: (output) => take(UNCHAT.slack(output), /^\[(\d+)\] (.*)$/gm, (s) => s),
  discord: (output) => take(UNCHAT.discord(output), /^\[(\d+)\] (.*)$/gm, (s) => s),
};

/** What `writer` loses of the doc's markers and notes, as lines; none when it keeps them all. */
function losses(writer, blocks) {
  const { output, readBack } = writer.write(blocks);
  const read = readBack ? { markers: markersIn(readBack), notes: notesIn(readBack), text: JSON.stringify(notesIn(readBack)) } : READ[writer.writes](output);
  const wrong = [];
  const want = markersIn(blocks);
  if (JSON.stringify(read.markers) !== JSON.stringify(want)) wrong.push(`markers ${JSON.stringify(read.markers)}, not ${JSON.stringify(want)}`);
  const expected = notesIn(blocks);
  const numbers = read.notes.map(([n]) => n);
  if (JSON.stringify([...numbers].sort((a, b) => a - b)) !== JSON.stringify(expected.map(([n]) => n))) wrong.push(`notes numbered ${JSON.stringify(numbers)}, not ${JSON.stringify(expected.map(([n]) => n))}`);
  const all = ` ${wordsIn(read.text).join(' ')} `;
  for (const [n, note] of expected) {
    const got = read.notes.filter(([k]) => k === n).map(([, s]) => s).join(' ');
    const have = wordsIn(got);
    const missing = wordsIn(note).filter((w) => (have.includes(w) ? (have.splice(have.indexOf(w), 1), false) : true));
    if (missing.length) wrong.push(`note ${n} without ${missing.join(' ')}`);
    for (const a of addressesIn(note)) if (!got.includes(a)) wrong.push(`note ${n} without ${a}`);
    const times = all.split(` ${wordsIn(note).join(' ')} `).length - 1;
    if (times !== 1) wrong.push(`note ${n} written ${times} times`);
  }
  return wrong;
}

test('every writer keeps each footnote marker in place and each note once, numbered, with its words and addresses', async () => {
  const all = await docs();
  // The golden and each hard case (Z8: no skip-pass).
  assert.ok(all.length >= Object.keys(HARD).length + 1, `${all.length} docs`);
  for (const [where, blocks] of all.filter(([w]) => w.startsWith('this test'))) assert.ok(validate({ blocks }).ok, where);
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const wrong = [];
  for (const writer of ALL) {
    assert.ok(READ[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const [where, blocks] of all) for (const line of losses(writer, blocks)) wrong.push(`${writer.name}, ${where}: ${line}`);
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} footnote losses`);
});

test('the doc with every place keeps its markers and notes in readable and round-trip Markdown, plain text, HTML and LaTeX', () => {
  for (const name of ['readable Markdown', 'round-trip Markdown', 'plain text', 'HTML', 'LaTeX']) {
    const writer = WRITERS.find((w) => w.name === name);
    assert.ok(writer, name);
    assert.deepEqual(losses(writer, WHOLE), [], name);
  }
});

test("LaTeX holds a heading's and a table cell's markers as \\footnotemark, each note's text after the block, and reads as balanced", () => {
  const out = toLatex(WHOLE, { body: true });
  assert.ok(out.includes('\\subsection{Results\\protect\\footnotemark[1]}\n\\footnotetext[1]{The first source.}'), out);
  // Note 1 is placed in the heading, so the paragraph's marker is a mark; note 2 is placed there first.
  assert.match(out, /First claim\\protect\\footnotemark\[1\] and second\\protect\\footnote\[2\]\{See/);
  assert.ok(out.includes('An item\\protect\\footnotemark[2]'), out);
  const tabular = /\\begin\{tabular\}[\s\S]*?\\end\{tabular\}/.exec(out)[0];
  assert.ok(tabular.includes('Value\\protect\\footnotemark[3]') && tabular.includes('two\\protect\\footnotemark[1]'), tabular);
  assert.doesNotMatch(tabular, /\\footnote[[{]|\\footnotetext/);
  assert.ok(out.includes('\\end{tabular}\n\\footnotetext[3]{A third note.}'), out);
  assert.ok(out.includes('No note here[9].'), out);
  // Every note is placed, so no list of notes is left.
  assert.doesNotMatch(out, /\\begin\{enumerate\}/);
  // Braces balance outside escapes, and each environment ends as it began.
  let depth = 0;
  for (let i = 0; i < out.length; i++) {
    if (out[i] === '\\') i++;
    else if (out[i] === '{') depth++;
    else if (out[i] === '}') assert.ok(--depth >= 0, `a } closes nothing at ${i}`);
  }
  assert.equal(depth, 0);
  const open = [];
  for (const [, kind, name] of out.matchAll(/\\(begin|end)\{([^}]*)\}/g)) {
    if (kind === 'begin') open.push(name);
    else assert.equal(open.pop(), name);
  }
  assert.deepEqual(open, []);
});

test('email and chat write each note after its number, where they wrote none', () => {
  const blocks = HARD['a marker in a table cell'];
  const email = toEmailHtml(blocks);
  assert.match(email, /<ol style="[^"]*"><li value="1" style="[^"]*">In grams\.<\/li><li value="2" style="[^"]*">Rounded down\.<\/li><\/ol>/);
  assert.match(toChatMessages(blocks, { flavor: 'slack' }).join('\n'), /^\[1\] In grams\.\n\[2\] Rounded down\.$/m);
  assert.match(toChatMessages(blocks, { flavor: 'discord' }).join('\n'), /^\\\[1\\\] In grams\.\n\\\[2\\\] Rounded down\.$/m);
});

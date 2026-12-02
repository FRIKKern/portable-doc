// Every writer keeps every footnote: a footnote block holds numbered notes and the text carries [n]
// markers (footnote-import.js), and each writer says them its own way: Markdown as [n] and a
// numbered list, round-trip Markdown as [^n]: definitions, plain text, a man page, Confluence,
// email and chat as [n] and the notes at the end, LaTeX as \footnote[n] at the marker, wikitext as
// a <ref>, HTML as the reader draws them. Each output is read back to markers and notes: each
// marker is at its place in reading order (after the word it follows), each note's words are there
// once under its own number, and each address a note holds is written once. Run over every shared
// case and golden with a footnote block, and the hard cases below, by each writer in the registry
// (scripts/lib/writers.mjs) and the email and chat writers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { toChatMessages, toEmailHtml } from './index.js';
import { asList, isMap, str } from './util.js';

// Writers this test does not read yet, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012) has no footnote form: Barkpark writes it, so its footnotes are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012) has no footnote form: Barkpark writes it, so its footnotes are pinned there first",
};
// Cases a writer loses a footnote in, keyed `<writer>: <case>`, each with why. This list only
// shrinks: an entry the writer no longer fails turns the test red.
const EXCUSED = {};
// The email and chat writers are no registry writers (NOT_A_WRITER), but each writes a doc's footnotes.
const EXTRA = [
  { name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) },
  ...['slack', 'discord'].map((flavor) => ({ name: `${flavor} chat`, writes: flavor, write: (blocks) => ({ output: toChatMessages(blocks, { flavor }).join('\n\n') }) })),
];
const ALL = [...WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name)), ...EXTRA];

const t = (value) => ({ type: 'text', value });
const para = (s) => ({ type: 'paragraph', content: [t(s)] });
const notes = (...texts) => ({ type: 'footnote', notes: texts.map((text) => ({ text })) });
const LINKED = 'See **the soil guide** at https://example.com/soil?part=2 first.';
const TABLE = { type: 'table', head: [[t('Soil')], [t('Kind')]], rows: [[[t('Loam[2]')], [t('Rich[1]')]]] };
const HEADING = { type: 'heading', level: 2, content: [t('Roots[1]')] };
const LIST = { type: 'list', items: [{ content: [t('Plant early[1]')] }, { content: [t('Water[2]')] }] };
// Markers each format has a way to lose: in a table cell, a heading, a list item, twice to one note.
const HARD = {
  'a marker in a paragraph': [para('Soil is alive[1] and deep[2].'), notes('Mostly microbes.', 'Loam holds water.')],
  'a marker in a table cell': [TABLE, notes('Mostly microbes.', 'Loam holds water.')],
  'a marker in a heading': [HEADING, para('Deep[2] ones.'), notes('Mostly microbes.', 'Loam holds water.')],
  'a marker in a list item': [LIST, notes('Mostly microbes.', 'Loam holds water.')],
  'two markers to one note': [para('Worms[1] eat. Beetles[1] too.'), notes('Mostly microbes.')],
  'a note with a link and bold words': [para('Read it[1].'), notes(LINKED)],
  'a marker with no note': [para('Moss[1] and fern[9].'), notes('Mostly microbes.')],
  'all of them in one doc': [
    HEADING,
    TABLE,
    { type: 'list', items: [{ content: [t('Plant early[3]')] }, { content: [t('Water[2]')] }] },
    para('Worms[1] eat. Beetles[1] too.'),
    para('Moss and fern[9].'),
    notes('Mostly microbes.', 'Loam holds water.', LINKED),
  ],
};

const isNotes = (b) => isMap(b) && b.type === 'footnote';
/** Each marker in `s`, in order, as the word it follows and its number: `alive[1]`. */
const markersIn = (s) => [...s.matchAll(/([\p{L}\p{N}]+)\[(\d+)\]/gu)].map(([, word, n]) => `${word}[${n}]`);
const tokens = (s) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
const ADDRESS = /https?:\/\/[^\s<>"]*[^\s<>".,;:!?)]/g;

/** What a doc holds: its markers in reading order, and its notes with words as [n, text]. */
function held(blocks) {
  const note = blocks.find(isNotes);
  return {
    markers: markersIn(JSON.stringify(blocks.filter((b) => !isNotes(b)))),
    notes: asList(note?.notes).map((n, i) => [i + 1, isMap(n) ? str(n.text).replace(/\s+/g, ' ').trim() : '']).filter(([, text]) => text !== ''),
  };
}

/** Each doc with one footnote block at the top: the goldens', the shared cases' and the hard cases. */
async function units() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their footnotes only to a valid doc.
      if (isNotes(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) if (blocks.filter(isNotes).length === 1) docs.push([`${folder} ${name}`, blocks]);
  for (const [name, blocks] of Object.entries(HARD)) docs.push([`this test: ${name}`, blocks]);
  return docs.map(([where, blocks]) => ({ where, blocks, want: held(blocks) }));
}

/* ── how each format holds markers and notes, read back as { body, notes: [[n, text]] } ── */

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const entities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] !== '#' ? ENTITY[e] ?? m : String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))));
const untag = (s) => entities(s.replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ''));
const unescapeMd = (s) => s.replace(/\\([!-/:-@[-`{-~])/g, '$1');

/** Lines of `s` matching `re` taken out as notes ([n, text] from its two groups); the rest is the body. */
function take(s, re, clean = (x) => x) {
  const found = [];
  const body = s.replace(re, (_, n, text) => {
    found.push([Number(n), clean(text)]);
    return '';
  });
  return { body: clean(body), notes: found };
}

/** Markdown or plain text: [^n]: definitions, else the numbered list that ends the output. */
function readText(output, md) {
  const s = md ? unescapeMd(output) : output;
  if (md && /^\[\^\d+\]: /m.test(s)) return take(s, /^\[\^(\d+)\]: (.*)$/gm);
  const lines = s.split('\n');
  const found = [];
  let i = lines.length - 1;
  for (; i >= 0; i--) {
    const m = /^(\d+)[.)]\s+(.*)$/.exec(lines[i]);
    if (m) found.unshift([Number(m[1]), m[2]]);
    else if (lines[i].trim() !== '') break;
  }
  return { body: lines.slice(0, i + 1).join('\n'), notes: found };
}

/** The braced group of each match of `open` (which ends at its {) handed to `fn(n, inner)`, replaced by what it gives. */
function groups(s, open, fn) {
  let out = '';
  let at = 0;
  for (const m of s.matchAll(open)) {
    if (m.index < at) continue;
    let i = m.index + m[0].length;
    for (let depth = 1; i < s.length && depth; i++) {
      if (s[i] === '\\') i++;
      else if (s[i] === '{') depth++;
      else if (s[i] === '}') depth--;
    }
    out += s.slice(at, m.index) + fn(Number(m[1]), s.slice(m.index + m[0].length, i - 1));
    at = i;
  }
  return out + s.slice(at);
}
const TEX = { textbackslash: '\\', textasciitilde: '~', textasciicircum: '^' };
const untex = (s) => s.replace(/\\\\|\\(textbackslash|textasciitilde|textasciicircum)\{\}|\\([#$%&_{}])|\\[A-Za-z]+\*?|[{}]|&/g, (m, named, ch) => (named ? TEX[named] : ch ?? (m === '\\\\' || m === '&' ? ' ' : '')));

/** LaTeX: \footnote[n]{…} at the marker, \footnotemark[n] with its \footnotetext[n]{…}, or \item[n.] in the notes' list. */
function readLatex(output) {
  const found = [];
  const note = (n, text) => found.push([n, untex(text)]);
  let s = groups(output, /\\protect\\footnote\[(\d+)\]\{/g, (n, text) => (note(n, text), `[${n}]`));
  s = groups(s, /\\footnotetext\[(\d+)\]\{/g, (n, text) => (note(n, text), ' '));
  s = s.replace(/\\protect\\footnotemark\[(\d+)\]/g, '[$1]').replace(/^\\item\[(\d+)\.\] (.*)$/gm, (_, n, text) => (note(Number(n), text), ''));
  return { body: untex(s), notes: found };
}

/** Wikitext: a <ref> at the marker, the note in the first; a note no marker names a line `n. text`. */
function readWikitext(output) {
  const found = [];
  let s = output.replace(/<ref name="fn-(\d+)">([\s\S]*?)<\/ref>/g, (_, n, text) => (found.push([Number(n), untag(text)]), `[${n}]`));
  s = s.replace(/<ref name="fn-(\d+)" \/>/g, '[$1]').replace(/^(\d+)\. (.*)$/gm, (_, n, text) => (found.push([Number(n), untag(text)]), ''));
  return { body: untag(s), notes: found };
}

/** HTML: [n] in the text, the notes an <ol class="bp-footnote"> numbered in order. */
function readHtml(output) {
  const found = [];
  const s = output.replace(/<ol class="bp-footnote"[^>]*>([\s\S]*?)<\/ol>/g, (_, list) => {
    [...list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].forEach(([, text], i) => found.push([i + 1, untag(text)]));
    return '';
  });
  return { body: untag(s), notes: found };
}

const unroff = (s) =>
  s.replace(/^\.[A-Za-z]+/gm, '').replace(/\\\[rs\]|\\\[dq\]|\\\[[a-z]{2}\]|\\\(..|\\f\[[A-Z]*\]|\\f[BIRP]|\\-|\\&/g, (e) => ({ '\\[rs]': '\\', '\\[dq]': '"', '\\-': '-' })[e] ?? '');
// Each chat platform's escapes, read back.
const UNCHAT = {
  slack: (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'),
  discord: (s) => s.replace(/\\([\\*_~`|[\]<>])/g, '$1'),
};

const READ = {
  markdown: (output) => readText(output, true),
  text: (output) => readText(output, false),
  latex: readLatex,
  xml: (output) => take(output, /<li>\[(\d+)\] ([\s\S]*?)<\/li>/g, untag),
  roff: (output) => take(output, /^\.IP "\[(\d+)\]" 4\n(.*)$/gm, unroff),
  wikitext: readWikitext,
  html: readHtml,
  email: (output) => take(output, /<p\b[^>]*>\[(\d+)\] ([\s\S]*?)<\/p>/g, untag),
  slack: (output) => take(UNCHAT.slack(output), /^\[(\d+)\] (.*)$/gm),
  discord: (output) => take(UNCHAT.discord(output), /^\[(\d+)\] (.*)$/gm),
};

/** What `read` (markers in its body, its notes) gets wrong of `want`, as lines; none when it keeps them all. */
function wrongs(read, want) {
  const out = [];
  const markers = markersIn(read.body);
  if (markers.join(' ') !== want.markers.join(' ')) out.push(`markers ${markers.join(' ') || 'none'}, not ${want.markers.join(' ') || 'none'}`);
  for (const [n, text] of want.notes) {
    const got = read.notes.filter(([m]) => m === n);
    if (got.length !== 1) out.push(`note ${n} written ${got.length} times`);
    else if (tokens(got[0][1]) !== tokens(text)) out.push(`note ${n} reads "${got[0][1]}", not "${text}"`);
  }
  for (const [m] of read.notes) if (!want.notes.some(([n]) => n === m)) out.push(`a note numbered ${m} the doc does not have`);
  const all = [read.body, ...read.notes.map(([, text]) => text)].join('\n');
  for (const [, text] of want.notes) for (const address of text.match(ADDRESS) ?? []) if (all.split(address).length !== 2) out.push(`${address} written ${all.split(address).length - 1} times`);
  return out;
}

/** What `writer` gets wrong of the unit's footnotes: from its output, or the blocks the output reads back as. */
function lost(writer, unit) {
  const { output, readBack } = writer.write(unit.blocks);
  const out = wrongs(READ[writer.writes](output), unit.want);
  if (!out.length || !readBack) return out;
  const back = held(readBack);
  return wrongs({ body: back.markers.join(' '), notes: back.notes }, unit.want).length ? out : [];
}

test('every writer keeps each footnote marker in place and each note under its number, its words and addresses once', async () => {
  const all = await units();
  // The golden's footnote and each hard case's (Z8: no skip-pass).
  assert.ok(all.length >= Object.keys(HARD).length + 1, `${all.length} docs with footnotes`);
  assert.ok(all.some((u) => u.where.startsWith('goldens/')), 'a golden with a footnote block');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const wrong = [];
  const excused = new Set();
  for (const writer of ALL) {
    assert.ok(READ[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in UNREAD with why`);
    for (const unit of all) {
      const out = lost(writer, unit);
      const key = `${writer.name}: ${unit.where.replace(/^this test: /, '')}`;
      if (Object.hasOwn(EXCUSED, key)) {
        if (out.length) excused.add(key);
      } else for (const line of out) wrong.push(`${writer.name}, ${unit.where}: ${line}`);
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} footnotes lost`);
  assert.deepEqual(Object.keys(EXCUSED).filter((key) => !excused.has(key)), [], 'an excuse no longer needed: take it off EXCUSED');
});

test('the hard-case doc keeps every marker and note in readable and round-trip Markdown, plain text, HTML and LaTeX', () => {
  const blocks = HARD['all of them in one doc'];
  const want = held(blocks);
  assert.deepEqual(want.markers, ['Roots[1]', 'Loam[2]', 'Rich[1]', 'early[3]', 'Water[2]', 'Worms[1]', 'Beetles[1]', 'fern[9]']);
  for (const name of ['readable Markdown', 'round-trip Markdown', 'plain text', 'HTML', 'LaTeX']) {
    const writer = WRITERS.find((w) => w.name === name);
    assert.deepEqual(wrongs(READ[writer.writes](writer.write(blocks).output), want), [], name);
  }
});

test('LaTeX sets a marker in a table cell or a heading as \\footnotemark with its \\footnotetext after the block, and stays well formed', () => {
  const out = WRITERS.find((w) => w.name === 'LaTeX').write(HARD['all of them in one doc']).output;
  assert.ok(out.includes('\\subsection{Roots\\protect\\footnotemark[1]}\n\\footnotetext[1]{Mostly microbes.}'), out);
  assert.ok(out.includes('Loam\\protect\\footnotemark[2] & Rich\\protect\\footnotemark[1] \\\\'), out);
  assert.ok(out.includes('\\end{tabular}\n\\footnotetext[2]{Loam holds water.}'), out);
  assert.ok(out.includes('\\item Plant early\\protect\\footnote[3]{See **the soil guide** at https://example.com/soil?part=2 first.}'), out);
  assert.ok(out.includes('Worms\\protect\\footnotemark[1] eat. Beetles\\protect\\footnotemark[1] too.'), out);
  assert.ok(out.includes('fern[9].'), out);
  // No \footnote inside a tabular or a section's title, where LaTeX cannot set it.
  const table = out.slice(out.indexOf('\\begin{tabular}'), out.indexOf('\\end{tabular}'));
  assert.doesNotMatch(table, /\\footnote[[{]/);
  assert.doesNotMatch(out, /\\(?:sub)*section\{[^\n]*\\footnote[[{]/);
  // Braces balance and each \begin meets its \end.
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

test('email and chat write a footnote block as its notes, each led by its number', () => {
  const blocks = HARD['a marker in a paragraph'];
  assert.ok(toEmailHtml(blocks).includes('>[2] Loam holds water.</p>'));
  assert.ok(toChatMessages(blocks, { flavor: 'slack' }).join('\n').includes('\n[1] Mostly microbes.\n[2] Loam holds water.'));
});

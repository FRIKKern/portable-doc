// Every writer keeps every footnote: each [n] marker that names a note of the doc's footnote block
// at its place in reading order, in its format's form, and each note's words and web addresses
// once, under its own number n. Markdown, plain text, Confluence, a man page and HTML keep the
// marker as [n] and write the notes numbered where the block is; LaTeX writes \footnote[n],
// \footnotemark[n] and \footnotetext[n]; wikitext a <ref>; reStructuredText [#note-n]_; Org
// [fn:n]; AsciiDoc footnote:fn-n[text], then footnote:fn-n[] where it comes again; DocBook a
// <footnote xml:id="fn-n">, then a <footnoteref linkend="fn-n"/>; Typst #footnote[…]<fn-n>, then
// #footnote(<fn-n>); DITA an <fn id="fn-n">,
// then an <xref type="fn"> to it; RTF a \chftn and its {\footnote}, numbered in the order they come, then
// that number raised; Jira keeps the marker as
// typed and writes the notes as a # list at the doc's end; Textile keeps the marker as typed and
// writes each note as an fnN. paragraph at the end; BBCode keeps the marker as typed and writes the
// notes as a [list=1] at the end; MJML keeps the marker as typed and writes the notes as an
// <ol class="footnotes"> at the end. A marker
// that names no note stays as typed. The docs: each golden and shared case (fixtures/) with a
// footnote block, and the hard doc below; the writers: each in the registry (scripts/lib/writers.mjs),
// the chat messages too, and the email writer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText, declared, opmlText, readOf, rtfText, ssmlText } from '../../scripts/lib/writers.mjs';
import { toEmailHtml } from './index.js';
import { asList, isMap, str } from './util.js';

// Writers that lose footnotes, each with why. This list only shrinks: each must still lose one in this run.
// Each writer's own, from its file: keeps['footnotes'].excused in its file's keeps.
const EXCUSED = { ...declared('footnotes', 'excused'), 'email HTML': 'the email writes numbered notes as plain text inside a paragraph, without ordered list items' };
// The email writer is no registry writer (NOT_A_WRITER), but it writes a doc's markers.
const EXTRA = [{ name: 'email HTML', writes: 'email', write: (blocks) => ({ output: toEmailHtml(blocks) }) }];
// A writer whose file says this test does not read it (keeps['footnotes'].unread, with why) is left out.
const ALL = [...readOf('footnotes'), ...EXTRA];

const t = (value) => ({ type: 'text', value });
// A marker in a heading, one note's marker twice in a paragraph, a marker in a list item and in a
// table cell, a marker that names no note, and a note with bold words and a web address.
const HARD = [
  { type: 'heading', level: 2, content: [t('Soil notes[1]')] },
  { type: 'paragraph', content: [t('Worms turn the loam[2] and the clay[2], and roots[9] hold it.')] },
  { type: 'list', items: [{ content: [t('Compost weekly[3]')] }] },
  { type: 'table', rows: [{ cells: ['Rainfall[4]', '30 mm'] }] },
  {
    type: 'footnote',
    notes: [{ text: 'Kept by hand since spring.' }, { text: 'See **bold words** at https://example.com/soil for the survey.' }, { text: 'Green waste only.' }, { text: 'Measured at the north gate.' }],
  },
];

/** A doc's notes (its first top-level footnote block's texts, note n at n - 1) and its words' [n] markers in reading order, each with whether it names a note. */
function expected(blocks) {
  const block = blocks.find((b) => isMap(b) && b.type === 'footnote');
  const notes = asList(block?.notes).map((n) => (isMap(n) ? str(n.text) : ''));
  const markers = [];
  const scan = (s) => {
    for (const [, n] of s.matchAll(/\[(\d+)\]/g)) markers.push({ n: Number(n), note: Boolean(notes[n - 1]) });
  };
  const walk = (x, cells = false) => {
    if (typeof x === 'string') return cells && scan(x);
    if (Array.isArray(x)) return x.forEach((y) => walk(y, cells));
    if (!isMap(x) || x.type === 'footnote') return;
    if (x.type === 'text' && typeof x.value === 'string') return scan(x.value);
    for (const [k, v] of Object.entries(x)) walk(v, k === 'cells');
  };
  walk(blocks);
  return { notes, markers };
}

/** Each doc with a footnote block: the goldens, the shared cases and the hard doc. */
async function docs() {
  const out = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their notes only to a valid doc.
      if (isMap(input) && input.type === 'footnote' && validate({ blocks: [input] }).ok) out.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) if (asList(blocks).some((b) => isMap(b) && b.type === 'footnote')) out.push([`${folder} ${name}`, blocks]);
  assert.ok(validate({ blocks: HARD }).ok, 'the hard doc is valid');
  out.push(['this test: the hard doc', HARD]);
  return out;
}

/* ── how each format holds a marker and a note ── */

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: '\u00a0' };
const unHtml = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITY[e]);
const unBackslash = (s) => s.replace(/\\([!-/:-@[-`{-~ ])/g, '$1');
// Jira: its backslash escapes, then its character references, read.
const unJira = (s) => unBackslash(s).replace(/&(?:#(\d+)|amp);/g, (_, n) => (n ? String.fromCodePoint(Number(n)) : '&'));
// Textile: its character references read.
const unTextile = (s) => s.replace(/&(?:#(\d+)|(amp|lt|gt));/g, (_, n, e) => (n ? String.fromCodePoint(Number(n)) : ENTITY[e]));
// BBCode: the zero-width space after an escaped [ taken out.
const unBBCode = (s) => s.replace(/\u200b/g, '');
const unNowiki = (s) => s.replace(/<\/?nowiki>/g, '');
const unLatex = (s) => s.replace(/\\text(?:backslash|asciitilde|asciicircum)\{\}/g, ' ');
const unRoff = (s) => s.replace(/\\\[rs\]|\\-|\\&/g, (e) => ({ '\\[rs]': '\\', '\\-': '-', '\\&': '' })[e]);
// The first group of `re`'s first match in `s`, or null.
const first = (re, s) => re.exec(s)?.[1] ?? null;
// Markers as typed: [n], each read as `[n]`.
const typed = (s) => [...s.matchAll(/\[(\d+)\]/g)].map((m) => `[${m[1]}]`);
// Markers in a format's own form (`n`) and as typed (`[n]`), in one pass.
const own = (s, re) => [...s.matchAll(re)].map((m) => (m[1] ? m[1] : `[${m[2]}]`));
// The brace group that opens at s[i], its escaped braces counted as text.
function group(s, i) {
  if (i < 0 || s[i] !== '{') return null;
  for (let j = i, depth = 0; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return s.slice(i + 1, j);
  }
  return null;
}
// The nth <li> of the first <ol> whose class is `cls` (any <ol> when null).
const nthItem = (s, cls, n) => {
  const ol = new RegExp(`<ol\\b${cls ? `[^>]*class="${cls}"` : ''}[^>]*>([\\s\\S]*?)</ol>`).exec(s);
  return ol ? ([...ol[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)][n - 1]?.[1] ?? null) : null;
};

// Each format: `typed` when it keeps every marker as typed; `plain`, its text with its escapes read;
// `markers`, the markers in reading order; `note`, what it holds as note n, or null.
const FORMATS = {
  markdown: { typed: true, plain: unBackslash, markers: (o) => typed(unBackslash(o)), note: (o, n) => first(new RegExp(`^(?:\\[\\^${n}\\]:|${n}\\.)[ \\t]+(.*)$`, 'm'), o) },
  text: { typed: true, plain: (s) => s, markers: typed, note: (o, n) => first(new RegExp(`^${n}\\. (.*)$`, 'm'), o) },
  // Search chunks: plain text, section by section, read once their lines are parsed (losses, above).
  jsonl: { typed: true, plain: (s) => s, markers: typed, note: (o, n) => first(new RegExp(`^${n}\\. (.*)$`, 'm'), o) },
  latex: {
    plain: unLatex,
    markers: (o) => own(o, /\\footnote(?:mark)?\[(\d+)\]|(?<!\\footnotetext)\[(\d+)\]/g),
    note: (o, n) => {
      const m = new RegExp(`\\\\footnote(?:text)?\\[${n}\\]\\{`).exec(o);
      return m ? group(o, m.index + m[0].length - 1) : first(new RegExp(`^\\\\item\\[${n}\\.\\] (.*)$`, 'm'), o);
    },
  },
  xml: { typed: true, plain: unHtml, markers: (o) => typed(o.replace(/<li>\[\d+\]/g, '')), note: (o, n) => first(new RegExp(`<li>\\[${n}\\] ([\\s\\S]*?)</li>`), o) },
  roff: { typed: true, plain: unRoff, markers: (o) => typed(o.replace(/^\.IP "\[\d+\]".*$/gm, '')), note: (o, n) => first(new RegExp(`^\\.IP "\\[${n}\\]" 4\\n(.*)$`, 'm'), o) },
  wikitext: {
    plain: (s) => unHtml(unNowiki(s)),
    markers: (o) => own(unNowiki(o), /<ref name="fn-(\d+)"\s*\/?>|\[(\d+)\]/g),
    note: (o, n) => first(new RegExp(`<ref name="fn-${n}">([\\s\\S]*?)</ref>`), o) ?? first(new RegExp(`^${n}\\. (.*)$`, 'm'), o),
  },
  rst: { plain: unBackslash, markers: (o) => own(o, /\[#note-(\d+)\]_|\[(\d+)\]/g), note: (o, n) => first(new RegExp(`^\\.\\. \\[#note-${n}\\] (.*(?:\\n {3}\\S.*)*)`, 'm'), o) },
  asciidoc: {
    // Its backslash escapes and the numeric character references it writes for a doubled * _ ` #, read in one pass.
    plain: (s) => s.replace(/\{empty\}/g, '').replace(/\\([!-/:-@[-`{-~ ])|&#(\d+);/g, (_, c, n) => c ?? String.fromCodePoint(Number(n))),
    markers: (o) => own(o.replace(/^(?:\{empty\})?\[\d+\] .*$/gm, ''), /footnote:fn-(\d+)\[|\[(\d+)\]/g),
    note: (o, n) => first(new RegExp(`footnote:fn-${n}\\[((?:\\\\.|[^\\]\\\\])+)\\]`), o) ?? first(new RegExp(`^(?:\\{empty\\})?\\[${n}\\] (.*)$`, 'm'), o),
  },
  // A note no marker placed is a paragraph opening [n], which is no marker.
  docbook: {
    plain: unHtml,
    markers: (o) => own(o.replace(/<para>\[\d+\] /g, ''), /<footnote(?:ref)? (?:xml:id|linkend)="fn-(\d+)"|\[(\d+)\]/g),
    note: (o, n) => first(new RegExp(`<footnote xml:id="fn-${n}"><para>([\\s\\S]*?)</para></footnote>`), o) ?? first(new RegExp(`<para>\\[${n}\\] ([\\s\\S]*?)</para>`), o),
  },
  // DITA: as DocBook, an <fn> where a note first comes and an <xref type="fn"> where it comes again.
  dita: {
    plain: unHtml,
    markers: (o) => [...o.replace(/<p>\[\d+\] /g, '').matchAll(/<fn id="fn-(\d+)"|<xref href="#[^"/]*\/fn-(\d+)" type="fn"\/>|\[(\d+)\]/g)].map((m) => m[1] ?? m[2] ?? `[${m[3]}]`),
    note: (o, n) => first(new RegExp(`<fn id="fn-${n}">([\\s\\S]*?)</fn>`), o) ?? first(new RegExp(`<p>\\[${n}\\] ([\\s\\S]*?)</p>`), o),
  },
  // RTF, read by rtfText: a \chftn and its {\footnote} where a note first comes, numbered in that order as a word
  // processor numbers them, then that number raised; a note no marker placed a paragraph opening [n], no marker.
  rtf: {
    plain: rtfText,
    markers: (o) => {
      let k = 0;
      return [...o.replace(/\\fs20 \[\d+\] /g, '').matchAll(/\{\\super\\chftn\}\{\\footnote|\{\\super (\d+)\}|\[(\d+)\]/g)].map((m) => m[1] ?? (m[2] ? `[${m[2]}]` : `${++k}`));
    },
    note: (o, n) => {
      const at = [...o.matchAll(/\{\\footnote\\plain\\f0\\fs20 \{\\super\\chftn\} /g)][n - 1];
      return at ? group(o, at.index).slice(at[0].length - 1) : first(new RegExp(`\\\\fs20 \\[${n}\\] (.*)\\\\par$`, 'm'), o);
    },
  },
  // OPML: plain text's markers and notes, each note its own outline "n. words", read from the attributes.
  opml: {
    typed: true,
    plain: (s) => s.replace(/&(amp|lt|gt|quot);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[e]),
    markers: (o) => typed(opmlText(o)),
    note: (o, n) => first(new RegExp(`^${n}\\. (.*)$`, 'm'), opmlText(o)),
  },
  // The # list that ends the output, which Jira numbers itself: note n is its nth item.
  jira: {
    typed: true,
    plain: unJira,
    markers: (o) => typed(unJira(o)),
    note: (o, n) => /(?:^|\n\n)((?:# .*(?:\n|$))+)$/.exec(o)?.[1].split('\n')[n - 1]?.slice(2) ?? null,
  },
  // A note no marker placed is an n. item where the block is.
  typst: {
    plain: unBackslash,
    markers: (o) => own(o, /<fn-(\d+)>|\\\[(\d+)\\\]/g),
    note: (o, n) => first(new RegExp(`#footnote\\[((?:\\\\.|[^\\]\\\\])*)\\]<fn-${n}>`), o) ?? first(new RegExp(`^${n}\\. (.*)$`, 'm'), o),
  },
  // Textile: note n is its fnN. paragraph.
  textile: { typed: true, plain: unTextile, markers: (o) => typed(unTextile(o)), note: (o, n) => first(new RegExp(`^fn${n}\\. (.*)$`, 'm'), o) },
  // BBCode: the [list=1] that ends the output, one [*] item a note: note n is its nth item.
  bbcode: {
    typed: true,
    plain: unBBCode,
    markers: (o) => typed(unBBCode(o)),
    note: (o, n) => /\[list=1\]\n((?:\[\*\].*\n)+)\[\/list\]\n$/.exec(o)?.[1].split('\n')[n - 1]?.slice(3) ?? null,
  },
  // SSML: the markers as typed; note n the last <s> reading n. and its words, as the doc's notes come at its end.
  ssml: { typed: true, plain: ssmlText, markers: (o) => typed(ssmlText(o)), note: (o, n) => [...o.matchAll(new RegExp(`<s>${n}\\. (.*?)</s>`, 'g'))].at(-1)?.[1] ?? null },
  // MJML: note n is the nth <li> of its <ol class="footnotes">.
  mjml: { typed: true, plain: unHtml, markers: (o) => typed(unHtml(o)), note: (o, n) => nthItem(o, 'footnotes', n) },
  // reveal.js: as MJML, the <ol class="footnotes"> on its last slide.
  revealjs: { typed: true, plain: unHtml, markers: (o) => typed(unHtml(o)), note: (o, n) => nthItem(o, 'footnotes', n) },
  org: { plain: (s) => s.replace(/\u200b/g, ''), markers: (o) => own(o, /(?<=.)\[fn:(\d+)\]|\[(\d+)\]/g), note: (o, n) => first(new RegExp(`^\\[fn:${n}\\] (.*)$`, 'm'), o) },
  html: { typed: true, plain: unHtml, markers: (o) => typed(unHtml(o)), note: (o, n) => nthItem(o, 'bp-footnote', n) },
  email: { typed: true, plain: unHtml, markers: (o) => typed(unHtml(o)), note: (o, n) => nthItem(o, null, n) },
  slack: { typed: true, plain: unHtml, markers: (o) => typed(unHtml(o)), note: (o, n) => first(new RegExp(`^${n}\\. (.*)$`, 'm'), o) },
  discord: { typed: true, plain: unBackslash, markers: (o) => typed(unBackslash(o)), note: (o, n) => first(new RegExp(`^${n}\\. (.*)$`, 'm'), o) },
};

// A note's words: letters and digits, which every format's escapes leave whole.
const words = (s) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
const ADDRESS = /https?:\/\/[^\s<>()[\]{}"'*]+[^\s<>()[\]{}"'*.,;:!?]/g;
const times = (all, part) => ` ${all} `.split(` ${part} `).length - 1;

/** What `writer` loses of the doc's footnotes, one line each; none when its output, or the blocks it reads back as, keeps them all. */
function losses(writer, blocks) {
  const want = expected(blocks);
  const { output: written, readBack } = writer.write(blocks);
  if (readBack && JSON.stringify(expected(readBack)) === JSON.stringify(want)) return [];
  const output = writer.writes === 'jsonl' ? chunkText(written) : written;
  const f = FORMATS[writer.writes];
  const lost = [];
  const markers = want.markers.map((m) => (f.typed || !m.note ? `[${m.n}]` : String(m.n))).join(' ');
  const got = f.markers(output).join(' ');
  if (got !== markers) lost.push(`markers "${got}" where the doc has "${markers}"`);
  const all = words(f.plain(output));
  want.notes.forEach((text, i) => {
    if (text === '') return;
    const held = f.note(output, i + 1);
    const plain = held === null ? '' : f.plain(held);
    if (words(plain) !== words(text)) lost.push(`note ${i + 1} holds ${JSON.stringify(held)}`);
    if (times(all, words(text)) !== 1) lost.push(`note ${i + 1}'s words are written ${times(all, words(text))} times`);
    for (const address of text.match(ADDRESS) ?? []) if (!plain.includes(address)) lost.push(`note ${i + 1} loses ${address}`);
  });
  return lost;
}

test('every writer keeps each footnote marker at its place and each note under its number, its words and address once', async () => {
  const all = await docs();
  // The golden's notes and the hard doc's markers (Z8: no skip-pass).
  assert.ok(all.length >= 2, `${all.length} docs`);
  assert.ok(all.some(([, b]) => expected(b).markers.some((m) => m.note)) && all.some(([, b]) => expected(b).markers.some((m) => !m.note)), 'markers that name a note and one that does not');
  assert.deepEqual(Object.keys(EXCUSED).filter((name) => !ALL.some((w) => w.name === name)), [], 'EXCUSED names a writer this test does not run');
  const wrong = [];
  const excusedLose = new Set();
  for (const writer of ALL) {
    assert.ok(FORMATS[writer.writes], `${writer.name}: no reader for ${writer.writes}; add one, or name it in EXCUSED with why`);
    for (const [where, blocks] of all) {
      const lost = losses(writer, blocks);
      if (lost.length && Object.hasOwn(EXCUSED, writer.name)) excusedLose.add(writer.name);
      else wrong.push(...lost.map((l) => `${writer.name}, ${where}: ${l}`));
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} footnote losses`);
  assert.deepEqual(Object.keys(EXCUSED).filter((name) => !excusedLose.has(name)), [], 'an excused writer now keeps every footnote: take it off EXCUSED');
});

/** Whether `tex` opens and closes its braces and environments in order. */
function balanced(tex) {
  const open = [];
  for (const m of tex.matchAll(/\\\\|\\[{}]|[{}]|\\(begin|end)\{(\w+\*?)\}/g)) {
    if (m[0] === '{') open.push('{');
    else if (m[0] === '}' && open.pop() !== '{') return false;
    else if (m[1] === 'begin') open.push(m[2]);
    else if (m[1] === 'end' && open.pop() !== m[2]) return false;
  }
  return open.length === 0;
}

test('the hard doc in LaTeX: a marker in a heading or a table cell is a \\footnotemark with its \\footnotetext after the block, a second marker a \\footnotemark', () => {
  const tex = WRITERS.find((w) => w.name === 'LaTeX').write(HARD).output;
  assert.ok(balanced(tex), tex);
  assert.ok(tex.includes('\\subsection{Soil notes\\protect\\footnotemark[1]}\n\\footnotetext[1]{Kept by hand since spring.}'), tex);
  assert.ok(tex.includes('loam\\protect\\footnote[2]{See **bold words** at https://example.com/soil for the survey.} and the clay\\protect\\footnotemark[2], and roots[9] hold it.'), tex);
  assert.ok(tex.includes('\\item Compost weekly\\protect\\footnote[3]{Green waste only.}'), tex);
  const table = /\\begin\{tabular\}[\s\S]*?\\end\{tabular\}\n(.*)/.exec(tex);
  assert.ok(table[0].includes('Rainfall\\protect\\footnotemark[4] & 30 mm \\\\'), tex);
  assert.equal(table[1], '\\footnotetext[4]{Measured at the north gate.}');
  assert.doesNotMatch(tex, /\\begin\{enumerate\}/, 'every note placed at its marker, none left over');
});

test('the hard doc in plain text and readable Markdown: markers as typed, the notes numbered at the end', () => {
  for (const name of ['plain text', 'readable Markdown']) {
    const { output } = WRITERS.find((w) => w.name === name).write(HARD);
    assert.match(output, /\n1\. Kept by hand since spring\.\n2\. See \\?\*\\?\*bold words\\?\*\\?\* at https:\/\/example\.com\/soil for the survey\.\n3\. Green waste only\.\n4\. Measured at the north gate\.\n$/, name);
  }
});

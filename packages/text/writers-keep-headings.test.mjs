// Every text writer keeps a doc's outline: the headings `outline --json` lists
// (packages/cli/commands/outline.js), the ones in a tab, a callout body, a list item or an
// expandable too, read back from the writer's output by a small reader of its format, are the
// same words in the same order, each under the heading it sits under in the doc (its parent: the
// nearest heading before it of a lower level), so a level kept in relation passes, as rst's ranks
// and LaTeX's sectioning commands do. The docs: each golden and shared case (fixtures/) with a
// heading, and the hard doc below; the writers: this package's text writers in the registry
// (scripts/lib/writers.mjs). The HTML and the synced editor's writers are not read here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { outline } from '../cli/commands/outline.js';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS } from '../../scripts/lib/writers.mjs';
import { asList, isMap } from './util.js';

const READ = ['readable Markdown', 'round-trip Markdown', 'plain text', 'LaTeX', 'AsciiDoc', 'reStructuredText', 'Org', 'wikitext', 'Confluence', 'man page'];
const ALL = READ.map((name) => WRITERS.find((w) => w.name === name));

// What a writer loses of an outline, each with why: [writer, kind, why]. The kinds: 'order', a
// heading not read back after the one before it; 'card title', a card's title heading not read
// back; 'level', one read back with no level; 'parent', one under another heading than in the doc.
// This list only shrinks: each row must excuse a loss in this run.
const CARD = "a card's title is a bold line over its body, not a heading of the doc";
const EXCUSED = [
  ['plain text', 'level', 'plain text writes a heading as a line of its words, with no mark of its level'],
  ['reStructuredText', 'level', 'rst has sections only at the top: a heading in a list or a callout is a rubric, which has no level'],
  ['Org', 'order', 'inside a list or a block Org has no heading: a heading there is its words in bold'],
  ['AsciiDoc', 'order', 'inside a list or a delimited block AsciiDoc has no section: a heading there is its words in bold'],
  ...['LaTeX', 'AsciiDoc', 'reStructuredText', 'Org', 'wikitext', 'Confluence', 'man page'].map((name) => [name, 'card title', CARD]),
  ['man page', 'parent', 'a man page has two heading levels, .SH and .SS, and its first h1 names the page: an h3 and the h4 under it are both .SS'],
];

const t = (value) => ({ type: 'text', value });
const p = (s) => ({ type: 'paragraph', content: [t(s)] });
const h = (level, s) => ({ type: 'heading', level, content: [t(s)] });
// An h2 in each tab, an h3 in a callout body, an h3 in an expandable and in a list item, then a
// top-level h3 and the h5 under it.
const HARD = [
  h(1, 'Garden guide'),
  p('Read this first.'),
  { type: 'tabs', tabs: [{ label: 'Spring', blocks: [h(2, 'Sowing seeds'), p('Start in pots.')] }, { label: 'Autumn', blocks: [h(2, 'Planting bulbs'), p('Plant deep.')] }] },
  { type: 'callout', tone: 'warning', title: 'Frost', content: [t('Cover the beds.')], slots: { body: [h(3, 'Fleece and straw'), p('Either will do.')] } },
  { type: 'expandable', summary: 'More detail', blocks: [h(3, 'Soil depth'), p('Thirty centimetres.')] },
  h(2, 'Watering'),
  { type: 'list', items: [{ content: [t('Morning')], children: [h(3, 'Dry spells')] }] },
  h(3, 'Rain barrels'),
  h(5, 'Overflow'),
];

/** Each doc with a heading: the goldens, the shared cases and the hard doc. */
async function docs() {
  const out = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their outline only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) out.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) out.push([`${folder} ${name}`, asList(blocks)]);
  assert.ok(validate({ blocks: HARD }).ok, 'the hard doc is valid');
  out.push(['this test: the hard doc', HARD]);
  return out.filter(([, blocks]) => expected(blocks).length);
}

/* ── a heading as words and a level, and each format's reader ── */

// A heading's words: letters and digits, lower-cased, which every format's escapes and markup leave
// whole. A web address is left out: each format puts a link's address in a place of its own.
const words = (s) => (s.replace(/\b[a-z][\w+.-]*:\/\/[^\s<>()[\]{}"'|]*/gi, ' ').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
const heading = (level, text) => ({ level, words: words(text) });
/** The doc's outline as `outline --json` lists it, a heading with no words left out (nothing reads it back), each marked when it is a card's title. */
const expected = (blocks) => outline(blocks).map((x) => ({ ...heading(x.level, x.text), card: x.path.includes('/slots/title/') })).filter((x) => x.words !== '');

// The brace group that opens at s[i], its escaped braces counted as text.
function group(s, i) {
  for (let j = i, depth = 0; j < s.length; j++) {
    if (s[j] === '\\') j++;
    else if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return s.slice(i + 1, j);
  }
  return '';
}
const markup = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>|&[#\w]+;/g, ' ');

/** Each reader: the headings a format's output holds, in order, each { level (null: the format says none), words }. */
const READERS = {
  // # lines and setext underlines, in a quote or a list item too; a fence's lines are code.
  markdown: (out) => {
    const got = [];
    let fence = null;
    let prev = '';
    for (const raw of out.split('\n')) {
      const line = raw.replace(/^(?:[ \t]*>)*[ \t]*/, '');
      const f = /^(`{3,}|~{3,})/.exec(line)?.[1];
      const atx = /^(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line);
      const under = /^(=+|-+)[ \t]*$/.exec(line);
      if (fence !== null) {
        if (f && f[0] === fence[0] && f.length >= fence.length && line.slice(f.length).trim() === '') fence = null;
      } else if (f) fence = f;
      else if (atx) got.push(heading(atx[1].length, (atx[2] ?? '').replace(/[ \t]*\{#[^}]*\}$/, '')));
      else if (under && prev.trim() !== '') got.push(heading(under[1][0] === '=' ? 1 : 2, prev));
      // Only a line of words can be underlined.
      prev = fence === null && !f && !atx && !under ? line : '';
    }
    return got;
  },
  // Any line might be a heading: plain text says no level.
  text: (out) => out.split('\n').map((line) => heading(null, line)),
  // \section to \subparagraph, outside code; a command's name is no word.
  latex: (out) => {
    const src = out.replace(/\\begin\{(lstlisting|verbatim)\}[\s\S]*?\\end\{\1\}/g, '');
    const LEVELS = { section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
    return [...src.matchAll(/\\(section|subsection|subsubsection|paragraph|subparagraph)\*?\{/g)].map((m) => heading(LEVELS[m[1]], group(src, m.index + m[0].length - 1).replace(/\\[a-zA-Z]+/g, ' ')));
  },
  // == lines, the title's = as level 0, outside listing, literal, passthrough and comment blocks.
  asciidoc: (out) => {
    const got = [];
    let delim = null;
    for (const line of out.split('\n')) {
      if (delim !== null) delim = line === delim ? null : delim;
      else if (/^(?:-{4,}|\.{4,}|\+{4,}|\/{4,})$/.test(line)) delim = line;
      else {
        const m = /^(={1,6}) (.*)$/.exec(line);
        if (m) got.push(heading(m[1].length - 1, m[2].replace(/\{empty\}/g, '')));
      }
    }
    return got;
  },
  // A line over an underline, an overline too, ranked in the order the styles first come; a rubric has no level.
  rst: (out) => {
    const got = [];
    const styles = [];
    const lines = out.split('\n');
    const ADORN = /^([=\-~^"'`#*+.:_])\1{3,}$/;
    for (let i = 0; i < lines.length; i++) {
      const rubric = /^\s*\.\. rubric:: (.*)$/.exec(lines[i]);
      if (rubric) got.push(heading(null, rubric[1]));
      else if (/^\S/.test(lines[i]) && !ADORN.test(lines[i]) && ADORN.test(lines[i + 1] ?? '')) {
        const style = `${lines[i - 1] === lines[i + 1] ? 'over' : 'under'} ${lines[i + 1][0]}`;
        if (!styles.includes(style)) styles.push(style);
        got.push(heading(styles.indexOf(style) + 1, lines[i]));
        i++;
      }
    }
    return got;
  },
  // * lines, outside #+BEGIN_ blocks.
  org: (out) => {
    const got = [];
    let depth = 0;
    for (const line of out.split('\n')) {
      if (/^\s*#\+BEGIN_/i.test(line)) depth++;
      else if (/^\s*#\+END_/i.test(line)) depth = Math.max(0, depth - 1);
      else if (depth === 0 && /^\*+ /.test(line)) got.push(heading(line.indexOf(' '), line));
    }
    return got;
  },
  // == lines ==, outside code and math.
  wikitext: (out) => {
    const src = out.replace(/<(pre|syntaxhighlight|source|math)\b[^>]*>[\s\S]*?<\/\1>/g, '');
    return [...src.matchAll(/^(={1,6})(.+?)\1[ \t]*$/gm)].map((m) => heading(m[1].length, markup(m[2])));
  },
  // <h1> to <h6>, outside a code macro's body.
  xml: (out) => {
    const src = out.replace(/<ac:plain-text-body>[\s\S]*?<\/ac:plain-text-body>/g, '');
    return [...src.matchAll(/<h([1-6])>([\s\S]*?)<\/h\1>/g)].map((m) => heading(Number(m[1]), markup(m[2])));
  },
  // .SH and .SS, outside .EX code; the name NAME gives the page, the first h1, as level 0.
  roff: (out) => {
    const got = [];
    const lines = out.split('\n');
    let code = false;
    const unRoff = (s) => s.replace(/\\f\[[A-Z]*\]|\\\[[^\]]*\]|\\[-&]/g, ' ');
    lines.forEach((line, i) => {
      if (line === '.EX' || line === '.EE') code = line === '.EX';
      else if (code) return;
      else if (line === '.SH NAME') got.push(heading(0, unRoff((lines[i + 1] ?? '').split(' \\- ')[0])));
      else if (/^\.S[HS] /.test(line)) got.push(heading(line[2] === 'H' ? 1 : 2, unRoff(line.slice(4))));
    });
    return got;
  },
};

/** The parent of each of `levels`: the index of the nearest one before it that is lower, else -1. */
const parents = (levels) => levels.map((level, i) => levels.findLastIndex((other, k) => k < i && other < level));

/** What `writer` loses of the doc's outline, as [kind, line]; none when its output, or the blocks it reads back as, keeps it. */
function losses(writer, blocks) {
  const want = expected(blocks);
  const { output, readBack } = writer.write(blocks);
  if (readBack && JSON.stringify(expected(readBack)) === JSON.stringify(want)) return [];
  const got = READERS[writer.writes](output);
  const lost = [];
  const pairs = [];
  let at = 0;
  for (const w of want) {
    let j = at;
    while (j < got.length && got[j].words !== w.words) j++;
    if (j === got.length) lost.push([w.card ? 'card title' : 'order', `h${w.level} "${w.words}" is not read back after the heading before it`]);
    else pairs.push([w, got[j]]), (at = j + 1);
  }
  for (const [w, g] of pairs) if (g.level === null) lost.push(['level', `h${w.level} "${w.words}" is read back with no level`]);
  const leveled = pairs.filter(([, g]) => g.level !== null);
  const inDoc = parents(leveled.map(([w]) => w.level));
  const inOutput = parents(leveled.map(([, g]) => g.level));
  const name = (k) => (k === -1 ? 'none' : `"${leveled[k][0].words}"`);
  leveled.forEach(([w], i) => {
    if (inDoc[i] !== inOutput[i]) lost.push(['parent', `h${w.level} "${w.words}" sits under ${name(inDoc[i])} in the doc, under ${name(inOutput[i])} here`]);
  });
  return lost;
}

test('every text writer keeps each heading of every doc in order, under the heading it sits under', async () => {
  const all = await docs();
  // The hard doc, the goldens' cards and the shared heading cases (Z8: no skip-pass).
  assert.ok(all.length >= 30, `${all.length} docs with a heading`);
  assert.ok(all.some(([, b]) => outline(b).some((x) => x.path.includes('/tabs/'))), 'a heading in a tab');
  assert.ok(all.some(([, b]) => outline(b).some((x) => x.path.includes('/slots/body/'))), "a heading in a callout's body");
  assert.equal(ALL.filter((w) => !w).length, 0, 'a writer READ names is not in the registry');
  const wrong = [];
  const excused = new Set();
  for (const writer of ALL) {
    assert.ok(READERS[writer.writes], `${writer.name}: no reader for ${writer.writes}`);
    for (const [where, blocks] of all) {
      for (const [kind, line] of losses(writer, blocks)) {
        const row = EXCUSED.findIndex(([name, k]) => name === writer.name && k === kind);
        if (row === -1) wrong.push(`${writer.name}, ${where}: ${line}`);
        else excused.add(row);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} headings lost`);
  assert.deepEqual(EXCUSED.filter((_, i) => !excused.has(i)).map(([name, kind]) => `${name} ${kind}`), [], 'an excused writer now keeps that: take its row off EXCUSED');
});

test("the hard doc: each tab's h2 is a heading under the h1 in every text writer, an h3 after it in the callout's body", () => {
  for (const writer of ALL) {
    // Plain text says no level, so only its order is held.
    const lost = losses(writer, HARD).filter(([kind, line]) => /sowing seeds|planting bulbs/.test(line) && !(writer.name === 'plain text' && kind === 'level'));
    assert.deepEqual(lost, [], writer.name);
  }
  // Where a format has a heading inside a block, the callout's h3 sits under the second tab's h2.
  for (const name of ['readable Markdown', 'LaTeX', 'wikitext', 'Confluence', 'man page']) {
    const lost = losses(ALL.find((w) => w.name === name), HARD).filter(([, line]) => /fleece and straw/.test(line));
    assert.deepEqual(lost, [], name);
  }
});

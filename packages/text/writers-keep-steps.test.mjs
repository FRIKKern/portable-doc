// Every writer keeps a steps block: each steps block in the shared cases (fixtures/, through
// scripts/lib/fixture-cases.mjs), in the goldens and in this test's own (a step holding a code block
// and a callout, a step with no title, nested steps, eleven steps) is written alone by every writer
// in the registry (scripts/lib/writers.mjs). Its output is read back step by step, in order: the
// step's number (a numbered list's, DocBook's <procedure>, or the number written as text), then its
// title's words, then a line break, then a word of each of its body's blocks. The word test
// (writers-keep-words.test.mjs) passes a writer that keeps the words but drops the numbers, restarts
// them after a code block or runs a title into its body; this one does not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText, opmlText, rtfText } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { itemOf } from './read-aliases.js';
import { asList, isMap, str } from './util.js';

// Writers this test does not read, each with why. This list only shrinks.
const UNREAD = {
  'editor export': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its steps are pinned there first",
  'editor source': "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its steps are pinned there first",
};

// Each writer's own form for steps, matched in a steps block's output: null where the format has no
// list, so the number written as text is its form.
const FORM = {
  'readable Markdown': /^ *\d+\. /m,
  'round-trip Markdown': /^ *\d+\. /m,
  'plain text': null,
  'Slack messages': null,
  'Discord messages': null,
  'search chunks': null,
  SSML: null,
  OPML: null,
  LaTeX: /\\begin\{enumerate\}/,
  Confluence: /<ol>/,
  'man page': /^\.IP "\d+\."/m,
  wikitext: /^#+ /m,
  reStructuredText: /^ *(?:#|\d+)\. /m,
  Org: /^ *\d+\. /m,
  AsciiDoc: /^\.+ /m,
  DocBook: /<procedure>/,
  Jira: /^#+ /m,
  Typst: /^ *\+ /m,
  // A generic DITA topic has no <steps> (a task topic's): its steps are an <ol outputclass="steps">.
  DITA: /<ol outputclass="steps">/,
  Textile: /^#+ /m,
  BBCode: /\[list=1\]/,
  // RTF: paragraphs led by a \pntext number.
  RTF: /\{\\pntext 1\.\\tab\}/,
  MJML: /<ol\b/,
  'reveal.js': /<ol\b/,
  HTML: /<ol class="bp-steps">/,
  'HTML page': /<ol class="bp-steps">/,
  'HTML with field and embed blocks': /<ol class="bp-steps">/,
};

// What a writer gets wrong of a steps block, each with why: [writer, 'form' | 'number' | 'title' |
// 'apart' | 'body', why]. This list only shrinks: each row must excuse a steps block in this run.
const AS_TEXT = "writes steps as plain text's numbered lines (blocks-layout.js through its fallback), not its own numbered list: the numbers show, but the format's reader gets no list";
const EXCUSED = [
  ...['Confluence', 'man page', 'wikitext', 'reStructuredText', 'Org', 'AsciiDoc', 'Jira', 'Typst', 'Textile', 'BBCode', 'MJML', 'reveal.js'].map((w) => [w, 'form', AS_TEXT]),
  ['OPML', 'apart', "an outline's text is one line: steps are an outline of plain text's words, joined, so a title runs into its body"],
];

/* ── reading an output as numbered lines ── */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const point = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
const decode = (s) =>
  s
    .replace(/&#(\d+);/g, (_, n) => point(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => point(parseInt(n, 16)))
    .replace(/&(\w+);/g, (_, e) => ENTITIES[e] ?? ' ');
// Tags inside a line: a mark or a link parts words; any other tag ends a line.
const INLINE = new Set(['a', 'b', 'i', 'u', 'em', 'strong', 'code', 'span', 'sub', 'sup', 'mark', 'kbd', 'emphasis', 'literal', 'link', 'codeph', 'ph', 'xref']);
const NUMBERED = new Set(['ol', 'orderedlist', 'procedure']);
const LISTS = new Set([...NUMBERED, 'ul', 'itemizedlist']);
const ITEMS = new Set(['li', 'listitem', 'step']);

/** Markup as text: each item of a numbered list (an <ol>, <orderedlist> or <procedure>) leads with its number, "3. ". */
function readMarkup(s) {
  const counts = [];
  const text = s.replace(/<(\/?)([\w:-]+)[^>]*?(\/?)>/g, (_, close, tag, empty) => {
    const name = tag.toLowerCase();
    if (LISTS.has(name)) {
      if (close) counts.pop();
      else if (!empty) counts.push(NUMBERED.has(name) ? 0 : null);
    } else if (ITEMS.has(name) && !close && typeof counts.at(-1) === 'number') return `\n${++counts[counts.length - 1]}. `;
    return INLINE.has(name) ? ' ' : '\n';
  });
  return decode(text);
}

/** LaTeX as text: each \item of an enumerate leads with its number. */
function readLatex(s) {
  const counts = [];
  return s.replace(/\\begin\{(enumerate|itemize|description)\}|\\end\{(?:enumerate|itemize|description)\}|\\item\b(?:\[[^\]\n]*\])?/g, (m, open) => {
    if (open) counts.push(open === 'enumerate' ? 0 : null);
    else if (m.startsWith('\\end')) counts.pop();
    else if (typeof counts.at(-1) === 'number') return `\n${++counts[counts.length - 1]}. `;
    return '\n';
  });
}

const MARKUP = new Set(['html', 'xml', 'docbook', 'dita', 'ssml', 'mjml', 'revealjs']);
const textOf = (writer, output) =>
  writer.writes === 'opml' ? opmlText(output) : writer.writes === 'rtf' ? rtfText(output) : writer.writes === 'jsonl' ? chunkText(output) : MARKUP.has(writer.writes) ? readMarkup(output) : writer.writes === 'latex' ? readLatex(output) : output;

const BREAK = '\n';
/** Words, line breaks, and numbers as "#3": a number before a dot (rst's \3., Typst's 3\.), not one inside a word or a decimal. */
const tokensOf = (text) => [...text.matchAll(/(?<![\p{L}\p{N}])(\d+)\\?\.(?!\p{N})|\p{L}[\p{L}\p{N}]*|\n/gu)].map((m) => (m[1] ? `#${Number(m[1])}` : m[0]));
const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];

// Fields that hold no words of a step's body: names, addresses, settings.
const NOT_WORDS = new Set(['type', '_type', 'id', 'tone', 'href', 'src', 'url', 'lang', 'language', 'marks', 'attrs', 'align', 'role', 'style', 'mode', 'kind', 'level']);
function stringsOf(x, out = []) {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) stringsOf(y, out);
  else if (isMap(x)) for (const [k, v] of Object.entries(x)) if (!NOT_WORDS.has(k)) stringsOf(v, out);
  return out;
}

const bodyOf = (s) => asList(itemOf(s, 'steps.steps[]', 'blocks'));
/** The steps a writer numbers, each with its index in b.steps: a step with a title or blocks, as React keeps it. */
const keptSteps = (b) => asList(b.steps).map((s, i) => [s, i]).filter(([s]) => isMap(s) && (str(s.title) !== '' || bodyOf(s).length));

/**
 * What `writer` gets wrong of steps block `b`, written alone: a list of 'form', 'number', 'title',
 * 'apart' and 'body'. Each kept step is looked for in order: '#n', its title's words, a line break
 * between the title and its body, then the first word of each body block that the output holds and the title has not.
 */
function wrongs(writer, b) {
  const kept = keptSteps(b);
  if (!kept.length) return [];
  const { output, lost = [] } = writer.write([b]);
  const found = [];
  if (FORM[writer.name] && !FORM[writer.name].test(output)) found.push('form');
  const tokens = tokensOf(textOf(writer, output));
  const present = new Set(tokens);
  const seq = [];
  kept.forEach(([s, at], n) => {
    seq.push([`#${n + 1}`, 'number']);
    const title = wordsIn(str(s.title));
    for (const w of title) seq.push([w, 'title']);
    const body = [];
    bodyOf(s).forEach((block, j) => {
      // A block the writer says it summarised (SSML's code and tables) holds no word to look for.
      if (lost.some((p) => p.startsWith(`/blocks/0/steps/${at}/blocks/${j}/`) || p.startsWith(`/blocks/0/steps/${at}/children/${j}/`))) return;
      const w = wordsIn(stringsOf(block).join(' ')).find((x) => present.has(x) && !title.includes(x));
      if (w) body.push([w, 'body']);
    });
    if (title.length && body.length) seq.push([null, 'apart']);
    seq.push(...body);
  });
  // A title's end, while a line break must come before the next body word.
  let apartFrom = -1;
  let i = 0;
  for (const [want, what] of seq) {
    if (what === 'apart') {
      apartFrom = i;
      continue;
    }
    while (i < tokens.length && tokens[i] !== want) i++;
    if (i === tokens.length) {
      found.push(what);
      break;
    }
    if (apartFrom !== -1 && !tokens.slice(apartFrom, i).includes(BREAK) && !found.includes('apart')) found.push('apart');
    apartFrom = -1;
    i++;
  }
  return found;
}

/* ── the steps blocks ── */

const t = (value) => [{ type: 'text', value }];
const p = (value) => ({ type: 'paragraph', content: t(value) });
const step = (title, ...blocks) => ({ ...(title && { title }), ...(blocks.length && { blocks }) });
// The setup guide: a code block and a callout inside step 1, so a writer that lets them end the list restarts step 3 at 1.
const GUIDE = {
  type: 'steps',
  steps: [
    step('Install the tool', p('Fetch the installer'), { type: 'code', language: 'sh', code: 'npm add widget' }, { type: 'callout', tone: 'tip', content: t('Use a clean folder') }),
    step('Configure', p('Write the settings file')),
    step('Run it', p('Start the server')),
  ],
};
const UNTITLED = { type: 'steps', steps: [step('', p('Open the lid')), step('Close it', p('Press firmly'))] };
const NESTED = { type: 'steps', steps: [step('Prepare', p('Gather tools'), { type: 'steps', steps: [step('Find a hammer', p('Look in the shed')), step('Find nails')] }), step('Build', p('Join the boards'))] };
const NAMES = ['Unpack', 'Inspect', 'Assemble', 'Connect', 'Charge', 'Pair', 'Update', 'Calibrate', 'Test', 'Label', 'Store'];
const ELEVEN = { type: 'steps', steps: NAMES.map((name) => step(name, p(`Then ${name.toLowerCase()} carefully`))) };
const OWN = { 'a step with a code block and a callout': GUIDE, 'a step with no title': UNTITLED, 'nested steps': NESTED, 'eleven steps': ELEVEN };

/** Every steps block in `x`, as [path, block], a block before those in it. */
function stepsIn(x, path = '', out = []) {
  if (Array.isArray(x)) x.forEach((y, i) => stepsIn(y, `${path}/${i}`, out));
  else if (isMap(x)) {
    if (x.type === 'steps') out.push([path, x]);
    for (const [key, value] of Object.entries(x)) stepsIn(value, `${path}/${key}`, out);
  }
  return out;
}

/** Every steps block of every shared case, golden and this test's own, as { where, block }, each once. */
async function sharedSteps() {
  const docs = (await fixtureCases()).map(({ folder, name, blocks }) => [`${folder} ${name}`, blocks]);
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their steps only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const [name, block] of Object.entries(OWN)) docs.push([`this test: ${name}`, [block]]);
  const seen = new Set();
  const out = [];
  for (const [doc, blocks] of docs) {
    if (JSON.stringify(blocks).length > KEEP_BYTES) continue;
    for (const [path, block] of stepsIn(blocks)) {
      const key = JSON.stringify(block);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ where: `${path} of ${doc}`, block });
    }
  }
  return out;
}

const READ = WRITERS.filter((w) => !Object.hasOwn(UNREAD, w.name));
const writer = (name) => WRITERS.find((w) => w.name === name);

test('every writer keeps each step of each steps block: its number in order, its title apart from its body, its body under it, or a listed row excuses it', async () => {
  const all = await sharedSteps();
  assert.ok(all.length >= 8, `${all.length} steps blocks`);
  assert.ok(all.filter(({ where }) => !where.includes(' of this test: ')).length >= 3, 'the shared cases and goldens hold steps blocks');
  assert.deepEqual(Object.keys(UNREAD).filter((name) => !WRITERS.some((w) => w.name === name)), [], 'UNREAD names a writer the registry does not have');
  const used = new Set();
  const wrong = [];
  for (const w of READ) {
    assert.ok(Object.hasOwn(FORM, w.name), `${w.name}: say in FORM how its format writes steps, or name it in UNREAD with why`);
    for (const { where, block } of all) {
      for (const what of wrongs(w, block)) {
        const row = EXCUSED.find(([name, kind]) => name === w.name && kind === what);
        if (row) used.add(row);
        else wrong.push(`${w.name}: the ${what} of a step in the steps block at ${where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} steps blocks lose a step's number, title or body`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, k]) => `${w} ${k}`), [], 'excused rows no steps block needs: take them out');
  for (const [w, , why] of EXCUSED) assert.ok(why.length > 20, `${w}: say why`);
});

test('each writer numbers the eleven steps 1 to 11, and the step after a code block counts on', () => {
  const excused = (name, kind) => EXCUSED.some(([w, k]) => w === name && k === kind);
  for (const w of READ) {
    const numbers = tokensOf(textOf(w, w.write([ELEVEN]).output)).filter((x) => x.startsWith('#'));
    assert.deepEqual(numbers, NAMES.map((_, i) => `#${i + 1}`), w.name);
    if (!excused(w.name, 'number')) assert.deepEqual(wrongs(w, GUIDE).filter((k) => k === 'number'), [], `${w.name}: the setup guide`);
  }
});

test('DocBook writes a <procedure> and DITA an <ol outputclass="steps">, each step its title over its blocks', () => {
  const docbook = writer('DocBook').write([GUIDE]).output;
  assert.match(docbook, /<procedure><step><title>Install the tool<\/title><para>Fetch the installer<\/para>\n<programlisting language="sh">npm add widget<\/programlisting>/);
  assert.equal(docbook.match(/<step>/g).length, 3);
  assert.match(writer('DocBook').write([{ type: 'steps', steps: [step('Bare')] }]).output, /<step><title>Bare<\/title><para\/><\/step>/);
  const dita = writer('DITA').write([GUIDE]).output;
  assert.match(dita, /<ol outputclass="steps"><li><p>Install the tool<\/p><p>Fetch the installer<\/p>/);
  assert.equal(dita.match(/<li>/g).length, 3);
});

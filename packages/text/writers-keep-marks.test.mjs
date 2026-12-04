// Every writer keeps every inline mark: each run of text the goldens, the shared cases (fixtures/)
// and the hard cases below carry bold, italic, code or strike on is written by every writer in the
// registry (scripts/lib/writers.mjs), and the output is read back to runs of text and marks, by the
// format's own reader where this repository has one that reads the writer's marks, else by a
// pattern for each mark. Each run's words must sit under each of its marks in the read-back. The
// word test (writers-keep-words.test.mjs) passes when a writer keeps the words of **bold** but
// drops the bold, or writes inline code as plain text; this one does not. Each top block that holds
// a marked run is written alone, so one block's bold cannot stand in for another's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, readOf, rtfText } from '../../scripts/lib/writers.mjs';
import { CHAT_LIMITS, fromAsciiDoc, fromConfluence, fromHtml, fromLatex, fromMarkdown, fromOrg, fromRtf, toPlainText } from './index.js';
import { asList, isMap } from './util.js';

const MARKS = ['strong', 'em', 'code', 'strike'];
// Each name a mark or an inline node goes by, as the writers read them (inline.js), to the one it is here.
const NAME = { strong: 'strong', bold: 'strong', em: 'em', italic: 'em', strike: 'strike', s: 'strike', strikethrough: 'strike', code: 'code' };
const markName = (m) => NAME[typeof m === 'string' ? m : isMap(m) ? m.type : ''];

/**
 * The runs of inline text in `x`, each { text, marks, link }, with null between two inline runs a
 * block parts, so no mark reads across a block's edge. A node is inline where it is a text, a mark
 * node (strong, em, strike, link) or an inline code: a code node in a list that holds a text node,
 * or under a mark node.
 */
function runsOf(x, out = [], marks = [], link = false, inline = false) {
  if (Array.isArray(x)) {
    const hasText = x.some((y) => isMap(y) && y.type === 'text');
    for (const y of x) runsOf(y, out, marks, link, inline || hasText);
    return out;
  }
  if (!isMap(x)) return out;
  const own = NAME[x.type];
  if (x.type === 'text') {
    const ms = asList(x.marks);
    const text = typeof x.value === 'string' ? x.value : typeof x.text === 'string' ? x.text : '';
    out.push({ text, marks: [...new Set([...marks, ...ms.map(markName).filter(Boolean)])], link: link || ms.some((m) => (isMap(m) ? m.type : m) === 'link') });
  } else if (own === 'code' && inline) {
    out.push({ text: typeof x.value === 'string' ? x.value : '', marks: [...new Set([...marks, 'code'])], link });
  } else if (own && own !== 'code') {
    runsOf(x.children, out, [...marks, own], link, true);
  } else if (x.type === 'link') {
    runsOf(x.children, out, marks, true, true);
  } else {
    // A block: its fields' runs, each parted from the next.
    for (const v of Object.values(x)) {
      out.push(null);
      runsOf(v, out, [], false, false);
    }
    out.push(null);
  }
  return out;
}

/** A text's words, letters and digits, one space between: what a reader is held to, past escapes and spaces. */
const key = (s) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

/** For each mark, the words of each stretch of read-back runs it covers, one string a stretch. */
function stretches(runs) {
  const out = Object.fromEntries(MARKS.map((m) => [m, []]));
  for (const m of MARKS) {
    let cur = null;
    for (const r of runs) {
      if (r && r.marks.includes(m)) cur = (cur ?? '') + r.text;
      else if (cur !== null) {
        out[m].push(key(cur));
        cur = null;
      }
    }
    if (cur !== null) out[m].push(key(cur));
  }
  return out;
}

const blocksOf = (read) => (Array.isArray(read) ? read : read?.doc?.blocks ?? []);
const byReader = (reader) => (output) => stretches(runsOf(blocksOf(reader(output))));

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(?:([a-z]+)|#(\d+)|#x([\da-f]+));/gi, (e, name, dec, hex) => (name ? ENTITIES[name] ?? e : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))));

/** XML, or HTML with its empty elements (`voids`), read by its tags: `marksOf(name, attrs)` gives the marks an element puts on its text. */
const byTags = (marksOf, voids = /^$/) => (output) => {
  const runs = [];
  const stack = [];
  for (const [, close, name, attrs, text] of output.matchAll(/<(\/?)([\w:.-]+)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) runs.push({ text: decode(text), marks: stack.flat() });
    else if (close) stack.pop();
    else if (!attrs.endsWith('/') && !voids.test(name)) stack.push(marksOf(name.toLowerCase(), attrs));
  }
  return stretches(runs);
};

/**
 * A format read by a pattern for each mark: each match's first group (or its second, where a mark
 * has two forms) is a stretch under the mark, its words read once `strip` takes out the other
 * marks' delimiters and the format's escapes.
 */
const byPatterns = (patterns, strip) => (output) =>
  Object.fromEntries(MARKS.map((m) => [m, (patterns[m] ? [...output.matchAll(patterns[m])] : []).map((x) => key(decode((x[1] ?? x[2]).replace(strip, ' '))))]));

// HTML: a mark's tag, or the style React writes it with.
const htmlMarks = (name, attrs) => {
  const style = /style="([^"]*)"/.exec(attrs)?.[1] ?? '';
  const out = [];
  if (/^(?:b|strong)$/.test(name) || /font-weight:\s*(?:bold|[6-9]00)/.test(style)) out.push('strong');
  if (/^(?:i|em)$/.test(name) || /font-style:\s*italic/.test(style)) out.push('em');
  if (/^(?:code|kbd|samp|tt)$/.test(name)) out.push('code');
  if (/^(?:s|del|strike)$/.test(name) || /line-through/.test(style)) out.push('strike');
  return out;
};
// DocBook: <emphasis role="strong">, <emphasis>, <literal>, <emphasis role="strikethrough">. DITA: <b>, <i>, <codeph>, <line-through>.
const docbookMarks = (name, attrs) => {
  const role = /role="([^"]*)"/.exec(attrs)?.[1];
  if (name === 'emphasis') return [role === 'strong' || role === 'bold' ? 'strong' : role === 'strikethrough' ? 'strike' : 'em'];
  return name === 'literal' || name === 'code' ? ['code'] : [];
};
const HTML_VOIDS = /^(?:br|hr|img|meta|link|input|col|source|track|wbr)$/i;
// An underline node (the RTF import reads one round a link's words) is no mark here: its children stand in its place.
const noUnderline = (x) =>
  Array.isArray(x) ? x.flatMap((y) => (isMap(y) && y.type === 'underline' ? noUnderline(asList(y.children)) : [noUnderline(y)])) : isMap(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, noUnderline(v)])) : x;
const ditaMarks = (name) => ({ b: ['strong'], i: ['em'], codeph: ['code'], 'line-through': ['strike'] })[name] ?? [];

// A delimiter pattern: `open` text `close`, the text not starting or ending in a space, nor the open one escaped.
const delim = (open, close = open) => new RegExp(`(?<!\\\\)${open}(?=\\S)((?:\\\\.|[^\\n])*?\\S)${close}`, 'g');

/**
 * How each writer's output is read back to marks. A writer that carries its blocks back (readBack)
 * is read through them. Markdown (Discord's too), LaTeX, Org, Confluence and the MJML writers'
 * HTML are read by this repository's readers. AsciiDoc too, but for strike: fromAsciiDoc reads no
 * [.line-through] role, so a pattern reads it. The HTML writers write React's marks as styled
 * spans, which fromHtml reads only in a Word or Google page, and fromDocBook reads a strikethrough
 * role as italic, so those are read by their tags; the rest by a pattern for each mark.
 */
const READ = {
  'readable Markdown': byReader(fromMarkdown),
  'editor export': byReader(fromMarkdown),
  LaTeX: byReader(fromLatex),
  Confluence: byReader(fromConfluence),
  Org: byReader(fromOrg),
  // Discord's Markdown: ** and *, ~~ and backticks, as CommonMark with GitHub's strike reads them.
  'Discord messages': byReader(fromMarkdown),
  MJML: byReader(fromHtml),
  'reveal.js': byReader(fromHtml),
  AsciiDoc: (output) => ({ ...byReader(fromAsciiDoc)(output), strike: byPatterns({ strike: /\[\.line-through\]#(.*?)#/g }, /[*_`+]/g)(output).strike }),
  HTML: byTags(htmlMarks, HTML_VOIDS),
  'HTML page': byTags(htmlMarks, HTML_VOIDS),
  'HTML with field and embed blocks': byTags(htmlMarks, HTML_VOIDS),
  DocBook: byTags(docbookMarks),
  DITA: byTags(ditaMarks),
  // roff fonts switch, not nest: \f[B] bold, \f[I] italic, \f[BI] both, \f[R] back to roman.
  'man page': (output) => {
    const runs = [];
    let marks = [];
    for (const [, font, text] of output.replace(/\\-/g, '-').matchAll(/\\f\[(\w*)\]|([^\\]+|\\)/g)) {
      if (font !== undefined) marks = { B: ['strong'], I: ['em'], BI: ['strong', 'em'], CB: ['code', 'strong'], CR: ['code'], C: ['code'] }[font] ?? [];
      else runs.push({ text, marks });
    }
    return stretches(runs);
  },
  wikitext: byPatterns({ strong: /'''(.+?)'''(?!')|<b>(.*?)<\/b>/gs, em: /(?<!')''(?!')(.+?)''(?!'')|<i>(.*?)<\/i>/gs, code: /<code>(.*?)<\/code>/gs, strike: /<s>(.*?)<\/s>/gs }, /<[^>]*>|'{2,}|https?:\S+/g),
  // fromRst reads no marks in a section title, so a pattern reads rst's: it has no strike, and no mark nests.
  reStructuredText: byPatterns({ strong: delim('\\*\\*'), em: /(?<![*\\])\*(?!\*)(?=\S)((?:\\.|[^\n])*?\S)\*/g, code: /``(.+?)``/g }, /\\/g),
  Jira: byPatterns({ strong: delim('\\*'), em: delim('_'), code: /\{\{(.*?)\}\}/g, strike: delim('-') }, /[*_]|\|[^\]]*\]|\\/g),
  Typst: byPatterns({ strong: delim('\\*'), em: delim('_'), code: /`([^`]*)`/g, strike: /#strike\[((?:\\.|[^\]])*)\]/g }, /[*_]|#\w+(?:\("[^"]*"\))?|\\/g),
  Textile: byPatterns({ strong: delim('\\*'), em: delim('_'), code: /@([^@]*)@/g, strike: delim('-') }, /[*_[\]]|":\S+/g),
  BBCode: byPatterns({ strong: /\[b\](.*?)\[\/b\]/g, em: /\[i\](.*?)\[\/i\]/g, code: /\[code\](.*?)\[\/code\]/g, strike: /\[s\](.*?)\[\/s\]/g }, /\[\/?\w+(?:=[^\]]*)?\]/g),
  // RTF: \b \i \strike as the RTF import reads them, a link's underline left out; it reads no font as code, so a {\f2 } group is read by rtfText.
  RTF: (output) => ({ ...byReader((o) => noUnderline(fromRtf(o).doc.blocks))(output), code: [...output.matchAll(/\{\\f2 ((?:\\[\s\S]|[^{}\\])*)\}/g)].map((x) => key(rtfText(x[1]))) }),
  'Slack messages': byPatterns({ strong: delim('\\*'), em: delim('_'), code: /`([^`\n]*)`/g, strike: delim('~') }, /[*_~]|<[^|>]*\||>/g),
};

// What a writer may lose of a mark, each with why: [writers, mark, why, only?]. A row's `only`, when
// there, narrows it to the runs it holds true for. This list only shrinks: each writer of each row
// must lose that mark on a run in this run of the test.
const nested = (run) => run.marks.length > 1 || run.link;
const longer = (limit) => (run) => run.text.length > limit;
const EDITOR = "the synced editor's Markdown (packages/editor, decision 0012): Barkpark writes it, so its marks are fixed there first";
const NO_MARKS = ['plain text', 'search chunks'];
const EXCUSED = [
  ...MARKS.map((m) => [NO_MARKS, m, 'plain text has no marks: a run is written as its words, and search chunks hold plain text']),
  ...MARKS.map((m) => [['OPML'], m, "an outline's text is an attribute, plain text: OPML has no inline markup"]),
  ...MARKS.map((m) => [['SSML'], m, 'speech says a run as its words: a mark of how text looks has no sound, and <emphasis> would change how it is said']),
  [['man page'], 'strike', 'roff has no struck-through font'],
  [['man page'], 'code', 'a man page writes a literal in bold, as man pages do: roff has no fixed-width font a terminal shows'],
  [['reStructuredText'], 'strike', 'reStructuredText has no strike'],
  [['reStructuredText'], 'strong', 'reStructuredText inline markup does not nest: a run under two marks, or a mark in or over a link, keeps one', nested],
  [['reStructuredText'], 'em', 'reStructuredText inline markup does not nest: a run under two marks, or a mark in or over a link, keeps one', nested],
  ...Object.entries(CHAT_LIMITS).map(([flavor, limit]) => [[`${flavor[0].toUpperCase()}${flavor.slice(1)} messages`], 'code', `a code span longer than one message (${limit} characters) is cut between messages, so no message holds both its backticks`, longer(limit)]),
  [['editor export'], 'strike', EDITOR],
  ...['strong', 'em', 'strike'].map((m) => [['editor source'], m, EDITOR]),
];

const t = (value, ...marks) => ({ type: 'text', value, ...(marks.length ? { marks } : {}) });
const p = (...content) => ({ type: 'paragraph', content });
const node = (type, ...children) => ({ type, children });
const link = (href, ...children) => ({ type: 'link', href, children });
// Places a mark is easy to lose: each a block written alone.
const HARD = {
  'marks nested two deep': p(t('Plain '), node('strong', t('bold outer '), node('em', t('bold italic inner')), t(' bold tail')), t(' and '), node('strike', t('struck '), node('em', t('struck italic')))),
  'two marks on one run': p(t('A '), t('bold italic', 'strong', 'em'), t(' and '), t('struck bold', 'strike', 'strong'), t(' end.')),
  'a mark spanning a link': p(t('Read '), node('strong', t('the start '), link('https://example.com/guide', t('of the guide')), t(' today')), t(' or '), node('em', link('https://example.com/notes', t('the notes')))),
  'a link spanning a mark': p(t('See '), link('https://example.com/a', t('plain then '), node('strong', t('bold words')), t(' then '), node('strike', t('struck words'))), t('.')),
  'a mark next to punctuation': p(t('('), node('strong', t('bracketed')), t('), "'), node('em', t('quoted')), t('", '), { type: 'code', value: 'run()' }, t('; '), node('strike', t('struck')), t('! '), node('strong', t('Done')), t('.')),
  'a mark around a single character': p(t('Marks on one letter: '), node('strong', t('a')), t(' '), node('em', t('b')), t(' '), { type: 'code', value: 'c' }, t(' '), node('strike', t('d')), t('.')),
  'marks in a heading': { type: 'heading', level: 2, content: [t('Heading with '), node('strong', t('bold')), t(' and '), { type: 'code', value: 'code' }] },
  'marks in a list item': { type: 'list', items: [{ content: [t('Item with '), node('em', t('italic')), t(' and '), node('strike', t('struck'))] }] },
};

/** Each top block of the goldens, the shared cases and the hard cases that holds a marked run, once, with its marked runs. */
async function allUnits() {
  const docs = [];
  // goldens/limits/ nests one mark in itself to validate's cap; depth-limit-writers.test.mjs holds those.
  const at = new URL('../../goldens/blocks/', import.meta.url);
  for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
    const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
    if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/blocks/${file}`, [input]]);
  }
  for (const { folder, name, blocks } of await fixtureCases()) docs.push([`${folder} ${name}`, blocks]);
  for (const [name, block] of Object.entries(HARD)) {
    assert.ok(validate({ blocks: [block] }).ok, name);
    docs.push([`this test: ${name}`, [block]]);
  }
  const seen = new Set();
  const out = [];
  for (const [where, blocks] of docs) {
    for (const [i, block] of asList(blocks).entries()) {
      const marked = runsOf([block]).filter((r) => r && key(r.text) && r.marks.some((m) => MARKS.includes(m)));
      if (!marked.length) continue;
      const json = JSON.stringify(block);
      if (seen.has(json)) continue;
      seen.add(json);
      out.push({ where: `${where} block ${i}`, blocks: [block], marked });
    }
  }
  return out;
}

/** The marks `writer` loses of `unit`: [mark, words, run] for each mark of each run not over its words in the read-back. */
function lostMarks(writer, unit, read = READ[writer.name]) {
  const { output, readBack } = writer.write(unit.blocks);
  const got = readBack ? stretches(runsOf(readBack)) : read ? read(output) : Object.fromEntries(MARKS.map((m) => [m, []]));
  const lost = [];
  for (const run of unit.marked) {
    const words = key(run.text);
    for (const m of run.marks) if (!got[m].some((s) => ` ${s} `.includes(` ${words} `))) lost.push([m, words, run]);
  }
  return lost;
}

/** Each mark each writer loses, `<writer> loses <mark> on "<words>" of <unit>`, but for an excused row's, and the rows used. */
function check(units, writers) {
  const used = new Set();
  const wrong = [];
  for (const writer of writers) {
    for (const unit of units) {
      for (const [m, words, run] of lostMarks(writer, unit)) {
        const row = EXCUSED.find(([names, mark, , only]) => names.includes(writer.name) && mark === m && (!only || only(run)));
        if (row) used.add(`${writer.name} ${m}`);
        else wrong.push(`${writer.name} loses ${m} on "${words.slice(0, 40)}" of ${unit.where}`);
      }
    }
  }
  return { used, wrong };
}

const units = await allUnits();

test('every writer keeps bold, italic, code and strike on every marked run of every golden, shared case and hard case, or a row with its why excuses it', () => {
  const runs = units.flatMap((u) => u.marked);
  // No skip-pass: each mark is on runs, and each hard case is read.
  for (const m of MARKS) assert.ok(runs.filter((r) => r.marks.includes(m)).length >= 5, `few runs with ${m}`);
  for (const name of Object.keys(HARD)) assert.ok(units.some((u) => u.where.startsWith(`this test: ${name} `)), name);
  // A writer whose file says this test does not read it (keeps['marks'].unread, with why) is left out.
  const read = readOf('marks');
  assert.deepEqual(read.filter((w) => !READ[w.name] && !EXCUSED.some(([names]) => names.includes(w.name)) && w.name !== 'round-trip Markdown' && w.name !== 'editor source').map((w) => w.name), [], 'writers with no reader and no excused row');
  for (const [names, m, why, only] of EXCUSED) assert.ok(names.length && MARKS.includes(m) && typeof why === 'string' && why.trim().length > 20 && (only === undefined || typeof only === 'function'), `a row with no why: ${names} ${m}`);
  const { used, wrong } = check(units, read);
  assert.deepEqual(wrong.slice(0, 15), [], `${wrong.length} marks lost`);
  const stale = EXCUSED.flatMap(([names, m]) => names.filter((name) => !used.has(`${name} ${m}`)).map((name) => `${name} ${m}`));
  assert.deepEqual(stale, [], 'excused rows no run needs: take them out');
});

test('a writer that drops a mark from its output fails, naming the case', () => {
  const markdown = WRITERS.find((w) => w.name === 'readable Markdown');
  for (const [mark, drop] of [['strong', /\*\*/g], ['code', /`/g], ['strike', /~~/g]]) {
    const broken = { ...markdown, write: (blocks) => ({ output: markdown.write(blocks).output.replace(drop, '') }) };
    const { wrong } = check(units.filter((u) => u.where.startsWith('this test: ')), [broken]);
    assert.ok(wrong.some((w) => w.startsWith(`readable Markdown loses ${mark} on `) && w.includes('of this test: ')), `${mark}: ${wrong.join('\n')}`);
  }
});

test("each writer's reader finds no mark in the hard cases' plain text, so a writer that writes none loses every one", () => {
  const hard = units.filter((u) => u.where.startsWith('this test: '));
  const marks = hard.flatMap((u) => u.marked.flatMap((r) => r.marks)).length;
  const plain = { write: (blocks) => ({ output: toPlainText(blocks) }) };
  for (const name of Object.keys(READ)) assert.equal(hard.flatMap((u) => lostMarks(plain, u, READ[name])).length, marks, name);
});

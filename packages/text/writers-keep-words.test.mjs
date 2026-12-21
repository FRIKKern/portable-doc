// Every writer keeps every word: each shared case in fixtures/ is imported, then written by every
// writer in the registry (scripts/lib/writers.mjs), and each word of the imported doc's text is in
// each output, or named in a `lost` entry. The import keeping the words of its Markdown is pinned by
// the import's own tests; this one pins that no writer drops what the import kept. The HTML writers
// are @portable-doc/react's built dist: the root test run builds it first. The synced editor's
// writers lose words today; each kind of loss is counted against its row in
// scripts/lib/editor-losses.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';
import { EDITOR_LOSSES, lossKind } from '../../scripts/lib/editor-losses.mjs';
import { fixtureCases, json } from '../../scripts/lib/fixture-cases.mjs';
import { byName, chunkText, excusedOf, readOf, rtfText } from '../../scripts/lib/writers.mjs';
import { KEEP_BYTES } from '../../scripts/write-shared-cases.mjs';
import { toOdt } from '../cli/odt.js';
import { toPptx } from '../cli/pptx.js';
import { unzip } from '../cli/zip.js';
import { toMarkdown, toPlainText, toSlackBlocks } from './index.js';
import { readBlockSchema } from '../validate/spec-schema.js';
import { APP_PACK_TYPES, movedOut } from '../../scripts/lib/app-pack-types.mjs';

const writerCases = json('writers');

/** Every string a Block Kit value holds but a block's type: its texts, alts and image addresses. */
const kitText = (x) =>
  typeof x === 'string' ? x : Array.isArray(x) ? x.map(kitText).join('\n') : x && typeof x === 'object' ? Object.entries(x).filter(([k]) => k !== 'type').map(([, v]) => kitText(v)).join('\n') : '';
// Slack Block Kit is no registry writer (NOT_A_WRITER: mrkdwn has no escape for * _ ~ or `, so the
// escape test cannot hold it), but it keeps every word, read as toConfluence reads each field.
const SLACK_KIT = { name: 'Slack Block Kit', writes: 'slack', write: (blocks) => ({ output: kitText(toSlackBlocks(blocks)) }) };

// A PowerPoint deck is no registry writer either (render --format pptx writes a zip, not a string): its
// words are the a:t runs of its slides and speaker notes, unescaped. No file is read: a local image is its alt text.
const XML_TEXT = { amp: '&', lt: '<', gt: '>', quot: '"' };
const deckText = (bytes) =>
  unzip(bytes).filter((e) => /^ppt\/(?:slides|notesSlides)\/[^/]+\.xml$/.test(e.name)).map((e) => [...e.data.toString('utf8').matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1].replace(/&(amp|lt|gt|quot);/g, (_, x) => XML_TEXT[x])).join('\n')).join('\n');
const POWERPOINT = { name: 'PowerPoint', writes: 'pptx', write: (blocks) => ({ output: deckText(toPptx(blocks, { files: false }).data) }) };

// An OpenDocument Text file is no registry writer either (render --format odt writes a zip): its words are content.xml's
// text read back, a span or link's tags dropped inside a word and every other tag a space. No file is read.
const odtText = (bytes) =>
  unzip(bytes).find((e) => e.name === 'content.xml').data.toString('utf8').replace(/<\/?text:(?:span|a)\b[^>]*>/g, '').replace(/<[^>]*>/g, ' ').replace(/&(amp|lt|gt|quot);/g, (_, x) => XML_TEXT[x]);
const OPENDOCUMENT = { name: 'OpenDocument', writes: 'odt', write: (blocks) => ({ output: odtText(toOdt(blocks, { files: false }).data) }) };

const wordsIn = (s) => s.match(/\p{L}[\p{L}\p{N}]*/gu) ?? [];

const HTML = ['HTML', 'HTML page', 'HTML with field and embed blocks'];
// The fields a writer may write short or not at all, each with the writers it excuses and why.
// This list only shrinks, but for a field no case held words in before (tex, by the equation round-trip cases; a diff's header lines, by the diff one). A row's fourth item, when there, narrows it to the words it holds true for. Each row must excuse a word in this run, so a stale row turns the test red.
// Each writer's own, from its file: keeps['words'].listed in its file's keeps, as [field, why, only?] ('git header words' is the diff's).
const LISTED = [
  ...excusedOf('words', undefined, 'listed').map(([name, field, why, only]) => [field, [name], why, ...(only === undefined ? [] : [byName({ 'git header words': (w, value) => gitHeaderWords(value).has(w) }, only, `${name} words`)])]),
  ['tone', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], "a setting, written as its label or its format's kind, which writers-keep-callouts.test.mjs checks; the schema types it as a plain string, so the test cannot tell its kind"],
  ['lang', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], "a setting, written only as a fence's first word; the schema types it as a plain string, so the test cannot tell its kind"],
  ['kind', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], "a setting, written as the chart's shape; the schema types it as a plain string, so the test cannot tell its kind"],
  ['align', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
  ['role', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], 'a setting; the schema types it as a plain string, so the test cannot tell its kind'],
  ['id', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], "a block's name; the schema types it as a plain string, so the test cannot tell its kind"],
  ['source', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], 'a reference, written as an address or a short commit; the schema types it as a plain string, so the test cannot tell its kind'],
  ['sourceDefault', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], 'a reference, written only when it is an address; the schema types it as a plain string, so the test cannot tell its kind'],
  ['href', [POWERPOINT.name], "an address, written as the link's target in the slide's relationships"],
  ['href', [OPENDOCUMENT.name], "an address, written in the link's xlink:href attribute"],
  ['posterAt', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], 'a setting, the frame a player shows before it plays; the schema does not name it'],
  ['tex', [POWERPOINT.name, OPENDOCUMENT.name], "math, written as math: mc^2 as mc², each letter of a MathML row its own <mi>, \\frac as Typst's frac(a, b); the Markdown writers keep the TeX as written"],
  ['style', [POWERPOINT.name, OPENDOCUMENT.name, 'Slack Block Kit'], 'a field the schema does not name: blocks are open, and writers read only what it names'],
];

/** The words of a diff's git header lines, which the renderer does not draw (react blocks/core.ts diffLineRow). */
const gitHeaderWords = (diff) => new Set(diff.split('\n').filter((l) => /^(diff --git |index |--- )/.test(l)).flatMap(wordsIn));

/** The string at a word's path, /blocks/0/diff, in `blocks`. */
const valueAt = (blocks, path) => path.split('/').slice(2).reduce((x, k) => x?.[k], blocks);

// A new enum with words needs a check for how the writer shows it. These settings
// choose a layout or colour, so check the HTML classes and the blocks read back.
const schema = readBlockSchema();
const blockDef = (type) => schema.definitions.blocks[type] ?? schema.definitions.aliases[type];
function enumOf(owner, key) {
  const def = owner === 'stats.items[]' ? blockDef('stats').properties.items.items : blockDef(owner);
  const prop = def?.properties?.[key];
  const values = prop && (prop.const !== undefined ? [prop.const] : prop.enum ?? prop.anyOf?.find((a) => a.enum)?.enum);
  return values ? values.map(String) : null;
}

const VERDICTS = { loss: 'bp-stat__v--loss', peace: 'bp-stat__v--peace' };
const DISPLAYS = [
  ['heatmap', 'mode', { calendar: 'bp-heat--cal' }, (mode) => ({ type: 'heatmap', cells: [[1]], mode })],
  ['stat', 'verdict', VERDICTS, (verdict) => ({ type: 'stat', value: '42', verdict })],
  ['stats.items[]', 'verdict', VERDICTS, (verdict) => ({ type: 'stats', items: [{ value: '42', verdict }] })],
];

test('each heatmap mode and stat verdict has its HTML class and reads back unchanged', () => {
  const writers = readOf('words');
  for (const [owner, key, classes, make] of DISPLAYS) {
    assert.deepEqual(enumOf(owner, key), Object.keys(classes), `${owner}.${key}`);
    for (const [value, className] of Object.entries(classes)) {
      for (const name of [...HTML, 'round-trip Markdown', 'editor source']) {
        const { output, readBack } = writers.find((w) => w.name === name).write([make(value)]);
        const where = `${name}: ${owner}.${key}=${value}`;
        if (HTML.includes(name)) assert.ok(output.includes(` ${className}"`), where);
        else assert.deepEqual(readBack, [make(value)], where);
      }
    }
  }
});

/** The words of a doc's text: [word, field, path] for each word of each string field. */
function textWords(blocks) {
  const out = [];
  const visit = (x, key, path, owner) => {
    if (typeof x === 'string') {
      // A node's name: `type`, and Portable Text's `_type` under an open field.
      if (key === 'type' || key === '_type') return;
      const values = enumOf(owner, key);
      if (values && values.some((v) => wordsIn(v).length)) {
        const checked = DISPLAYS.some(([type, field, classes]) => type === owner && field === key && Object.hasOwn(classes, x));
        if (!checked) throw new Error(`${path}: the enum field ${key} has no label check`);
      }
      if (!values) for (const w of wordsIn(x)) out.push([w, key, path]);
    } else if (Array.isArray(x)) x.forEach((y, i) => visit(y, key, `${path}/${i}`, owner));
    else if (x && typeof x === 'object') {
      const type = owner === 'stats' && key === 'items' ? 'stats.items[]' : x.type;
      for (const k of Object.keys(x)) visit(x[k], k, `${path}/${k}`, type);
    }
  };
  visit(blocks, '', '/blocks', null);
  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
/** The HTML's text content, and its images' alt text. */
const htmlText = (html) =>
  html
    .replace(/<[^>]*\balt="([^"]*)"[^>]*>/g, ' $1 ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ENTITIES[e]);

/** Every `id` string anywhere in `x`. */
function idsIn(x, out = new Set()) {
  if (Array.isArray(x)) for (const y of x) idsIn(y, out);
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      if (k === 'id' && typeof v === 'string') out.add(v);
      idsIn(v, out);
    }
  }
  return out;
}

/** `x` without each `id` that is not in `carried`. */
const withoutIdsBut = (x, carried) =>
  Array.isArray(x)
    ? x.map((y) => withoutIdsBut(y, carried))
    : x && typeof x === 'object'
      ? Object.fromEntries(Object.entries(x).filter(([k, v]) => !(k === 'id' && typeof v === 'string' && !carried.has(v))).map(([k, v]) => [k, withoutIdsBut(v, carried)]))
      : x;

/**
 * A writer's words: those of its output (an HTML writer's text content), and of the blocks its
 * output reads back as. A reader mints an id for a block the Markdown carries none for, at random
 * (the editor's markdownToBlocks does), so a read-back id the input did not carry is left out: its
 * letters are no word the writer wrote, and would make the counts move from run to run.
 */
function writtenWords(writer, blocks) {
  const { output, lost = [], readBack } = writer.write(blocks);
  const words = new Set(wordsIn(writer.writes === 'html' || writer.writes === 'mjml' || writer.writes === 'revealjs' ? htmlText(output) : writer.writes === 'jsonl' ? chunkText(output) : writer.writes === 'rtf' ? rtfText(output) : output));
  if (readBack) for (const [w] of textWords(withoutIdsBut(readBack, idsIn(blocks)))) words.add(w);
  return { words, lost };
}

// Round-trip Markdown checks that each block reads back, which takes seconds on the few
// generated inputs over KEEP_BYTES (a 2 MB text of callouts 1000 deep); those skip the
// writers named here.
const big = (blocks) => JSON.stringify(blocks).length > KEEP_BYTES;
const SLOW = ['round-trip Markdown'];

/**
 * Every shared case as [name, blocks, words it must keep?]: an alias case owes only the words its
 * `reads` names. A round-trip case is its blocks as stored (`input`), old names and all.
 */
async function cases() {
  return (await fixtureCases()).map(({ name, blocks, reads, input }) => [
    name,
    input ?? blocks,
    reads && Object.entries(reads).flatMap(([key, v]) => (typeof v === 'string' ? wordsIn(v).map((w) => [w, key, `/blocks/0/${key}`]) : [])),
  ]);
}

// Of each editor-losses.mjs count, the words lost in shared cases that hold a block type Barkpark moved to an app
// pack (scripts/lib/app-pack-types.mjs): the three task-detail criterion aliases. Those cases are there while the
// spec has the types and gone once it has none, so their share is pinned on its own and the rest stays exact.
const MOVED_LOSSES = { 'editor export: an old-named field': 3 };
/** Does `blocks` hold a block of a type Barkpark moved to an app pack? */
const holdsMoved = (x) => (Array.isArray(x) ? x.some(holdsMoved) : x !== null && typeof x === 'object' && (APP_PACK_TYPES.has(x.type) || Object.values(x).some(holdsMoved)));

test('every writer keeps every word of every shared case, or lists where it lost it', async () => {
  const movedNow = [...APP_PACK_TYPES].every((type) => movedOut(type, schema));
  const countedMoved = new Map();
  const excused = new Set();
  const drops = [];
  // Rows only shrink or go: a row at 0 measures nothing, so it is refused, as is a second row of one kind.
  assert.deepEqual(EDITOR_LOSSES.filter(([, , count]) => !(count > 0)).map(([writer, kind]) => `${writer}: ${kind}`), [], 'editor-losses.mjs: a row at 0; take it out');
  const counted = new Map(EDITOR_LOSSES.map(([writer, kind]) => [`${writer}: ${kind}`, 0]));
  assert.equal(counted.size, EDITOR_LOSSES.length, 'editor-losses.mjs: two rows of one writer and kind');
  let seen = 0;
  let bigSeen = 0;
  // Words in a callout's body that its writer wrote, so a field names their loss, not the place.
  const namedInBody = [];
  const bleedLosses = [];
  for (const [name, blocks, words = textWords(blocks)] of await cases()) {
    seen++;
    // A writer whose file says this test does not read it (keeps['words'].unread, with why) is left out.
    for (const writer of [...readOf('words'), SLACK_KIT, POWERPOINT, OPENDOCUMENT]) {
      if (big(blocks) && SLOW.includes(writer.name)) {
        bigSeen++;
        continue;
      }
      const { words: written, lost } = writtenWords(writer, blocks);
      const missing = words.filter(([w, key, path]) => {
        if (written.has(w) || lost.some((l) => path === l || path.startsWith(`${l}/`))) return false;
        const row = LISTED.find(([field, writers, , only]) => field === key && writers.includes(writer.name) && (!only || only(w, String(valueAt(blocks, path) ?? ''))));
        if (row) excused.add(`${row[0]} ${writer.name}`);
        return !row;
      });
      const lostIn = (place) => missing.filter(([, , p]) => p.startsWith(place));
      const uncounted = missing.filter(([w, key, path]) => {
        const row = `${writer.name}: ${lossKind(writer.name, name, key, path, blocks, lostIn)}`;
        if (!counted.has(row)) return true;
        if (name.includes('-value-bleed-')) bleedLosses.push([name, row, w, path]);
        if (path.includes('/slots/body/') && !row.endsWith(': a callout body')) namedInBody.push(`${row}: ${w} at ${path} of ${name}`);
        if (holdsMoved(blocks)) countedMoved.set(row, (countedMoved.get(row) ?? 0) + 1);
        else counted.set(row, counted.get(row) + 1);
        return false;
      });
      if (uncounted.length) drops.push(`${writer.name} drops ${uncounted.map(([w, , path]) => `${w} at ${path}`).join(', ')} of ${name}`);
    }
  }
  if (process.env.WORDS_DUMP) fs.writeFileSync(process.env.WORDS_DUMP, drops.join('\n'));
  assert.deepEqual(drops, []);
  // The schema adds two cases per block with bleed. Only the chart and paragraph
  // repeat existing losses. Pin each word so a different loss cannot replace it.
  assert.deepEqual(bleedLosses, [
    ...[true, false].flatMap((bleed) => ['W1', 'W2', 'W3', 'W4'].map((word, i) =>
      [`round-trip-chart-value-bleed-${bleed}`, 'editor export: a chart label', word, `/blocks/0/axes/xLabels/${i}`])),
    ...[true, false].map((bleed) =>
      [`round-trip-paragraph-value-bleed-${bleed}`, 'editor source: a link address', 'mark', '/blocks/0/content/3/marks/0/href']),
  ]);
  // The words in a callout's body whose loss its field names, because the writer wrote the body:
  // the export's x-axis labels of the chart in one case (moved from "a callout body" to "a chart
  // label" when the export came to write a callout's body, its total unchanged).
  const CASE = 'round-trip-chart-filled-in-a-callout-a-markdown-quote';
  assert.deepEqual(namedInBody, ['W1', 'W2', 'W3', 'W4'].map((w, i) => `editor export: a chart label: ${w} at /blocks/0/slots/body/0/axes/xLabels/${i} of ${CASE}`), 'words in a callout body named by their field');
  // Each listed loss is the exact count of words lost: a new loss and a fix both move it.
  assert.deepEqual(Object.fromEntries(countedMoved), movedNow ? {} : MOVED_LOSSES, 'words lost in cases of moved types: a count moved; a fix brings MOVED_LOSSES and editor-losses.mjs down together');
  assert.deepEqual(Object.fromEntries(counted), Object.fromEntries(EDITOR_LOSSES.map(([writer, kind, count]) => [`${writer}: ${kind}`, count - (MOVED_LOSSES[`${writer}: ${kind}`] ?? 0)])), 'editor-losses.mjs: a count moved; a fix brings its row down or out, a new loss is a bug');
  assert.ok(seen > 390, `${seen} cases`);
  assert.ok(bigSeen > 0, 'no case is big enough to skip round-trip Markdown: drop that rule');
  const stale = LISTED.flatMap(([field, writers]) => writers.map((w) => `${field} ${w}`)).filter((r) => !excused.has(r));
  assert.deepEqual(stale, [], 'listed rows no case needs');
});

test('each case in fixtures/writers/ is written byte for byte as pinned, by readable Markdown, plain text and HTML', () => {
  assert.ok(writerCases.length >= 3, 'the pinned cases are gone');
  for (const [name, { blocks, markdown, text, html }] of writerCases) {
    assert.equal(toMarkdown(blocks), markdown, `${name}: readable Markdown`);
    assert.equal(toPlainText(blocks), text, `${name}: plain text`);
    assert.equal(renderPortableDocument(blocks), html, `${name}: HTML`);
  }
});

// Every writer keeps columns and cards in reading order. In HTML a columns block sits side by
// side, and a cards block is a row of cards; a linear format must flatten them, and a careless
// writer interleaves two columns line by line, puts every card's title first and every body
// after, or writes a card's link as bare words. The word test (writers-keep-words.test.mjs)
// passes all of these. This one does not: each columns, cards and card block in the shared cases
// (fixtures/) and the goldens, and this test's own cases, is written alone by each writer in the
// registry (scripts/lib/writers.mjs), and its output read for: each column's words wholly before
// the next column's; each card's title, body and link in that order, with no other card's words
// between them; each link in a card written as the writer writes that link alone (a link where
// the format has links); and in HTML and email, each column in a side-by-side cell of its own.
// A word is read only where it is in one part of the block alone, so shared words prove nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { WRITERS, chunkText, opmlText, ssmlText } from '../../scripts/lib/writers.mjs';
import { asList, isMap } from './util.js';

// What a writer may get wrong of a layout block, each with why: [writer, 'order' | 'link' | 'side', why].
// This list only shrinks: each row must excuse a case in this run.
const EXCUSED = [];

const t = (value) => [{ type: 'text', value }];
const h = (value) => ({ type: 'heading', level: 3, content: t(value) });
const p = (value) => ({ type: 'paragraph', content: t(value) });
const list = (...items) => ({ type: 'list', items: items.map(t) });
const action = (label, href) => ({ type: 'action', label, href });
const THREE = { type: 'columns', columns: [[h('Alder heading'), list('Amber item', 'Anchor item')], [h('Birch heading'), list('Basil item', 'Beacon item')], [h('Cedar heading'), list('Clover item', 'Comet item')]] };
const card = (slots) => ({ type: 'card', slots });
const FULL = (w) => ({ media: [{ type: 'image', src: `https://example.com/${w}.png`, alt: `${w} picture` }], title: [h(`${w} title`)], body: [p(`${w} body words`)], action: [action(`${w} link`, `https://example.com/${w.toLowerCase()}-link`)] });
// This test's own cases: each a block written alone.
const OWN = {
  'three columns, each a heading and a list': THREE,
  'columns inside a callout': { type: 'callout', tone: 'info', content: t('Grove notes'), slots: { body: [{ type: 'columns', columns: [[p('Maple left words')], [p('Rowan right words')]] }] } },
  'a card with an image, a title, a body and a link': card(FULL('Dahlia')),
  'two cards in two columns': { type: 'columns', columns: [[card(FULL('Fennel'))], [card(FULL('Ginger'))]] },
  'a card with only a link': card({ action: [action('Hazel only link', 'https://example.com/only')] }),
  'cards, each a title and a body': { type: 'cards', items: [{ title: 'Iris Ibex', text: 'Ivory inlet' }, { title: 'Juniper Jackal', text: 'Jasper jetty' }, { title: 'Kale Koala', text: 'Kelp kiosk' }] },
};

const LAYOUT = ['columns', 'cards', 'card'];
// Fields that hold no words a reader reads: addresses, names of kinds, sizes.
const SKIP = new Set(['type', 'id', '_key', 'src', 'href', 'tone', 'lang', 'level', 'style', 'width', 'height', 'ordered', 'start']);
/** The words of the strings in `x` a reader reads, lowercased, each as often as it is there. */
function wordsOf(x, out = []) {
  if (typeof x === 'string') for (const w of x.toLowerCase().match(/\p{L}[\p{L}\p{N}]{2,}/gu) ?? []) out.push(w);
  else if (Array.isArray(x)) x.forEach((y) => wordsOf(y, out));
  else if (isMap(x)) for (const [k, v] of Object.entries(x)) if (!SKIP.has(k)) wordsOf(v, out);
  return out;
}
/** Each address in `x`, at any depth. */
function hrefsOf(x, out = []) {
  if (Array.isArray(x)) x.forEach((y) => hrefsOf(y, out));
  else if (isMap(x)) {
    if (typeof x.href === 'string') out.push(x.href);
    Object.values(x).forEach((v) => hrefsOf(v, out));
  }
  return out;
}

/**
 * Each layout block in `x` as runs of parts that must be read in order: a columns block's
 * columns (side by side in HTML and email); a cards block's cards, and each one's title and
 * body; a card's title, body and actions, with each slot element that holds a link.
 */
function runsOf(x, out = []) {
  if (Array.isArray(x)) x.forEach((y) => runsOf(y, out));
  else if (isMap(x)) {
    if (x.type === 'columns') out.push({ parts: asList(x.columns), side: true, links: [] });
    if (x.type === 'cards') {
      const items = asList(x.items).filter(isMap);
      out.push({ parts: items, links: [] });
      for (const item of items) out.push({ parts: [item.title, Object.fromEntries(Object.entries(item).filter(([k]) => k !== 'title'))], links: [] });
    }
    if (x.type === 'card') {
      const slot = (name) => (isMap(x.slots) ? asList(x.slots[name]) : []);
      out.push({ parts: ['title', 'body', 'action'].map(slot), links: ['title', 'body', 'action'].flatMap(slot).filter((el) => hrefsOf(el).length) });
    }
    Object.values(x).forEach((v) => runsOf(v, out));
  }
  return out;
}

/** Every case: this test's own, then each layout block of the goldens and shared cases, each once. */
async function layoutCases() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
  }
  for (const { folder, name, blocks } of await fixtureCases()) docs.push([`${folder} ${name}`, blocks]);
  const out = Object.entries(OWN).map(([name, block]) => ({ where: `this test: ${name}`, block }));
  const seen = new Set();
  const walk = (x, doc) => {
    if (Array.isArray(x)) return x.forEach((y) => walk(y, doc));
    if (!isMap(x)) return;
    // A layout block's runs hold those of the layout blocks inside it.
    if (!LAYOUT.includes(x.type)) return Object.values(x).forEach((v) => walk(v, doc));
    if (seen.has(JSON.stringify(x))) return;
    seen.add(JSON.stringify(x));
    out.push({ where: `a ${x.type} in ${doc}`, block: x });
  };
  for (const [doc, blocks] of docs) walk(blocks, doc);
  return out;
}

// A format's text as a reader reads its words, of the same length as the output so places line
// up: tags and addresses blanked out, or the text of an outline, speech or search index.
const blank = (s) => ' '.repeat(s.length);
const tagless = (o) => o.replace(/<[^>]*>/g, blank);
// A command's name (LaTeX's \href, Typst's #link, roff's .PP) is markup too, not a word.
const named = (re) => (o) => o.replace(re, blank);
const TEXT = { html: tagless, mjml: tagless, revealjs: tagless, xml: tagless, docbook: tagless, dita: tagless, opml: opmlText, ssml: ssmlText, jsonl: chunkText, latex: named(/\\[A-Za-z]+/g), typst: named(/#[A-Za-z]+/g), roff: named(/^\.[A-Z]+/gm) };
const textOf = (writes, output) => (TEXT[writes] ?? ((o) => o))(output).replace(/(?:https?|mailto):\\?\/?\/?[^\s()<>"'[\]{}|]*/gi, blank);
// The mark each column's cell opens with, where a format sets columns side by side.
const CELL = /class="bp-cols__c"/g;
const SIDE = { html: CELL, mjml: CELL, revealjs: CELL };
const canon = (x) => JSON.stringify(x, (_, v) => (isMap(v) && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
/** `href` where it first is in `output` (as written, or with Typst's escaped slashes) with the two characters a link's form opens with before it, or the one when it opens the output (Slack's <). */
function linkForm(output, href) {
  for (const form of [href, href.replace('://', ':\\//')]) if (output.indexOf(form) > 0) return output.slice(Math.max(0, output.indexOf(form) - 2), output.indexOf(form) + form.length);
  return null;
}

/**
 * What a writer got wrong of a case: 'order' when a part's words are not all before the next
 * part's, 'link' and 'side' as above. `read.checks` counts the runs and links read, or 1 when the
 * blocks read back are the case itself.
 */
function wrongIn(writer, c, read = { checks: 0 }) {
  const { output, readBack } = writer.write([c.block]);
  if (readBack && readBack.some((b) => canon(b) === canon(c.block))) {
    read.checks = 1;
    return [];
  }
  const text = textOf(writer.writes, output);
  const count = (words) => words.reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map());
  const total = count(wordsOf(c.block));
  const wrong = new Set();
  for (const run of runsOf(c.block)) {
    const places = run.parts.map((part) => {
      const own = [...count(wordsOf(part))].filter(([w, n]) => total.get(w) === n).map(([w]) => w);
      return own.length ? [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${own.join('|')})(?![\\p{L}\\p{N}])`, 'giu'))].map((m) => m.index) : [];
    }).filter((at) => at.length);
    if (places.length > 1) read.checks++;
    if (places.some((at, i) => i > 0 && places[i - 1].at(-1) > at[0])) wrong.add('order');
    const side = SIDE[writer.writes];
    if (run.side && side) {
      const cells = [...output.matchAll(side)].map((m) => m.index);
      const opened = places.map((at) => cells.filter((cell) => cell < at[0]).length);
      if (opened.some((n, i) => i > 0 && n <= opened[i - 1])) wrong.add('side');
    }
    for (const el of run.links) {
      for (const href of hrefsOf(el)) {
        const form = linkForm(writer.write([el]).output, href);
        if (form !== null) read.checks++;
        if (form !== null && !output.includes(form)) wrong.add('link');
      }
    }
  }
  return [...wrong];
}

const WHAT = { order: "a part's words are not all before the next part's", link: 'a link is not written as the writer writes it alone', side: 'the columns are not in cells side by side' };

test('every writer writes each column before the next and each card whole, title, body and link in order, or a listed row excuses it', async () => {
  const cases = await layoutCases();
  for (const [name, block] of Object.entries(OWN)) assert.ok(validate({ blocks: [block] }).ok, `${name} is not a valid block`);
  for (const kind of LAYOUT) assert.ok(cases.some((c) => c.block.type === kind && !c.where.startsWith('this test')), `no shared case has a ${kind} block`);
  for (const [w, what, why] of EXCUSED) assert.ok(WRITERS.some((x) => x.name === w) && WHAT[what] && why.trim().length > 20, `a row with no writer, kind or why: ${w} ${what}`);
  const used = new Set();
  const wrong = [];
  const unread = [];
  for (const writer of WRITERS) {
    for (const c of cases) {
      const read = { checks: 0 };
      const found = wrongIn(writer, c, read);
      // No skip-pass: each writer reads two parts in order, or a link, of each of this test's cases.
      if (read.checks === 0 && c.where.startsWith('this test')) unread.push(`${writer.name}, ${c.where}`);
      for (const what of found) {
        const row = EXCUSED.find(([w, a]) => w === writer.name && a === what);
        if (row) used.add(row);
        else wrong.push(`${writer.name}, ${c.where}: ${WHAT[what]}`);
      }
    }
  }
  assert.deepEqual(unread, [], 'cases a writer read nothing of');
  assert.deepEqual(wrong.slice(0, 12), [], `${wrong.length} layout blocks out of order`);
  assert.deepEqual(EXCUSED.filter((row) => !used.has(row)).map(([w, a]) => `${w} ${a}`), [], 'excused rows no case needs: take them out');
});

test('a writer that interleaves two columns, puts every title first, splits a card or writes its link as words is caught', () => {
  // A writer that writes `output` for the case and `alone` for a link's element alone.
  const writing = (writes, output, alone = output) => ({ name: 'careless', writes, write: (blocks) => ({ output: blocks[0].type === 'action' ? alone : output }) });
  const two = { where: 'two', block: { type: 'columns', columns: [[p('Maple one'), p('Maple two')], [p('Rowan one'), p('Rowan two')]] } };
  assert.deepEqual(wrongIn(writing('text', 'Maple one   Rowan one\nMaple two   Rowan two\n'), two), ['order']);
  assert.deepEqual(wrongIn(writing('text', 'Maple one\nMaple two\n\nRowan one\nRowan two\n'), two), []);
  assert.deepEqual(wrongIn(writing('html', '<div class="bp-cols__c"><p>Maple one</p><p>Maple two</p><p>Rowan one</p></div><div class="bp-cols__c"><p>Rowan two</p></div>'), two), ['side']);
  const cards = { where: 'cards', block: OWN['cards, each a title and a body'] };
  assert.deepEqual(wrongIn(writing('text', '- Iris Ibex\n- Juniper Jackal\n- Kale Koala\n\nIvory inlet\nJasper jetty\nKelp kiosk\n'), cards), ['order']);
  const one = { where: 'card', block: OWN['a card with an image, a title, a body and a link'] };
  assert.deepEqual(wrongIn(writing('markdown', '### Dahlia title\n\n[Dahlia link](https://example.com/dahlia-link)\n\nDahlia body words\n'), one), ['order']);
  assert.deepEqual(wrongIn(writing('markdown', '### Dahlia title\n\nDahlia body words\n\nDahlia link (https://example.com/dahlia-link)\n', '[Dahlia link](https://example.com/dahlia-link)'), one), ['link']);
});

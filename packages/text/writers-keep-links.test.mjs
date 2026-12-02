// The text writers keep every link's address, not only its words: each safe address of the
// goldens, of the shared cases (fixtures/) and of the hard cases below, listed as `portable-doc
// links --json` lists it (packages/cli/link-list.js), is in each text writer's output in its
// format's form. A writer that kept a link's words and dropped its address (a card action, a
// link in a table cell or in a callout's title line) would leave the word test green; this one
// turns red. Plain text keeps an address inline, or as a numbered note with `links: 'notes'`.
// Each top block that holds an address is written alone, so one place's address cannot stand in
// for another's. A footnote's addresses are held by writers-keep-footnotes.test.mjs, and an
// image's by writers-keep-images.test.mjs, which reads every writer, the HTML ones too; this one
// reads the text writers of packages/text, which this repository owns.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { links } from '../cli/link-list.js';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { toAsciiDoc, toConfluence, toLatex, toMan, toMarkdown, toOrg, toPlainText, toRst, toWikitext } from './index.js';
import { asList, isMap, mdUrl, safeUrl } from './util.js';

// The text writers, written as the writer registry (scripts/lib/writers.mjs) runs them, and plain text with link notes.
const WRITERS = [
  { name: 'readable Markdown', write: (blocks) => ({ output: toMarkdown(blocks) }) },
  {
    name: 'round-trip Markdown',
    // A block it cannot keep it lists as lost; any other it writes so that it reads back, a portabledoc fence of its JSON if need be.
    write: (blocks) => {
      const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
      return { output: markdown, lost: lost.map((l) => l.path) };
    },
  },
  { name: 'plain text', write: (blocks) => ({ output: toPlainText(blocks) }) },
  { name: 'plain text with link notes', write: (blocks) => ({ output: toPlainText(blocks, { links: 'notes' }) }) },
  { name: 'LaTeX', write: (blocks) => ({ output: toLatex(blocks, { body: true }) }) },
  { name: 'AsciiDoc', write: (blocks) => ({ output: toAsciiDoc(blocks) }) },
  { name: 'reStructuredText', write: (blocks) => ({ output: toRst(blocks) }) },
  { name: 'Org', write: (blocks) => ({ output: toOrg(blocks) }) },
  { name: 'wikitext', write: (blocks) => ({ output: toWikitext(blocks) }) },
  { name: 'Confluence', write: (blocks) => ({ output: toConfluence(blocks) }) },
  // roff's escapes read back, so an address with a - or a \ in it is found.
  { name: 'man page', write: (blocks) => ({ output: toMan(blocks).replace(/\\\[rs\]|\\-/g, (e) => (e === '\\-' ? '-' : '\\')) }) },
];

const READABLE = WRITERS.map((w) => w.name).filter((name) => name !== 'round-trip Markdown');
// What a writer may drop, each with why: [writers, place, why]. A place is the type of the block
// holding the address, and the field when that is not its link: `video poster`, `video captions`.
// This list only shrinks: each writer of each row must drop an address there in this run.
const EXCUSED = [
  [READABLE, 'video poster', 'a text format writes a video as one link to its file; the poster is the still a player shows before it plays, and a text reader has no player'],
  [READABLE, 'video captions', 'a text format writes a video as one link to its file; a captions track is read by the player alongside it, and a text reader has no player'],
];

const t = (value) => ({ type: 'text', value });
const linked = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
// Places a writer could keep a link's words in and drop its address: each a block written alone.
const HARD = {
  'a card action': { type: 'card', slots: { title: [{ type: 'heading', level: 3, text: 'Plans' }], action: [{ type: 'action', label: 'See the plans', href: 'https://example.com/card-action' }] } },
  'a link in a table cell': { type: 'table', head: [[t('Name')], [t('Where')]], rows: [[[t('Guide')], [linked('the guide', 'https://example.com/table-cell')]]] },
  "a link in a callout's title line": { type: 'callout', tone: 'info', content: [t('Read '), linked('the notes', 'https://example.com/callout')] },
  'a link node in a list item': { type: 'list', items: [{ content: [{ type: 'link', href: 'https://example.com/list-item', children: [t('the item')] }] }] },
};

/** The block at a JSON Pointer under `blocks`: /blocks/0/slots/action/0. */
const blockAt = (blocks, path) => path.split('/').slice(2).reduce((x, k) => (x == null ? x : x[k.replace(/~1/g, '/').replace(/~0/g, '~')]), blocks);

/** Where an address sits: its block's type, and the field when it is a video's poster or captions. */
function placeOf(block, href) {
  const type = isMap(block) && typeof block.type === 'string' ? block.type : '';
  if (isMap(block) && block.poster === href) return `${type} poster`;
  if (isMap(block) && asList(block.captions).some((c) => isMap(c) && c.src === href)) return `${type} captions`;
  return type;
}

/** Each top block of the goldens, the shared cases and the hard cases that holds a safe address, once, with those addresses. */
async function allUnits() {
  const docs = [];
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      // A golden past a limit fails validation; writers owe their addresses only to a valid doc.
      if (isMap(input) && validate({ blocks: [input] }).ok) docs.push([`goldens/${dir}/${file}`, [input]]);
    }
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
      const found = links([block]).filter((l) => safeUrl(l.href) !== null);
      if (!found.length) continue;
      const key = JSON.stringify(block);
      if (seen.has(key)) continue;
      seen.add(key);
      const addresses = found.map((l) => ({ url: safeUrl(l.href), path: l.path, place: placeOf(blockAt([block], l.path), l.href) }));
      out.push({ where: `${where} block ${i}`, blocks: [block], addresses });
    }
  }
  return out;
}

/* ── how each format writes an address ── */

const escXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// LaTeX: inside \href, what breaks the argument percent-encoded or escaped; in text, each special escaped.
const latexAddr = (u) => u.replace(/[\\{}^\s]/g, (c) => encodeURIComponent(c)).replace(/[#%&]/g, (c) => `\\${c}`);
const latexText = (u) => u.replace(/[#$%&_{}]/g, (c) => `\\${c}`);
// An address as written: as is, URL-encoded, a Markdown destination, a LaTeX argument or text, an XML
// attribute, and a mailto or tel address shown as its label alone.
const forms = (u) => [u, encodeURI(u), mdUrl(u), latexAddr(u), latexText(u), escXml(u), u.replace(/^(?:mailto|tel):/i, '')];
const keeps = (output, url) => forms(url).some((f) => f !== '' && output.includes(f));

/** The addresses of `unit` that `writer` drops: those not in its output, but in a block it lists as lost. */
function dropped(writer, unit) {
  const { output, lost = [] } = writer.write(unit.blocks);
  return unit.addresses.filter((a) => !lost.some((l) => a.path === l || a.path.startsWith(`${l}/`)) && !keeps(output, a.url));
}

test('the text writers keep every safe address of every golden, shared case and hard case, or a listed row excuses it', async () => {
  const units = await allUnits();
  const all = units.flatMap((u) => u.addresses);
  // No skip-pass (Z8): link marks and nodes, actions, card actions, a table cell, images, a video and a recording.
  assert.ok(all.length >= 20, `${all.length} addresses`);
  for (const place of ['paragraph', 'heading', 'action', 'card', 'table', 'callout', 'list', 'image', 'video', 'asciicast', 'video poster', 'video captions']) {
    assert.ok(all.some((a) => a.place === place), `no address in a ${place}`);
  }
  const used = new Set();
  const wrong = [];
  for (const writer of WRITERS) {
    for (const unit of units) {
      for (const a of dropped(writer, unit)) {
        const row = EXCUSED.find(([names, place]) => names.includes(writer.name) && place === a.place);
        if (row) used.add(`${writer.name} ${row[1]}`);
        else wrong.push(`${writer.name} drops ${a.url} (${a.place}) of ${unit.where}`);
      }
    }
  }
  assert.deepEqual(wrong.slice(0, 10), [], `${wrong.length} addresses dropped`);
  const stale = EXCUSED.flatMap(([names, place]) => names.filter((name) => !used.has(`${name} ${place}`)).map((name) => `${name} ${place}`));
  assert.deepEqual(stale, [], 'excused rows no address needs: take them out');
});

test('a card action and a link in a table cell keep their address in each text writer', () => {
  const doc = [HARD['a card action'], HARD['a link in a table cell']];
  for (const writer of WRITERS) {
    const { output } = writer.write(doc);
    for (const url of ['https://example.com/card-action', 'https://example.com/table-cell']) assert.ok(output.includes(url), `${writer.name} drops ${url}:\n${output}`);
  }
  // With link notes, plain text numbers each address and lists it after the text.
  const notes = toPlainText(doc, { links: 'notes' });
  assert.match(notes, /See the plans \[1\]/);
  assert.match(notes, /the guide \[2\]/);
  assert.ok(notes.endsWith('[1] https://example.com/card-action\n[2] https://example.com/table-cell\n'), notes);
});

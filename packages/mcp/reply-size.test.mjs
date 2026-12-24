// Every MCP tool, called through callTool on a 2 MiB doc and on a set of 50 docs, answers with a
// complete reply under MAX_REPLY_BYTES or refuses with the size the reply would have been and the
// cap, and does it inside a CPU budget. A tool that cut its JSON at the cap would send an agent
// half a reply; one that stalled would hold every later call, since the server answers one at a
// time. Each tool's arguments make its reply as large as the tool can make it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { readTwice } from '../../scripts/lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { MAX_MESSAGE_BYTES } from './stdio.js';
import { MAX_REPLY_BYTES, TOOLS, callTool } from './tools.js';

const MiB = 1024 * 1024;
// CPU ms for one call. A tool whose work is linear and still needs more gets its own row, with the
// reason, as in scripts/perf-budget.test.mjs.
const DEFAULT_MS = 2000;
const BUDGET_MS = {
  // Eighteen rules, most a walk of every block of their own.
  lint: 3000,
  // validate, lint and the links check in one call.
  check: 4000,
  // check's validate, lint and links, then stats and graph's links, on the 2 MiB doc.
  report: 4000,
  // check's checks, then stats, sections, tags and a summary, on the 2 MiB doc.
  inventory: 4000,
  // report's work on the 2 MiB doc, then one badge from its counts.
  badge: 4000,
  // validate, then two writers; the text part wraps every line at 72 cells, counted per character.
  'render email': 4000,
  // Writes each of about 100,000 blocks and reads it back on its own (text/round-trip.js), then the
  // whole: linear, but the heaviest call here. About 1.7 s on a Mac and 6.8 s on CI.
  'render markdown round-trip': 12000,
  // About 100,000 paragraphs from 2 MiB of HTML.
  import_html: 4000,
  // Fifty chapters, each validated and rendered to XHTML, then zipped.
  book: 4000,
};
// The words a refusal gives: the reply's size, then the cap. replace refuses its changes before
// building them all, so it gives at least how big they are.
const REFUSAL = /would be (?:at least )?(\d+) bytes, over the (\d+)/;

const word = (n) => `w${n.toString(36)}`;
const sentence = (i, n) => Array.from({ length: n }, (_, k) => (k % 3 ? 'harbour tide' : word(i * n + k))).join(' ');

/** A doc of about `bytes` of JSON in parts of a heading, a paragraph with two links, a task list and an image. */
function bigDoc(bytes, tag, words) {
  const blocks = [];
  let size = 0;
  for (let i = 0; size < bytes; i++) {
    const part = [
      { id: `${tag}h${i}`, type: 'heading', level: 2, text: `Part ${i} of the harbour` },
      {
        id: `${tag}p${i}`,
        type: 'paragraph',
        content: [
          { type: 'text', value: `${sentence(i, words)} ` },
          { type: 'text', value: 'next part', marks: [{ type: 'link', href: `#${tag}h${i + 1}` }] },
          { type: 'text', value: ' and ' },
          { type: 'text', value: 'a chapter', marks: [{ type: 'link', href: `./doc-${i % 50}.json#d${i}h0` }] },
        ],
      },
      { id: `${tag}l${i}`, type: 'list', ordered: false, task: true, items: [{ checked: false, text: `Check rope ${i}` }, { checked: true, text: `Fuel boat ${i}` }] },
      { id: `${tag}i${i}`, type: 'image', src: `./img/${i}.png`, alt: `The harbour, picture ${i}` },
    ];
    for (const block of part) blocks.push(block);
    // The part's JSON less its brackets, plus the comma before it in the blocks array.
    size += Buffer.byteLength(JSON.stringify(part)) - 1;
  }
  return { title: `Harbour ${tag}`, meta: { lang: 'en', date: '2026-01-01' }, blocks };
}

const DOC = bigDoc(2 * MiB, 'd', 40);
// The server refuses a message over MAX_MESSAGE_BYTES, so the 50 docs together stay under it, and
// over the reply cap; long paragraphs keep them under MAX_NODES values.
const DOCS = Array.from({ length: 50 }, (_, i) => ({ name: `doc-${i}.json`, doc: bigDoc(300 * 1024, `x${i}x`, 600) }));
const MARKDOWN = toMarkdown(DOC);
const REVERSED = { blocks: DOC.blocks.toReversed() };
// The 2 MiB doc with a table of 2,000 rows at its end, for the table tool.
const cells = (...values) => values.map((value) => [{ type: 'text', value }]);
const PRICES = { id: 'prices', type: 'table', head: cells('Item', 'Price'), rows: Array.from({ length: 2000 }, (_, i) => cells(`Rope ${i}`, String((i * 37) % 1000))) };
const TABLED = { ...DOC, blocks: DOC.blocks.concat([PRICES]) };
/** As many of the 50 docs as `tool` takes. */
const docs = (tool) => DOCS.slice(0, TOOLS.find((t) => t.name === tool).inputSchema.properties.docs.maxItems ?? DOCS.length);
const RENDER = ['markdown', 'text', 'email', 'latex', 'confluence', 'man', 'wikitext', 'rst', 'org', 'asciidoc', 'docx', 'ipynb', 'slack-blocks', 'slack', 'discord'];

// [label, tool, arguments]; the label is the tool's name, then what sets the call apart. find and
// replace match under a wall-clock stop (time-limit.js), so they match by type, which a loaded
// machine cannot trip; replace's long words make the rewritten doc, then its changes alone, too big.
const CASES = [
  ['validate', 'validate', { doc: DOC }],
  ['lint', 'lint', { doc: DOC }],
  ['explain', 'explain', { errors: validate({ blocks: DOC.blocks.map((b) => ({ ...b, id: 'same' })) }).errors, doc: DOC }],
  ['apply_ops', 'apply_ops', { doc: DOC, ops: [{ op: 'append-block', block: { id: 'end', type: 'divider' } }], diff: true, view: 'html' }],
  ['ids', 'ids', { doc: DOC }],
  ['render html standalone', 'render', { doc: DOC, standalone: true }],
  ...RENDER.map((format) => [`render ${format}`, 'render', { doc: DOC, format }]),
  ['render markdown round-trip', 'render', { doc: DOC, format: 'markdown', mode: 'round-trip' }],
  ['diff', 'diff', { a: DOC, b: REVERSED, view: 'html' }],
  ['blocks', 'blocks', {}],
  ['outline', 'outline', { doc: DOC, anchors: true }],
  ['import_markdown', 'import_markdown', { markdown: MARKDOWN }],
  ['upgrade', 'upgrade', { doc: DOC }],
  ['find', 'find', { doc: DOC, type: 'paragraph' }],
  ['section', 'section', { doc: DOC, id: 'dh0' }],
  ['get', 'get', { doc: DOC, key: '/blocks/1' }],
  ['links', 'links', { doc: DOC }],
  ['links check', 'links', { docs: docs('links'), check: true }],
  ['stats', 'stats', { doc: DOC, sections: true, readability: true }],
  ['concat', 'concat', { docs: docs('concat').map((d) => d.doc) }],
  ['images', 'images', { doc: DOC }],
  ['toc', 'toc', { doc: DOC, insert: true }],
  ['relink', 'relink', { doc: DOC, from: './', to: './moved/', prefix: true }],
  ['split', 'split', { doc: DOC, index: true }],
  ['search', 'search', { docs: docs('search'), query: 'harbour tide', limit: 50 }],
  // The 2 MiB doc alone: the index holds every text it is sent, so the 50 docs could pass the 20 MB an index may be.
  ['index', 'index', { docs: [{ name: 'doc.json', doc: DOC }], base_url: 'https://example.com/' }],
  ['strings', 'strings', { action: 'export', doc: DOC, format: 'xliff', to: 'nb' }],
  ['graph', 'graph', { docs: docs('graph') }],
  ['rename_doc', 'rename_doc', { docs: docs('rename_doc'), from: 'doc-0.json', to: 'renamed.json' }],
  ['move_section', 'move_section', { docs: docs('move_section'), from: 'doc-0.json', section: 'x0xh0', to: 'doc-1.json' }],
  ['import_html', 'import_html', { html: `<html><body>${'<p>harbour tide</p>'.repeat(2 * MiB / 20)}</body></html>` }],
  ['import_notebook', 'import_notebook', { notebook: { cells: [{ cell_type: 'markdown', metadata: {}, source: MARKDOWN }], metadata: {}, nbformat: 4, nbformat_minor: 5 } }],
  ['import', 'import', { text: MARKDOWN, format: 'markdown' }],
  ['convert', 'convert', { text: MARKDOWN, from: 'markdown', to: 'html', standalone: true }],
  ['new', 'new', {}],
  ['set_doc', 'set_doc', { doc: DOC, set: { title: 'Harbour' } }],
  ['check', 'check', { doc: DOC }],
  ['words', 'words', { doc: DOC }],
  ['excerpt', 'excerpt', { doc: DOC, words: 500 }],
  // A card per doc, its words cut at 25: the 50 docs give a small block.
  ['cards', 'cards', { docs: docs('cards'), sort: 'title' }],
  ['feed', 'feed', { docs: docs('feed'), base_url: 'https://example.com/', content: true }],
  ['digest', 'digest', { docs: docs('digest'), since: '1970-01-01', base_url: 'https://example.com/', by_tag: true }],
  ['tasks', 'tasks', { doc: DOC, all: true }],
  ['tree', 'tree', { doc: DOC }],
  ['tags', 'tags', { docs: docs('tags'), similar: true }],
  // Indexes every doc's words, as search does; twenty docs, as search takes, keep it inside the default budget.
  ['related', 'related', { docs: DOCS.slice(0, 20), top: 10 }],
  // Weighs words as related does and cuts every doc into sentences too, so ten docs keep it inside the default budget;
  // one row of at most 10 tags and a summary of at most 600 characters a doc.
  ['suggest', 'suggest', { docs: DOCS.slice(0, 10), all: true, top: 10, min_score: 0, sentences: 10 }],
  // One short row a doc, whatever its size: the 50 docs give a few kB.
  ['approvals', 'approvals', { docs: DOCS }],
  // Titles, aliases and headings only: the 50 docs, and at most 50 short rows back.
  ['which', 'which', { docs: docs('which'), words: 'harbour tide', limit: 50 }],
  ['duplicates', 'duplicates', { docs: DOCS.slice(0, 20), min_words: 3, similarity: 0.5 }],
  ['redact', 'redact', { doc: DOC }],
  ['history', 'history', { versions: [{ label: 'before', doc: REVERSED }, { label: 'after', doc: DOC }] }],
  ['table', 'table', { doc: TABLED, table: 'prices', op: 'sort', column: 'Price', numeric: true, desc: true }],
  ['replace doc', 'replace', { doc: DOC, old: 'harbour', new: 'h'.repeat(3000), type: 'heading' }],
  ['replace changes', 'replace', { doc: DOC, old: 'harbour', new: 'h'.repeat(6000), type: 'heading' }],
  ['book', 'book', { docs: docs('book') }],
  ['format', 'format', { doc: DOC, indent: 8 }],
  ['anchors', 'anchors', { doc: DOC, before: REVERSED }],
  ['assets', 'assets', { doc: DOC, name: 'guide/setup.json' }],
  // The 2 MiB doc, pretty and deflated, as base64, with one of the images it names: a few MiB at most.
  ['bundle', 'bundle', { doc: DOC, files: [{ path: 'img/0.png', data: 'iVBORw0KGgo=' }] }],
  // The 2 MiB doc alone: the reply holds at most MAX_GROUPS groups however many docs are read.
  ['terms', 'terms', { docs: [{ name: 'doc.json', doc: DOC }], min: 1 }],
  // The 2 MiB doc alone: report lints every doc it is sent, and the 50 docs are 15 MB of lint.
  ['report', 'report', { docs: [{ name: 'doc.json', doc: DOC }] }],
  // The 2 MiB doc alone, as report: one row a doc, but each doc linted.
  ['inventory', 'inventory', { docs: [{ name: 'doc.json', doc: DOC }] }],
  // As report: the 2 MiB doc alone, and a reply of one small SVG.
  ['badge', 'badge', { docs: [{ name: 'doc.json', doc: DOC }], metric: 'problems' }],
  // Lints each doc, as the lint tool does: twenty docs keep it inside the default budget.
  ['accessibility', 'accessibility', { docs: DOCS.slice(0, 20) }],
  // The 2 MiB doc as the one doc and as the references doc (twice, as diff sends it; the 50 docs
  // beside it hold more values than one call may): every block id is an unused reference.
  ['cite', 'cite', { docs: [{ name: 'doc.json', doc: DOC }], references: DOC }],
  // The 2 MiB doc twice, as diff sends it, the second reversed: a row per block, every block matched by id.
  // Every setting of a config with a profile under it: a reply of a few kilobytes, whatever the docs.
  ['config', 'config', { config: { extends: 'strict', lint: { maxWords: 120 } } }],
  // No arguments: one row per format of the two tables, a few kilobytes.
  ['formats', 'formats', {}],
  // The 2 MiB doc and an empty translation of it: every heading is a section the translation lacks.
  ['translations', 'translations', { docs: [{ name: 'doc.json', doc: DOC }, { name: 'doc.nb.json', doc: { blocks: [] } }] }],
  ['blame', 'blame', { versions: [{ label: 'before', doc: DOC }, { label: 'after', doc: REVERSED }], deep: true }],
];

/** 'complete' for a reply under the cap whose content is the whole JSON, 'refused' for a size-naming refusal; anything else fails, naming the call. */
function outcome(label, reply) {
  const text = reply.content?.[0]?.text;
  assert.equal(typeof text, 'string', `${label}: no text content`);
  if (reply.isError) return refusal(label, text);
  const bytes = Buffer.byteLength(JSON.stringify(reply));
  assert.ok(bytes <= MAX_REPLY_BYTES, `${label}: the reply is ${bytes} bytes, over the ${MAX_REPLY_BYTES} cap`);
  let value;
  assert.doesNotThrow(() => (value = JSON.parse(text)), `${label}: the reply's text is not complete JSON (${text.length} characters, ending ${JSON.stringify(text.slice(-40))})`);
  if (Object.hasOwn(reply, 'structuredContent')) assert.equal(JSON.stringify(value), JSON.stringify(reply.structuredContent), `${label}: the text and structuredContent differ`);
  return 'complete';
}

function refusal(label, message) {
  const m = REFUSAL.exec(message);
  assert.ok(m, `${label}: an error that names no size: ${message.slice(0, 300)}`);
  assert.ok(Number(m[1]) > MAX_REPLY_BYTES && Number(m[2]) === MAX_REPLY_BYTES, `${label}: the refusal gives ${m[1]} over ${m[2]}; the cap is ${MAX_REPLY_BYTES}`);
  return 'refused';
}

test('the inputs: a doc of 2 MiB, and 50 docs that fit one message but not one reply', () => {
  assert.ok(Buffer.byteLength(JSON.stringify(DOC)) >= 2 * MiB);
  const all = Buffer.byteLength(JSON.stringify(DOCS));
  assert.ok(all > MAX_REPLY_BYTES && all < MAX_MESSAGE_BYTES, `${all} bytes`);
});

test('every tool in tools/ has a case here, so a new tool is held too', () => {
  const called = new Set(CASES.map(([, tool]) => tool));
  assert.deepEqual(TOOLS.map((t) => t.name).filter((name) => !called.has(name)), []);
  assert.deepEqual([...called].filter((name) => !TOOLS.some((t) => t.name === name)), []);
});

const seen = new Map();

for (const [label, tool, args] of CASES) {
  const budget = BUDGET_MS[label] ?? DEFAULT_MS;
  test(`${label}: a complete reply under the cap, or a refusal naming its size, inside ${budget} ms of CPU`, async (ctx) => {
    await readTwice(budget, async () => {
      const started = threadCpu();
      const reply = await callTool({}, tool, args).catch((error) => error);
      const used = threadMicrosSince(started);
      ctx.diagnostic(`${label}: ${Math.round(used / 1000)} ms of CPU`);
      // What it answers is checked before how long it took, so a wrong reply is named first.
      seen.set(label, reply instanceof Error ? refusal(label, reply.message) : outcome(label, reply));
      return { used };
    }, label);
  });
}

test('the refusals are reached: the folder tools past the cap, and replace both ways', () => {
  for (const label of ['rename_doc', 'move_section', 'feed', 'replace doc', 'replace changes']) assert.equal(seen.get(label), 'refused', label);
});

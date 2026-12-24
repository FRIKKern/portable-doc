// Every MCP tool finishes inside a CPU budget on the largest input it accepts. The server answers one
// call at a time, so one slow tool stalls every later call from the agent. Each tool in tools/ has a
// row in ROWS that builds its call from what it is handed, and is called through callTool, as the
// server calls it, on each input that row reads: a doc of 2 MiB of mixed blocks under MAX_NODES
// values; each list argument at its schema's maxItems with small docs; a doc nested to
// MAX_VALUE_DEPTH; and, for the tools that match words or a query, the longest one allowed on the
// 2 MiB doc. reply-size.test.mjs holds what the replies say; this file holds only the time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { McpError } from '@modelcontextprotocol/sdk/types.js';
import { readTwice } from '../../scripts/lib/cpu-budget.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { MAX_ARGS_DEPTH, measure } from './limits.js';
import { MAX_PATTERN } from './time-limit.js';
import { TOOLS, callTool } from './tools.js';

const MiB = 1024 * 1024;
// CPU ms for one call; CI takes about 2.5 times what a Mac does. A tool whose work is linear and
// still needs more gets its own row, with the reason.
const DEFAULT_MS = 3000;
const BUDGET_MS = {
  // validate, lint and the links check on the doc and again on the before doc, then diff's block match between them.
  check: 5000,
  // check's validate, lint and links, then stats and graph's links.
  report: 5000,
  // check's checks, then stats, sections, tags, a summary and graph's links per doc.
  inventory: 5000,
  // report's work on the docs sent, then one badge from its counts.
  badge: 5000,
  // About 100,000 blocks from 2 MiB of HTML, parsed by a tokenizer that meters every tag.
  import_html: 5000,
};
// A tool over its budget that cannot be made fast in the same change: why, and the task that fixes
// it. The list only shrinks: it holds at most EXCUSED_MOST rows, and a tool that fits again fails
// until its row is taken off.
const EXCUSED = {};
const EXCUSED_MOST = 0;

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const sentence = (i) => Array.from({ length: 120 }, (_, k) => (k % 3 ? 'harbour tide' : `w${(i * 120 + k).toString(36)}`)).join(' ');
const cells = (...values) => values.map((value) => [t(value)]);

/** Part i of a doc: a heading, a paragraph with marks and links, a task list, a nested list, an image, code, a quote, a table and a callout. */
function part(i) {
  return [
    { id: `h${i}`, type: 'heading', level: 2, content: [t(`Part ${i} of the harbour`)] },
    { id: `p${i}`, type: 'paragraph', content: [t(`${sentence(i)} `), t('next part', [{ type: 'link', href: `#h${i + 1}` }]), t(' and '), t('a chapter', [{ type: 'link', href: `./doc-${i % 50}.json#h0` }])] },
    { id: `l${i}`, type: 'list', ordered: false, task: true, items: [{ checked: false, text: `Check rope ${i}` }, { checked: true, text: `Fuel boat ${i}` }] },
    { id: `o${i}`, type: 'list', ordered: true, items: [{ text: `Moor ${i}`, items: [{ text: 'Tie the bow' }] }] },
    { id: `i${i}`, type: 'image', src: `./img/${i}.png`, alt: `The harbour, picture ${i}` },
    { id: `c${i}`, type: 'code', language: 'js', code: `const tide = ${i};` },
    { id: `q${i}`, type: 'quote', content: [t('Low water at noon.', [{ type: 'em' }])] },
    { id: `t${i}`, type: 'table', head: cells('Item', 'Price'), rows: [cells(`Rope ${i}`, `${(i * 37) % 1000}`)] },
    { id: `n${i}`, type: 'callout', tone: 'note', content: [t('Mind the tide.')] },
  ];
}

function bigDoc(bytes) {
  const blocks = [];
  let size = 0;
  for (let i = 0; size < bytes; i++) {
    const blocksOfPart = part(i);
    for (const block of blocksOfPart) blocks.push(block);
    size += Buffer.byteLength(JSON.stringify(blocksOfPart)) - 1;
  }
  // The table tool sorts the first table; give it 500 rows.
  blocks[7] = { ...blocks[7], rows: Array.from({ length: 500 }, (_, i) => cells(`Rope ${i}`, `${(i * 37) % 1000}`)) };
  return { title: 'Harbour', meta: { lang: 'en', date: '2026-01-01', tags: ['harbour', 'tide'] }, blocks };
}

const BIG = bigDoc(2 * MiB);
// The doc of a list at its longest: few values, so 10,000 of them stay under MAX_NODES.
const SMALL = { title: 'Pier', blocks: [{ id: 'h0', type: 'heading', level: 2, text: 'Pier' }, { id: 'p0', type: 'paragraph', text: 'harbour tide' }] };
// A doc with a table whose chart nests `levels` deep, as validate counts it (limits.test.mjs).
const stacked = (levels) => ({ ...SMALL, blocks: [...SMALL.blocks, part(0)[7], { id: 'chart', type: 'chart', series: [{ x: Array.from({ length: levels - 6 }).reduce((v) => [v], ['s']) }] }] });
const STACKED = stacked(MAX_VALUE_DEPTH);

/**
 * What a row is handed for one input: `doc`, `other` (a second doc, for the tools that compare two),
 * `markdown` (the doc as Markdown), `html`, `list(key)` (the docs for the tool's list argument, in
 * its item shape) and `fill(key, make)` (that list of make(i)). `used` says what the row read, so an
 * input the row never reads is not called again.
 */
function inputs(tool, kind, doc, other) {
  const used = { doc: false, list: false };
  const { properties } = tool.inputSchema;
  const count = (key) => (kind === 'many' ? properties[key].maxItems ?? 50 : Math.min(properties[key].maxItems ?? 2, 2));
  const fill = (key, make) => {
    used.list = true;
    return Array.from({ length: count(key) }, (_, i) => make(i));
  };
  const entry = (key) => {
    const item = properties[key].items?.properties ?? {};
    // In a list the doc sits one level deeper, and in a { name, doc } entry two: the arguments may nest MAX_ARGS_DEPTH in all.
    const first = kind === 'stacked' ? stacked(MAX_VALUE_DEPTH - (item.label || item.name ? 2 : 1)) : doc;
    return (i) => {
      const one = kind === 'many' || i > 0 ? SMALL : first;
      if (item.label) return { label: `v${i}`, doc: one };
      return item.name ? { name: `doc-${i}.json`, doc: one } : one;
    };
  };
  return {
    used,
    get doc() {
      used.doc = true;
      return doc;
    },
    get other() {
      used.doc = true;
      return other;
    },
    markdown: kind === 'big' ? MARKDOWN : '',
    html: kind === 'big' ? HTML : '',
    list: (key) => fill(key, entry(key)),
    fill,
  };
}

const MARKDOWN = toMarkdown(BIG);
const HTML = `<html><body>${'<h2>Harbour</h2><p>Low <a href="./tide.html">tide</a> at <em>noon</em>.</p><ul><li>Rope</li><li>Fuel</li></ul>'.repeat(2 * MiB / 100)}</body></html>`;
const BASE_URL = 'https://example.com/';

// Each tool's call from what it is handed. A tool that takes a doc or a list of docs reads them here.
const ROWS = {
  validate: (at) => ({ doc: at.doc }),
  lint: (at) => ({ docs: at.list('docs') }),
  explain: (at) => ({ errors: at.fill('errors', (i) => ({ code: 'unknown_block_type', path: `/blocks/${i}/id` })), doc: at.doc }),
  apply_ops: (at) => ({ doc: at.doc, ops: at.fill('ops', (i) => ({ op: 'append-block', block: { id: `end${i}`, type: 'divider' } })), diff: true, view: 'html' }),
  ids: (at) => ({ doc: at.doc }),
  render: (at) => ({ doc: at.doc, standalone: true }),
  diff: (at) => ({ a: at.doc, b: at.other, view: 'html' }),
  blocks: () => ({}),
  outline: (at) => ({ docs: at.list('docs'), anchors: true }),
  import_markdown: (at) => ({ markdown: at.markdown }),
  upgrade: (at) => ({ doc: at.doc }),
  find: (at) => ({ doc: at.doc, type: 'paragraph' }),
  section: (at) => ({ doc: at.doc, id: 'h0' }),
  get: (at) => ({ doc: at.doc, key: '/blocks/1' }),
  links: (at) => ({ docs: at.list('docs'), check: true }),
  stats: (at) => ({ docs: at.list('docs'), sections: true, readability: true }),
  concat: (at) => ({ docs: at.list('docs') }),
  images: (at) => ({ docs: at.list('docs') }),
  toc: (at) => ({ doc: at.doc, insert: true }),
  relink: (at) => ({ docs: at.list('docs'), from: './', to: './moved/', prefix: true }),
  split: (at) => ({ doc: at.doc, index: true }),
  search: (at) => ({ docs: at.list('docs'), query: 'harbour tide', limit: 50 }),
  index: (at) => ({ docs: at.list('docs'), base_url: BASE_URL }),
  strings: (at) => ({ action: 'export', doc: at.doc, format: 'xliff', to: 'nb' }),
  graph: (at) => ({ docs: at.list('docs') }),
  rename_doc: (at) => ({ docs: at.list('docs'), from: 'doc-0.json', to: 'renamed.json' }),
  move_section: (at) => ({ docs: at.list('docs'), from: 'doc-0.json', section: 'h0', to: 'doc-1.json' }),
  import_html: (at) => ({ html: at.html }),
  import_notebook: (at) => ({ notebook: { cells: [{ cell_type: 'markdown', metadata: {}, source: at.markdown }], metadata: {}, nbformat: 4, nbformat_minor: 5 } }),
  import: (at) => ({ text: at.markdown, format: 'markdown' }),
  convert: (at) => ({ text: at.markdown, from: 'markdown', to: 'html', standalone: true }),
  new: (at) => ({ like: at.doc }),
  set_doc: (at) => ({ doc: at.doc, set: { title: 'Harbour' } }),
  check: (at) => ({ doc: at.doc, before: at.other }),
  words: (at) => ({ docs: at.list('docs') }),
  terms: (at) => ({ docs: at.list('docs'), min: 1 }),
  cite: (at) => ({ docs: at.list('docs'), references: at.doc }),
  excerpt: (at) => ({ docs: at.list('docs'), words: 500, by_tag: true }),
  feed: (at) => ({ docs: at.list('docs'), base_url: BASE_URL, content: true }),
  tasks: (at) => ({ docs: at.list('docs'), all: true }),
  digest: (at) => ({ docs: at.list('docs'), since: '1970-01-01', base_url: BASE_URL, by_tag: true }),
  tree: (at) => ({ doc: at.doc }),
  replace: (at) => ({ doc: at.doc, old: 'harbour', new: 'haven' }),
  book: (at) => ({ docs: at.list('docs') }),
  cards: (at) => ({ docs: at.list('docs'), depth: 10 }),
  format: (at) => ({ docs: at.list('docs'), indent: 8 }),
  anchors: (at) => ({ doc: at.doc, before: at.other }),
  assets: (at) => ({ doc: at.doc, name: 'guide/setup.json' }),
  bundle: (at) => ({ doc: at.doc, files: at.fill('files', (i) => ({ path: `img/${i}.png`, data: 'iVBORw0KGgo=' })) }),
  report: (at) => ({ docs: at.list('docs') }),
  inventory: (at) => ({ docs: at.list('docs') }),
  accessibility: (at) => ({ docs: at.list('docs') }),
  badge: (at) => ({ docs: at.list('docs'), metric: 'problems' }),
  table: (at) => ({ doc: at.doc, table: 't0', op: 'sort', column: 'Price', numeric: true, desc: true }),
  tags: (at) => ({ docs: at.list('docs'), similar: true }),
  related: (at) => ({ docs: at.list('docs'), top: 10 }),
  suggest: (at) => ({ docs: at.list('docs'), all: true, top: 10, min_score: 0, sentences: 10 }),
  approvals: (at) => ({ docs: at.list('docs') }),
  which: (at) => ({ docs: at.list('docs'), words: 'harbour tide', limit: 50 }),
  duplicates: (at) => ({ docs: at.list('docs'), min_words: 3, similarity: 0.5 }),
  redact: (at) => ({ doc: at.doc }),
  history: (at) => ({ versions: at.list('versions') }),
  blame: (at) => ({ versions: at.list('versions'), deep: true }),
  config: () => ({ config: { extends: 'strict', lint: { maxWords: 120 } } }),
  formats: () => ({}),
  translations: (at) => ({ docs: at.list('docs') }),
};

// The longest words, regular expression and query a tool matches, on the 2 MiB doc: each starts like
// the doc's text, so the matcher gets far into it before it fails.
const longest = (unit) => unit.repeat(Math.floor(MAX_PATTERN / unit.length));
const LONG_TEXT = longest('harbour tide ');
const LONG_REGEX = longest('(?:harbour|tide)\\s');
const LONGEST = [
  ['find text', 'find', { doc: BIG, text: LONG_TEXT }],
  ['find regex', 'find', { doc: BIG, regex: LONG_REGEX }],
  ['replace', 'replace', { doc: BIG, old: LONG_TEXT, new: 'haven' }],
  ['replace regex', 'replace', { doc: BIG, old: LONG_REGEX, new: 'haven', regex: true }],
  ['search', 'search', { docs: [{ name: 'doc-0.json', doc: BIG }], query: longest('harbour tide w1 w2 w3 ') }],
];

const KINDS = [
  ['big', 'a 2 MiB doc', BIG, { ...BIG, blocks: BIG.blocks.toReversed() }],
  ['many', 'each list at its most docs', SMALL, SMALL],
  ['stacked', `a doc nested ${MAX_VALUE_DEPTH} deep`, STACKED, STACKED],
];

/** The calls for every tool with a row: [label, tool, arguments]. A list input runs where the row reads a list; a nested doc where it reads a doc. */
function calls() {
  const found = [];
  for (const tool of TOOLS) {
    const row = ROWS[tool.name];
    if (!row) continue;
    for (const [kind, what, doc, other] of KINDS) {
      const at = inputs(tool, kind, doc, other);
      const args = row(at);
      if (kind === 'big' || (kind === 'many' && at.used.list) || (kind === 'stacked' && (at.used.doc || at.used.list))) found.push([`${tool.name} on ${what}`, tool.name, args, kind]);
    }
  }
  return found.concat(LONGEST.map(([label, tool, args]) => [`${label} on the longest pattern`, tool, args, 'big']));
}

/** Call `run` and fail, naming `name`, when it used `limitMs` or more of CPU, threw other than an McpError, or is excused but fits. Gives the CPU ms. */
async function timeCall(name, limitMs, run, excused) {
  const read = async () => {
    const started = threadCpu();
    const outcome = await run().then(() => null, (error) => error);
    const used = threadMicrosSince(started);
    if (outcome && !(outcome instanceof McpError)) assert.fail(`${name}: a raw ${outcome?.constructor?.name}, not a reply: ${outcome?.message}`);
    return { used };
  };
  const { used } = await (excused ? read() : readTwice(limitMs, read, name));
  if (excused) assert.ok(used / 1000 >= limitMs, `${name} fits its ${limitMs} ms now; take its row off EXCUSED`);
  return Math.round(used / 1000);
}

test('the inputs: 2 MiB under MAX_NODES values, and the longest list of small docs under it too', () => {
  assert.ok(Buffer.byteLength(JSON.stringify(BIG)) >= 2 * MiB);
  assert.equal(measure({ doc: BIG, before: BIG }).over, null);
  assert.equal(measure({ docs: Array.from({ length: 10_000 }, (_, i) => ({ name: `doc-${i}.json`, doc: SMALL })) }).over, null);
  assert.ok(Math.min(LONG_TEXT.length, LONG_REGEX.length) > MAX_PATTERN - 25);
});

test('every tool in tools/ has a row in ROWS, so a new tool is held too', () => {
  const missing = TOOLS.map((tool) => tool.name).filter((name) => !ROWS[name]);
  assert.deepEqual(missing, [], `add a row to ROWS in packages/mcp/tool-time.test.mjs for: ${missing.join(', ')}`);
  assert.deepEqual(Object.keys(ROWS).filter((name) => !TOOLS.some((tool) => tool.name === name)), [], 'a row for a tool that is gone');
});

test('the EXCUSED list only shrinks, and each row says why and names its task', () => {
  assert.ok(Object.keys(EXCUSED).length <= EXCUSED_MOST, `EXCUSED holds ${Object.keys(EXCUSED).length} rows; at most ${EXCUSED_MOST}`);
  for (const [name, { reason, task }] of Object.entries(EXCUSED)) {
    assert.ok(typeof reason === 'string' && reason.length > 10, `${name}: say why`);
    assert.match(task, /^task-[0-9a-f]{16}$/, `${name}: name the task that fixes it`);
  }
});

test('a tool over its budget fails naming it, as a tool that sorts its input in quadratic time would', async () => {
  const quadratic = async () => {
    const xs = Array.from({ length: 5000 }, (_, i) => 5000 - i);
    for (let i = 1; i < xs.length; i++) for (let j = i; j > 0 && xs[j - 1] > xs[j]; j--) [xs[j - 1], xs[j]] = [xs[j], xs[j - 1]];
    return xs;
  };
  await assert.rejects(timeCall('slow_sort', 1, quadratic, undefined), /slow_sort: \d+ ms of CPU, budget 1 ms/);
});

const CALLS = calls();

for (const [label, tool, args] of CALLS) {
  const budget = BUDGET_MS[tool] ?? DEFAULT_MS;
  test(`${label}: inside ${budget} ms of CPU`, async (ctx) => {
    ctx.diagnostic(`${label}: ${await timeCall(label, budget, () => callTool({}, tool, args), EXCUSED[tool])} ms of CPU`);
  });
}

test('every call fits the argument limits, and each nested doc reaches the depth they allow', () => {
  for (const [label, , args, kind] of CALLS) {
    const size = measure(args);
    assert.equal(size.over, null, label);
    if (kind === 'stacked') assert.equal(size.depth, MAX_ARGS_DEPTH, label);
  }
});

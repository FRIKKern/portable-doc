// SPDX-License-Identifier: Apache-2.0
// The MCP page's tool examples: one call per tool from EXAMPLES, run in-process through the server's
// own callTool at build time, shown as the call's arguments and the reply's text, each cut at
// MAX_LINES lines (and a line at MAX_LINE characters) with a note when cut. Nothing reaches the
// network: the calls get no BARKPARK_URL, and render's example renders markdown. A tool file with
// no row here, a row for a tool with no file, or an example that throws or answers isError makes
// the build fail naming it. The build is synchronous and three tools answer with a promise, so
// generate-docs-site.mjs runs this file as a child and puts what it prints on the page.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { TOOLS_DIR, callTool, loadTools } from '../../packages/mcp/tools.js';

export const MAX_LINES = 40;
export const MAX_LINE = 200;

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

const head = (id, level, text) => ({ id, type: 'heading', level, text });
const para = (id, text) => ({ id, type: 'paragraph', text });
const words = (value) => ({ type: 'text', value });

// Two small synthetic docs; tides.json links to moorings.json.
const TIDES = {
  title: 'Harbour guide',
  meta: { date: '2026-11-02' },
  blocks: [
    head('tides', 2, 'Tides'),
    { id: 'tides-intro', type: 'paragraph', content: [words('Tides turn twice a day; see the '), { type: 'link', href: './moorings.json', children: [words('mooring guide')] }, words('.')] },
    head('berths', 2, 'Berths'),
    { id: 'berths-list', type: 'list', ordered: false, task: true, items: [{ checked: false, text: 'Book a berth' }, { checked: true, text: 'Pay the harbour fee' }] },
  ],
};
const MOORINGS = { title: 'Moorings', meta: { date: '2026-10-20' }, blocks: [head('moorings', 2, 'Moorings'), para('north-pier', 'Tie up at the north pier.')] };
const DOCS = [{ name: 'tides.json', doc: TIDES }, { name: 'moorings.json', doc: MOORINGS }];
const FEES = {
  title: 'Harbour fees',
  blocks: [{ id: 'fees', type: 'table', head: [[words('Berth')], [words('Fee')]], rows: [[[words('North pier')], [words('12')]], [[words('South pier')], [words('30')]], [[words('Buoy')], [words('8.5')]]] }],
};
const NOTEBOOK = {
  cells: [
    { cell_type: 'markdown', metadata: {}, source: ['# Tide model\n', '\n', 'Two tides a day.'] },
    { cell_type: 'code', metadata: {}, execution_count: 1, source: ['print(2 * 12)'], outputs: [{ output_type: 'stream', name: 'stdout', text: ['24\n'] }] },
  ],
  metadata: { language_info: { name: 'python' } },
  nbformat: 4,
  nbformat_minor: 5,
};

/** Each tool's example arguments, by tool name; a row may instead be { reason } when a tool cannot show a call. */
export const EXAMPLES = {
  accessibility: { docs: DOCS },
  anchors: { doc: MOORINGS, before: { ...MOORINGS, blocks: [{ type: 'heading', level: 2, text: 'Mooring' }, para('south-pier', 'Tie up at the south pier.')] } },
  assets: { doc: { blocks: [{ id: 'chart', type: 'image', src: 'tide-chart.png', alt: 'Tide chart' }, { id: 'logo', type: 'image', src: '../shared/logo.png', alt: 'Harbour office' }] }, name: 'harbour/tides.json' },
  approvals: { docs: [...DOCS, { name: 'berths.json', doc: { ...MOORINGS, title: 'Berths', meta: { approval: { by: 'Harbour office', date: '2026-11-01', hash: '0'.repeat(64) } } } }] },
  apply_ops: { doc: MOORINGS, ops: [{ op: 'patch-block', id: 'north-pier', patch: { text: 'Tie up at the south pier.' } }] },
  badge: { docs: DOCS, metric: 'problems' },
  bundle: { doc: { blocks: [{ id: 'chart', type: 'image', src: 'tide-chart.png', alt: 'Tide chart' }] }, name: 'harbour/tides.json', files: [{ path: 'harbour/tide-chart.png', data: 'iVBORw0KGgo=' }] },
  blame: { versions: [{ label: 'turn 1', doc: MOORINGS }, { label: 'turn 2', doc: { ...MOORINGS, blocks: [MOORINGS.blocks[0], para('north-pier', 'Tie up at the south pier.')] } }] },
  blocks: { type: 'heading' },
  book: { docs: DOCS, title: 'Harbour book' },
  cards: { docs: DOCS },
  check: { doc: TIDES },
  cite: {
    docs: [{ name: 'tides.json', doc: { blocks: [{ type: 'paragraph', content: [words('Tides follow the moon '), { type: 'code', value: '[@darwin1898; @kelvn1882]' }, words('.')] }] } }],
    references: { title: 'References', blocks: ['darwin1898', 'kelvin1882', 'airy1845'].map((id) => para(id, id)) },
  },
  concat: { docs: [TIDES, MOORINGS] },
  config: { config: { extends: './team.json', lint: { maxWords: 120 } }, files: { 'team.json': { extends: 'strict', exclude: ['drafts/**'] } } },
  formats: {},
  translations: { docs: [{ name: 'tides.json', doc: TIDES }, { name: 'moorings.json', doc: MOORINGS }, { name: 'tides.nb.json', doc: { ...TIDES, blocks: TIDES.blocks.slice(0, 1) } }] },
  convert: { text: '# Tides\n\nTides turn **twice** a day.\n', from: 'markdown', to: 'latex' },
  diff: { a: MOORINGS, b: { ...MOORINGS, blocks: [MOORINGS.blocks[0], para('north-pier', 'Tie up at the south pier.')] } },
  excerpt: { doc: TIDES, words: 8 },
  explain: { errors: [{ code: 'unknown_block_type', path: '/blocks/0' }], doc: { blocks: [{ type: 'paragraf', text: 'Tides turn twice a day.' }] } },
  digest: { docs: DOCS, since: '2026-10-01', base_url: 'https://example.com/harbour', title: 'Harbour news' },
  feed: { docs: DOCS, base_url: 'https://example.com/harbour', title: 'Harbour news' },
  find: { doc: TIDES, text: 'berth' },
  format: { doc: MOORINGS },
  get: { doc: TIDES, key: 'berths-list' },
  graph: { docs: DOCS },
  history: { versions: [{ label: 'draft 1', doc: MOORINGS }, { label: 'draft 2', doc: { ...MOORINGS, blocks: [...MOORINGS.blocks, para('fuel', 'Fuel up at the south pier before you leave.')] } }] },
  ids: { doc: { blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'paragraph', text: 'Tides turn twice a day.' }] } },
  images: { doc: { blocks: [{ id: 'chart', type: 'image', src: 'tide-chart.png', alt: 'Tide chart' }] } },
  import: { format: 'csv', text: 'Port,High water\nBergen,12:04\n' },
  import_html: { html: '<article><h1>Moorings</h1><p>Tie up at the <a href="/north">north pier</a>.</p></article>', base_url: 'https://example.com/' },
  import_markdown: { markdown: '---\ntitle: Tides\n---\n\n## High water\n\nTides turn **twice** a day.\n' },
  import_notebook: { notebook: NOTEBOOK },
  index: { docs: DOCS, base_url: 'https://example.com/harbour' },
  links: { doc: TIDES },
  lint: { doc: TIDES },
  move_section: { docs: DOCS, from: 'tides.json', section: 'berths', to: 'moorings.json' },
  new: { template: 'meeting', title: 'Harbour board', date: '2026-12-01' },
  outline: { doc: TIDES },
  redact: { doc: { ...MOORINGS, blocks: [...MOORINGS.blocks, para('office', 'Mail the harbour office at office@harbour.example.')] } },
  relink: { doc: TIDES, from: './moorings.json', to: './berths/moorings.json' },
  rename_doc: { docs: DOCS, from: 'moorings.json', to: 'berths/moorings.json' },
  render: { doc: MOORINGS, format: 'markdown' },
  replace: { doc: MOORINGS, old: 'north', new: 'south' },
  related: { docs: DOCS, top: 2 },
  suggest: { docs: [...DOCS, { name: 'berths.json', doc: { ...MOORINGS, title: 'Berths', meta: { tags: ['harbour'] } } }], what: 'tags', min_score: 0 },
  duplicates: { docs: DOCS, min_words: 5 },
  report: { docs: DOCS },
  inventory: { docs: DOCS },
  search: { docs: DOCS, query: 'pier' },
  which: { docs: DOCS, words: 'moorings' },
  section: { doc: TIDES, id: 'berths' },
  set_doc: { doc: MOORINGS, set: { 'meta.lang': 'en' } },
  split: { doc: TIDES },
  stats: { doc: TIDES },
  strings: { action: 'export', doc: MOORINGS, to: 'nb', format: 'po' },
  table: { doc: FEES, table: 'fees', op: 'sort', column: 'Fee', numeric: true, desc: true },
  tags: { docs: [{ name: 'tides.json', doc: { ...TIDES, meta: { ...TIDES.meta, tags: ['harbour', 'tides'] } } }, { name: 'moorings.json', doc: { ...MOORINGS, meta: { ...MOORINGS.meta, tags: ['Harbour', 'harbour/berths'] } } }] },
  tasks: { doc: TIDES, all: true },
  terms: { docs: [...DOCS, { name: 'visits.json', doc: { blocks: [para('visits', 'Book a berth by e-mail. The office reads each email by noon and answers by email.')] } }] },
  toc: { doc: TIDES, insert: true },
  tree: { doc: TIDES },
  upgrade: { doc: MOORINGS },
  validate: { doc: { blocks: [head('tides', 9, 'Tides')] } },
  words: { doc: TIDES },
};

/** `text` cut at MAX_LINES lines and each line at MAX_LINE characters, with a note saying what was cut. */
export function cut(text) {
  const lines = String(text).split('\n');
  const kept = lines.slice(0, MAX_LINES);
  const long = kept.some((line) => line.length > MAX_LINE);
  const shown = kept.map((line) => (line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line));
  const notes = [];
  if (lines.length > MAX_LINES) notes.push(`${lines.length - MAX_LINES} more lines cut`);
  if (long) notes.push(`lines cut at ${MAX_LINE} characters`);
  return notes.length ? `${shown.join('\n')}\n… (${notes.join('; ')})` : shown.join('\n');
}

/** The reply's text, as a client that reads content sees it. */
export const replyText = (reply) => reply.content.map((part) => part.text).join('\n');

/** [{ name, args, reply } or { name, reason }] for `tools` (from loadTools), in their order. Throws naming a tool with no row, or a row with no tool. */
export async function exampleReplies(tools, examples = EXAMPLES) {
  const names = tools.map((t) => t.name);
  const missing = names.filter((name) => !Object.hasOwn(examples, name));
  if (missing.length) throw new Error(`${missing.map((name) => `tools/${name}.js`).join(', ')}: no example row in scripts/lib/docs-mcp-examples.mjs; add a call, or { reason } when it cannot have one`);
  const stale = Object.keys(examples).filter((name) => !names.includes(name));
  if (stale.length) throw new Error(`scripts/lib/docs-mcp-examples.mjs has an example for ${stale.join(', ')}, which has no file in packages/mcp/tools/`);
  const rows = [];
  for (const name of names) {
    const row = examples[name];
    if (typeof row.reason === 'string') {
      rows.push({ name, reason: row.reason });
      continue;
    }
    let reply;
    try {
      reply = await callTool({}, name, structuredClone(row));
    } catch (error) {
      throw new Error(`tools/${name}.js: its example call failed: ${error?.message ?? String(error)}`, { cause: error });
    }
    if (reply.isError) throw new Error(`tools/${name}.js: its example call answered an error: ${replyText(reply).slice(0, 200)}`);
    rows.push({ name, args: row, reply: replyText(reply) });
  }
  return rows;
}

/** The page part for `rows`: a heading, then each tool's call and reply. */
export function examplesHtml(rows) {
  const pre = (kind, text) => `<pre class="source mcp-${kind}"><code>${escapeHtml(cut(text))}</code></pre>`;
  const sections = rows.map((row) => {
    const body = row.reason === undefined
      ? `<p>Call</p>${pre('call', JSON.stringify({ name: row.name, arguments: row.args }, null, 2))}<p>Reply</p>${pre('reply', row.reply)}`
      : `<p>No example: ${escapeHtml(row.reason)}</p>`;
    return `<section class="mcp-example" id="example-${escapeHtml(row.name)}"><h3><a href="#example-${escapeHtml(row.name)}"><code>${escapeHtml(row.name)}</code></a></h3>${body}</section>`;
  }).join('');
  return `<h2 id="tool-examples">Tool examples</h2><p>One real call per tool, run through the server's own handler when this site was built, and the reply it gave. Each is cut at ${MAX_LINES} lines.</p>${sections}`;
}

/** The examples part of the MCP page for the tools in `dir`. */
export async function mcpExamplesHtml(dir = TOOLS_DIR) {
  return examplesHtml(await exampleReplies(await loadTools(dir)));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.stdout.write(await mcpExamplesHtml());
  } catch (error) {
    process.stderr.write(`${String(error?.message ?? error).split('\n')[0]}\n`);
    process.exitCode = 1;
  }
}

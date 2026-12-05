// SPDX-License-Identifier: Apache-2.0
// parity.json pairs each CLI command with its MCP tool and holds the flag names to the tool's
// arguments; this holds the answers to each other. Each pair runs the command in-process (with
// --json where it has one) on sample docs written to a temp folder and the tool through its
// handler with the mapped arguments, takes off the listed shape differences and requires the
// same result, so a fix that lands on one side only turns it red, naming the pair.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const TABLE = JSON.parse(fs.readFileSync(new URL('./parity.json', import.meta.url), 'utf8'));

const words = (value) => [{ type: 'text', value }];
const guide = {
  title: 'Harbour guide',
  meta: { date: '2026-01-05' },
  blocks: [
    { id: 'guide', type: 'heading', level: 1, text: 'Harbour guide' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Read the tide tables before you sail. See ' }, { type: 'text', value: 'fuel', marks: [{ type: 'link', href: '#fuel' }] }, { type: 'text', value: ' and the ' }, { type: 'text', value: 'moorings', marks: [{ type: 'link', href: 'moorings.json' }] }, { type: 'text', value: '.' }] },
    { type: 'heading', level: 2, text: 'Fuel' },
    { type: 'paragraph', content: words('The fuel dock opens at six and sells diesel to every boat in the harbour.') },
    { type: 'list', ordered: false, task: true, items: [{ checked: false, text: 'Pack the boat' }, { checked: true, text: 'Fuel up' }] },
    { type: 'heading', level: 4, text: 'Prices' },
    { type: 'image', src: 'https://example.com/dock.png', alt: 'The fuel dock at dawn' },
    { id: 'tide', type: 'section', blocks: [{ type: 'heading', level: 2, text: 'Tide' }, { type: 'paragraph', content: words('The tide turns at noon; the fuel dock closes then.') }] },
  ],
};
const moorings = { title: 'Moorings', meta: { date: '2026-02-01' }, blocks: [{ type: 'heading', level: 1, text: 'Moorings' }, { type: 'paragraph', content: [{ type: 'text', value: 'Back to the ' }, { type: 'text', value: 'guide', marks: [{ type: 'link', href: 'guide.json' }] }, { type: 'text', value: '; moorings cost fuel money.' }] }] };
const notes = { title: 'Notes', blocks: [{ type: 'paragraph', content: words('Loose notes about the harbour office.') }] };
const edited = { ...guide, blocks: [...guide.blocks.slice(0, 3), { type: 'paragraph', content: words('The fuel dock opens at seven.') }, ...guide.blocks.slice(4)] };

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-parity-behaviour-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const site = path.join(tmp, 'site');
fs.mkdirSync(site);
const write = (dir, name, doc) => (fs.writeFileSync(path.join(dir, name), JSON.stringify(doc)), path.join(dir, name));
const GUIDE = write(site, 'guide.json', guide);
write(site, 'moorings.json', moorings);
write(site, 'notes.json', notes);
const EDITED = write(tmp, 'edited.json', edited);
const bad = { blocks: [{ type: 'heading', level: 9, text: 'Too deep' }, { type: 'nope' }] };
const BAD = write(tmp, 'bad.json', bad);
const BAD_ERRORS = (await callTool({}, 'validate', { doc: bad })).structuredContent.errors;
const ops = [{ op: 'remove-block', id: 'tide' }];
const OPS = write(tmp, 'ops.json', ops);
const csv = 'boat,berth\nHeron,4\nTern,7\n';
const CSV = path.join(tmp, 'berths.csv');
fs.writeFileSync(CSV, csv);
const mail = { title: 'Mail', blocks: [{ type: 'paragraph', content: words('Send an email to the office; each e-mail is read by noon, and each email gets an answer.') }] };
const MAIL = write(tmp, 'mail.json', mail);
const docs = [{ name: 'guide.json', doc: guide }, { name: 'moorings.json', doc: moorings }, { name: 'notes.json', doc: notes }];
const prices = { title: 'Chandlery', blocks: [{ id: 'prices', type: 'table', head: [words('Item'), words('Price')], rows: [[words('Rope'), words('12')], [words('Anchor'), words('140')], [words('Buoy'), words('9.5')]] }] };
const PRICES = write(tmp, 'prices.json', prices);
const tagged = path.join(tmp, 'tagged');
fs.mkdirSync(tagged);
const taggedDocs = [
  { name: 'deploy.json', doc: { title: 'Deploy', meta: { tags: ['Ops', 'ops'] }, blocks: [{ type: 'paragraph', content: words('Ship it.') }] } },
  { name: 'pager.json', doc: { title: 'Pager', meta: { tags: ['ops'] }, blocks: [{ type: 'paragraph', content: [...words('Ask '), { type: 'tag', name: 'ops/oncall' }] }] } },
];
for (const { name, doc } of taggedDocs) write(tagged, name, doc);
const cites = (...keys) => ({ blocks: keys.map((key) => ({ type: 'paragraph', content: [...words('As shown in '), { type: 'code', value: `[@${key}]` }] })) });
const papers = path.join(tmp, 'papers');
fs.mkdirSync(papers);
const paperDocs = [{ name: 'a.json', doc: cites('knuth1984') }, { name: 'b.json', doc: cites('knuth1984', 'lamprt1994') }];
for (const { name, doc } of paperDocs) write(papers, name, doc);
const refs = { title: 'References', blocks: ['knuth1984', 'lamport1994', 'unused2001'].map((id) => ({ id, type: 'paragraph', text: id })) };
const REFS = write(tmp, 'refs.json', refs);
const office = { title: 'Office', blocks: [{ type: 'paragraph', content: words('Mail office@harbour.example or call +47 912 34 567; the board is at http://build.internal/.') }] };
const OFFICE = write(tmp, 'office.json', office);
// guide.nb.json lacks the Tide section and moorings has no nb: a temp folder outside git, so nothing is stale.
const intl = path.join(tmp, 'intl');
fs.mkdirSync(intl);
const intlDocs = [{ name: 'guide.json', doc: guide }, { name: 'guide.nb.json', doc: { ...guide, blocks: guide.blocks.slice(0, 7) } }, { name: 'moorings.json', doc: moorings }];
for (const { name, doc } of intlDocs) write(intl, name, doc);

/** The command's stdout and exit code, run in-process. */
async function cli(args) {
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(args, io);
  return { stdout, stderr, status };
}

// The shape differences allowed between the two answers, each with why; every pair names the ones it uses.
const SHAPE = {
  wrapped: 'a tool reply is an object, so the tool puts a list, a doc or a text under one key',
  file: 'the CLI names the file each row came from; the tool was sent one doc and names none',
  name: 'the CLI names a doc by its path; the tool by the name it was sent with',
  extra: 'one side gives more than the other (named in the pair); the parts both give are compared',
};
const base = (file) => path.basename(file);
const fileless = (rows) => rows.map(({ file, ...rest }) => rest);
// The tools give every lint and check row a severity, and each lint row its rule's uri; the CLI's --json only the rows lint.severity sets.
const unrated = (rows) => rows.map(({ severity, uri, ...rest }) => rest);
const pick = (keys) => (row) => Object.fromEntries(keys.filter((k) => Object.hasOwn(row, k)).map((k) => [k, row[k]]));
const deep = (blocks) => blocks.reduce((n, b) => n + 1 + deep(Array.isArray(b?.blocks) ? b.blocks : []), 0);
// The tool lists a block that holds the words and the blocks inside it that do too; the CLI only the innermost.
const innermost = (rows) => rows.filter((r, i) => !rows.slice(i + 1).some((s) => s.path.startsWith(`${r.path}/`)));
const explained = pick(['code', 'path', 'where', 'under', 'fix']);

// Each paired command: its args after the command, the tool's args, the SHAPE reasons it uses, and how
// each side's answer comes to the common form (`cli_` gets the parsed --json, or the text with `text`).
const PAIRS = {
  accessibility: { cli: [site, '--json'], tool: { docs }, shape: ['name', 'wrapped'],
    cli_: (r) => r.map((d) => ({ ...d, doc: base(d.doc) })), tool_: (r) => r.accessibility },
  anchors: { cli: [GUIDE, '--json'], tool: { doc: guide }, shape: ['file', 'extra: the tool adds kind and path'],
    cli_: (r) => r[0].anchors, tool_: (r) => r.anchors.map((a) => ({ anchor: a.anchor, heading: a.text })) },
  apply: { cli: [GUIDE, '--ops', OPS, '--json'], tool: { doc: guide, ops, diff: true }, shape: ['extra: the tool adds its validate check'],
    tool_: ({ check, ...rest }) => rest },
  check: { cli: [GUIDE, '--json', '--no-config'], tool: { doc: guide }, shape: ['file', 'wrapped', 'extra: the tool gives each row its severity'], cli_: fileless, tool_: (r) => unrated(r.problems) },
  cite: { cli: [papers, '--references', REFS, '--json'], tool: { docs: paperDocs, references: refs }, shape: ['name'],
    cli_: ({ references, ...r }) => {
      const named = ({ docs: files, ...row }) => ({ ...row, names: files.map(base) });
      return { cited: r.cited.map(named), missing: r.missing.map(named), unused: r.unused };
    } },
  convert: { cli: [CSV, path.join(tmp, 'berths.md')], file: path.join(tmp, 'berths.md'), tool: { text: csv, from: 'csv', to: 'markdown' }, shape: ['wrapped'], tool_: (r) => r.markdown },
  diff: { cli: [GUIDE, EDITED, '--json'], tool: { a: guide, b: edited }, shape: ['name: the CLI says equal and names both files, the tool says same'],
    cli_: ({ equal, from, to, ...rest }) => ({ same: equal, ...rest }) },
  digest: { cli: [site, '--since', '2026-01-01', '--base-url', 'https://example.com/', '--title', 'Harbour', '--text', path.join(tmp, 'digest.txt')], file: path.join(tmp, 'digest.txt'),
    tool: { docs, since: '2026-01-01', base_url: 'https://example.com/', title: 'Harbour' }, shape: ['wrapped'], tool_: (r) => r.text },
  excerpt: { cli: [GUIDE, '--json'], tool: { doc: guide }, shape: ['file'], cli_: (r) => fileless(r)[0] },
  explain: { cli: [BAD, '--json'], tool: { doc: bad, errors: BAD_ERRORS }, shape: ['extra: the CLI adds its whole sentence and refusedWhen, the tool its text'],
    cli_: (r) => r.files[0].errors.map(explained), tool_: (r) => r.explanations.map(explained) },
  feed: { cli: [site, '--base-url', 'https://example.com/', '--format', 'json', '--title', 'Harbour'], tool: { docs, base_url: 'https://example.com/', format: 'json', title: 'Harbour' }, shape: ['wrapped'],
    tool_: (r) => JSON.parse(r.feed) },
  index: { cli: [site, '--base-url', 'https://example.com/', '--ext', '/'], tool: { docs, base_url: 'https://example.com/', ext: '/' }, shape: ['name', 'wrapped', 'extra: the CLI stamps each file it read, the tool each doc\'s canonical JSON'],
    cli_: ({ docs: files, stamps, ...rest }) => ({ ...rest, docs: files.map(({ file, ...d }) => ({ file: base(file), ...d })) }), tool_: ({ index: { stamps, ...rest } }) => rest },
  find: { cli: ['fuel', GUIDE, '--json'], tool: { doc: guide, text: 'fuel' }, shape: ['file', 'extra: the tool lists the block holding a match too, with a longer snippet, its id and section'],
    cli_: (r) => r.map(pick(['path', 'type'])), tool_: (r) => innermost(r.matches).map(pick(['path', 'type'])) },
  formats: { cli: ['--json'], tool: {}, shape: ['wrapped'], tool_: (r) => r.formats },
  format: { cli: [GUIDE, '--canonical'], text: true, tool: { doc: guide }, shape: ['wrapped'], tool_: (r) => r.text },
  get: { cli: [GUIDE, '#fuel'], tool: { doc: guide, key: '#fuel' }, shape: ['extra: the tool adds the block path'], tool_: (r) => r.block },
  graph: { cli: [site, '--json'], tool: { docs }, shape: ['name', 'extra: the CLI adds each node and link text, the tool backlinks'],
    cli_: (r) => ({ edges: r.edges.map((e) => ({ from: base(e.from), to: base(e.to), path: e.path })), orphans: r.nodes.filter((n) => n.in === 0).map((n) => base(n.file)) }),
    tool_: (r) => ({ edges: r.edges.map(pick(['from', 'to', 'path'])), orphans: r.orphans }) },
  ids: { cli: [GUIDE], tool: { doc: guide }, shape: ['wrapped'], tool_: (r) => r.doc },
  images: { cli: [GUIDE, '--json'], tool: { doc: guide }, shape: ['file', 'wrapped', 'extra: the tool adds each image\'s problems'],
    cli_: fileless, tool_: (r) => r.images.map(({ problems, ...rest }) => rest) },
  import: { cli: [CSV, '--json'], tool: { text: csv, format: 'csv', name: 'berths' }, shape: ['file', 'extra: the CLI adds ok, the tool the images it left out'],
    cli_: pick(['doc', 'notices']), tool_: pick(['doc', 'notices']) },
  links: { cli: [GUIDE, '--json'], tool: { doc: guide }, shape: ['wrapped'], tool_: (r) => r.links },
  lint: { cli: [GUIDE, '--json', '--no-config'], tool: { doc: guide }, shape: ['file', 'wrapped', 'extra: the tool gives each row its severity and its rule\'s uri'], cli_: fileless, tool_: (r) => unrated(r.problems) },
  new: { cli: ['--title', 'Harbour guide', '--template', 'guide'], tool: { title: 'Harbour guide', template: 'guide' }, shape: ['wrapped'], tool_: (r) => r.doc },
  outline: { cli: [GUIDE, '--json', '--anchors'], tool: { doc: guide, anchors: true }, shape: ['wrapped'], tool_: (r) => r.headings },
  redact: { cli: [OFFICE, '--json'], tool: { doc: office }, shape: ['file', 'extra: the tool gives the redacted doc'], cli_: fileless, tool_: (r) => r.findings },
  // edited.json first, as the tool reads the docs in name order; it shares three texts with the guide.
  duplicates: { cli: [EDITED, site, '--json', '--min-words', '3'], tool: { docs: [{ name: 'edited.json', doc: edited }, ...docs], min_words: 3 }, shape: ['name', 'wrapped'],
    cli_: (r) => r.map((g) => ({ ...g, copies: g.copies.map((c) => ({ ...c, file: base(c.file) })) })), tool_: (r) => r.duplicates },
  related: { cli: [site, '--json'], tool: { docs }, shape: ['name', 'wrapped'],
    cli_: (r) => r.map((d) => ({ doc: base(d.doc), related: d.related.map((m) => ({ ...m, doc: base(m.doc) })) })), tool_: (r) => r.related },
  relink: { cli: ['#fuel', '#fuel-dock', GUIDE, '--json'], tool: { doc: guide, from: '#fuel', to: '#fuel-dock' }, shape: ['file', 'extra: the tool gives the changed doc'],
    cli_: fileless, tool_: (r) => r.moved },
  rename: { cli: [GUIDE, path.join(site, 'harbour.json'), '--root', site, '--dry-run', '--json'], tool: { docs, from: 'guide.json', to: 'harbour.json' }, shape: ['name', 'extra: the tool gives the changed docs'],
    cli_: (r) => r.changed.map(({ file, ...rest }) => ({ name: base(file), ...rest })), tool_: (r) => r.changed },
  badge: { cli: [site, '--metric', 'problems'], text: true, tool: { docs, metric: 'problems' }, shape: ['wrapped'], tool_: (r) => r.svg },
  render: { cli: [GUIDE, '--format', 'markdown'], text: true, tool: { doc: guide, format: 'markdown' }, shape: ['wrapped'], tool_: (r) => r.markdown },
  replace: { cli: ['fuel', 'petrol', GUIDE, '--json'], tool: { doc: guide, old: 'fuel', new: 'petrol' }, shape: ['file', 'extra: the tool gives the changed doc'],
    cli_: fileless, tool_: (r) => r.changes },
  inventory: { cli: [site, '--format', 'json', '--no-config'], tool: { docs }, shape: ['name', 'wrapped', 'extra: the CLI adds each doc\'s last change and author from git'],
    cli_: (r) => r.map(({ last_change, last_author, ...row }) => ({ ...row, path: base(row.path) })), tool_: (r) => r.rows },
  report: { cli: [site, '--json', '--no-config'], tool: { docs }, shape: ['name', 'extra: the CLI adds each dead link\'s message and each doc\'s accessibility score, the tool its href'],
    cli_: (r) => ({ summary: r.summary, docs: r.docs.map(({ file, accessibility, ...rest }) => ({ name: base(file), ...rest })), dead: r.deadLinks.map((d) => [base(d.file), d.path]), orphans: r.orphans.map(base) }),
    tool_: (r) => ({ summary: (({ dead_links, ...rest }) => ({ ...rest, deadLinks: dead_links }))(r.summary), docs: r.docs.map(({ links_in, links_out, ...rest }) => ({ ...rest, in: links_in, out: links_out })), dead: r.dead_links.map((d) => [d.name, d.path]), orphans: r.orphans }) },
  search: { cli: ['fuel dock', site, '--json'], tool: { docs, query: 'fuel dock' }, shape: ['name', 'wrapped', 'extra: the CLI adds the blocks each section holds'],
    cli_: (r) => r.map(({ file, blocks, ...rest }) => ({ name: base(file), ...rest })), tool_: (r) => r.results },
  which: { cli: ['fuel', site, '--all', '--json'], tool: { docs, words: 'fuel', limit: 10 }, shape: ['name', 'wrapped'],
    cli_: (r) => r.map(({ path: file, ...rest }) => ({ name: base(file), ...rest })), tool_: (r) => r.matches },
  section: { cli: [GUIDE, '#fuel', '--format', 'json'], tool: { doc: guide, id: '#fuel' }, shape: ['extra: the tool adds where the section is, its words and headings'], tool_: (r) => r.blocks },
  set: { cli: ['--doc', GUIDE, 'title=Moorings'], tool: { doc: guide, set: { title: 'Moorings' } }, shape: ['wrapped'], tool_: (r) => r.doc },
  split: { cli: [GUIDE, '-o', path.join(tmp, 'parts'), '--dry-run', '--json'], tool: { doc: guide }, shape: ['name', 'extra: the CLI adds words and whether a part exists, the tool gives the parts'],
    cli_: (r) => r.map((p) => ({ name: base(p.file), blocks: p.blocks })), tool_: (r) => r.parts.map((p) => ({ name: p.name, blocks: deep(p.doc.blocks) })) },
  stats: { cli: [GUIDE, '--json', '--no-config'], tool: { doc: guide }, shape: ['file'], cli_: ({ file, ...rest }) => rest },
  strings: { cli: ['export', GUIDE, '--to', 'nb'], text: true, tool: { action: 'export', doc: guide, to: 'nb', name: 'guide.json' }, shape: ['wrapped'], tool_: (r) => r.text },
  terms: { cli: ['--suggest', MAIL, '--json'], tool: { docs: [{ name: 'mail.json', doc: mail }] }, shape: ['name', 'wrapped'],
    cli_: (r) => r.map((g) => g.spellings.map((s) => ({ word: s.word, count: s.count, name: base(s.file), path: s.path }))),
    tool_: (r) => r.groups.map((g) => g.spellings.map((s) => ({ word: s.spelling, count: s.count, ...s.first }))) },
  table: { cli: [PRICES, 'prices', 'sort', 'Price', '--numeric', '--desc'], tool: { doc: prices, table: 'prices', op: 'sort', column: 'Price', numeric: true, desc: true }, shape: ['wrapped'],
    tool_: (r) => r.doc },
  tags: { cli: [tagged, '--json'], tool: { docs: taggedDocs }, shape: ['name', 'wrapped'],
    cli_: (r) => r.map(({ docs: files, ...rest }) => ({ ...rest, names: files.map(base) })), tool_: (r) => r.tags },
  tasks: { cli: [GUIDE, '--json'], tool: { doc: guide }, shape: ['file', 'wrapped'], cli_: fileless, tool_: (r) => r.items },
  toc: { cli: [GUIDE], tool: { doc: guide, insert: true }, shape: ['wrapped'], tool_: (r) => r.doc },
  translations: { cli: [intl, '--json'], tool: { docs: intlDocs }, shape: [] },
  tree: { cli: [GUIDE, '--json'], tool: { doc: guide }, shape: ['wrapped'], tool_: (r) => r.blocks },
  types: { cli: ['heading', '--json'], tool: { type: 'heading' }, shape: ['extra: the tool adds old names, aliases and examples, as types --example prints'],
    tool_: pick(['type', 'tier', 'fields']) },
  upgrade: { cli: [GUIDE], tool: { doc: guide }, shape: ['wrapped'], tool_: (r) => r.doc },
  validate: { cli: [BAD, '--json', '--no-config'], tool: { doc: bad }, shape: ['file'], cli_: (r) => ({ ok: r.ok, errors: r.files[0].errors }) },
  words: { cli: [GUIDE, '--json'], tool: { doc: guide }, shape: ['wrapped', 'extra: the CLI lists every place a word is, the tool the first'],
    cli_: (r) => r.map(({ places, ...rest }) => ({ ...rest, path: places[0].path })), tool_: (r) => r.words },
};

// Pairs whose answers are not compared here, each with why.
const INTENDED = {
  merge: 'merge joins files and the concat tool docs sent to it; only --by-tag maps, and concat-tag.test.mjs compares that topic doc with the one merge --by-tag writes',
  init: 'init writes portable-doc.json and a hook into a folder, and check and lint take only its --profile, the same table; check-profile.test.mjs compares check under a profile with check under the config init writes',
  history: 'history reads the commits of a file in a git repository and the tool the versions it is sent; history-tool.test.mjs compares the tool\'s rows with history --json over commits of the same versions',
  blame: 'blame reads a file\'s git history and the tool the versions sent to it; blame-tool.test.mjs commits the same versions to a repo and compares blame --json with the tool\'s labels',
  config: 'config reads portable-doc.json and the files it extends from a folder and the tool the objects sent to it; config-tool.test.mjs writes the same objects to a folder and compares config --json with the tool\'s settings',
  cards: 'cards writes its block into the landing doc of the folder it reads; cards-tool.test.mjs writes the same docs to a fresh folder and compares the block cards writes with the tool\'s',
  book: 'an EPUB is zipped bytes rendered through the React build; book-man.test.mjs compares the tool\'s book with the one book writes, entry by entry',
  bundle: 'bundle writes a zip beside the doc and the tool returns its bytes as base64; bundle-tool.test.mjs writes the same doc and files to a folder and compares the zip bundle writes with the tool\'s, byte for byte',
};

test('every pair in parity.json has a sample here or a reason in INTENDED, and each shape it uses is listed', () => {
  for (const command of Object.keys(TABLE.commands)) assert.ok(Object.hasOwn(PAIRS, command) !== Object.hasOwn(INTENDED, command), `${command}: give it a sample in PAIRS or a reason in INTENDED, not both`);
  for (const command of [...Object.keys(PAIRS), ...Object.keys(INTENDED)]) assert.ok(Object.hasOwn(TABLE.commands, command), `${command} is not in parity.json`);
  for (const [command, pair] of Object.entries(PAIRS)) for (const reason of pair.shape) assert.ok(Object.hasOwn(SHAPE, reason.split(':')[0]), `${command}: no shape ${reason}`);
  for (const [command, why] of Object.entries(INTENDED)) assert.ok(why.length > 20, `${command}: say why its answers are not compared`);
});

for (const [command, pair] of Object.entries(PAIRS)) {
  const tool = TABLE.commands[command]?.tool;
  test(`${command} and the ${tool} tool give the same answer for the same doc`, async () => {
    const run = await cli([command, ...pair.cli]);
    assert.ok(run.status === 0 || run.status === 1, `${command} exited ${run.status}: ${run.stderr}`);
    const reply = await callTool({}, tool, pair.tool);
    assert.equal(reply.isError, undefined, `${tool}: ${reply.content?.[0]?.text}`);
    const out = pair.file ? fs.readFileSync(pair.file, 'utf8') : run.stdout;
    const mine = (pair.cli_ ?? ((r) => r))(pair.text || pair.file ? out : JSON.parse(out));
    const theirs = (pair.tool_ ?? ((r) => r))(reply.structuredContent);
    // An empty answer on both sides would pass without comparing anything (Z8): each sample gives something.
    assert.ok(!['undefined', '[]', '{}', '""'].includes(String(JSON.stringify(mine))), `${command}: the sample gives nothing to compare`);
    assert.deepEqual(theirs, mine, `${command} --json and the ${tool} tool differ`);
  });
}

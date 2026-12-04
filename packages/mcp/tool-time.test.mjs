// Every MCP tool, called as the server calls it (callTool), finishes inside a CPU budget on the
// largest input it accepts: a doc of 2 MiB made of mixed blocks, each list argument at its schema's
// maxItems with small docs, a doc nested as deep as the server's argument limit lets it
// (limits.js), and, for a tool that matches a pattern or a query, the longest one it takes. The
// server answers one call at a time, so one slow tool stalls every later call from the agent.
// reply-size.test.mjs holds what each tool replies on a big doc; this file holds how long it takes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { MAX_DEPTH, MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { withinBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_ARGS_DEPTH, measure } from './limits.js';
import { MAX_MESSAGE_BYTES } from './stdio.js';
import { MAX_PATTERN } from './time-limit.js';
import { TOOLS, callTool } from './tools.js';

const MiB = 1024 * 1024;
// CPU ms for one call. A tool that needs more gets its own row here, with why; keys are a tool's
// name, or its name and the input (`render big`) when only one input needs more.
const DEFAULT_MS = 3000;
const BUDGET_MS = {};
// A call over its budget that waits for a fix: `label: { why, task }`. The list only shrinks: an
// excused call that comes in under its budget fails until its row is taken off.
const EXCUSED = {};

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const sentence = (i, n) => Array.from({ length: n }, (_, k) => (k % 3 ? 'harbour tide' : `w${(i * n + k).toString(36)}`)).join(' ');
const cells = (...values) => values.map((value) => [t(value)]);
const table = (rows) => ({ id: 'prices', type: 'table', head: cells('Item', 'Price'), rows: Array.from({ length: rows }, (_, i) => cells(`Rope ${i}`, `${(i * 37) % 1000}`)) });

/** One part of the big doc: a block of each kind an agent sends, with marks, links and nesting. */
function part(i) {
  const s = sentence(i, 90);
  return [
    { id: `b${i}h`, type: 'heading', level: 2 + (i % 3), text: `Part ${i} of the harbour` },
    { id: `b${i}p`, type: 'paragraph', content: [t(`${s} `), t('strong rope', [{ type: 'strong' }]), t(' and '), t('the next part', [{ type: 'link', href: `#b${i + 1}h` }]), t('.')] },
    { id: `b${i}l`, type: 'list', ordered: i % 2 === 0, items: [{ content: [t(s.slice(0, 200))], children: [{ type: 'list', ordered: false, items: [[t(`Fuel boat ${i}`)]] }] }, [t(`Check rope ${i}`)]] },
    { id: `b${i}c`, type: 'code', lang: 'js', code: `const rope${i} = ${i};\n`.repeat(4) },
    { id: `b${i}q`, type: 'quote', text: s.slice(0, 300), attribution: 'The harbour master' },
    { id: `b${i}k`, type: 'callout', tone: 'info', content: [t(`Tide ${i}`)], slots: { body: [{ type: 'paragraph', text: s.slice(0, 200) }] } },
    { id: `b${i}i`, type: 'image', src: `./img/${i}.png`, alt: `The harbour, picture ${i}` },
    { id: `b${i}d`, type: 'divider' },
  ];
}

/** A doc of at least 2 MiB of JSON: parts, then a table of 500 rows for the table tool. */
function bigDoc() {
  const blocks = [];
  let size = 0;
  for (let i = 0; size < 2 * MiB; i++) {
    const p = part(i);
    for (const block of p) blocks.push(block);
    size += Buffer.byteLength(JSON.stringify(p));
  }
  blocks.push(table(500));
  return { title: 'The harbour', meta: { lang: 'en', date: '2026-01-01', tags: ['harbour', 'tide'] }, blocks };
}

const BIG = bigDoc();
const REVERSED = { title: 'The harbour', blocks: BIG.blocks.toReversed() };
const MARKDOWN = toMarkdown(BIG);
/** A small doc for a list at its maximum count, linking to the next; `tiny` when the count is in the thousands. */
const small = (i, tiny) =>
  tiny
    ? { title: `Doc ${i}`, blocks: [{ type: 'paragraph', text: `Rope ${i}` }] }
    : { title: `Doc ${i}`, meta: { date: '2026-01-01', tags: ['harbour'] }, blocks: [{ id: `s${i}h`, type: 'heading', level: 1, text: `Doc ${i}` }, { id: `s${i}p`, type: 'paragraph', content: [t('See '), t('the next', [{ type: 'link', href: `./doc-${i + 1}.json` }])] }] };

// A list MAX_DEPTH blocks deep, and inline em nested as deep as the arguments may nest.
const chain = (n) => Array.from({ length: n - 1 }).reduce((b, _, i) => ({ type: 'list', ordered: false, items: [{ content: [t(`w${n - 1 - i}`)], children: [b] }] }), { type: 'list', ordered: false, items: [[t(`w${n}`)]] });
const ems = (k) => [{ type: 'em', children: Array.from({ length: k - 1 }).reduce((kids, _, i) => [t(`w${k - 1 - i} `), { type: 'em', children: kids }], [t(`w${k}`)]) }];
const nestedDoc = (k) => ({ title: 'Nested', blocks: [{ id: 'top', type: 'heading', level: 2, text: 'Nested' }, chain(MAX_DEPTH), { id: 'em', type: 'paragraph', content: [{ type: 'wikilink', target: 'page', children: ems(k) }] }, table(3)] });
/** `wrap(doc)` for the deepest nested doc whose arguments the server still takes. */
function deepest(wrap) {
  for (let k = MAX_VALUE_DEPTH / 2; k > 0; k--) {
    const args = wrap(nestedDoc(k));
    if (measure(args).over === null) return args;
  }
  throw new Error('no nested doc fits the arguments');
}

// The longest pattern find and replace match, and as long a query for search, which caps none.
const alternatives = Array.from({ length: 2000 }, (_, i) => `harbour${i.toString(36)}`);
const REGEX = `\\b(?:${alternatives.join('|')})`.slice(0, MAX_PATTERN - 3).replace(/\|[^|]*$/, '') + ')\\b';
const WORDS = 'harbour tide '.repeat(MAX_PATTERN).slice(0, MAX_PATTERN).trim();
const HTML_PART = (i) => `<h2 id="h${i}">Part ${i}</h2><p>${sentence(i, 60)} <strong>rope</strong> <a href="#h${i + 1}">next</a></p><ul><li>one<ul><li>two</li></ul></li></ul><blockquote><p>tide</p></blockquote><pre><code>const a = ${i};</code></pre><table><tr><th>Item</th><th>Price</th></tr><tr><td>Rope</td><td>${i}</td></tr></table>`;
const HTML = `<html><body>${Array.from({ length: Math.ceil((2 * MiB) / HTML_PART(0).length) }, (_, i) => HTML_PART(i)).join('')}</body></html>`;
const NESTED_HTML = `<ul>${'<li>w<ul>'.repeat(MAX_DEPTH - 1)}<li>end</li>${'</ul></li>'.repeat(MAX_DEPTH - 1)}</ul>`;

// The nested doc as Markdown, for the tools that read text: a list MAX_DEPTH deep and nested em.
const NESTED_MARKDOWN = toMarkdown(deepest((doc) => ({ doc })).doc);
const notebook = (source) => ({ cells: [{ cell_type: 'markdown', metadata: {}, source }], metadata: {}, nbformat: 4, nbformat_minor: 5 });

const schema = (tool) => TOOLS.find((x) => x.name === tool)?.inputSchema.properties ?? {};
/** `n` small docs, as many as `tool`'s `key` list takes, each wrapped by `item`; tiny docs when rich ones pass the server's value limit. */
function full(tool, key, item, rest = {}) {
  const n = schema(tool)[key]?.maxItems;
  assert.ok(n, `${tool}.${key} has no maxItems`);
  for (const tiny of [false, true]) {
    const args = { ...rest, [key]: Array.from({ length: n }, (_, i) => item(small(i, tiny), i)) };
    if (measure(args).over === null) return args;
  }
  throw new Error(`${tool}: ${n} tiny docs pass the server's value limit`);
}
const named = (doc, i) => ({ name: `doc-${i}.json`, doc });
const plain = (doc) => doc;
const version = (doc, i) => ({ label: `v${i}`, doc });

/** The rows of a tool that takes `doc`: `rest(doc)` adds its other arguments. */
const docRows = (rest = () => ({})) => ({ big: () => ({ ...rest(BIG), doc: BIG }), deep: () => deepest((doc) => ({ ...rest(doc), doc })) });
/** The rows of a tool that takes a list `key` of docs wrapped by `item`; the list holds at least `min` docs. */
function listRows(tool, key, item, rest = () => ({}), min = 1) {
  const fill = (first) => [first, ...Array.from({ length: min - 1 }, (_, i) => small(i + 1))].map(item);
  return {
    big: () => ({ ...rest(fill(BIG)), [key]: fill(BIG) }),
    deep: () => deepest((doc) => ({ ...rest(fill(doc)), [key]: fill(doc) })),
    many: () => full(tool, key, item, rest(Array.from({ length: 2 }, (_, i) => item(small(i), i)))),
  };
}
const docsRows = (tool, rest, min) => listRows(tool, 'docs', named, rest, min);
const both = (tool, rest = () => ({})) => ({ ...docRows(rest), many: () => full(tool, 'docs', named, rest(BIG)) });
const heading = (doc) => doc.blocks.find((b) => b.type === 'heading').id;

// Each tool's inputs, by tool: `kind: () => arguments`. A tool missing here fails by name.
const ROWS = {
  validate: docRows(),
  lint: both('lint'),
  explain: {
    big: () => ({ errors: validate({ blocks: BIG.blocks.map((b) => ({ ...b, id: 'same' })) }).errors, doc: { blocks: BIG.blocks.map((b) => ({ ...b, id: 'same' })) } }),
    deep: () => deepest((doc) => ({ errors: [], doc })),
  },
  apply_ops: { ...docRows(() => ({ ops: [{ op: 'append-block', block: { id: 'end', type: 'divider' } }], diff: true, view: 'html' })), many: () => ({ doc: BIG, ops: Array.from({ length: schema('apply_ops').ops.maxItems }, (_, i) => ({ op: 'append-block', block: { id: `end${i}`, type: 'divider' } })) }) },
  ids: docRows(),
  render: docRows(),
  diff: { big: () => ({ a: BIG, b: REVERSED, view: 'html' }), deep: () => deepest((doc) => ({ a: doc, b: doc })) },
  blocks: { all: () => ({}) },
  outline: both('outline', () => ({ anchors: true })),
  import_markdown: { big: () => ({ markdown: MARKDOWN }), deep: () => ({ markdown: NESTED_MARKDOWN }) },
  upgrade: docRows(),
  find: { ...docRows(() => ({ type: 'paragraph' })), pattern: () => ({ doc: BIG, regex: REGEX }), words: () => ({ doc: BIG, text: WORDS }) },
  section: docRows((doc) => ({ id: heading(doc) })),
  get: docRows(() => ({ key: '/blocks/1' })),
  links: { ...both('links'), many: () => full('links', 'docs', named, { check: true }) },
  stats: both('stats', () => ({ sections: true, readability: true })),
  concat: listRows('concat', 'docs', plain, () => ({}), 2),
  images: both('images'),
  toc: docRows(() => ({ insert: true })),
  relink: both('relink', () => ({ from: './', to: './moved/', prefix: true })),
  split: docRows(() => ({ index: true })),
  search: { ...docsRows('search', () => ({ query: 'harbour tide', limit: 50 })), pattern: () => ({ docs: [named(BIG, 0)], query: WORDS, limit: 50 }) },
  index: docsRows('index', () => ({ base_url: 'https://example.com/' })),
  strings: docRows(() => ({ action: 'export', format: 'xliff', to: 'nb' })),
  graph: docsRows('graph', () => ({}), 2),
  rename_doc: docsRows('rename_doc', () => ({ from: 'doc-0.json', to: 'renamed.json' }), 2),
  move_section: docsRows('move_section', (docs) => ({ from: 'doc-0.json', section: heading(docs[0].doc), to: 'doc-1.json' }), 2),
  import_html: { big: () => ({ html: HTML }), deep: () => ({ html: NESTED_HTML }) },
  import_notebook: { big: () => ({ notebook: notebook(MARKDOWN) }), deep: () => ({ notebook: notebook(NESTED_MARKDOWN) }) },
  import: { big: () => ({ text: MARKDOWN, format: 'markdown' }), deep: () => ({ text: NESTED_HTML, format: 'html' }) },
  convert: { big: () => ({ text: MARKDOWN, from: 'markdown', to: 'html', standalone: true }), deep: () => ({ text: NESTED_HTML, from: 'html', to: 'markdown' }) },
  new: { all: () => ({}), big: () => ({ like: BIG }), deep: () => deepest((like) => ({ like })) },
  set_doc: docRows(() => ({ set: { title: 'Harbour' } })),
  check: docRows(),
  words: both('words'),
  terms: docsRows('terms', () => ({ min: 1 })),
  cite: docsRows('cite', (docs) => ({ references: docs[0].doc })),
  excerpt: both('excerpt', () => ({ words: 500 })),
  feed: docsRows('feed', () => ({ base_url: 'https://example.com/', content: true })),
  tasks: both('tasks', () => ({ all: true })),
  digest: docsRows('digest', () => ({ since: '1970-01-01', base_url: 'https://example.com/', by_tag: true })),
  tree: docRows(),
  replace: { ...docRows(() => ({ old: 'harbour', new: 'h', type: 'heading' })), pattern: () => ({ doc: BIG, old: REGEX, new: 'x', regex: true, ignore_case: true }) },
  book: docsRows('book'),
  format: both('format', () => ({ indent: 8 })),
  anchors: docRows((doc) => ({ before: doc === BIG ? REVERSED : doc })),
  report: docsRows('report'),
  table: docRows(() => ({ table: 'prices', op: 'sort', column: 'Price', numeric: true, desc: true })),
  tags: docsRows('tags', () => ({ similar: true })),
  history: listRows('history', 'versions', version, () => ({}), 2),
  blame: listRows('blame', 'versions', version, () => ({ deep: true }), 2),
  config: { all: () => ({ config: { extends: 'strict', lint: { maxWords: 120 } } }) },
  formats: { all: () => ({}) },
};

const CASES = Object.entries(ROWS).flatMap(([tool, rows]) => Object.entries(rows).map(([kind, args]) => [`${tool} ${kind}`, tool, args]));

test('every tool in tools/ has inputs here, and every row names a tool', () => {
  const missing = TOOLS.map((x) => x.name).filter((name) => !Object.hasOwn(ROWS, name));
  assert.deepEqual(missing, [], `tools with no row in ROWS: ${missing.join(', ')}`);
  assert.deepEqual(Object.keys(ROWS).filter((name) => !TOOLS.some((x) => x.name === name)), []);
});

test('the inputs: a valid doc of 2 MiB, two of which the server takes in one call, and a nested doc at the argument limit', () => {
  assert.ok(Buffer.byteLength(JSON.stringify(BIG)) >= 2 * MiB);
  assert.deepEqual(validate(BIG).errors ?? [], []);
  assert.equal(measure({ a: BIG, b: REVERSED }).over, null);
  const nested = deepest((doc) => ({ doc }));
  assert.deepEqual(validate(nested.doc).errors ?? [], []);
  assert.ok(measure(nested).depth >= MAX_ARGS_DEPTH - 1, `${measure(nested).depth}`);
  assert.equal(REGEX.length <= MAX_PATTERN && REGEX.length > MAX_PATTERN - 20, true, `${REGEX.length}`);
  assert.equal(new RegExp(REGEX).test('harbour1z'), true);
});

test('EXCUSED names known calls, each with why and a task', () => {
  for (const [label, { why, task }] of Object.entries(EXCUSED)) {
    assert.ok(CASES.some(([l]) => l === label), `EXCUSED ${label}: no such call`);
    assert.ok(typeof why === 'string' && why.length > 0 && /^task-[0-9a-f]{16}$/.test(task), `EXCUSED ${label}: needs why and a task id`);
  }
});

/** Fail, naming `label`, when `micros` of CPU reach `budget` ms; an excused call fails once it comes in under. */
function hold(label, budget, micros) {
  if (!Object.hasOwn(EXCUSED, label)) return withinBudget(budget, micros, label);
  assert.ok(micros / 1000 >= budget, `${label} now takes ${Math.round(micros / 1000)} ms, under its ${budget} ms: take it off EXCUSED`);
}

/** `work()`'s value, or what it threw, and the CPU it used in microseconds. */
async function timed(work) {
  const started = process.cpuUsage();
  const value = await Promise.resolve().then(work).catch((error) => error);
  const { user, system } = process.cpuUsage(started);
  return { value, micros: user + system };
}

// A thrown refusal is only one for the reply's size: the inputs themselves are all accepted.
const REFUSAL = /would be (?:at least )?\d+ bytes, over/;

for (const [label, tool, args] of CASES) {
  const budget = BUDGET_MS[label] ?? BUDGET_MS[tool] ?? DEFAULT_MS;
  test(`${label}: inside ${budget} ms of CPU`, async (ctx) => {
    const input = args();
    const size = measure(input);
    assert.equal(size.over, null, `${label}: the server refuses these arguments (${size.over})`);
    assert.ok(Buffer.byteLength(JSON.stringify(input)) < MAX_MESSAGE_BYTES, `${label}: over one message`);
    const { value: reply, micros } = await timed(() => callTool({}, tool, input));
    const said = reply instanceof Error ? `refused: ${reply.message.slice(0, 120)}` : reply.isError ? `tool error: ${reply.content?.[0]?.text?.slice(0, 120)}` : 'reply';
    ctx.diagnostic(`${label}: ${Math.round(micros / 1000)} ms of CPU; ${said}`);
    if (reply instanceof Error) assert.match(reply.message, REFUSAL, `${label}: refused its arguments`);
    hold(label, budget, micros);
  });
}

test('a tool that sorts its input quadratically fails, naming it; the same sort done linearly passes', async () => {
  const input = Array.from({ length: 20_000 }, (_, i) => 20_000 - i);
  const quadratic = (list) => {
    const out = list.slice();
    for (let i = 1; i < out.length; i++) for (let j = i; j > 0 && out[j - 1] > out[j]; j--) [out[j - 1], out[j]] = [out[j], out[j - 1]];
    return out;
  };
  const linear = await timed(() => input.toSorted((a, b) => a - b));
  assert.doesNotThrow(() => hold('sorter many', 100, linear.micros));
  const slow = await timed(() => quadratic(input));
  assert.deepEqual(slow.value, linear.value);
  assert.throws(() => hold('sorter many', 100, slow.micros), /^AssertionError.*sorter many: \d+ ms of CPU, budget 100 ms/s);
});

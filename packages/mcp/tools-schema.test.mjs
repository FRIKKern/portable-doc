// Every MCP tool takes exactly what its inputSchema says. For each file in tools/, a call is built
// from its schema: each documented argument, each enum's first and last value and each integer's
// minimum and maximum is taken, and the handler reads no argument its schema does not list and
// reads each one it is given; an argument at its documented default changes nothing; one past an
// integer's bounds, a value outside an enum, an unknown argument and a missing required one are
// InvalidParams naming it. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TEXT_READS } from '../cli/import-formats.js';
import { zip } from '../cli/zip.js';
import { measure } from './limits.js';
import { callTool, loadTools } from './tools.js';

const heading = (id, level, value) => ({ id, type: 'heading', level, content: [{ type: 'text', value }] });
const DOC = {
  title: 'Harbour guide',
  meta: { lang: 'en' },
  blocks: [
    heading('top', 1, 'Harbour guide'),
    { id: 'contents', type: 'toc', items: [{ text: 'Before you start', level: 2, anchor: 'start' }] },
    heading('start', 2, 'Before you start'),
    {
      id: 'intro',
      type: 'paragraph',
      content: [
        { type: 'text', value: 'Pack water and read the ' },
        { type: 'text', value: 'tide tables', marks: [{ type: 'link', href: 'https://example.com/tides' }] },
        { type: 'text', value: '.' },
      ],
    },
    { id: 'setup', type: 'code', lang: 'sh', value: 'npm run extract' },
    heading('small', 6, 'Small print'),
    { id: 'note', type: 'paragraph', content: [{ type: 'text', value: 'Water is free at the dock.' }] },
  ],
};
const NAMED = [{ name: 'a.json', doc: DOC }];
const cell = (value) => [{ type: 'text', value }];
const TABLE_DOC = { blocks: [DOC.blocks[2], { id: 'fees', type: 'table', head: [cell('Berth'), cell('Fee')], rows: [[cell('North pier'), cell('12')], [cell('Buoy'), cell('8.5')]] }] };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const MARKDOWN = '# Harbour\n\nPack water.\n';
// One zip both the docx and the pptx reader take: the import tool's binary data, its format enum ending on pptx.
const OFFICE = zip([{ name: 'word/document.xml', data: '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>' }, { name: 'ppt/presentation.xml', data: '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>' }]).toString('base64');
const NOTEBOOK = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: 'python3', language: 'python', display_name: 'Python 3' } }, cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Harbour\n', '\n', 'Pack water.\n'] }] };
// A text each import format reads with no failure: these, or a format file's own `sample`, or MARKDOWN.
const TEXTS = { ...Object.fromEntries(TEXT_READS.filter((row) => row.sample).map((row) => [row.id, row.sample])), notebook: NOTEBOOK, html: '<p>Pack water.</p>', confluence: '<p>Pack water.</p>', dita: '<topic id="harbour"><title>Harbour</title><body><p>Pack water.</p></body></topic>', canvas: '{"nodes":[{"id":"a","type":"text","text":"Pack water.","x":0,"y":0,"width":100,"height":40}]}' };
const XLIFF = (await callTool({}, 'strings', { action: 'export', doc: DOC, to: 'nb' })).structuredContent.text;
const IMPORT = { action: 'import', to: undefined, file: XLIFF };

const TOOLS = await loadTools();
const ERROR_CODE = TOOLS.find((t) => t.name === 'explain').schema.inputSchema.properties.errors.items.properties.code.enum[0];

// What the schema alone cannot make, per tool: base, the smallest call it takes (else doc for a
// tool that needs doc, else nothing); args, the values to try for an argument; with, what an
// argument needs beside it, or a function of its value giving that (undefined drops a key of base).
const SAMPLES = {
  apply_ops: { base: { doc: DOC, ops: [] }, with: { view: { diff: true } } },
  assets: { args: { name: ['guide/setup.json'] } },
  bundle: { args: { name: ['guide/setup.json'], files: [[], [{ path: 'img/chart.png', data: PNG }]] } },
  blocks: { args: { type: ['paragraph'], field: ['src'] } },
  blame: { base: { versions: [{ label: 'before', doc: { blocks: DOC.blocks.slice(0, 3) } }, { label: 'after', doc: DOC }] }, args: { section: ['start'] } },
  book: { base: { docs: NAMED }, args: { title: ['Harbour book'], author: ['Ann Example', ['Ann Example', 'Bo Example']], lang: ['en', 'nb-NO'], date: ['2026-12-01'], cover: [`data:image/png;base64,${PNG}`] } },
  check: { args: { only_checks: [['lint'], ['validate', 'links']], rule: [['heading-jump'], ['dead-link', 'not_a_doc']], terms: [{ 'e-mail': 'email' }], budget: [{ docWords: 1, sectionMinutes: 5 }], config: [{ lint: { maxWords: 20 }, budget: { docWords: 1 } }], baseline: [[], [{ file: 'doc.json', check: 'lint', rule: 'heading-jump', path: '/blocks/1', fingerprint: '0'.repeat(64) }]], kinds: [{ rfc: { match: 'rfcs/**', sections: [{ heading: 'Problem' }] } }], name: ['rfcs/0001.json'], vars: [{ product: 'Acme' }] } },
  cards: { base: { docs: NAMED } },
  cite: { base: { docs: NAMED } },
  translations: { base: { docs: NAMED }, args: { source: ['en', 'pt-BR'] } },
  config: { base: { config: { extends: './shared.json', lint: { maxWords: 120 } } }, args: { files: [{ 'shared.json': { extends: 'strict' } }] } },
  concat: { base: { docs: [DOC, DOC] }, args: { tag: ['billing'] }, with: { tag: { docs: [NAMED[0], { name: 'b.json', doc: DOC }] } } },
  convert: {
    base: { text: MARKDOWN, from: 'markdown', to: 'markdown' },
    args: { section: ['harbour'], omit_types: [['code']], name: ['harbour'], man_section: [1, '3p'], vars: [{ product: 'Acme' }] },
    with: {
      from: (v) => ({ text: TEXTS[v] ?? MARKDOWN }),
      mode: { to: 'markdown' },
      standalone: { to: 'html' },
      width: { to: 'text' },
      links: (v) => ({ to: v === 'notes' ? 'text' : 'markdown' }),
      heading_offset: { to: 'markdown' },
      callouts: { to: 'markdown' },
      body: { to: 'latex' },
      name: { to: 'man' },
      man_section: { to: 'man' },
    },
  },
  diff: { base: { a: DOC, b: DOC } },
  digest: { base: { docs: NAMED, since: '2026-11-01', base_url: 'https://example.com/' }, args: { since: ['2026-11-01', '2026-11-01T09:30:00Z'], title: ['Harbour news'] } },
  excerpt: { base: { doc: DOC }, args: { section: ['start'], docs: [NAMED] }, with: { docs: { doc: undefined }, drafts: { doc: undefined, docs: NAMED }, by_tag: { doc: undefined, docs: NAMED } } },
  explain: { base: { errors: [{ code: ERROR_CODE, path: '/blocks/0' }] }, args: { doc: [DOC] } },
  feed: { base: { docs: NAMED, base_url: 'https://example.com/' }, args: { title: ['Harbour news'], author: ['Harbour office'], ext: ['.html', '/'], tags: [['harbour']] }, with: { tags: { per_tag: true } } },
  find: { base: { doc: DOC, text: 'water' }, args: { regex: ['wat.r'], type: ['paragraph'] }, with: { regex: { text: undefined } } },
  format: { base: { doc: DOC }, args: { docs: [NAMED] }, with: { docs: { doc: undefined } } },
  get: { base: { doc: DOC, key: 'start' }, args: { key: ['start', '/blocks/2'], keys: [['start', '/blocks/0']] }, with: { keys: { key: undefined } } },
  graph: { base: { docs: [{ name: 'a.json', doc: DOC }, { name: 'b.json', doc: DOC }] }, args: { to: ['b.json'], root: ['a.json'], from: ['a.json'] } },
  history: { base: { versions: [{ label: 'v1', doc: DOC }, { label: 'v2', doc: DOC }] }, args: { section: ['start', '/blocks/2'] } },
  images: { base: { doc: DOC }, args: { docs: [NAMED] }, with: { docs: { doc: undefined } } },
  import: { base: { text: MARKDOWN, format: 'markdown' }, args: { name: ['report'], base_url: ['https://example.com/'], data: [OFFICE] }, with: { format: (v) => (/^(?:docx|pptx)$/.test(v) ? { text: undefined, data: OFFICE } : { text: TEXTS[v] ?? MARKDOWN }), data: { text: undefined, format: 'docx' } } },
  import_html: { base: { html: TEXTS.html }, args: { base_url: ['https://example.com/'] } },
  import_markdown: { base: { markdown: MARKDOWN } },
  import_notebook: { base: { notebook: NOTEBOOK }, args: { name: ['report'] } },
  index: { base: { docs: NAMED }, args: { base_url: ['https://example.com/'], ext: ['.html', '/'] } },
  links: { base: { doc: DOC }, args: { docs: [NAMED] }, with: { docs: { doc: undefined, check: true }, fix: { check: true } } },
  lint: { base: { doc: DOC }, with: { docs: { doc: undefined }, max: { suggest_config: true } }, args: { docs: [NAMED], terms: [{ 'e-mail': 'email' }], config: [{ lint: { ignore: ['long-paragraph'], terms: { 'e-mail': 'email' } } }] } },
  move_section: { base: { docs: [{ name: 'a.json', doc: DOC }, { name: 'b.json', doc: DOC }], from: 'a.json', section: 'start', to: 'b.json' }, args: { after: ['top'] } },
  new: { args: { template: ['starter'], title: ['Harbour'], date: ['2026-12-01'], set: [{ service: 'billing' }] } },
  outline: { base: { doc: DOC }, args: { docs: [NAMED] }, with: { docs: { doc: undefined } } },
  relink: {
    base: { doc: DOC, from: 'https://example.com/tides', to: 'https://example.org/tides' },
    args: { docs: [NAMED], from_host: ['example.com'], to_host: ['example.org'] },
    with: {
      prefix: { from: 'https://example.com/', to: 'https://example.org/' },
      docs: { doc: undefined },
      from_host: { from: undefined, to: undefined, to_host: 'example.org' },
      to_host: { from: undefined, to: undefined, from_host: 'example.com' },
      include_subdomains: { from: undefined, to: undefined, from_host: 'example.com', to_host: 'example.org' },
      https: { from: undefined, to: undefined, from_host: 'example.com', to_host: 'example.org' },
    },
  },
  rename_doc: { base: { docs: [{ name: 'a.json', doc: DOC }, { name: 'b.json', doc: DOC }], from: 'a.json', to: 'c.json' }, args: { title: ['Launch checklist'] } },
  render: {
    args: { section: ['start'], omit_types: [['code']], name: ['harbour'], man_section: [1, '3p'], vars: [{ product: 'Acme' }] },
    with: {
      mode: { format: 'markdown' },
      width: { format: 'text' },
      links: (v) => ({ format: v === 'notes' ? 'text' : 'markdown' }),
      heading_offset: { format: 'markdown' },
      omit_types: { format: 'markdown' },
      callouts: { format: 'markdown' },
      body: { format: 'latex' },
      name: { format: 'man' },
      man_section: { format: 'man' },
    },
  },
  inventory: { base: { docs: NAMED } },
  report: { base: { docs: NAMED }, args: { compare: [{ kind: 'portable-doc report', version: 1, docs: [] }] } },
  replace: { base: { doc: DOC, old: 'water', new: 'juice' }, args: { type: ['paragraph'] } },
  search: { base: { docs: NAMED, query: 'water' } },
  which: { base: { docs: NAMED, words: 'small print' } },
  suggest: { base: { docs: NAMED }, args: { min_score: [0, 0.5, 1] } },
  approvals: { base: { docs: NAMED } },
  section: { base: { doc: DOC, id: 'start' } },
  set_doc: { base: { doc: DOC, set: { title: 'Harbour notes' } }, args: { set: [{ 'meta.lang': 'nb' }], unset: [['meta.lang']] } },
  stats: { base: { doc: DOC }, args: { docs: [NAMED], budget: [{ docWords: 1, sectionMinutes: 5 }] }, with: { docs: { doc: undefined }, top: { docs: NAMED, doc: undefined } } },
  strings: { base: { action: 'export', doc: DOC, to: 'nb' }, args: { name: ['guide.json'], file: [XLIFF], lang: ['nb'] }, with: { action: (v) => (v === 'import' ? IMPORT : {}), file: IMPORT, lang: IMPORT } },
  table: {
    base: { doc: TABLE_DOC, table: 'fees', op: 'sort', column: 'Fee' },
    args: { doc: [TABLE_DOC], table: ['fees', '#fees', '/blocks/1'], op: ['sort', 'transpose', 'add_column', 'remove_column', 'drop_empty_rows'], column: ['Fee', 2], title: ['Notes', ''], after: ['Berth', 1] },
    with: { op: (v) => ({ sort: {}, remove_column: {}, add_column: { column: undefined, title: 'Notes' } })[v] ?? { column: undefined }, title: { op: 'add_column', column: undefined }, after: { op: 'add_column', column: undefined, title: 'Notes' } },
  },
  tags: {
    base: { docs: NAMED },
    args: { from: ['ops'], to: ['operations'], tag: ['ops'] },
    with: { op: (v) => (v === 'rename' ? { from: 'ops', to: 'operations' } : { tag: 'ops' }), from: { op: 'rename', to: 'operations' }, to: { op: 'rename', from: 'ops' }, tag: { op: 'remove' } },
  },
  redact: { args: { allow: [['press@example.com']] } },
  accessibility: { base: { docs: NAMED } },
  badge: { base: { docs: NAMED, metric: 'problems' }, args: { label: ['docs health'] } },
  related: { base: { docs: NAMED } },
  duplicates: { base: { docs: NAMED }, args: { similarity: [0.5, 0.75, 1] } },
  tasks: { base: { doc: DOC }, args: { docs: [NAMED] }, with: { docs: { doc: undefined } } },
  terms: { base: { docs: NAMED } },
  tree: { args: { at: ['start'] } },
  validate: { base: { doc: DOC } },
  words: { base: { doc: DOC }, args: { docs: [NAMED], skip_types: [['code']], known: [['water']] }, with: { docs: { doc: undefined }, bigrams: { top: 10 } } },
};

const isDoc = (prop) => Array.isArray(prop.type) && prop.type.includes('object') && prop.type.includes('array');
const ends = (list) => [...new Set([list[0], list.at(-1)])];

/** The values the schema alone gives for `prop`: an enum's ends, both booleans, an integer's bounds, a doc. */
function generic(prop) {
  if (Array.isArray(prop.enum)) return ends(prop.enum);
  if (prop.type === 'array' && Array.isArray(prop.items?.enum)) return ends(prop.items.enum).map((v) => [v]);
  if (prop.type === 'boolean') return [true, false];
  if (prop.type === 'integer') return [prop.minimum ?? prop.default ?? 1, prop.maximum].filter((v) => v !== undefined);
  if (isDoc(prop)) return [DOC];
  return undefined;
}

/** `parts` merged left to right, a key set to undefined dropped. */
function merged(...parts) {
  const out = parts.reduce((all, part) => Object.assign(all, part), {});
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}

const plan = (tool) => {
  const { properties, required } = tool.schema.inputSchema;
  const own = SAMPLES[tool.name] ?? {};
  const base = own.base ?? (required.includes('doc') ? { doc: DOC } : {});
  const values = (key) => own.args?.[key] ?? generic(properties[key]) ?? (Object.hasOwn(base, key) ? [base[key]] : undefined);
  const beside = (key, value) => (typeof own.with?.[key] === 'function' ? own.with[key](value) : own.with?.[key] ?? {});
  return { properties, required, base, values, beside };
};

const IGNORED = new Set(['toJSON', 'then']);

/** The handler's reply to `args`, which it must take; the arguments it read are checked against the schema. */
async function accepted(tool, args) {
  const read = new Set();
  const note = (key) => typeof key === 'string' && read.add(key);
  const watched = new Proxy(args, {
    get: (t, key, r) => (note(key), Reflect.get(t, key, r)),
    has: (t, key) => (note(key), Reflect.has(t, key)),
    getOwnPropertyDescriptor: (t, key) => (note(key), Reflect.getOwnPropertyDescriptor(t, key)),
  });
  let reply;
  try {
    reply = await tool.handler(watched, measure(args), {});
  } catch (error) {
    assert.fail(`${tool.name} refused { ${Object.keys(args).join(', ')} }: ${error.message}`);
  }
  const stray = [...read].filter((key) => !Object.hasOwn(tool.schema.inputSchema.properties, key) && !IGNORED.has(key));
  assert.deepEqual(stray, [], `${tool.name} reads ${stray.join(', ')}, which its inputSchema does not list`);
  return { reply, read };
}

/** `args` through tools/call must be InvalidParams naming `key`. */
async function refused(tool, args, key, why) {
  await assert.rejects(callTool({}, tool.name, args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, `${tool.name} ${why}: ${e.message}`);
    assert.ok(e.message.includes(key), `${tool.name} ${why}: the error names ${key}: ${e.message}`);
    return true;
  }, `${tool.name} ${why} is InvalidParams`);
}

test('every tool file has a schema the test can read, and SAMPLES names only real tools and arguments', () => {
  assert.ok(TOOLS.length >= 30, `only ${TOOLS.length} tools loaded`);
  for (const [name, own] of Object.entries(SAMPLES)) {
    const tool = TOOLS.find((t) => t.name === name);
    assert.ok(tool, `SAMPLES names ${name}, which is no tool file`);
    for (const key of [...Object.keys(own.args ?? {}), ...Object.keys(own.with ?? {})]) assert.ok(Object.hasOwn(tool.schema.inputSchema.properties, key), `SAMPLES.${name} names ${key}, which its schema does not list`);
  }
  for (const tool of TOOLS) {
    const { properties, required, additionalProperties } = tool.schema.inputSchema;
    assert.equal(additionalProperties, false, `${tool.name} takes no argument its schema does not list`);
    for (const key of required) assert.ok(Object.hasOwn(properties, key), `${tool.name} requires ${key}, which its schema does not list`);
  }
});

for (const tool of TOOLS) {
  test(`${tool.name} takes each argument its schema documents, and reads none it does not`, async () => {
    const { properties, base, values, beside } = plan(tool);
    const bare = await accepted(tool, base);
    for (const key of Object.keys(base)) assert.ok(bare.read.has(key), `${tool.name} ignores ${key}`);
    for (const key of Object.keys(properties)) {
      const tried = values(key);
      assert.ok(tried?.length, `${tool.name}.${key}: no sample value; add one to SAMPLES in tools-schema.test.mjs`);
      for (const value of tried) {
        const { read } = await accepted(tool, merged(base, beside(key, value), { [key]: value }));
        assert.ok(read.has(key), `${tool.name} ignores ${key} (${JSON.stringify(value)?.slice(0, 40)})`);
      }
      if (Object.hasOwn(properties[key], 'default')) {
        const without = merged(base, beside(key, properties[key].default));
        const plain = await accepted(tool, without);
        const given = await accepted(tool, merged(without, { [key]: properties[key].default }));
        assert.deepEqual(given.reply, plain.reply, `${tool.name}: ${key} at its default ${JSON.stringify(properties[key].default)} changes the reply`);
      }
    }
  });

  test(`${tool.name} refuses what its schema does not take, naming it`, async () => {
    const { properties, required, base, beside } = plan(tool);
    await refused(tool, merged(base, { not_an_argument: 1 }), 'not_an_argument', 'with an unknown argument');
    for (const key of required) await refused(tool, merged(base, { [key]: undefined }), key, `without ${key}`);
    for (const [key, prop] of Object.entries(properties)) {
      const outside = [];
      if (prop.type === 'integer' && prop.minimum !== undefined) outside.push(prop.minimum - 1);
      if (prop.type === 'integer' && prop.maximum !== undefined) outside.push(prop.maximum + 1);
      if (Array.isArray(prop.enum)) outside.push('not-a-listed-value');
      if (prop.type === 'array' && Array.isArray(prop.items?.enum)) outside.push(['not-a-listed-value']);
      for (const value of outside) await refused(tool, merged(base, beside(key, value), { [key]: value }), key, `with ${key} ${JSON.stringify(value)}`);
    }
  });
}

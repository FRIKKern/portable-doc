// F04 (JOURNEYS.md): an agent writes 50 docs through the MCP server, and none is invalid.
// No model is called. Each of the 50 scripted drafts drives the real stdio server, the way an
// agent would: start a doc (new, new --like, import_markdown), give it ids, build it with
// apply_ops (every golden block type, a bleed image, a field-ref nested in inline children,
// a table, a callout, a task list, code, [[wikilinks]]), edit it in a second batch (text,
// items, cells, rows, moves, links, a section rewritten from Markdown), set its title and meta,
// and run one more tool over it. Every reply's doc must pass @portable-doc/validate and the
// MCP validate tool, and survive a JSON round trip, before the next step uses it.
// Each draft also makes one bad write. `save` stands in for the agent's store: it keeps a doc
// only when the call was not refused (InvalidParams or a tool error) and apply_ops' check and
// validate both pass, so every bad write must be turned away there and the draft go on from
// the doc it had. docs/journeys/verify.mjs is the signed-off replay that also asks Elixir.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { validate } from '@portable-doc/validate';
import { REQUEST } from './test/request.mjs';

const DRAFTS = 50;
const BIN = fileURLToPath(new URL('bin/portable-doc-mcp.mjs', import.meta.url));
const goldenDir = new URL('../../goldens/blocks/', import.meta.url);
const GOLDEN = fs.readdirSync(goldenDir).filter((f) => f.endsWith('.golden.json')).sort()
  .map((f) => JSON.parse(fs.readFileSync(new URL(f, goldenDir), 'utf8')).input);
const TYPES = [...new Set(GOLDEN.map((b) => b.type))];

const text = (value) => [{ type: 'text', value }];
const fieldRef = (i) => ({ type: 'field-ref', doc_id: `product-${i}`, doc_type: 'product', id: `price-${i}`, path: `/variants/${i % 3}/price` });
const shape = (head, rows) => ({ v: 1, head: head ? { state: 'row', row: { kind: 'array', cells: ['inline-array', 'inline-array'] } } : { state: 'absent' }, rows: Array.from({ length: rows }, () => ({ kind: 'array', cells: ['inline-array', 'inline-array'] })) });

let client;
let calls = 0;
before(async () => {
  client = new Client({ name: 'f04', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [BIN], stderr: 'pipe' }), REQUEST);
});
after(() => client?.close());

/** The tool reply with the tool's name, or { refused: 'invalid_params', message } for a call the server turned away as InvalidParams. */
async function call(name, args) {
  try {
    calls += 1;
    return { ...(await client.callTool({ name, arguments: args }, undefined, REQUEST)), tool: name };
  } catch (error) {
    if (error?.code === ErrorCode.InvalidParams) return { refused: 'invalid_params', message: error.message };
    throw error;
  }
}

/** Why `reply` must not be saved: invalid_params, a tool error code, or a check or validate code; undefined when it may be. */
function refusal(reply) {
  if (reply.refused) return reply.refused;
  if (reply.isError) return reply.structuredContent?.error?.code ?? 'tool_error';
  const { check, doc } = reply.structuredContent;
  const local = validate(doc);
  // Every apply_ops reply that is not refused carries its own check, and it must say what validate says,
  // so the store's verdict never rests on this file alone.
  if (reply.tool === 'apply_ops') {
    assert.ok(Object.hasOwn(reply.structuredContent, 'check'), 'apply_ops gave no check');
    assert.deepEqual(check, local, 'apply_ops check and validate disagree');
  }
  return local.ok ? undefined : local.errors[0].code;
}

/** The doc of a reply that must be good: not refused, valid here and in the server's validate, the same after a JSON round trip and as the reply's text. */
async function good(reply, step) {
  assert.equal(refusal(reply), undefined, `${step}: ${JSON.stringify(reply.structuredContent ?? reply).slice(0, 400)}`);
  const { doc } = reply.structuredContent;
  assert.deepEqual(validate(doc), { ok: true }, step);
  assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc, step);
  assert.deepEqual(JSON.parse(reply.content[0].text).doc, doc, `${step}: the text and structured replies differ`);
  assert.deepEqual((await call('validate', { doc })).structuredContent, { ok: true }, `${step}: MCP validate`);
  return doc;
}

const store = new Map();
/** The agent's store: keeps the doc only when nothing refused it. */
function save(name, reply) {
  const why = refusal(reply);
  if (why === undefined) store.set(name, reply.structuredContent.doc);
  return why;
}

// The bad writes, one per draft in turn: [label, the reason the store must give, (doc, ids) => [tool, args]].
const BAD = [
  ['unknown block type', 'unknown_block_type', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { id: `x${n.i}`, type: 'blink' } }] }]],
  ['heading level 9', 'value_not_allowed', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { id: `x${n.i}`, type: 'heading', level: 9, content: text('Too deep') } }] }]],
  ['patch a missing block', 'block_not_found', (d) => ['apply_ops', { doc: d, ops: [{ op: 'patch-block', id: 'no-such-block', patch: { level: 2 } }] }]],
  ['a repeated id', 'duplicate_id', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { id: n.para, type: 'paragraph', content: text('Twice') } }] }]],
  ['a repeated id nested in a section', 'duplicate_id', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { id: `x${n.i}`, type: 'section', blocks: [{ id: n.code, type: 'divider' }] } }] }]],
  ['table cells against a stale shape', 'invalid_op', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'patch-table-cells', id: n.table, shape: shape(false, 1), cells: [{ area: 'body', row: 0, column: 0, content: text('Stale') }] }] }]],
  ['tick an item past the list', 'invalid_op', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'check-item', id: n.list, item: 40, checked: true }] }]],
  ['set-text on code', 'type_mismatch', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'set-text', id: n.code, text: 'nope' }] }]],
  ['turn a paragraph into another type', 'type_mismatch', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'patch-block', id: n.para, patch: { type: 'heading' } }] }]],
  ['rewrite a missing section', 'block_not_found', (d) => ['apply_ops', { doc: d, ops: [{ op: 'replace-section', anchor: 'no-such-section', markdown: 'Words' }] }]],
  ['an op that does not exist', 'invalid_op', (d) => ['apply_ops', { doc: d, ops: [{ op: 'explode' }] }]],
  ['a good op, then a bad one: all or nothing', 'block_not_found', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'set-text', id: n.para, text: 'Half done' }, { op: 'patch-block', id: 'no-such-block', patch: { level: 2 } }] }]],
  ['101 ops', 'invalid_params', (d, n) => ['apply_ops', { doc: d, ops: Array.from({ length: 101 }, () => ({ op: 'set-text', id: n.para, text: 'x' })) }]],
  ['ops that are not a list', 'invalid_params', (d) => ['apply_ops', { doc: d, ops: 'append everything' }]],
  ['an argument apply_ops does not take', 'invalid_params', (d) => ['apply_ops', { doc: d, ops: [], save: true }]],
  ['a field-ref with no path', 'missing_required_field', (d, n) => { const { path: _, ...ref } = fieldRef(n.i); return ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { id: `x${n.i}`, type: 'paragraph', content: [ref] } }] }]; }],
  ['a field-ref path that is no pointer', 'value_not_allowed', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { id: `x${n.i}`, type: 'paragraph', content: [{ ...fieldRef(n.i), path: 'price' }] } }] }]],
  ['a nested field-ref with a stored value', 'value_not_allowed', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { id: `x${n.i}`, type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/p', children: [{ ...fieldRef(n.i), value: 12 }] }] } }] }]],
  ['a field-ref two levels down with an empty doc_id', 'value_not_allowed', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'patch-block', id: n.ref, patch: { content: [{ type: 'link', href: 'https://example.com/p', children: [{ type: 'strong', children: [{ ...fieldRef(n.i), doc_id: '' }] }] }] } }] }]],
  ['bleed as a word', 'wrong_field_type', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'patch-block', id: n.image, patch: { bleed: 'yes' } }] }]],
  ['a Portable Text block', 'portable_text_block', (d) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: { _type: 'block', children: [] } }] }]],
  ['a heading level as a word', 'value_not_allowed', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'patch-block', id: n.heading, patch: { level: 'big' } }] }]],
  ['list items as a string', 'wrong_field_type', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'patch-block', id: n.list, patch: { items: 'a, b' } }] }]],
  ['table rows as a number', 'wrong_field_type', (d, n) => ['apply_ops', { doc: d, ops: [{ op: 'patch-block', id: n.table, patch: { rows: 7 } }] }]],
  ['a block that is a string', 'block_not_object', (d) => ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: 'a paragraph' }] }]],
  ['blocks nested 120 deep', 'too_deep', (d) => { let b = { type: 'divider' }; for (let k = 0; k < 120; k++) b = { type: 'section', blocks: [b] }; return ['apply_ops', { doc: d, ops: [{ op: 'append-block', block: b }] }]; }],
  ['set_doc on blocks', 'invalid_params', (d) => ['set_doc', { doc: d, set: { blocks: [] } }]],
  ['a title that is a number', 'invalid_params', (d) => ['set_doc', { doc: d, set: { title: 50 } }]],
  ['meta.lang on a meta that is a number', 'invalid_params', (d) => ['set_doc', { doc: { ...d, meta: 5 }, set: { 'meta.lang': 'nb' } }]],
  ['a doc whose blocks are a string', 'invalid_params', () => ['apply_ops', { doc: { blocks: 'all of them' }, ops: [] }]],
  ['a tool that does not exist', 'invalid_params', (d) => ['save_doc', { doc: d }]],
];

/** Markdown an agent drafts for doc i: a heading, words with a [[wikilink]], a callout, a list, a table and code. */
const markdown = (i) =>
  `# Draft ${i} field guide\n\nRead [[Field guide ${i + 1}|the next guide]] and [[Glossary]] first. **Pack** light.\n\n` +
  `> [!WARNING]\n> Tide tables change on day ${i % 7}.\n\n- Rope\n- Lamp ${i}\n- [[Map room]]\n\n` +
  `| Item | Qty |\n| --- | ---: |\n| Rope | ${i + 2} |\n| Lamp | 1 |\n\n\`\`\`sh\necho draft-${i}\n\`\`\`\n`;

/** The first step of draft i: one of new's starters, new --like on the last saved draft, or import_markdown. */
function start(i) {
  const title = `Draft ${i}`;
  switch (i % 5) {
    case 0: return ['new', { title }];
    case 1: return ['new', { template: ['guide', 'changelog', 'meeting'][i % 3], title, date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}` }];
    case 2: return ['import_markdown', { markdown: markdown(i) }];
    case 3: return ['import_markdown', { markdown: markdown(i), ids: true }];
    default: return ['new', { like: store.get(`draft-${i - 1}`), title, keep_text: i % 2 === 0 }];
  }
}

/** The ids draft i's ops use, prefixed d<i>- so they never meet one the ids tool gives (a heading's slug, or a type and a number such as list-1). */
const names = (i) => Object.fromEntries([['i', i], ...['heading', 'para', 'ref', 'image', 'callout', 'table', 'list', 'code', 'card', 'notes'].map((k) => [k, `d${i}-${k}`])]);

/** Batch one: build. The golden blocks this draft carries (each type once across the 50), and one of each block the journey names. */
function build(i, n) {
  const goldens = [i, i + DRAFTS].filter((k) => k < GOLDEN.length).map((k) => ({ ...structuredClone(GOLDEN[k]), id: `golden-${i}-${k}` }));
  return [
    { op: 'append-block', block: { id: n.heading, type: 'heading', level: 2, content: text(`Workbench ${i}`) } },
    { op: 'append-block', block: { id: n.para, type: 'paragraph', content: text(`Draft ${i} opens here.`) } },
    { op: 'append-block', block: { id: n.ref, type: 'paragraph', content: [{ type: 'text', value: 'Price today: ' }, { type: 'link', href: 'https://example.com/a', children: [{ type: 'strong', children: [fieldRef(i)] }] }, { type: 'text', value: '.' }] } },
    { op: 'append-block', block: { id: n.image, type: 'image', src: `https://example.com/img/${i}.png`, alt: `Harbour at dusk, plate ${i}`, bleed: true } },
    { op: 'append-block', block: { id: n.callout, type: 'callout', tone: 'info', title: `Note ${i}`, content: text('Check the tide first.') } },
    { op: 'append-block', block: { id: n.table, type: 'table', head: [text('Item'), text('Qty')], rows: [[text('Rope'), text(String(i + 3))], [text('Lamp'), text('1')]] } },
    { op: 'append-block', block: { id: n.list, type: 'list', ordered: false, task: true, items: [{ content: text('Pack'), checked: false }, { content: text('Leave'), checked: false }] } },
    { op: 'append-block', block: { id: n.code, type: 'code', lang: 'js', value: `const draft = ${i}` } },
    { op: 'append-block', block: { id: n.card, type: 'card', tone: 'info', slots: { title: [{ type: 'heading', text: `Card ${i}` }], body: [{ type: 'paragraph', content: text('Card body.') }] } } },
    ...goldens.map((block) => ({ op: 'append-block', block })),
    { op: 'append-block', block: { id: n.notes, type: 'heading', level: 2, content: text('Notes') } },
    { op: 'insert-markdown', at: 'end', markdown: `Placeholder for draft ${i}. See [[Workbench ${i}]].` },
  ];
}

/** Batch two: edit, with ops that differ by draft so no two drafts take the same path. */
function edit(i, n) {
  const ops = [
    { op: 'set-text', id: n.para, text: `Draft ${i} is ready for review.` },
    { op: 'patch-block', id: n.callout, patch: { tone: ['warn', 'info', 'success', 'danger'][i % 4] } },
    { op: 'add-item', id: n.list, text: `Return by ${i % 12 + 1} o'clock` },
    { op: 'check-item', id: n.list, item: i % 2, checked: true },
    { op: 'patch-table-cells', id: n.table, shape: shape(true, 2), cells: [{ area: 'body', row: 1, column: 1, content: text(String(i % 9 + 2)) }] },
    { op: 'patch-table-structure', id: n.table, shape: shape(true, 2), action: 'add-row' },
    { op: 'set-link', id: n.ref, from: 'https://example.com/a', to: `https://example.com/products/${i}` },
    { op: 'replace-section', anchor: n.notes, markdown: `Bring a **lamp**. Then read [[Draft ${i + 1}]].\n\n1. Check\n2. Go\n\n\`\`\`txt\nnote ${i}\n\`\`\`` },
  ];
  if (i % 2) ops.push({ op: 'move-item', id: n.list, item: 0, to: 1 });
  if (i % 3 === 0) ops.push({ op: 'insert-after', afterId: n.image, block: { id: `d${i}-rule`, type: 'divider' } });
  if (i % 3 === 1) ops.push({ op: 'move-block', id: n.code, after: n.heading });
  if (i % 4 === 2) ops.push({ op: 'remove-item', id: n.list, item: 2 });
  if (i % 5 === 3) ops.push({ op: 'replace-block', id: n.para, block: { id: n.para, type: 'quote', content: text(`Quote ${i}`) } });
  if (i % 7 === 0) ops.push({ op: 'patch-card-body', id: n.card, content: text(`Body ${i}`) });
  return ops;
}

/** The last tool over draft i, a different one by draft. */
function finish(i, doc) {
  switch (i % 5) {
    case 0: return ['toc', { doc, insert: true }];
    case 1: return ['replace', { doc, old: 'Workbench', new: 'Bench' }];
    case 2: return ['table', { doc, table: `d${i}-table`, op: 'sort', column: 'Qty', numeric: true, desc: true }];
    case 3: return ['upgrade', { doc }];
    default: return ['ids', { doc }];
  }
}

const runs = [];
test(`F04: ${DRAFTS} drafts written through MCP, every one valid; each bad write turned away`, async (t) => {
  // ADR 0014's approved split takes goldens/blocks from 80 goldens to the 46 of the public core and its packs,
  // each its own type. Draft i builds goldens i and i + 50, so either way every golden type is in some draft.
  assert.ok([80, 46].includes(GOLDEN.length), `${GOLDEN.length} goldens: 80 before ADR 0014, 46 after`);
  assert.equal(TYPES.length, GOLDEN.length, `${TYPES.length} golden types`);
  for (let i = 0; i < DRAFTS; i++) {
    const n = names(i);
    const step = (what) => `draft ${i}, ${what}`;
    let doc = await good(await call(...start(i)), step('start'));
    doc = await good(await call('ids', { doc }), step('ids'));
    const built = await call('apply_ops', { doc, ops: build(i, n), diff: i % 2 === 0 });
    doc = await good(built, step('build'));
    assert.equal(built.structuredContent.imported.length, 1, step('build imported'));
    // The golden blocks bring nested blocks without ids. Barkpark's Patch counts two id-less blocks as one
    // repeated id, so a later id-less append would be refused as duplicate_id (target null) for that, not
    // for its own fault: ids again, as an agent would before more edits.
    doc = await good(await call('ids', { doc }), step('ids after build'));
    const edited = await call('apply_ops', { doc, ops: edit(i, n) });
    doc = await good(edited, step('edit'));
    assert.equal(edited.structuredContent.imported.length, 1, step('edit imported'));

    const [label, expect, make] = BAD[i % BAD.length];
    const before = JSON.stringify(doc);
    const why = save(`draft-${i}`, await call(...make(doc, n)));
    assert.equal(why, expect, step(`bad write "${label}"`));
    assert.equal(store.has(`draft-${i}`), false, step(`bad write "${label}" was saved`));
    assert.equal(JSON.stringify(doc), before, step(`bad write "${label}" changed the doc sent`));

    doc = await good(await call('set_doc', { doc, set: { title: `Field draft ${i}`, 'meta.lang': ['en', 'nb', 'sv'][i % 3], 'meta.summary': `Draft ${i}, written through MCP.` }, ...(i % 4 === 0 ? { unset: ['meta.status'] } : {}) }), step('set_doc'));
    const last = await call(...finish(i, doc));
    await good(last, step(finish(i, doc)[0]));
    assert.equal(save(`draft-${i}`, last), undefined, step('save'));
    runs.push({ i, bad: label });
  }
  assert.equal(runs.length, 50);
  assert.equal(store.size, 50);
  t.diagnostic(`${store.size} saved, ${runs.length} bad writes turned away, ${calls} tool calls`);
});

/** Every object under `node`, nested ones too: blocks, list items, inline nodes. */
function* walk(node) {
  if (Array.isArray(node)) for (const item of node) yield* walk(item);
  else if (node && typeof node === 'object') {
    yield node;
    for (const value of Object.values(node)) if (value && typeof value === 'object') yield* walk(value);
  }
}

test('F04: the 50 saved drafts are distinct, valid, round-trip, and hold every block type and feature the journey names', (t) => {
  assert.equal(store.size, DRAFTS, 'the drafts above must all have run');
  const docs = [...store.values()];
  assert.equal(new Set(docs.map((d) => JSON.stringify(d))).size, DRAFTS);
  for (const [name, doc] of store) {
    assert.deepEqual(validate(doc), { ok: true }, name);
    assert.deepEqual(JSON.parse(JSON.stringify(doc)), doc, name);
    assert.ok(typeof doc.title === 'string' && doc.meta?.summary, name);
  }
  const typed = (doc) => [...walk(doc.blocks)].filter((node) => typeof node.type === 'string');
  const seen = new Set(docs.flatMap((d) => typed(d).map((node) => node.type)));
  assert.deepEqual(TYPES.filter((type) => !seen.has(type)), [], 'golden block types no draft holds');
  const nodes = docs.reduce((sum, d) => sum + typed(d).length, 0);
  const invalid = docs.filter((d) => !validate(d).ok).length;
  t.diagnostic(`${docs.length} drafts, ${invalid} invalid, ${nodes} typed blocks and inline nodes of ${seen.size} types, all ${TYPES.length} golden block types`);
  const every = (what, has) => assert.equal(docs.filter((d) => typed(d).some(has)).length, DRAFTS, `drafts with ${what}`);
  every('a bleed image', (b) => b.type === 'image' && b.bleed === true);
  every('a field-ref two inline levels down', (b) => b.type === 'link' && b.children?.[0]?.type === 'strong' && b.children[0].children?.[0]?.type === 'field-ref');
  every('a table with an added row', (b) => b.type === 'table' && b.rows?.length === 3);
  every('a callout', (b) => b.type === 'callout');
  every('a task list with a ticked item', (b) => b.type === 'list' && b.task === true && b.items.some((item) => item.checked === true));
  every('a code block', (b) => b.type === 'code');
  every('a wikilink', (b) => b.type === 'wikilink' && typeof b.target === 'string');
  every('an ordered list from the rewritten section', (b) => b.type === 'list' && b.ordered === true);
});

test('F04: every kind of bad write was tried at least once and turned away', () => {
  assert.equal(runs.length, DRAFTS, 'the drafts above must all have run');
  assert.ok(BAD.length <= DRAFTS);
  assert.deepEqual(new Set(runs.map((r) => r.bad)), new Set(BAD.map(([label]) => label)));
});

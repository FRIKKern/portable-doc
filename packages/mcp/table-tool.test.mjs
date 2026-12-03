// SPDX-License-Identifier: Apache-2.0
// The table MCP tool gives the doc portable-doc table writes, for each op, and refuses as it does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-table-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const t = (value) => [{ type: 'text', value }];
const bold = (value) => [{ type: 'strong', children: [{ type: 'text', value }] }];
const right = (value) => ({ content: t(value), align: 'right' });
const DOC = {
  title: 'Chandlery',
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'What the shop sells.' },
    {
      id: 'prices',
      type: 'table',
      cols: [{}, { type: 'num' }, { type: 'text' }],
      head: [t('Item'), t('Price'), t('Stock')],
      rows: [
        [bold('Rope'), t('12'), right('yes')],
        [t('Anchor'), t('140'), right('no')],
        [t('Buoy'), t('9.5'), right('yes')],
        [t('Chain'), t('n/a'), right('no')],
      ],
    },
    { id: 'small', type: 'table', head: [t('A'), t('B'), t('C')], rows: [[t('1'), t('2'), t('3')]] },
    { id: 'gaps', type: 'table', rows: [[t('x'), t('y')], [[], t(' ')], [t('z'), []]] },
  ],
};

let n = 0;
/** What `portable-doc table <a copy of doc> ...args` prints: the doc, or exit and stderr when it refuses. */
async function cli(doc, ...args) {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = { stdout: '', stderr: '' };
  r.status = await main(['table', file, ...args], { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const call = (args) => callTool({}, 'table', { doc: DOC, ...args });
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('table is a listed, local tool that needs doc, table and op', () => {
  const tool = TOOLS.find((x) => x.name === 'table');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['doc', 'table', 'op']);
  assert.deepEqual(tool.inputSchema.properties.op.enum, ['sort', 'transpose', 'add_column', 'remove_column', 'drop_empty_rows']);
});

test('sort by a num column with numeric and desc gives the same doc as portable-doc table sort --numeric --desc', async () => {
  const reply = await call({ table: 'prices', op: 'sort', column: 'Price', numeric: true, desc: true });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const { doc, table, changed } = reply.structuredContent;
  assert.deepEqual(doc, await cli(DOC, 'prices', 'sort', 'Price', '--numeric', '--desc'));
  assert.deepEqual(doc.blocks[1].rows.map((row) => row[1][0].value), ['140', '12', '9.5', 'n/a']);
  assert.deepEqual(doc.blocks[1].rows[1], DOC.blocks[1].rows[0], 'the bold cell and the aligned cell move whole');
  assert.equal(table, '/blocks/1');
  assert.equal(changed, 'sorted by column 2');
  assert.deepEqual(JSON.parse(reply.content[0].text), reply.structuredContent);
  // The doc sent is left as it was.
  assert.equal(DOC.blocks[1].rows[0][1][0].value, '12');
});

test('transpose, add_column, remove_column and drop_empty_rows match their CLI results, the table named by id, #id or pointer', async () => {
  const pairs = [
    [{ table: 'small', op: 'transpose' }, ['small', 'transpose'], 'transposed'],
    [{ table: '#prices', op: 'add_column', title: 'Notes', after: 2 }, ['prices', 'add-column', 'Notes', '--after', '2'], 'added column 3'],
    [{ table: '/blocks/1', op: 'add_column', title: 'Notes' }, ['/blocks/1', 'add-column', 'Notes'], 'added column 4'],
    [{ table: 'prices', op: 'remove_column', column: 'price' }, ['prices', 'remove-column', 'price'], 'removed column 2'],
    [{ table: 'gaps', op: 'drop_empty_rows' }, ['gaps', 'drop-empty-rows'], 'dropped 1 empty row'],
    [{ table: 'prices', op: 'sort', column: 1 }, ['prices', 'sort', '1'], 'sorted by column 1'],
  ];
  for (const [args, argv, did] of pairs) {
    const reply = await call(args);
    assert.equal(reply.isError, undefined, `${args.op}: ${reply.content[0].text}`);
    assert.deepEqual(reply.structuredContent.doc, await cli(DOC, ...argv), args.op);
    assert.equal(reply.structuredContent.changed, did);
  }
});

test('an unknown column is InvalidParams naming the heads, and a block that is no table or names nothing is refused', async () => {
  await assert.rejects(call({ table: 'prices', op: 'sort', column: 'Cost' }), invalid(/no column "Cost"; its columns are "Item", "Price", "Stock"/));
  await assert.rejects(call({ table: 'prices', op: 'add_column', title: 'Notes', after: 'Cost' }), invalid(/its columns are "Item", "Price", "Stock"/));
  await assert.rejects(call({ table: 'intro', op: 'transpose' }), invalid(/"paragraph" block at \/blocks\/0, not a table/));
  await assert.rejects(call({ table: 'price', op: 'transpose' }), invalid(/no block with id "price"; did you mean "prices"\?/));
  await assert.rejects(call({ table: 'prices', op: 'sort' }), invalid(/sort needs column/));
  await assert.rejects(call({ table: 'prices', op: 'transpose', column: 'Price' }), invalid(/column goes with sort and remove_column, not transpose/));
  await assert.rejects(call({ table: 'prices', op: 'remove_column', column: 'Item', desc: true }), invalid(/desc goes with sort/));
  await assert.rejects(call({ table: 'prices', op: 'add_column' }), invalid(/add_column needs title/));
});

test('a doc that would not validate after the edit is a tool error with the validator errors', async () => {
  const broken = { blocks: [...DOC.blocks, { id: 'deep', type: 'heading', level: 9, text: 'Too deep' }] };
  const reply = await callTool({}, 'table', { doc: broken, table: 'small', op: 'transpose' });
  assert.equal(reply.isError, true);
  assert.match(reply.structuredContent.error, /would not validate/);
  assert.ok(reply.structuredContent.errors.some((e) => e.path.startsWith('/blocks/4')), JSON.stringify(reply.structuredContent.errors));
});

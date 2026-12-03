// The playground's table grid buttons Sort, Transpose and Drop empty rows: each gives the table
// `portable-doc table` gives for the same action, keeps cell marks, and goes through the grid's
// write-back as one change that Undo (the editor putting back the range it replaced) takes back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from '../packages/cli/index.js';
import { explainWith, readCodes } from '../packages/mcp/explain-words.js';
import { setBlock } from './playground/block-form.js';
import { dropEmptyRows, sortByColumn, transpose } from './playground/table-grid.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-table-ops-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const explain = explainWith(readCodes(fs.readFileSync(new URL('../packages/validate/CODES.md', import.meta.url), 'utf8')));
const checkOf = (doc) => {
  const result = validate(doc);
  return result.ok ? [] : explain(result.errors, doc);
};
const t = (value) => [{ type: 'text', value }];
const bold = (value) => [{ type: 'strong', children: [{ type: 'text', value }] }];
const right = (value) => ({ content: t(value), align: 'right' });
const prices = () => ({
  id: 'prices',
  type: 'table',
  cols: [{}, { type: 'num' }],
  head: [t('Item'), t('Price')],
  rows: [
    [bold('Rope'), right('12')],
    [t('Anchor'), right('140')],
    [t('Buoy'), right('9.5')],
    [t('Chain'), right('n/a')],
  ],
});
const docOf = (block) => ({ title: 'Chandlery', blocks: [{ type: 'paragraph', text: 'What the shop sells.' }, block] });

let n = 0;
/** The table `portable-doc table <file> prices ...args` writes for a doc holding `block`. */
async function cli(block, ...args) {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify(docOf(block)));
  let stderr = '';
  const status = await main(['table', file, 'prices', ...args, '--write'], { stdout: () => {}, stderr: (x) => void (stderr += x), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  assert.equal(status, 0, stderr);
  return JSON.parse(fs.readFileSync(file, 'utf8')).blocks[1];
}
const valid = (block) => {
  assert.equal(block.error, undefined, block.error);
  assert.deepEqual(validate(docOf(block)), { ok: true });
  return block;
};

test('sort by a num column: the first click gives table sort --numeric, the second --numeric --desc', async () => {
  const up = valid(sortByColumn(prices(), 1));
  assert.deepEqual(up, await cli(prices(), 'sort', 'Price', '--numeric'));
  const down = valid(sortByColumn(up, 1));
  assert.deepEqual(down, await cli(prices(), 'sort', 'Price', '--numeric', '--desc'));
  assert.deepEqual(down.rows.map((r) => r[0][0].children?.[0].value ?? r[0][0].value), ['Anchor', 'Rope', 'Buoy', 'Chain']);
  assert.deepEqual(down.rows[1][0], bold('Rope'), 'the bold cell keeps its mark');
  assert.deepEqual(down.head, prices().head);
  assert.deepEqual(down.cols, prices().cols);
  assert.deepEqual(sortByColumn(prices(), 2), { error: 'no such column' });
});

test('a text column sorts by text, as table sort does', async () => {
  assert.deepEqual(valid(sortByColumn(prices(), 0)), await cli(prices(), 'sort', 'Item'));
});

test('transpose matches table transpose: the head row becomes the head column, marks kept', async () => {
  const got = valid(transpose(prices()));
  assert.deepEqual(got, await cli(prices(), 'transpose'));
  assert.equal(got.headCol, true);
  assert.deepEqual(got.rows[0][1], bold('Rope'));
});

test('drop empty rows matches table drop-empty-rows, and a table with none is refused', async () => {
  const gaps = prices();
  gaps.rows.splice(1, 0, [[], t(' ')]);
  gaps.rows.push([[], { content: [], align: 'right' }]);
  assert.deepEqual(valid(dropEmptyRows(gaps)), await cli(gaps, 'drop-empty-rows'));
  assert.deepEqual(dropEmptyRows(gaps).rows, prices().rows);
  assert.deepEqual(dropEmptyRows(prices()), { error: 'no body row is empty' });
});

test('each is one change through the write-back that Undo takes back, and a refused one leaves the text and says why', () => {
  const text = JSON.stringify(docOf(prices()), null, 2) + '\n';
  for (const change of [(b) => sortByColumn(b, 1), transpose]) {
    const done = setBlock(text, '/blocks/1', change, checkOf, 'the edit');
    assert.equal(done.error, undefined, done.error);
    assert.notEqual(done.text, text);
    // Undo: the editor puts back what was in the range it replaced.
    const undone = done.text.slice(0, done.start) + text.slice(done.start, done.end) + done.text.slice(done.start + done.replacement.length);
    assert.equal(undone, text);
  }
  const merged = prices();
  merged.spans = [{ row: 0, col: 0, colspan: 2 }];
  const spanText = JSON.stringify(docOf(merged), null, 2) + '\n';
  const refused = setBlock(spanText, '/blocks/1', transpose, checkOf, 'transposing');
  assert.match(refused.error, /^transposing refused: it has merged cells/);
});

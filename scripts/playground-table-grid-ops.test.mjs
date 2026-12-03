// The playground's table grid Sort, Transpose and Drop empty rows: each gives the table portable-doc
// table gives, moves cells whole (a bold cell keeps its mark), goes back through the grid's one-range
// write-back so Undo restores the table, and a table the edits cannot change is refused with why.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from '../packages/cli/index.js';
import { explainWith, readCodes } from '../packages/mcp/explain-words.js';
import { setBlock } from './playground/block-form.js';
import { dropEmptyRows, sortBy, sortsDown, transpose } from './playground/table-grid.js';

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
  cols: [{}, { type: 'num' }, { type: 'text' }],
  head: [t('Item'), t('Price'), t('Stock')],
  rows: [
    [bold('Rope'), t('12'), right('yes')],
    [t('Anchor'), t('140'), right('no')],
    [t('Buoy'), t('9.5'), right('yes')],
    [t('Chain'), t('n/a'), right('no')],
  ],
});
const gaps = () => ({ id: 'gaps', type: 'table', rows: [[t('x'), t('y')], [[], t(' ')], [t('z'), []]] });
const docOf = (block) => ({ title: 'Chandlery', blocks: [{ id: 'intro', type: 'paragraph', text: 'What the shop sells.' }, block] });

let n = 0;
/** The table block portable-doc table prints after `args` on a doc holding `block`. */
async function cli(block, ...args) {
  const file = path.join(tmp, `doc-${n++}.json`);
  fs.writeFileSync(file, JSON.stringify(docOf(block)));
  let out = '';
  const status = await main(['table', file, block.id, ...args], { stdout: (x) => void (out += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  assert.equal(status, 0);
  return JSON.parse(out).blocks[1];
}
const valid = (block) => {
  assert.equal(block.error, undefined, block.error);
  assert.deepEqual(validate(docOf(block)), { ok: true });
  return block;
};

test('Sort by a num column sorts by number as portable-doc table sort --numeric, then --desc on a second click', async () => {
  assert.equal(sortsDown(null, 1), false);
  assert.equal(sortsDown({ c: 1, desc: false }, 1), true);
  assert.equal(sortsDown({ c: 1, desc: true }, 1), false);
  assert.equal(sortsDown({ c: 0, desc: false }, 1), false);
  const up = valid(sortBy(prices(), 1, false));
  assert.deepEqual(up, await cli(prices(), 'sort', 'Price', '--numeric'));
  const down = valid(sortBy(prices(), 1, true));
  assert.deepEqual(down, await cli(prices(), 'sort', 'Price', '--numeric', '--desc'));
  assert.deepEqual(down.rows.map((r) => r[1]), [t('140'), t('12'), t('9.5'), t('n/a')]);
  assert.deepEqual(down.rows[1][0], bold('Rope'), 'the bold cell moves with its row, its mark kept');
  assert.deepEqual(down.head, prices().head);
  assert.deepEqual(down.cols, prices().cols);
  assert.deepEqual(valid(sortBy(prices(), 0, false)), await cli(prices(), 'sort', 'Item'), 'a column not typed num sorts by text');
});

test('Transpose and Drop empty rows give what portable-doc table gives', async () => {
  const flipped = valid(transpose(prices()));
  assert.deepEqual(flipped, await cli(prices(), 'transpose'));
  assert.deepEqual(flipped.rows[0][1], bold('Rope'), 'the bold cell moves whole, its mark kept');
  assert.deepEqual(valid(dropEmptyRows(gaps())), await cli(gaps(), 'drop-empty-rows'));
  assert.deepEqual(dropEmptyRows(prices()), { error: 'no body row is empty' });
});

test('a sort goes back as one change Undo takes back whole, and a table the edits cannot change is refused with why', () => {
  const doc = docOf(prices());
  const text = JSON.stringify(doc, null, 2) + '\n';
  const done = setBlock(text, '/blocks/1', (b) => sortBy(b, 1, true), checkOf, 'sorting by column 2');
  assert.equal(done.error, undefined);
  const want = structuredClone(doc);
  want.blocks[1] = sortBy(prices(), 1, true);
  assert.equal(done.text, JSON.stringify(want, null, 2) + '\n');
  assert.equal(done.text, text.slice(0, done.start) + done.replacement + text.slice(done.end), 'one range replaced');
  const undone = done.text.slice(0, done.start) + text.slice(done.start, done.end) + done.text.slice(done.start + done.replacement.length);
  assert.equal(undone, text);
  assert.deepEqual(JSON.parse(undone).blocks[1], prices());
  const spanned = { ...prices(), spans: [{ row: 0, col: 0, rowspan: 2, colspan: 1 }] };
  const spannedText = JSON.stringify(docOf(spanned), null, 2) + '\n';
  const refused = setBlock(spannedText, '/blocks/1', transpose, checkOf, 'transposing');
  assert.match(refused.error, /merged cells/);
  assert.match(sortBy({ ...prices(), rows: [[t('a')], [t('b'), t('c')]] }, 0).error, /not a grid these edits read/);
});

// terms.js is left out: its one Buffer is in termOrder, which the table edits never call.
test('the table edits the grid bundles import no Node built-in', () => {
  for (const file of ['packages/cli/table-core.js', 'packages/mcp/ops/table.js', 'packages/mcp/ops/inline.js', 'scripts/playground/table-grid.js']) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:|\bBuffer\b|\bprocess\./, file);
  }
});

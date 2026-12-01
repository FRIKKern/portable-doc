import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockSchema } from '@portable-doc/validate';
import { main } from './index.js';
import { fieldsTable, typesTable } from './types-out.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const BLOCKS = blockSchema.definitions.blocks;
// The rows of the table whose header line is `header`, up to the blank line after it.
const rowsUnder = (text, header) => {
  const lines = text.split('\n');
  const start = lines.indexOf(header);
  assert.ok(start >= 0, `no "${header}" table in:\n${text}`);
  const end = lines.indexOf('', start);
  return lines.slice(start + 2, end < 0 ? undefined : end);
};

test('--tier section lists only the types whose x-tier is section, and the aliases of them', async () => {
  const want = Object.keys(BLOCKS).filter((t) => BLOCKS[t]['x-tier'] === 'section').sort();
  assert.ok(want.length > 0, 'the schema has no section-tier type');
  const r = await call(['types', '--tier', 'section', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const list = JSON.parse(r.stdout);
  assert.deepEqual(list.blocks.map((b) => b.type), want);
  for (const a of list.aliases) assert.equal(blockSchema.definitions.aliases[a.type]['x-tier'] ?? BLOCKS[a.aliasOf]['x-tier'], 'section', a.type);
  const text = await call(['types', '--tier=section']);
  assert.equal(text.status, 0, text.stderr);
  for (const t of Object.keys(BLOCKS).filter((t) => BLOCKS[t]['x-tier'] !== 'section')) assert.doesNotMatch(text.stdout, new RegExp(`^  ${t} `, 'm'), t);
});

test('--tier nope exits 2 naming the tiers; --tier with a type, or --markdown with --json or --example, is a usage error', async () => {
  const r = await call(['types', '--tier', 'nope']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /unknown tier "nope"; the tiers are element, widget, section/);
  assert.equal((await call(['types', 'callout', '--tier', 'widget'])).status, 2);
  assert.equal((await call(['types', '--markdown', '--json'])).status, 2);
  assert.equal((await call(['types', 'callout', '--markdown', '--example'])).status, 2);
});

test('--markdown gives a | Type | Tier | table with one row per type, and the aliases after it', async () => {
  const list = JSON.parse((await call(['types', '--json'])).stdout);
  const r = await call(['types', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.startsWith('| Type | Tier |\n|---|---|\n'), r.stdout.slice(0, 80));
  assert.deepEqual(rowsUnder(r.stdout, '| Type | Tier |'), list.blocks.map((b) => `| ${b.type} | ${b.tier ?? 'block'} |`));
  assert.equal(rowsUnder(r.stdout, '| Alias | Stands for |').length, list.aliases.length);
  const section = await call(['types', '--tier', 'section', '--markdown']);
  assert.equal(rowsUnder(section.stdout, '| Type | Tier |').length, Object.values(BLOCKS).filter((d) => d['x-tier'] === 'section').length);
});

test('callout --markdown gives one row per field, required yes or no', async () => {
  const detail = JSON.parse((await call(['types', 'callout', '--json'])).stdout);
  const r = await call(['types', 'callout', '--markdown']);
  assert.equal(r.status, 0, r.stderr);
  const rows = rowsUnder(r.stdout, '| Field | Type | Required | Allowed values and notes |');
  assert.equal(rows.length, detail.fields.length);
  detail.fields.forEach((f, i) => {
    assert.ok(rows[i].startsWith(`| ${f.name} | `), rows[i]);
    assert.match(rows[i], new RegExp(` \\| ${f.required ? 'yes' : 'no'} \\| `), rows[i]);
  });
});

test('a | in a description or a type is escaped, so it cannot break the table', () => {
  const out = fieldsTable({ type: 'x', tier: 'widget', fields: [{ name: 'a', type: 'integer | string', required: true, description: 'left | right\nnext' }] });
  const row = out.split('\n').find((l) => l.startsWith('| a '));
  assert.equal(row, '| a | integer \\| string | yes | left \\| right next |');
  assert.equal(row.replace(/\\\|/g, '').split('|').length, 6);
  assert.match(typesTable({ blocks: [{ type: 'a|b', tier: 'element' }], aliases: [] }), /^\| a\\\|b \| element \|$/m);
});

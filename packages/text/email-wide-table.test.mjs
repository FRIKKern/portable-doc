// The email writer stacks a table wider than four columns: one block per body row, each cell a
// "Header: value" line, in an inline-styled table a mail app shows. A narrow table keeps its grid.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toEmailHtml } from './index.js';

const HEAD = ['Name', 'Role', 'Team', 'City', 'Start', 'Phone'];
const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

test('email writes a 6-column table as Header: value lines per row', () => {
  const out = toEmailHtml([{ type: 'table', head: HEAD, rows: [['Ada', 'Engineer', 'Core', 'Oslo', '2024', '555'], ['Grace', 'Admiral', 'Ops', 'Bergen', '2025', '556']] }]);
  assert.doesNotMatch(out, /<th\b|<thead>/, 'no head row: each value carries its header');
  const rows = [...out.matchAll(/<tr><td style="[^"]*">([\s\S]*?)<\/td><\/tr>/g)].map((m) => m[1]);
  assert.equal(rows.length, 2, 'one block per body row');
  assert.deepEqual(rows[0].split('<br>').map(words), ['Name : Ada', 'Role : Engineer', 'Team : Core', 'City : Oslo', 'Start : 2024', 'Phone : 555']);
  assert.deepEqual(rows[1].split('<br>').map(words), ['Name : Grace', 'Role : Admiral', 'Team : Ops', 'City : Bergen', 'Start : 2025', 'Phone : 556']);
  assert.ok(out.includes('<table role="presentation" style="border-collapse:collapse;width:100%;margin:18px 0"><tbody><tr><td style="'), 'the golden table and cell styles');
  assert.doesNotMatch(out, /\sclass=/);
});

test('a head row marked in the rows labels the values; a head cell link is its words; no head, no labels', () => {
  const link = { type: 'link', href: 'https://example.com', children: ['Site'] };
  const marked = toEmailHtml([{ type: 'table', rows: [{ header: true, cells: ['A', 'B', 'C', 'D', [link]] }, ['1', '2', '3', '4', '5']] }]);
  assert.ok(words(marked).startsWith('A : 1 B : 2'), words(marked));
  assert.ok(words(marked).endsWith('Site : 5'), words(marked));
  assert.doesNotMatch(marked, /<a /);
  const bare = toEmailHtml([{ type: 'table', rows: [['1', '2', '3', '4', '5']] }]);
  assert.equal(words(bare), '1 2 3 4 5');
  assert.doesNotMatch(bare, /<span style="font-weight/);
});

test('a 3-column table, and a 4-column one, keep their grid', () => {
  for (const head of [HEAD.slice(0, 3), HEAD.slice(0, 4)]) {
    const out = toEmailHtml([{ type: 'table', head, rows: [head.map((h) => `${h}1`)] }]);
    assert.equal((out.match(/<th /g) ?? []).length, head.length);
    assert.equal((out.match(/<td /g) ?? []).length, head.length);
    assert.doesNotMatch(out, /<br>/);
  }
});

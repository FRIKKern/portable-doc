// SPDX-License-Identifier: Apache-2.0
// toKanban writes a text run under a code mark as a code span holding its words as they are, as it
// writes a code node: no \{ \} \> and no @{date} inside the backticks, where Markdown shows each backslash.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writer } from './writers/kanban.js';

const write = (content) => writer.format.write({ blocks: [{ type: 'bulletList', task: true, items: [{ content }] }] });
const card = (out) => out.split('\n').find((l) => l.startsWith('- [ ] '));

test('a code-marked run keeps { } > and a date as written', () => {
  const out = write([{ type: 'text', value: 'run ' }, { type: 'text', value: 'f({a}) > 2024-01-02', marks: ['code'] }]);
  assert.equal(card(out), '- [ ] run `f({a}) > 2024-01-02`');
});

test('a code mark given as an object keeps its words too', () => {
  const out = write([{ type: 'text', value: '{x}', marks: [{ type: 'code' }] }]);
  assert.equal(card(out), '- [ ] `{x}`');
});

test('a code-marked run is written as a code node with the same words', () => {
  const value = 'a > {b} 2025-12-31 #tag';
  assert.equal(card(write([{ type: 'text', value, marks: ['code'] }])), card(write([{ type: 'code', value }])));
});

test('plain text around it is still escaped and dated', () => {
  const out = write([{ type: 'text', value: 'due 2024-01-02 {x} ' }, { type: 'text', value: '{y}', marks: ['code'] }]);
  assert.equal(card(out), '- [ ] due @{2024-01-02} \\{x\\} `{y}`');
});

// The writer's own stand-ins (U+E000 to U+E005) inside code stay code's words and pair with nothing outside it.
test('a stand-in inside a code-marked run leaves a later plain date alone', () => {
  for (const mark of ['code', { type: 'code' }]) {
    const out = write([{ type: 'text', value: 'x', marks: [mark] }, { type: 'text', value: ' due 2024-01-02' }]);
    assert.equal(card(out), '- [ ] `x` due @{2024-01-02}');
  }
});

test('a code node keeps each stand-in, and plain text around it is still dated and escaped', () => {
  const value = 'a';
  const out = write([{ type: 'code', value }, { type: 'text', value: ' 2024-01-02 {z}' }]);
  assert.equal(card(out), `- [ ] \`${value}\` @{2024-01-02} \\{z\\}`);
});

test('a stand-in in plain text is still dropped', () => {
  assert.equal(card(write([{ type: 'text', value: 'abc' }])), '- [ ] abc');
});

test("a link's address keeps its stand-ins and pairs with no later date", () => {
  const node = write([{ type: 'link', href: 'https://x.test/', children: ['go'] }, { type: 'text', value: ' 2024-01-02' }]);
  assert.equal(card(node), '- [ ] [go](https://x.test/) @{2024-01-02}');
  const mark = write([{ type: 'text', value: 'go', marks: [{ type: 'link', href: 'https://x.test/a' }] }]);
  assert.equal(card(mark), '- [ ] [go](https://x.test/a)');
});

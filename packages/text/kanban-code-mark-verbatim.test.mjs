// SPDX-License-Identifier: Apache-2.0
// toKanban writes a text run under a code mark as a code span holding its words as they are, as it
// writes a code node: no \{ \} \> and no @{date} inside the backticks, where Markdown shows each backslash.
// Its markers are private-use characters no string in the card holds, so no field's own private-use
// characters (U+E000 to U+E005 among them) are dropped, rewritten or read as a marker.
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

test('a private-use character inside a code-marked run leaves a later plain date alone', () => {
  for (const mark of ['code', { type: 'code' }]) {
    const out = write([{ type: 'text', value: 'x\uE000', marks: [mark] }, { type: 'text', value: ' due 2024-01-02' }]);
    assert.equal(card(out), '- [ ] `x\uE000` due @{2024-01-02}');
  }
});

test('a code node keeps each private-use character, and plain text around it is still dated and escaped', () => {
  const value = '\uE000\uE001\uE002\uE003\uE004\uE005a';
  const out = write([{ type: 'code', value }, { type: 'text', value: ' 2024-01-02 {z}' }]);
  assert.equal(card(out), `- [ ] \`${value}\` @{2024-01-02} \\{z\\}`);
});

test('a private-use character in plain text is kept, and the date beside it still marked', () => {
  assert.equal(card(write([{ type: 'text', value: 'a\uE000b\uE005c 2024-01-02 \uE001' }])), '- [ ] a\uE000b\uE005c @{2024-01-02} \uE001');
});

test("a link's address keeps its private-use characters and pairs with no later date", () => {
  const node = write([{ type: 'link', href: 'https://x.test/\uE000', children: ['go'] }, { type: 'text', value: ' 2024-01-02' }]);
  assert.equal(card(node), '- [ ] [go](https://x.test/\uE000) @{2024-01-02}');
  const mark = write([{ type: 'text', value: 'go', marks: [{ type: 'link', href: 'https://x.test/\uE005a' }] }]);
  assert.equal(card(mark), '- [ ] [go](https://x.test/\uE005a)');
});

test("a chip's text, a wikilink's target and a blockref's anchor keep their private-use characters", () => {
  assert.equal(card(write([{ type: 'chip', text: 'c\uE005a' }])), '- [ ] c\uE005a');
  assert.equal(card(write([{ type: 'blockref', anchor: 'k\uE005b' }])), '- [ ] ^k\uE005b');
  const wiki = card(write([{ type: 'wikilink', target: 'T\uE005a' }]));
  assert.ok(wiki.includes('T\uE005a'), wiki);
  assert.ok(!/[\uE000-\uE004]/.test(wiki), wiki);
});

const EVERY_PRIVATE = (() => {
  const all = [];
  for (const [lo, hi] of [[0xe000, 0xf8ff], [0xf0000, 0xffffd], [0x100000, 0x10fffd]]) for (let cp = lo; cp <= hi; cp++) all.push(String.fromCodePoint(cp));
  return all.join('');
})();

test('a card holding every private-use character keeps its code span whole and still marks its date and braces', () => {
  const out = card(write([{ type: 'code', value: EVERY_PRIVATE }, { type: 'text', value: ' 2024-01-02 {z}' }]));
  assert.equal(out, `- [ ] \`${EVERY_PRIVATE}\` @{2024-01-02} \\{z\\}`);
});

test('a card holding every private-use character, some of them twice and side by side, keeps every field whole', () => {
  // U+E000 to U+E002 twice each, so the least held is U+E003; plain text holds it beside a letter.
  const extra = '\uE000\uE001\uE002';
  const out = card(write([
    { type: 'code', value: `${EVERY_PRIVATE}${extra}` },
    { type: 'text', value: '\uE003a {z} 2024-01-02', marks: [] },
    { type: 'chip', text: '\uE003b' },
  ]));
  assert.equal(out, `- [ ] \`${EVERY_PRIVATE}${extra}\`\uE003a \\{z\\} @{2024-01-02}\uE003b`);
});

test("a code node's words in its old children field are written as they are", () => {
  const out = write([{ type: 'code', children: [{ type: 'text', value: '{x} > 2024-01-02 #tag' }] }]);
  assert.equal(card(out), '- [ ] `{x} > 2024-01-02 #tag`');
});

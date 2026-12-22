// SPDX-License-Identifier: Apache-2.0
// toKanban writes a text run under a code mark as a code span holding its words as they are, as it
// writes a code node: no \{ \} \> and no @{date} inside the backticks, where Markdown shows each backslash.
// A literal marker prefix in any field must survive, even when another field starts with a marker suffix.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { growthOver } from '../../scripts/lib/growth-ratio.mjs';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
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

test('two occurrences of a shared chip cannot form a marker with the next field', () => {
  // The old counter visited the chip once, but the inline writer emits it twice.
  const chip = { type: 'chip', text: '\uE000' };
  const value = EVERY_PRIVATE.slice(1);
  const out = write([{ type: 'code', value }, chip, chip, { type: 'text', value: 'c {x} > 2024-01-02' }]);
  assert.ok(card(out) === `- [ ] \`${value}\`\uE000\uE000c \\{x\\} \\> @{2024-01-02}`, 'the two literal prefixes and c survive');
});

test('repeating every private-use character and a run of braces costs under 6x for 4x input', (t) => {
  const [small, large] = [2, 8];
  const high = Array.from({ length: 1024 }, (_, i) => String.fromCharCode(0xd800 + i));
  const prefixes = [
    ['private', (n) => EVERY_PRIVATE.repeat(n)],
    ['alphabet', (n) => (EVERY_PRIVATE + high.join('')).repeat(n)],
    ['contiguous', (n) => EVERY_PRIVATE.repeat(n) + high.map((c) => c.repeat(n)).join('')],
  ];
  const measure = (n, makePrefix) => {
    const prefix = makePrefix(n);
    const count = 64_000 * n;
    const value = prefix + '{'.repeat(count);
    let out;
    const cpu = threadMicros(() => { out = write([{ type: 'text', value }]); });
    assert.ok(card(out) === `- [ ] ${prefix}${'\\{'.repeat(count)}`, 'the whole card survives with each brace escaped');
    return cpu;
  };
  // Counting private-use characters can dominate CPU even when the intermediate text grows as n².
  // Observe replacement lengths separately, outside the timed runs. The final card alone hides this growth.
  const peak = (n, makePrefix) => {
    const replace = t.mock.method(String.prototype, 'replace');
    try {
      measure(n, makePrefix);
      return replace.mock.calls.reduce((max, { result }) => Math.max(max, result.length), 0);
    } finally {
      replace.mock.restore();
    }
  };
  for (const [label, makePrefix] of prefixes) {
    const ratio = growthOver(6, (n) => measure(n, makePrefix), small, large);
    const before = peak(small, makePrefix);
    const after = peak(large, makePrefix);
    t.diagnostic(`${label}: 4x card took ${ratio.toFixed(2)}x CPU, peak replacement lengths ${before} and ${after}`);
    assert.ok(ratio < 6, `${label}: 4x card took ${ratio.toFixed(2)}x CPU`);
    assert.ok(before > 0 && after > 0 && after < 6 * before, `4x card grew from ${before} to ${after} characters during replacement`);
  }
});

test('a chip keeps its own non-enumerable text', () => {
  const chip = Object.defineProperty({ type: 'chip' }, 'text', { value: 'Review' });
  assert.equal(card(write([chip])), '- [ ] Review');
});

test('two cards sharing a chip keep both copies of its text', () => {
  const chip = { type: 'chip', text: '\uE000c' };
  const items = [{ content: [chip] }, { content: [chip] }];
  const out = writer.format.write({ blocks: [{ type: 'bulletList', task: true, items }] });
  assert.deepEqual(out.split('\n').filter((l) => l.startsWith('- [ ] ')), ['- [ ] \uE000c', '- [ ] \uE000c']);
});

test('lazy read: an unused preview cannot consume a chip’s one text read', () => {
  let reads = 0;
  const chip = Object.defineProperties({ type: 'chip' }, {
    preview: { get() { return this.text; } },
    text: { get() {
      if (++reads > 1) throw new Error('text read twice');
      return 'Review';
    } },
  });
  assert.equal(card(write([chip])), '- [ ] Review');
  assert.equal(reads, 1);
});

test('lazy read: an unrelated metadata proxy is never enumerated', () => {
  const meta = new Proxy({}, { ownKeys() { throw new Error('unexpected metadata walk'); } });
  const items = [{ content: ['Review'], meta }];
  assert.equal(card(writer.format.write({ blocks: [{ type: 'bulletList', task: true, items }] })), '- [ ] Review');
});

test('lazy read: a class-backed chip keeps the text from its prototype getter', () => {
  class Chip {
    type = 'chip';
    get text() { return 'Review'; }
  }
  assert.equal(card(write([new Chip()])), '- [ ] Review');
});

test('lazy read: frozen runs escape literal prefixes without changing their text', () => {
  const run = Object.freeze({ type: 'text', value: '\uE000c {x}' });
  assert.equal(card(write(Object.freeze([run]))), '- [ ] \uE000c \\{x\\}');
  assert.equal(run.value, '\uE000c {x}');
});

test('split text keeps its marks and an unknown inline keeps its label without a content field', () => {
  const run = { type: 'text', value: 'a #tag b ', marks: ['bold'] };
  const other = { type: 'custom', label: '\uE000c' };
  assert.equal(card(write([run, other])), '- [ ] **a** #tag **b** \uE000c');
});

test('ordinary cards inspect only the body alias they consume', () => {
  const inspected = new Set();
  const items = Array.from({ length: 15 }, (_, i) => new Proxy({
    content: [{ type: 'text', value: `Review item ${i} by 2026-03-14 #plan` }],
  }, {
    getOwnPropertyDescriptor(item, key) {
      inspected.add(key);
      return Object.getOwnPropertyDescriptor(item, key);
    },
  }));
  const out = writer.format.write([{ type: 'list', task: true, items }]);
  assert.deepEqual(out.split('\n').filter((s) => s.startsWith('- [ ] ')),
    items.map((_, i) => `- [ ] Review item ${i} by @{2026-03-14} #plan`));
  assert.deepEqual([...inspected], ['content']);
});

test('a checked getter can supply the next item’s content', () => {
  const b = {};
  const items = [{ content: ['A'], get checked() { b.content = ['B']; return false; } }, b];
  const out = writer.format.write([{ type: 'list', task: true, items }]);
  assert.deepEqual(out.split('\n').filter((s) => s.startsWith('- [ ] ')), ['- [ ] A', '- [ ] B']);
});

test('a heading type getter can supply its own content before the body is read', () => {
  const heading = { get type() { this.content = ['Plan']; return 'heading'; } };
  const out = writer.format.write([heading, { type: 'list', task: true, items: ['Review'] }]);
  assert.ok(out.includes('## Plan\n\n- [ ] Review\n'), out);
});

test('ignored blocks require only a type read', () => {
  const ignored = new Proxy({ type: 'paragraph' }, {
    getOwnPropertyDescriptor() { throw new Error('descriptor'); },
  });
  assert.equal(writer.format.write([ignored]), writer.format.write([]));
});

test('a checked getter can replace a later item before it is visited', () => {
  const items = [{ content: ['A'], get checked() { items[1] = 'B'; return false; } }, 'old'];
  const out = writer.format.write([{ type: 'list', task: true, items }]);
  assert.deepEqual(out.split('\n').filter((s) => s.startsWith('- [ ] ')), ['- [ ] A', '- [ ] B']);
});

test('a marker never consumes a surrogate in code or splits a supplementary character', () => {
  const value = EVERY_PRIVATE + '\uD800c\uD801a\uD802b\u{10000}a🎧';
  const out = card(write([{ type: 'code', value }, ' {x} > 2026-03-14']));
  assert.ok(out === `- [ ] \`${value}\` \\{x\\} \\> @{2026-03-14}`, 'code and markers survive');
});

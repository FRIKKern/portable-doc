// A callout colours its card only by a tone COLORS names itself. A tone named like an inherited
// member, such as __proto__ or constructor, used to read Object.prototype: __proto__ wrote "color": {}
// (JSON Canvas wants a string) and constructor took the card's colour slot, so a warning after it was
// left uncoloured.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writer } from './writers/canvas.js';

const t = (value) => ({ type: 'text', value });
const h = (level, words) => ({ type: 'heading', level, content: [t(words)] });
const callout = (tone, words) => ({ type: 'callout', tone, content: [t(words)] });
const colours = (blocks) => JSON.parse(writer.format.print(writer.format.write({ title: 'Board', blocks }, {}))).nodes.filter((n) => n.type === 'text').map((n) => n.color ?? null);

for (const tone of ['__proto__', 'constructor']) {
  test(`a callout with tone ${tone} gives no colour, and a warning after it still colours its card`, () => {
    assert.deepEqual(colours([h(2, 'Odd'), callout(tone, 'Odd tone.')]), [null]);
    assert.deepEqual(colours([h(2, 'Step'), callout(tone, 'Odd tone.'), callout('warning', 'Mind the step.')]), ['2']);
  });
}

test('the named tones keep their colours, in any case', () => {
  assert.deepEqual(colours([h(2, 'A'), callout('Warning', 'a'), h(2, 'B'), callout('tip', 'b'), h(2, 'C'), callout('NOTE', 'c')]), ['2', '4', '5']);
});

test('a later callout is not read once the card has its colour, so a tone with no text form does not stop the board', () => {
  const blocks = [
    { type: 'callout', tone: 'tip', text: 'Hello' },
    { type: 'paragraph', text: 'World', extra: { type: 'callout', tone: { toString: null } } },
  ];
  assert.deepEqual(colours(blocks), ['4']);
});

test('constructor followed by a tone with no text form leaves the colour free for a warning', () => {
  const blocks = [callout('constructor', 'Hello'), callout({ toString: null }, 'World')];
  assert.deepEqual(colours(blocks), [null]);
  assert.deepEqual(colours([...blocks, callout('warning', 'Careful.')]), ['2']);
});

test('an earlier getter can make a later tip enumerable during the colour walk', () => {
  const block = {
    type: 'paragraph', text: 'Hello',
    get extra() { Object.defineProperty(this, 'tip', { enumerable: true }); },
  };
  Object.defineProperty(block, 'tip', { configurable: true, value: callout('tip', 'Review') });
  assert.deepEqual(colours([block]), ['4']);
});

test('a hidden metadata getter is never visited', () => {
  const block = callout('tip', 'Review');
  Object.defineProperty(block, 'meta', { get() { throw new Error('hidden metadata'); } });
  assert.deepEqual(colours([block]), ['4']);
});

test('a self-deleting extra getter still contributes its callout colour', () => {
  const block = {
    type: 'paragraph', text: 'Hello',
    get extra() {
      delete this.extra;
      return callout('tip', 'Review');
    },
  };
  assert.deepEqual(colours([block]), ['4']);
  assert.ok(!Object.hasOwn(block, 'extra'));
});

const chipText = (chip) => writer.format.write([{ type: 'paragraph', content: [chip] }], {}).nodes[0].text;

test('an unused preview getter cannot consume the one read of chip text', () => {
  let reads = 0;
  const chip = Object.defineProperties({ type: 'chip' }, {
    preview: { get() { return this.text; } },
    text: { get() { reads++; return 'Review'; } },
  });
  assert.equal(chipText(chip), 'Review');
  assert.equal(reads, 1);
});

test('Canvas leaves document metadata alone', () => {
  const meta = new Proxy({}, { ownKeys() { throw new Error('unexpected metadata walk'); } });
  assert.equal(writer.format.write({ meta, blocks: [callout('tip', 'Review')] }, {}).nodes[0].color, '4');
});

test('a class-backed chip keeps its prototype text getter', () => {
  class Chip {
    type = 'chip';
    get text() { return 'Review'; }
  }
  assert.equal(chipText(new Chip()), 'Review');
});

test('a convertible tone keeps its colour and a failing tone getter still throws', () => {
  let calls = 0;
  const tone = { toString() { calls++; return 'Tip'; } };
  assert.deepEqual(colours([callout(tone, 'Review')]), ['4']);
  assert.equal(calls, 1);
  const error = new TypeError('tone getter');
  const extra = { type: 'callout', get tone() { throw error; } };
  assert.throws(() => colours([{ type: 'paragraph', text: 'Hello', extra }]), (e) => e === error);
});

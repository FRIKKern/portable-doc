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
  const blocks = [
    callout('constructor', 'Hello'),
    callout({ toString: null }, 'World'),
  ];
  assert.deepEqual(colours(blocks), [null]);
  assert.deepEqual(colours([...blocks, callout('warning', 'Careful.')]), ['2']);
});

test('a nested callout reads its non-enumerable tone getter exactly once', () => {
  let reads = 0;
  const extra = Object.defineProperty({ type: 'callout' }, 'tone', {
    enumerable: false,
    get() {
      if (++reads > 1) throw new Error('tone read twice');
      return 'tip';
    },
  });
  assert.deepEqual(colours([{ type: 'paragraph', text: 'Hello', extra }]), ['4']);
  assert.equal(reads, 1);
});

test('a nested callout ignores an inherited tone and leaves the colour free', () => {
  const extra = Object.create({ tone: 'tip' });
  extra.type = 'callout';
  assert.deepEqual(colours([{ type: 'paragraph', text: 'Hello', extra }, callout('warning', 'Careful.')]), ['2']);
});

test('snapshot: both Canvas walks share one read of an enumerable tone getter', () => {
  let reads = 0;
  const extra = {
    type: 'callout',
    get tone() {
      if (++reads > 1) throw new Error('enumerable tone read twice');
      return 'tip';
    },
  };
  assert.deepEqual(colours([{ type: 'paragraph', text: 'Hello', extra }]), ['4']);
  assert.equal(reads, 1);
});

test('Markdown and Canvas use the same snapshot of the document and its blocks', () => {
  let blocksRead = 0;
  let tonesRead = 0;
  const block = {
    type: 'callout', text: 'Hello',
    get tone() { tonesRead++; return 'warning'; },
  };
  const doc = { get blocks() { blocksRead++; return [block]; } };
  const { nodes } = writer.format.write(doc, {});
  assert.equal(nodes[0].color, '2');
  assert.match(nodes[0].text, /Warning/);
  assert.equal(blocksRead, 1);
  assert.equal(tonesRead, 1);
});

test('lazy read: a self-deleting extra getter still contributes its callout colour', () => {
  const block = {
    type: 'paragraph', text: 'Hello',
    get extra() {
      delete this.extra;
      return { type: 'callout', tone: 'tip' };
    },
  };
  assert.deepEqual(colours([block]), ['4']);
  assert.ok(!Object.hasOwn(block, 'extra'));
});

test('lazy read: Canvas leaves document metadata alone', () => {
  const meta = new Proxy({}, { ownKeys() { throw new Error('unexpected metadata walk'); } });
  const doc = { meta, blocks: [callout('tip', 'Review')] };
  assert.equal(writer.format.write(doc, {}).nodes[0].color, '4');
});

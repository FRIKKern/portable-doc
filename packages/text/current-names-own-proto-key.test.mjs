// currentNames copies each key of a block or inline node as its own, so a key written "__proto__",
// which JSON.parse keeps as an own key, stays a key of the copy: it is not lost, and the copy's
// prototype stays Object.prototype, so nothing in it reads as an inherited field. A ```portabledoc
// fence holding such a block splices it as written, not as a code block of the whole fence.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentNames } from './current-names.js';
import { readMarkdown } from './index.js';

const JSON_BLOCK = '{"type":"paragraph","content":[{"type":"text","value":"a","__proto__":{"y":2}}],"__proto__":{"keep":1}}';

test('a block keeps its own "__proto__" key, and the copy keeps its plain prototype', () => {
  const out = currentNames(JSON.parse(JSON_BLOCK));
  assert.deepEqual(Object.keys(out), ['type', 'content', '__proto__']);
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
  assert.equal(Object.hasOwn(out, '__proto__'), true);
  assert.deepEqual(out['__proto__'], { keep: 1 });
  assert.equal(out.keep, undefined);
  assert.equal(JSON.stringify(out), JSON_BLOCK);
});

test('an inline node keeps its own "__proto__" key too', () => {
  const [node] = currentNames(JSON.parse(JSON_BLOCK)).content;
  assert.equal(Object.getPrototypeOf(node), Object.prototype);
  assert.deepEqual(Object.keys(node), ['type', 'value', '__proto__']);
  assert.equal(node.y, undefined);
});

test('old names still fold beside a "__proto__" key', () => {
  const out = currentNames(JSON.parse('{"type":"heading","text":"Hi","__proto__":{"keep":1}}'));
  assert.equal(JSON.stringify(out), '{"type":"heading","content":[{"type":"text","value":"Hi"}],"__proto__":{"keep":1}}');
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
});

test('a portabledoc fence with a "__proto__" key splices the block as written', () => {
  const r = readMarkdown(`\`\`\`portabledoc\n[${JSON_BLOCK}]\n\`\`\``);
  assert.deepEqual(r.notices, []);
  assert.equal(r.blocks.length, 1);
  assert.equal(r.blocks[0].type, 'paragraph');
  assert.equal(JSON.stringify(r.blocks[0]), JSON_BLOCK);
});

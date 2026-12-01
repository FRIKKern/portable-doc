import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const text = (value) => ({ type: 'text', value });
const para = (id, value) => ({ id, type: 'paragraph', content: [text(value)] });
const DOC = {
  blocks: [
    para('intro-paragraph', 'Intro.'),
    { id: 'todo', type: 'list', task: true, items: [[text('Pack')], [text('Sail')], [text('Moor')]] },
    { id: 'outer', type: 'section', blocks: [para('nested-note', 'Deep.')] },
  ],
};

const refused = async (ops) => {
  const reply = await callTool({}, 'apply_ops', { doc: DOC, ops });
  assert.equal(reply.isError, true);
  return reply.structuredContent.error;
};

test('a refused list-item op keeps invalid_op and says which field is wrong and its range', async () => {
  const cases = [
    [{ op: 'remove-item', id: 'todo', item: 3 }, 'item 3 is past the 3 items of list todo; item counts from 0, so 0 to 2'],
    [{ op: 'move-item', id: 'todo', item: 0, to: 5 }, 'to 5 is past the 3 items of list todo; to counts from 0, so 0 to 2'],
    [{ op: 'move-item', id: 'todo', item: 0, to: -1 }, 'to must be a whole number from 0 to 2'],
    [{ op: 'add-item', id: 'todo', text: 'x', after: 1.5 }, 'after must be a whole number from 0 to 2'],
    [{ op: 'check-item', id: 'todo', item: 0, checked: 'yes' }, 'checked must be true or false, got "yes"'],
    [{ op: 'check-item', id: 'todo', item: 0, checked: true, done: true }, 'check-item takes id, item and checked; got extra field done'],
    [{ op: 'remove-item', id: 'todo' }, 'remove-item takes id and item; missing item'],
  ];
  for (const [op, reason] of cases) assert.deepEqual(await refused([op]), { code: 'invalid_op', op, reason }, op.op);
  const broken = { blocks: [{ id: 'todo', type: 'list', items: 'Pack' }] };
  const reply = await callTool({}, 'apply_ops', { doc: broken, ops: [{ op: 'remove-item', id: 'todo', item: 0 }] });
  assert.equal(reply.structuredContent.error.reason, 'list todo has an items field that is not an array');
});

test('block_not_found gives near, the closest id the doc holds, nested blocks too', async () => {
  const patch = { op: 'patch-block', id: 'intro-paragrap', patch: {} };
  assert.deepEqual(await refused([patch]), { code: 'block_not_found', target: 'intro-paragrap', op: 'patch-block', near: 'intro-paragraph' });
  assert.equal((await refused([{ op: 'set-text', id: 'nested-nte', text: 'x' }])).near, 'nested-note');
  assert.equal((await refused([{ op: 'remove-item', id: 'tdo', item: 0 }])).near, 'todo');
  assert.equal((await refused([{ op: 'insert-after', afterId: 'Outer', block: para('new', 'x') }])).near, 'outer');
});

test('near names an id of the doc as it stands when the op is refused', async () => {
  const error = await refused([{ op: 'remove-block', id: 'outer' }, { op: 'patch-block', id: 'nested-nte', patch: {} }]);
  assert.equal(error.code, 'block_not_found');
  assert.equal(Object.hasOwn(error, 'near'), false);
});

test('an id far from every id gives no near, and remove-block of a missing id still succeeds', async () => {
  assert.deepEqual(await refused([{ op: 'patch-block', id: 'zzzzzz', patch: {} }]), { code: 'block_not_found', target: 'zzzzzz', op: 'patch-block' });
  const reply = await callTool({}, 'apply_ops', { doc: DOC, ops: [{ op: 'remove-block', id: 'intro-paragrap' }] });
  assert.equal(reply.isError, undefined);
  assert.equal(reply.structuredContent.ok, true);
  assert.deepEqual(reply.structuredContent.doc, DOC);
});

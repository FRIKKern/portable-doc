// Each explanation carries fix: the next step portable-doc codes prints for its code, or null.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CODES } from '@portable-doc/validate';
import { codeDetail } from '../cli/commands/codes.js';
import { FIX, explain } from './explain.js';
import { callTool } from './tools.js';

const doc = { blocks: [{ id: 'intro', type: 'paragraph', text: 'First.' }, { id: 'intro', type: 'paragraph', text: 'Second.' }] };
const call = async (name, args) => (await callTool({}, name, args)).structuredContent;

test('explain gives a duplicate id the fix portable-doc codes prints for it', async () => {
  const { errors } = await call('validate', { doc });
  assert.deepEqual(errors.map((e) => e.code), ['duplicate_block_id']);
  const [told] = (await call('explain', { errors, doc })).explanations;
  assert.equal(told.fix, codeDetail('duplicate_block_id').fix);
  assert.match(told.fix, /portable-doc ids/);
  assert.deepEqual(Object.keys(told), ['code', 'path', 'where', 'under', 'text', 'first', 'fix']);
});

test('validate with explain: true carries the same fix', async () => {
  const checked = await call('validate', { doc, explain: true });
  assert.equal(checked.explanations[0].fix, codeDetail('duplicate_block_id').fix);
  assert.deepEqual(checked.explanations, explain(checked.errors, doc));
});

test('every reason code gives a fix that is a string or null', () => {
  for (const code of CODES) {
    const fix = explain([{ code, path: '' }])[0].fix;
    assert.ok(fix === null || (typeof fix === 'string' && fix.length > 0), code);
    assert.equal(fix, codeDetail(code)?.fix ?? null, code);
  }
  assert.deepEqual([...FIX.keys()], [...CODES]);
});

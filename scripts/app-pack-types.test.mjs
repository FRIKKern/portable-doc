// APP_PACK_TYPES names exactly the types Barkpark's split took out of the public format: before the split
// syncs (no spec/core.schema.json) the spec has all of them, and after it none of them. So the list can
// excuse a moved type in another test, and never a typo or a type that is still in the spec.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { readBlockSchema } from '../packages/validate/spec-schema.js';
import { APP_PACK_TYPES, movedOut } from './lib/app-pack-types.mjs';

const schema = readBlockSchema();
const split = fs.existsSync(new URL('../spec/core.schema.json', import.meta.url));
const blocks = Object.keys(schema.definitions.blocks);

test('the list holds the 35 types the split moves out', () => {
  assert.equal(APP_PACK_TYPES.size, 35);
});

test(split ? 'after the split, the spec has none of the moved types' : 'before the split, the spec has every moved type', () => {
  const inSpec = [...APP_PACK_TYPES].filter((type) => blocks.includes(type));
  assert.deepEqual(inSpec, split ? [] : [...APP_PACK_TYPES]);
  assert.equal([...APP_PACK_TYPES].filter((type) => movedOut(type, schema)).length, split ? APP_PACK_TYPES.size : 0);
});

test('movedOut is true only for a listed type the schema does not have', () => {
  const none = { definitions: { blocks: {} } };
  assert.equal(movedOut('embed', none), true);
  assert.equal(movedOut('embd', none), false, 'a typo is not moved');
  assert.equal(movedOut('paragraph', none), false, 'a public type is not moved');
  assert.equal(movedOut('embed', { definitions: { blocks: { embed: {} } } }), false, 'a type the spec has is not moved');
  assert.equal(movedOut('constructor', none), false);
  assert.equal(movedOut('embed', ['paragraph']), true, 'a list of types works as the schema');
  assert.equal(movedOut('embed', new Set(['embed'])), false);
});

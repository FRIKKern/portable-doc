// spec-merge.js folds core and its packs in one pass: the same schema, key for key, at a cost in step with
// the packs, rows and path it is given. Many packs into one group, many allOf rows beside many block rows,
// and a spec path ending in a long run of slashes each cost a square before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { mergeBlockSchema, readBlockSchema } from './spec-merge.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-merge-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Equal values with keys in the same order. */
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const row = (group, type) => ({ if: { properties: { type: { const: type } } }, then: { $ref: `#/definitions/${group}/${type}` } });

test('packs fold into core: definitions sorted by name, rows blocks then aliases by type then the rest, types sorted', () => {
  const core = {
    title: 'core',
    definitions: { blocks: { zeta: { z: 1 }, alpha: { a: 1 } }, inline: { k: 1 } },
    properties: { type: { enum: ['zeta', 'alpha'] } },
    allOf: [{ other: 1 }, row('blocks', 'zeta'), row('aliases', 'old'), row('blocks', 'alpha')],
  };
  const packs = [
    ['a.schema.json', { definitions: { blocks: { mid: { m: 1 } }, aliases: { older: { o: 1 } } }, properties: { type: { enum: ['mid'] } }, allOf: [row('aliases', 'older'), { tail: 1 }, row('blocks', 'mid')] }],
    ['b.schema.json', { definitions: { blocks: { beta: { b: 1 }, '10': { t: 1 } } }, properties: { type: { enum: ['beta', '10'] } } }],
  ];
  same(mergeBlockSchema(core, packs), {
    title: 'core',
    definitions: {
      blocks: { '10': { t: 1 }, alpha: { a: 1 }, beta: { b: 1 }, mid: { m: 1 }, zeta: { z: 1 } },
      inline: { k: 1 },
      aliases: { older: { o: 1 } },
    },
    properties: { type: { enum: ['10', 'alpha', 'beta', 'mid', 'zeta'] } },
    allOf: [row('blocks', 'alpha'), row('blocks', 'mid'), row('blocks', 'zeta'), row('aliases', 'old'), row('aliases', 'older'), { other: 1 }, { tail: 1 }],
  });
  same(core.definitions.blocks, { zeta: { z: 1 }, alpha: { a: 1 } });
});

test('a group a pack touches is sorted even when the pack adds nothing to it; one it does not touch keeps its order', () => {
  const core = { definitions: { blocks: { b: 1, a: 1 }, marks: { y: 1, x: 1 } } };
  same(mergeBlockSchema(core, [['p.schema.json', { definitions: { blocks: {}, extra: { d: 1, c: 1 } } }]]), {
    definitions: { blocks: { a: 1, b: 1 }, marks: { y: 1, x: 1 }, extra: { c: 1, d: 1 } },
    allOf: [],
  });
});

test('refusals name the pack, as before', () => {
  const core = { definitions: { blocks: { a: {} }, inline: 3 } };
  assert.throws(() => mergeBlockSchema(core, [['p.schema.json', { definitions: {} }]]), { message: 'spec/packs/p.schema.json: no definitions.blocks' });
  assert.throws(() => mergeBlockSchema(core, [['p.schema.json', { definitions: { blocks: { a: {} } } }]]), { message: 'spec/packs/p.schema.json: definitions.blocks.a is already defined' });
  assert.throws(() => mergeBlockSchema(core, [['p.schema.json', { definitions: { blocks: {}, inline: {} } }]]), { message: 'spec/packs/p.schema.json: definitions.inline is not an object in core' });
  assert.throws(() => mergeBlockSchema(core, [['q.schema.json', { definitions: { blocks: { constructor: {} } } }]]), { message: 'spec/packs/q.schema.json: definitions.blocks.constructor is a name no definition may have' });
  assert.throws(() => mergeBlockSchema({ definitions: 5 }, [['p.schema.json', { definitions: { blocks: { a: {} } } }]]), TypeError);
  assert.throws(() => mergeBlockSchema({ properties: { type: { enum: ['a'] } } }, [['p.schema.json', { definitions: { blocks: {} }, properties: { type: { enum: ['a'] } } }]]), { message: 'spec/packs/p.schema.json: type "a" is already a block type' });
});

test('readBlockSchema takes a path with trailing slashes and backslashes as the folder itself', () => {
  const dir = path.join(tmp, 'spec');
  fs.mkdirSync(path.join(dir, 'packs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'core.schema.json'), JSON.stringify({ definitions: { blocks: { b: {} } }, allOf: [row('blocks', 'b')] }));
  fs.writeFileSync(path.join(dir, 'packs', 'x.schema.json'), JSON.stringify({ definitions: { blocks: { a: {} } }, allOf: [row('blocks', 'a')] }));
  const want = { definitions: { blocks: { a: {}, b: {} } }, allOf: [row('blocks', 'a'), row('blocks', 'b')] };
  for (const spec of [dir, `${dir}/`, `${dir}//`, `${dir}/\\/`]) same(readBlockSchema(spec), want);
  same(readBlockSchema(new URL(`file://${dir}/`)), want);
});

test('many packs into one group fold in linear time', () => {
  const n = 3000;
  const packs = [];
  for (let i = 0; i < n; i++) packs.push([`p${i}.schema.json`, { definitions: { blocks: { [`t${String(n - i).padStart(5, '0')}`]: {} } } }]);
  const out = underBudget(250, () => mergeBlockSchema({ definitions: {} }, packs));
  const names = Object.keys(out.definitions.blocks);
  assert.equal(names.length, n);
  assert.equal(names[0], 't00001');
  assert.equal(names.at(-1), `t${String(n).padStart(5, '0')}`);
});

test('many allOf rows beside many block rows order in linear time', () => {
  const n = 60000;
  const allOf = [];
  for (let i = 0; i < n; i++) allOf.push({ other: i }, row('blocks', `t${String(n - i).padStart(5, '0')}`));
  const out = underBudget(250, () => mergeBlockSchema({ allOf }, []));
  assert.equal(out.allOf.length, 2 * n);
  same(out.allOf[0], row('blocks', 't00001'));
  same(out.allOf[n - 1], row('blocks', `t${n}`));
  same(out.allOf[n], { other: 0 });
  same(out.allOf.at(-1), { other: n - 1 });
});

test('a spec path ending in a long run of slashes reads in linear time', () => {
  const spec = `${tmp}/nope${'/'.repeat(60000)}x`;
  const error = underBudget(250, () => {
    try {
      readBlockSchema(spec);
    } catch (e) {
      return e;
    }
    return null;
  });
  assert.ok(['ENAMETOOLONG', 'ENOENT'].includes(error?.code), String(error));
});

test('core groups that share one object part at the first touch, as a sort each touch parted them', () => {
  const shared = {};
  const out = mergeBlockSchema({ definitions: { blocks: shared, aliases: shared } }, [['p.schema.json', { definitions: { blocks: {}, aliases: { x: {} } } }]]);
  same(out.definitions, { blocks: {}, aliases: { x: {} } });
  assert.notEqual(out.definitions.blocks, out.definitions.aliases);
  const kept = { a: 1 };
  const many = mergeBlockSchema({ definitions: { blocks: kept, marks: kept } }, [
    ['p.schema.json', { definitions: { blocks: { c: 1 } } }],
    ['q.schema.json', { definitions: { blocks: { b: 1 } } }],
  ]);
  same(many.definitions, { blocks: { a: 1, b: 1, c: 1 }, marks: { a: 1, c: 1 } });
});

test('a spec URL with a long query and fragment reads its packs in linear time', () => {
  const dir = path.join(tmp, 'long-url');
  fs.mkdirSync(path.join(dir, 'packs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'core.schema.json'), JSON.stringify({ definitions: { blocks: {} } }));
  const n = 400;
  for (let i = 0; i < n; i++) fs.writeFileSync(path.join(dir, 'packs', `p${String(i).padStart(3, '0')}.schema.json`), JSON.stringify({ definitions: { blocks: { [`t${i}`]: {} } } }));
  const spec = new URL(`file://${dir}/?${'q'.repeat(2_000_000)}#${'x'.repeat(2_000_000)}`);
  const out = underBudget(250, () => readBlockSchema(spec));
  assert.equal(Object.keys(out.definitions.blocks).length, n);
  same(readBlockSchema(new URL(`file://${dir}/`)), out);
});

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { baseline, exits, load, matrix, trace, traces } from './lib/url-userinfo-baseline.mjs';
import { casesFor, destinations, overlaps, passwords, prefixes, punctuation, regressions, sweep, verdicts } from './lib/url-userinfo-cases.mjs';

// The fixture supplies the owners. Old masks may already cross a boundary.
function verify(before, after, owners) {
  const covers = (spans, i) => spans.some(([a, b]) => a <= i && i < b);
  for (const [a, b] of before) for (let i = a; i < b; i++) assert.ok(covers(after, i), 'I1');
  for (const [a, b] of after) {
    let owner;
    for (let i = a; i < b; i++) {
      if (covers(before, i)) owner = undefined;
      else {
        owner ??= owners.find(([x, y]) => x <= i && i < y);
        assert.ok(owner && i < owner[1], 'I2');
      }
    }
  }
}

let comparisons = 0;
await test('replay the pinned URL masks at every exit and reproduce all six review rounds', async (t) => {
  const [old, live] = await Promise.all([baseline(t), load()]);
  for (const group of [passwords, destinations, overlaps, regressions, prefixes, punctuation]) assert.ok(group.length);
  assert.throws(() => casesFor('synthetic', []), /no destinations/);
  assert.throws(() => trace('ababa', '(hidden)b(hidden)'), /ababa/);
  assert.deepEqual(trace('🥝p@h', '🥝(hidden)@h').hidden, [[2, 3]]);
  const owners = [[0, 3], [4, 7]];
  verify([[1, 2]], [[0, 3], [4, 7]], owners);
  assert.throws(() => verify([[1, 2]], [], owners), /I1/);
  assert.throws(() => verify([[1, 2]], [[1, 5]], owners), /I2/);

  function compare(before, current, fixture) {
    assert.deepEqual(current, before);
    const gaps = [];
    for (const [key, { source, shown, target, hidden }] of Object.entries(traces(before))) {
      assert.equal(typeof target, 'string');
      if (fixture) {
        const offset = source.length - fixture.row[0].length;
        assert.ok(source.endsWith(fixture.row[0]));
        verify(hidden, trace(source, target).hidden, fixture.owners.map(([a, b]) => [a + offset, b + offset]));
      }
      if (key === 'shared') {
        for (const api of [old, live]) assert.deepEqual(api.urlPasswords(source).map(({ start, end }) => [start, end]), hidden);
      }
      if (shown !== target) gaps.push(key);
      comparisons++;
    }
    return gaps.join(' ');
  }

  function check(row, fixture, hash) {
    const before = matrix(old, row);
    hash?.update(JSON.stringify(before));
    assert.equal(Object.keys(before).join(' '), row[2] === undefined ? 'raw' : 'raw postman shell command bare environment shared');
    return compare(before, matrix(live, row), fixture);
  }
  const table = [...passwords.flatMap((p) => casesFor(p)), ...overlaps, ...regressions];
  for (const [name, rows, count, gaps, digest] of [
    ['table', table, 209, 168, 'b5cf3ac50738e861b4dba95fe5e7c8f7ba0020736f604586a42b50cf45c167d0'],
    ['sweep', [...sweep()], 5314, 3315, '13ab17cb1082c111a0f7efc8028a47985ee73359229bdaec6a1700596cce45d7'],
  ]) {
    const inputs = rows.map(([input]) => input);
    assert.equal(new Set(inputs).size, count);
    const hash = createHash('sha256'); // Inputs, routes, original bytes and historical targets, in #3653 order.
    assert.equal(rows.filter((row) => check(row, undefined, hash)).length, gaps);
    assert.equal(hash.digest('hex'), digest);
    t.diagnostic(`#3653 ${name}: ${count - gaps} exact matches, ${gaps} differences from historical targets`);
  }
  for (const v of verdicts) assert.equal(check(v.row, v), v.gaps, `round ${v.round} ${v.row[0]}`);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 'stopgap'].map(r => verdicts.filter(v => v.round === r).length), [4, 3, 4, 4, 6, 2, 1]);
  const fields = exits(old);
  const names = [
    'collection',
    ...['formdata', 'urlencoded', 'raw'].flatMap(mode => ['path', 'query', 'variable', 'header', 'body'].map(k => mode + '.' + k)),
    'folder', 'heading', 'assembled', 'response', 'documentation', 'href', 'options', 'exec', 'env',
    'crontab', 'job', 'dockerfile', 'dotenv', 'make', 'just', 'openapi', 'jwt',
    ...['cli', 'mcp'].flatMap(mode => ['key', 'meta', 'text', 'code', 'address', 'removed'].map(k => mode + '.' + k)),
  ];
  assert.deepEqual(Object.keys(fields), names);
  assert.equal(compare(fields, exits(live)), '');
  const gapCount = verdicts.filter(v => v.gaps).length;
  t.diagnostic(`Fixed cases including the stopgap and three round-six probes: ${gapCount} gaps, ${verdicts.length + 3 - gapCount} passing`);
});
// Outside the test so a skipped run cannot pass.
assert.equal(comparisons, 1439 + 13216 + 132 + 45, 'URL baseline skipped or incomplete');

// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { completeProbes, diagnose, requireInvariant } from './lib/url-mask-diagnostics.mjs';
import { runProbes } from './lib/url-mask-child.mjs';
import { casesFor, destinations, history, overlaps, passwords, prefixes, punctuation, regressions, sweep, verdicts } from './lib/url-userinfo-cases.mjs';

const covers = (spans, i) => spans.some(([a, b]) => a <= i && i < b);
function verifyI1(before, after) {
  for (const [a, b] of before) for (let i = a; i < b; i++) requireInvariant(covers(after, i), 'I1');
}

// The fixture supplies the owners. Old masks may already cross a boundary.
function verify(before, after, owners) {
  verifyI1(before, after);
  for (const [a, b] of after) {
    let owner;
    for (let i = a; i < b; i++) {
      if (covers(before, i)) owner = undefined;
      else {
        owner ??= owners.find(([x, y]) => x <= i && i < y);
        requireInvariant(owner && i < owner[1], 'I2');
      }
    }
  }
}

// Parse the restricted #3653 fixture language independently. Its leaves
// are https URLs with fixed query names, two list delimiters and one JDBC
// case. The renderer and target bytes do not participate in ownership.
function fixtureOwners(source) {
  if (source.startsWith('password=')) return [[9, source.length]];
  const owners = [];
  for (const item of source.matchAll(/(?:^|[,|](?=https:\/\/))(.+?)(?=[,|]https:\/\/|$)/g)) {
    const word = item[1], base = item.index + item[0].length - word.length;
    const field = /[?&#;](?:password|access_token|token)=/i.exec(word);
    if (field) {
      const start = field.index + field[0].length;
      const end = word.slice(start).search(/[&#;]/);
      owners.push([base + start, base + (end < 0 ? word.length : start + end)]);
      continue;
    }
    const url = word.indexOf('://', word.includes('redirect=') ? word.indexOf('redirect=') : 0);
    if (url < 0) continue;
    const head = word.slice(url + 3).split(/\?(?:to|x|next)=|&(?:mail|other)=/, 1)[0];
    const at = head.lastIndexOf('@');
    if (at < 1) continue;
    const colon = head.slice(0, at).indexOf(':');
    owners.push([base + url + 3 + colon + 1, base + url + 3 + at]);
  }
  return owners;
}

let comparisons = 0, counts = 0;
const title = 'replay the pinned URL masks at every exit and reproduce all six review rounds';
async function replay(t) {
  const { assertCheckout, baseline, exits, historicalOutputs, independent, load, matrix, trace, traces } =
    await import('./lib/url-userinfo-baseline.mjs');
  // #3666 tree. Require both the historical exit and the immediate parent.
  const [old, parent, live] = await Promise.all([baseline(t), baseline(t, '758d18c9af34000fba7643858964dbd7f65c3579'), load()]);
  independent(parent, live);
  independent(old, parent);
  assertCheckout(live);
  independent(old, live);
  for (const group of [passwords, destinations, overlaps, regressions, prefixes, punctuation]) assert.ok(group.length);
  assert.throws(() => casesFor('synthetic', []), /no destinations/);
  assert.throws(() => trace('ababa', '(hidden)b(hidden)'), /expected one partition/);
  assert.deepEqual(trace('🥝p@h', '🥝(hidden)@h').hidden, [[2, 3]]);
  const owners = [[0, 3], [4, 7]];
  verify([[1, 2]], [[0, 3], [4, 7]], owners);
  assert.throws(() => verify([[1, 2]], [], owners), /I1/);
  assert.throws(() => verify([[1, 2]], [[1, 5]], owners), /I2/);

  // Stopgap: the archive stays frozen. Pin only the additional Postman
  // substitutions. Every other output (including counts) must stay identical.
  function compare(before, current, fixture, delta, index) {
    const expected = { ...before };
    let changed = false;
    const gaps = [];
    for (const [key, { source, shown, target, hidden, hiddenCount }] of Object.entries(traces(before))) {
      assert.equal(typeof target, 'string');
      if (fixture) {
        const offset = source.length - fixture.row[0].length;
        assert.ok(source.endsWith(fixture.row[0]));
        verify(hidden, trace(source, target).hidden, fixture.owners.map(([a, b]) => [a + offset, b + offset]));
      }
      if (key === 'shared') {
        for (const api of [old, parent]) assert.deepEqual(api.urlPasswords(source).map(({ start, end }) => [start, end]), hidden);
      }
      let actual = shown;
      if (['raw', 'postman', 'header', 'variable'].includes(key) && current[key][1] !== shown) {
        actual = current[key][1];
        assert.notEqual(shown, target, 'a passing row changed');
        if (!delta) assert.equal(actual, target);
        const after = trace(source, actual);
        verifyI1(hidden, after.hidden);
        expected[key] = [source, actual, target];
        changed = true;
      }
      if (actual !== target) gaps.push(key);
      comparisons++;
      if (hiddenCount !== undefined) counts++;
    }
    assert.deepEqual(current, expected);
    if (changed) delta?.update(JSON.stringify([index, current]));
    return gaps.join(' ');
  }

  // The old matrix already spells out the new shared output on every
  // activated row. Keep historical targets that contradict outer field
  // ownership or port handling as evidence, never as activation criteria.
  const changed = { table: 0, sweep: 0, verdict: 0, history: 0 };
  // Shared exits in the #3659 strict-terminator gap list that now hit
  // their literal shared targets. Their raw/Postman exits stay pinned.
  const closed = {
    table: new Set([84, 85, 92, 93, ...Array.from({ length: 16 }, (_, i) => i + 97), 172, 173, 194]),
    sweep: new Set([106, 460, 464, 465, 474, 478, 479, 488, 492, 493]),
  };
  const unchanged = { table: [68, 69, 76, 77, 140], sweep: [70, 86, 912, 926, 940, 968] };
  function activate(group, index, previous, current, fixture) {
    const expected = { ...previous };
    if (previous.shared) {
      const [source, shown, target] = previous.shared;
      let next = unchanged[group]?.includes(index) ? shown : target;
      if (group === 'history') {
        next = index === 13 ? 'password=(hidden)' : [6, 7, 8, 9, 10, 11, 12, 27].includes(index) ? target : shown;
      }
      const before = traces(previous).shared.hidden;
      const after = next === shown ? before : trace(source, next).hidden;
      const actual = live.urlPasswords(source).map(({ start, end }) => [start, end]);
      verify(before, actual, fixture?.owners ?? fixtureOwners(source));
      assert.deepEqual(actual, after);
      expected.shared = [source, next, target];
      if (next !== shown) {
        changed[group]++;
        closed[group]?.delete(index);
      }
    }
    assert.deepEqual(current, expected);
  }
  function check(row, fixture, hash, delta, index, group = 'verdict') {
    const before = matrix(old, row);
    hash?.update(JSON.stringify(before));
    assert.equal(Object.keys(before).join(' '), row[2] === undefined ? 'raw' : 'raw postman shell command bare environment shared');
    const previous = matrix(parent, row);
    const gaps = compare(before, previous, fixture, delta, index);
    const current = matrix(live, row);
    activate(group, index, previous, current, fixture);
    if (!fixture) return gaps;
    assert.equal(gaps, fixture.parentGaps);
    return Object.entries(traces(current)).filter(([, exit]) => exit.shown !== exit.target).map(([key]) => key).join(' ');
  }
  const table = diagnose('fixed table', () => [...passwords.flatMap((p) => casesFor(p)), ...overlaps, ...regressions]);
  // KNOWN GAPS for the redesign. In these unquoted form/query values
  // ;more= starts a sibling. The historical target treats it as password
  // text instead. Keep that target and count all six raw exits as gaps.
  const generated = diagnose('fixed sweep', () => [...sweep()]);
  const siblingGaps = [310, 311, 314, 534, 535, 538];
  for (const n of siblingGaps) diagnose('sibling row ' + n, () => {
    const [input, shown, target] = matrix(live, generated[n - 1]).raw;
    assert.ok(input.includes('@TAIL;more=abc9@host/x'));
    assert.ok(shown.includes('(hidden)@TAIL;more=abc9@host/x'));
    assert.notEqual(shown, target);
  });
  t.diagnostic('KNOWN GAPS for sibling fields in #3653 sweep rows ' + siblingGaps.join(', '));
  for (const [name, rows, count, gaps, digest, additions] of [
    ['table', table, 209, 157, 'f424dd8b8c032264fb1470c727b76bfb3a763a44f1e4f05fb4fdef82d1531540', '407448ff9d69d8e419c57bd78da3f313fbbb24ffc1f596b25150af14507f30e7'],
    ['sweep', generated, 5314, 3052, '9365f0e56b1b0ab7e7a7765b418689bb1ce794cec2e8462df755440f2786abc3', 'f3e67911d42f2c7f75bf4d4c0f409d17980bfa3bdebef1422473ee3c3871b95d'],
  ]) {
    const inputs = rows.map(([input]) => input);
    assert.equal(new Set(inputs).size, count);
    const hash = createHash('sha256'); // Inputs, routes, original bytes, counts and historical targets, in #3653 order.
    const delta = createHash('sha256');
    assert.equal(rows.filter((row, i) => diagnose(name + ' row ' + (i + 1), () => check(row, undefined, hash, delta, i + 1, name))).length, gaps);
    assert.equal(delta.digest('hex'), additions);
    assert.equal(hash.digest('hex'), digest);
    t.diagnostic(`#3653 ${name}: ${count - gaps} exact matches, ${gaps} differences from historical targets`);
  }
  for (const [i, v] of verdicts.entries())
    diagnose('verdict row ' + (i + 1), () => assert.equal(check(v.row, v), v.gaps));
  assert.deepEqual([1, 2, 3, 4, 5, 6, 'stopgap'].map(r => verdicts.filter(v => v.round === r).length), [5, 3, 4, 4, 6, 2, 1]);
  // The archived expectations include superseded rules. Keep their differences
  // separate from the gaps against the approved targets above.
  let historyIndex = 0;
  const historyHash = createHash('sha256');
  for (const [round, size, differences] of [[0, 13, 10], [2, 15, 14], [3, 1, 0], [6, 8, 0]]) {
    const rows = history.filter(([r]) => r === round);
    assert.equal(rows.length, size);
    const changed = rows.filter((row, i) => diagnose(`history round ${round} row ${i + 1}`, () => {
      const before = historicalOutputs(old, row);
      historyHash.update(JSON.stringify([round, before]));
      const previous = historicalOutputs(parent, row);
      activate('history', ++historyIndex, previous, historicalOutputs(live, row));
      return compare(before, previous);
    }));
    assert.equal(changed.length, differences);
  }
  assert.equal(closed.table.size + closed.sweep.size, 0, 'missing #3659 shared flips');
  assert.deepEqual(changed, { table: 70, sweep: 325, verdict: 6, history: 9 });
  assert.equal(historyHash.digest('hex'), '75f37ae119d87356db86fc8ab9fc1ef9d829a9afa510fc361054efdcfbaa868a');
  const fields = diagnose('archived fields', () => exits(old));
  const names = [
    'collection',
    ...['formdata', 'urlencoded', 'raw'].flatMap(mode => ['path', 'query', 'variable', 'header', 'body'].map(k => mode + '.' + k)),
    'folder', 'heading', 'assembled', 'response', 'documentation', 'href', 'options', 'exec', 'env',
    'crontab', 'job', 'dockerfile', 'dotenv', 'make', 'just', 'openapi', 'jwt',
    ...['cli', 'mcp'].flatMap(mode => ['key', 'meta', 'text', 'code', 'address', 'removed'].map(k => mode + '.' + k)),
  ];
  assert.deepEqual(Object.keys(fields), names);
  diagnose('live fields', () => assert.equal(compare(fields, exits(live)), ''));
  t.diagnostic(`${comparisons} output comparisons including ${counts} shell counts`);
  const gapCount = verdicts.filter(v => v.gaps).length;
  t.diagnostic(`Fixed cases including the stopgap and three round-six probes: ${gapCount} gaps, ${verdicts.length + 3 - gapCount} passing`);
}

if (process.argv.includes('--mask-worker')) {
  await test(title, replay);
  assert.equal(comparisons, 1439 + 13216 + 139 + 43 + 45, 'URL baseline skipped or incomplete');
  assert.equal(counts, 615 + 3951 + 57 + 11 + 1, 'missing shell counts');
  completeProbes();
} else {
  let ran = false;
  await test(title, t => {
    runProbes(new URL(import.meta.url));
    t.diagnostic('410 shared changes (70 table, 325 sweep, 6 verdict, 9 history), 14,882 comparisons including 4,635 shell counts, 209 table and 5,314 sweep inputs');
    ran = true;
  });
  assert.ok(ran, 'skipped baseline');
}

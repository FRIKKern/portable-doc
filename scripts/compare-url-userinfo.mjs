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

let comparisons = 0, counts = 0;
const title = 'replay the pinned URL masks at every exit and reproduce all six review rounds';
async function replay(t) {
  const { assertCheckout, baseline, exits, historicalOutputs, independent, load, matrix, trace, traces } =
    await import('./lib/url-userinfo-baseline.mjs');
  // #3681 squash on main. Require both the historical exit and the immediate parent.
  const [old, parent, shared, live] = await Promise.all([baseline(t), baseline(t, '8e5f81c74b1db7f93ea3aadb1ade9ea25da17967'), baseline(t, '2990ddbc62ab4fcbfba4b77f3ac1ae2ad7593fb8'), load()]);
  independent(parent, shared);
  independent(shared, live);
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

  // The same overlap occurs in the fixed table and verdict 15. Plant
  // the query owner in the fixture. No other row admits a new span.
  const changed = { table: 0, sweep: 0, verdict: 0, history: 0 };
  function activate(group, index, previous, current) {
    const expected = { ...previous };
    if (previous.shared) {
      const [source, shown, target] = previous.shared;
      const overlap = (group === 'table' && index === 204) || (group === 'verdict' && index === 15);
      const next = overlap ? 'https://u:(hidden)' : shown;
      const owners = [];
      if (overlap) {
        assert.equal(source, 'https://u:p@h?token=abc?x=1@Synth9');
        owners.push(['https://u:p@h?token='.length, source.length]);
        assert.equal(next, target);
      }
      const before = traces(previous).shared.hidden;
      const after = next === shown ? before : trace(source, next).hidden;
      // This step ends at the pinned shared revision. The live spans are checked in pairTail.
      const actual = shared.urlPasswords(source).map(({ start, end }) => [start, end]);
      verify(before, actual, owners);
      assert.deepEqual(actual, after);
      expected.shared = [source, next, target];
      if (next !== shown) {
        changed[group]++;
      }
    }
    assert.deepEqual(current, expected);
  }
  // PR 6. Source ranges come from fixed #3653 grammar productions.
  // No other row may change, including counts and the DB= wrapper.
  const shellChanges = { table: 0, sweep: 0, verdict: 0, history: 0 };
  const tails = new Set([320, ...prefixes.flatMap((_, i) => [1076 + 200 * i, 1204 + 200 * i])]);
  assert.equal(tails.size, 43);
  // JSON URL passwords with a legacy mask ending at the first @.
  // The fixture supplies the username, the final host and both bounds.
  const jsonRows = new Set(prefixes.flatMap((_, i) => [1145 + 200 * i, 1205 + 200 * i]));
  let jsonChanges = 0;
  function shell(group, i, previous, current) {
    const expected = { ...previous };
    if (group === 'sweep' && jsonRows.has(i)) {
      const [source, prior, target] = previous.raw;
      const left = '{"url":"https://team&ci:';
      const right = '@host/x","mail":"a@b"}';
      assert.ok(source.startsWith(left) && source.endsWith(right));
      const next = '{"url":"https://(hidden)' + right;
      assert.notEqual(prior, next);
      verify(trace(source, prior).hidden, trace(source, next).hidden, [[left.length, source.length - right.length]]);
      expected.raw = [source, next, target];
      jsonChanges++;
    }
    const query = (group === 'verdict' && i === 15) || (group === 'table' && i === 204);
    const table = group === 'table' && [153, 154, 155, 156, 157, 159, 160].includes(i);
    const tail = (group === 'sweep' && tails.has(i)) || (group === 'history' && [4, 5].includes(i));
    for (const [route, prefix] of [['shell', ''], ['command', 'curl --url '], ['bare', 'curl ']]) {
      // The command allowlist excludes # in table 155 and & in team&ci.
      if (route !== 'shell' && ((group === 'table' && i === 155) ||
          (group === 'sweep' && (i === 2148 || (i >= 1204 && i <= 5204 && (i - 1204) % 200 === 0))))) continue;
      const adjacent = group === 'sweep' && route === 'bare' && [2020, 2076].includes(i);
      if (!previous[route] || !(query || table || tail || adjacent)) continue;
      const [source, prior, target] = previous[route];
      const raw = source.slice(prefix.length);
      const start = prefix.length + raw.indexOf(':', 8) + 1;
      const end = table ? prefix.length + 15 : source.lastIndexOf('@');
      const owners = query ? [[prefix.length + 20, source.length]] : [[start, end]];
      let next = target;
      if (query) next = prefix + 'https://(hidden)@h?token=(hidden)';
      if (table) {
        const suffix = ['host/x=y', 'host?to=a@b', 'host#ref@x', 'host//(hidden)@x?to=a@b',
          'host:8443/a@b?to=c@d', null, 'host/x', 'host'][i - 153];
        next = prefix + 'https://(hidden)@' + suffix;
      }
      if (adjacent) {
        // Two opaque markers touch. Their union has one unique partition.
        const visible = i === 2020 ? 'u:' : '';
        next = 'curl https://' + visible + '(hidden)(hidden)';
      }
      const actual = current[route][1];
      const shown = actual.text ?? actual;
      const before = trace(source, prior.text ?? prior).hidden;
      assert.equal(shown, next);
      assert.notEqual(shown, prior.text ?? prior);
      const after = trace(source, adjacent ? shown.replace('(hidden)(hidden)', '(hidden)') : shown).hidden;
      verify(before, after, owners);
      expected[route] = [source, route === 'shell' ? next : { text: next, hidden: prior.hidden }, target];
      shellChanges[group]++;
    }
    assert.deepEqual(current, expected);
  }
  // A secret pair that starts inside a user:password span and runs past it (https://u:ab@h;password=x@Synth9) is
  // hidden to its end, or to the | or , before the next URL. Only these rows change, only at the shared exit, and
  // each only to its historical target. The pair's value owns every newly hidden character.
  const pairTailRows = {
    table: [193, 194, 195],
    sweep: [5208, 5212, 5216, 5220, 5224, 5228, ...Array.from({ length: 12 }, (_, k) => 5256 + 4 * k)],
    verdict: [],
    history: [7, 8, 9, 10, 11, 12],
  };
  const pairTails = { table: 0, sweep: 0, verdict: 0, history: 0 };
  function pairTail(group, i, previous, current) {
    if (!previous.shared) return previous;
    const [source, prior, target] = previous.shared;
    const before = traces({ shared: previous.shared }).shared.hidden;
    const actual = live.urlPasswords(source).map(({ start, end }) => [start, end]);
    if (!pairTailRows[group].includes(i)) {
      verify(before, actual, []);
      assert.deepEqual(actual, before);
      return previous;
    }
    const next = current.shared[1];
    assert.notEqual(next, prior);
    assert.equal(next, target);
    const value = source.indexOf('=') + 1;
    assert.match(source.slice(value), /^[^&;#\s"'`<>\\]+$/);
    verify(before, actual, [[value, source.length]]);
    assert.deepEqual(actual, trace(source, next).hidden);
    pairTails[group]++;
    return { ...previous, shared: [source, next, target] };
  }
  function check(row, fixture, hash, delta, index, group = 'verdict') {
    const before = matrix(old, row);
    hash?.update(JSON.stringify(before));
    assert.equal(Object.keys(before).join(' '), row[2] === undefined ? 'raw' : 'raw postman shell command bare environment shared');
    const previous = matrix(parent, row);
    const gaps = compare(before, previous, fixture, delta, index);
    const current = matrix(live, row);
    const prior = matrix(shared, row);
    activate(group, index, previous, prior);
    shell(group, index, pairTail(group, index, prior, current), current);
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
    diagnose('verdict row ' + (i + 1), () => assert.equal(check(v.row, v, undefined, undefined, i + 1), v.gaps));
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
      const prior = historicalOutputs(shared, row);
      activate('history', ++historyIndex, previous, prior);
      const current = historicalOutputs(live, row);
      shell('history', historyIndex, pairTail('history', historyIndex, prior, current), current);
      return compare(before, previous);
    }));
    assert.equal(changed.length, differences);
  }
  assert.equal(jsonChanges, 42);
  assert.deepEqual(shellChanges, { table: 22, sweep: 88, verdict: 3, history: 4 });
  assert.deepEqual(changed, { table: 1, sweep: 0, verdict: 1, history: 0 });
  assert.deepEqual(pairTails, { table: 3, sweep: 18, verdict: 0, history: 6 });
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
    t.diagnostic('42 JSON changes, 117 shell changes, 2 shared changes (table 204 and verdict 15) and 27 pair tails, 14,882 comparisons including 4,635 shell counts, 209 table and 5,314 sweep inputs');
    ran = true;
  });
  assert.ok(ran, 'skipped baseline');
}

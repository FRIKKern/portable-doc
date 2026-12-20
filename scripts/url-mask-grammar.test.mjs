// SPDX-License-Identifier: Apache-2.0
// PR 2: check generated expectations and the current exits separately.
// No new reader runs yet. Parent gaps are explicit, never exemptions from replay.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { diagnose, EmptyGrammar, OutputMismatch, reduce } from './lib/url-mask-diagnostics.mjs';
import { assertCheckout, baseline, exits, independent, load, postman, trace, traces } from './lib/url-userinfo-baseline.mjs';
import { draws, emit, grammar } from './lib/url-mask-grammar.mjs';
import { protection } from './lib/url-mask-checks.mjs';

const parent = '212222ba269f8b7aff9e2087bf6ba40cb9b37ae2';
const seed = 0x3653;
const kinds = [
  'duplicate', 'shared-slash', 'unicode', 'tail', 'assignment', 'bare', 'separate', 'joined', 'address', 'script', 'split',
  'form', 'quoted', 'encoded', 'query', 'fragment', 'lines', 'json', 'array', 'nested', 'escaped', 'json-unicode',
  'json-quote', 'json-slash', 'path', 'bare-host', 'network-query', 'strict', 'placeholder', 'slash', 'network', 'jdbc', 'apostrophe', 'backslash', 'xml', 'after-escape',
  'list-comma', 'list-semicolon', 'list-fields', 'list-link', ';more=', '&more=', 'query-one', 'query-two',
  'fragment-one', 'fragment-two', 'form-one', 'form-two', 'overlap',
];

const siblings = ['query-one', 'query-two', 'fragment-one', 'fragment-two', 'form-one', 'form-two'];

function productions(draw) {
  assert.ok(draw, 'zero reach: missing grammar draw');
  const rows = [...grammar(draw)];
  if (!rows.length) throw new EmptyGrammar();
  assert.deepEqual(rows.map(row => row[1]), kinds);
  return rows;
}

function read(api, route, source) {
  switch (route) {
    case 'shared': return { shown: api.hideUrlPassword(source), hidden: api.urlPasswords(source).map(({ start, end }) => [start, end]) };
    case 'credentials': return { shown: api.urlCredentials(source) };
    case 'command': case 'value': {
      const { text, hidden } = route === 'command' ? api.hideShellSecrets(source) : api.hideValueSecrets(source);
      assert.equal(hidden, 1, 'wrong shell count');
      return { shown: text };
    }
    case 'raw': case 'endpoint': return { shown: postman(api, source, route === 'raw') };
    default: assert.fail('missing route ' + route);
  }
}

function sameText(actual, expected) {
  assert.ok(typeof actual === 'string' && typeof expected === 'string', 'missing output');
  if (actual !== expected) throw new OutputMismatch(actual, expected);
}

// Check the whole rendering first. For marker-free substitutions the pinned
// partitioner also has to recover the emitted source ranges independently.
function checkOutput(sample, actual, expected) {
  assert.ok(actual !== expected, 'identical observation');
  sameText(actual.shown, expected.shown);
  if (!actual.hidden) actual = trace(sample.source, actual.shown);
  assert.notEqual(actual.hidden, expected.hidden, 'identical spans');
  assert.deepEqual(actual.hidden, expected.hidden, 'wrong source positions');
  return actual;
}

function replay([old, previous, live], [route, kind, tree, depth]) {
  const sample = emit(tree);
  const before = checkOutput(sample, read(old, route, sample.source), sample.old);
  const last = checkOutput(sample, read(previous, route, sample.source), sample.parent);
  const current = checkOutput(sample, read(live, route, sample.source), last);
  const complete = sample.parent.shown === sample.target.shown;
  protection(sample, before.hidden, current, complete);
  protection(sample, last.hidden, current, false);
  // Exercise the complete contract against the grammar's shadow target.
  protection(sample, current.hidden, sample.target);
  if (['json', 'array', 'nested', 'escaped', 'json-unicode', 'json-quote', 'json-slash'].includes(kind)) {
    for (let value of [sample.source, before.shown, current.shown, sample.target.shown]) {
      for (let i = 0; i < (depth ?? 1); i++) value = JSON.parse(value).url;
    }
  }
  return sample;
}

function saved(api, body) {
  const item = [{ request: 'h', response: [{ body }] }];
  return api.fromPostman(JSON.stringify({ info: { name: 'Synthetic' }, item })).doc.blocks[3].value;
}

function fields(apis, draw) {
  const p = draw.password.join(''), t = draw.tail.join('');
  // Quote removal changes spelling. Check these bytes literally until PR 3
  // supplies a map for non-substitution output.
  for (const api of apis) for (const arg of [`"https://u:${p}@h/x"`, `'https://u:${p}@h/x`, `https://u:'${p}'@h/x`, `https://u:${p}\\@h/x`])
    assert.deepEqual(api.hideShellSecrets('curl --url ' + arg), { text: 'curl --url https://(hidden)@h/x', hidden: 1 });
  const rows = apis.map(api => exits(api, p, 'Syn9' + t, t));
  assert.notEqual(rows[2], rows[0]);
  assert.notEqual(rows[2], rows[1]);
  assert.deepEqual(rows[2], rows[0]);
  assert.deepEqual(rows[2], rows[1]);
  const output = Object.entries(traces(rows[2]));
  assert.equal(output.length, 45);
  for (const [key, { shown, target }] of output) assert.equal(shown, target, key);
  // Do not admit a previously omitted byte when the new mask is shorter.
  const prefix = 'https://(hidden)@' + t + '@h/';
  const pad = 'x'.repeat(4096 - prefix.length);
  const full = `https://u:${p}@${t}@h/` + pad + 'OMITTED';
  assert.equal(saved(apis[0], full), prefix + pad + '\n...');
  for (const api of apis.slice(1)) assert.equal(saved(api, full), 'https://(hidden)@h/' + pad + '\n...');
  return output.length;
}

// Reproduce the old whole-credential target independently of the owners.
// It wrongly consumes the host, sibling syntax and value up to the next @.
function rejectCrossing(sample, draw) {
  const visible = '@' + draw.tail.join('') + ';more=abc9';
  assert.ok(sample.target.shown.includes(visible + '@host/x'), 'sibling must remain visible');
  const crossing = trace(sample.source, sample.parent.shown.replace(visible, ''));
  assert.throws(() => protection(sample, sample.parent.hidden, crossing), /I2/);
  const valueOnly = trace(sample.source, sample.parent.shown.replace('abc9@host/x', '(hidden)'));
  assert.throws(() => protection(sample, sample.parent.hidden, valueOnly), /I2/);
}

function controls(apis, first) {
  let rejected = 0;
  const reject = (check, expected) => {
    // An unexpected reader exception must reach the same boundary as a
    // positive probe, even if its text happens to match the assertion.
    try { check(); } catch (error) {
      if (expected instanceof RegExp && !(error instanceof assert.AssertionError)) throw error;
      if (expected === OutputMismatch && !(error instanceof OutputMismatch)) throw error;
      assert.throws(() => { throw error; }, expected);
      rejected++;
      return;
    }
    assert.fail('negative control accepted');
  };
  const live = apis[2];
  const row = (name, draw = first) => productions(draw).find(([, kind]) => kind === name);
  const sample = emit(row('duplicate')[2]);
  const [one, two] = sample.owners;
  const wrong = hidden => ({ hidden, shown: sample.parent.shown });
  // Dropping either occurrence, covering the separator, or lying about the
  // surviving bytes must each fail even when both secrets are identical.
  for (const span of [one, two])
    reject(() => protection(sample, sample.old.hidden, wrong([span])), /I1/);
  reject(() => protection(sample, [], wrong([[one[0], two[1]]])), /I2/);
  const adjacent = { ...sample, owners: [[one[0], one[0] + 1], [one[0] + 1, one[1]], two] };
  reject(() => protection(adjacent, [], sample.target), /I2/);
  reject(() => protection(sample, [], wrong([one])), /planted secret/);
  reject(() => protection(sample, [], { ...sample.target, shown: '' }), /bytes disagree/);
  reject(() => checkOutput(sample, sample.old, sample.old), /identical observation/);
  for (const hideUrlPassword of [s => s, () => '', () => '(hidden)', () => 'https://u:(hidden)@h/x'])
    reject(() => replay([apis[0], apis[1], { ...live, hideUrlPassword }], row('duplicate')), OutputMismatch);
  const shifted = s => live.urlPasswords(s).map(({ start, end }) => ({ start: start + 1, end }));
  reject(() => replay([apis[0], apis[1], { ...live, urlPasswords: shifted }], row('duplicate')), /wrong source positions/);

  const noCount = s => ({ ...live.hideShellSecrets(s), hidden: 0 });
  reject(() => replay([apis[0], apis[1], { ...live, hideShellSecrets: noCount }], row('bare')), /wrong shell count/);

  // I1 retains even an old over-mask across syntax. No extra position
  // belongs to a credential here. Postman already leaves this URL alone.
  const source = 'https://[::1]:8080/x?mail=a@b';
  const existing = [[8, 27]];
  for (const api of apis) {
    assert.equal(postman(api, source, true), source);
    assert.equal(api.urlCredentials(source), 'https://(hidden)@b');
  }
  const fixture = { source, owners: [], separators: [[20, 21]], neighbours: [[0, 20], [21, source.length]] };
  protection(fixture, existing, trace(source, 'https://(hidden)@b'));
  reject(() => protection(fixture, existing, trace(source, 'https://(hidden)')), /I2/);

  // Decision 0022 on the test emitter only. Public refusal ships at activation.
  const refusal = code => ({ name: 'MaskingRefused', code, message: 'URL masking could not finish' });
  reject(() => emit(row('nested', { ...first, depth: 17 })[2]), refusal('masking_limit'));
  reject(() => emit(row('json')[2], 1), refusal('masking_limit'));
  reject(() => emit(row('json')[2].slice(0, -1)), refusal('masking_boundary'));
  reject(() => emit([]), /empty fixture/);

  return rejected;
}

function network(live, first) {
  // #3659 network-path leak, reduced from draw zero. Keep the literal
  // reproducer even if a later seed no longer generates it.
  const networkSample = d => emit(productions(d).find(([, kind]) => kind === 'network')[2]);
  const minimal = '//u:%40@x@h/x';
  sameText(postman(live, minimal, true), '//(hidden)@x@h/x');
  const small = reduce(first, d => {
    const probe = networkSample(d);
    return postman(live, probe.source, true) !== probe.target.shown;
  });
  const reduced = networkSample(small);
  sameText(reduced.source, minimal);
  sameText(reduced.target.shown, '//(hidden)@h/x');
  assert.deepEqual(reduced.target.hidden, [[2, 9]]);
  assert.throws(() => protection(reduced, reduced.old.hidden, reduced.parent), /planted secret/);
  return 1;
}

function generated(index, draw, kind, run) {
  return diagnose(`seed 0x${seed.toString(16)} case ${index} ${kind}`, run, draw);
}

function runControls(apis, first) {
  return generated(0, first, 'controls', d => controls(apis, d)) +
    generated(0, first, 'network', d => network(apis[2], d));
}

// Exercise the actual negative controls and the nested shrink callback.
// Inspect only captured failures. Never attach them to a failing assertion.
function privacy(apis, first) {
  const [old, previous, live] = apis;
  const leak = input => { throw new Error(input); };
  const mutants = [
    ['controls', 'Error', { urlPasswords: leak }],
    ['network', 'Error', { fromPostman: input => input.includes('//u:') ? leak(input) : live.fromPostman(input) }],
    // Let the fixed probe succeed. Throw only inside the shrink callback.
    ['network', 'Error', { fromPostman: input => input.includes('//u:') && !input.includes('//u:%40@x@h/x') ? leak(input) : live.fromPostman(input) }],
    ['controls', 'OutputMismatch', { hideUrlPassword: input => input }],
  ];
  for (const [kind, type, mutant] of mutants) {
    let failure;
    try { runControls([old, previous, { ...live, ...mutant }], first); } catch (error) { failure = error; }
    assert.ok(failure, 'privacy mutant survived');
    const report = inspect(failure, { showHidden: true, depth: null, maxStringLength: null });
    assert.ok(!first.password.some(atom => report.includes(atom)) && !report.includes('//u:'), 'credential in failure');
    const required = [`seed 0x3653 case 0 ${kind}, shrunk`, '[hidden]', '"at":[0]', `: ${type},`, 'UTF-16'];
    assert.ok(required.every(s => failure.message.includes(s)), 'incomplete failure report');
  }
  return mutants.length;
}

let reached = 0, placements = 0, rejected = 0, crossings = 0;
await test('generated masking grammar agrees with both archives at every exit', async t => {
  t.diagnostic('seed 0x' + seed.toString(16));
  const apis = await Promise.all([baseline(t), baseline(t, parent), load()]);
  assertCheckout(apis[2]);
  const secondParent = await baseline(t, parent);
  independent(apis[1], secondParent);
  assert.throws(() => assertCheckout(secondParent), /not the checkout export/);
  independent(apis[0], apis[1]);
  independent(apis[1], apis[2]);
  independent(apis[0], apis[2]);
  assert.throws(() => independent(apis[2], apis[2]), /identical reference/);
  const cases = diagnose('seed 0x3653 draws', () => draws(seed, 24));
  assert.ok(cases.length, 'zero reach: missing grammar draws');
  rejected = runControls(apis, cases[0]) + generated(0, cases[0], 'privacy', d => privacy(apis, d));
  const gaps = new Set(), depths = new Set(), atoms = new Set();
  for (const [index, draw] of cases.entries()) {
    const rows = generated(index, draw, 'grammar', d => {
      d.password.forEach(s => atoms.add(s));
      depths.add(d.depth);
      const rows = productions(d);
      assert.deepEqual([...new Set(rows.map(row => row[0]))].sort(), ['command', 'credentials', 'endpoint', 'raw', 'shared', 'value']);
      return rows;
    });
    for (const [i, kind] of kinds.entries()) {
      const gap = generated(index, draw, kind, d => {
        const sample = replay(apis, d === draw ? rows[i] : productions(d)[i]);
        if (siblings.includes(kind)) rejectCrossing(sample, d);
        return sample.parent.shown !== sample.target.shown;
      });
      if (siblings.includes(kind)) crossings++;
      if (gap) gaps.add(kind);
      reached++;
    }
    placements += generated(index, draw, 'fields', d => fields(apis, d));
  }
  assert.equal(atoms.size, 7);
  assert.equal(depths.size, 3);
  assert.deepEqual([...gaps].sort(), [
    'shared-slash', 'tail', 'encoded', 'array', 'json-unicode', 'json-quote', 'json-slash', 'network-query',
    'slash', 'network', 'jdbc', 'apostrophe', 'backslash', 'xml', 'after-escape',
    'list-comma', 'list-semicolon', 'list-fields', 'list-link', ';more=', '&more=', 'overlap',
  ].sort());
  t.diagnostic(`${reached} trees, ${placements} field occurrences, 24 cuts, ${gaps.size} known gap families, ${rejected} rejected controls, ${crossings} sibling crossings and ${crossings} value-only masks rejected`);
});
assert.equal(reached, 24 * 49, 'missing or skipped grammar');
assert.equal(placements, 24 * 45, 'missing field probes');
assert.equal(rejected, 23, 'missing negative controls');
assert.equal(crossings, 24 * 6, 'missing sibling controls');

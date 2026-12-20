// SPDX-License-Identifier: Apache-2.0
// PR 6: activate shell masking and keep other routes under exact replay.
// Parent gaps are explicit, never exemptions from replay.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { completeProbes, diagnose, reduce, requireInvariant, requireReach } from './lib/url-mask-diagnostics.mjs';
import { runProbes } from './lib/url-mask-child.mjs';
import { draws, emit, grammar } from './lib/url-mask-grammar.mjs';
import { protection } from './lib/url-mask-checks.mjs';

const child = process.argv.includes('--mask-worker');
const privacyChild = process.argv.includes('--privacy-probes');
// Do not load any reader, even its module initializers, in the parent.
const { assertCheckout, baseline, exits, independent, load, postman, trace, traces } =
  child || privacyChild ? await import('./lib/url-userinfo-baseline.mjs') : {};
const { renderProtected } = child ? await import('../packages/text/url-mask-map.js') : {};

const { jsonCases, jsonControls, shellBoundary, shellFields, shellControls, activated, textExits, addresses, addressControls, example, containers, regressions, policies, growth } = child || privacyChild ? await import('./lib/url-mask-activation.mjs') : {};
const { readJsonTokens, readUrlTokens } = child ? await import('../packages/text/url-mask-readers.js') : {};
// Pin #3673 (a14de39cc) by tree, so an identical squash retains the archive.
const parent = 'ca0be794507aad0011ed6b5f588422bd30be8119';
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
  assert.ok(rows.length, 'zero reach: empty URL grammar');
  assert.deepEqual(rows.map(row => row[1]), kinds);
  return rows;
}

function read(api, route, source) {
  switch (route) {
    case 'shared': return { shown: api.hideUrlPassword(source), hidden: api.urlPasswords(source).map(({ start, end }) => [start, end]) };
    case 'credentials': return { shown: api.urlCredentials(source) };
    case 'command': case 'value': {
      const { text, hidden } = route === 'command' ? api.hideShellSecrets(source) : api.hideValueSecrets(source);
      return { shown: text, count: hidden };
    }
    case 'raw': case 'endpoint': return { shown: postman(api, source, route === 'raw') };
    default: assert.fail('missing route ' + route);
  }
}

function sameText(actual, expected) {
  assert.ok(typeof actual === 'string' && typeof expected === 'string', 'missing output');
  assert.ok(actual === expected, 'unexpected output');
}

// Check the whole rendering first. For marker-free substitutions the pinned
// partitioner also has to recover the emitted source ranges independently.
function checkOutput(sample, actual, expected) {
  assert.ok(actual !== expected, 'identical observation');
  if ('count' in actual) assert.equal(actual.count, 1, 'wrong shell count');
  sameText(actual.shown, expected.shown);
  if (!actual.hidden) actual = trace(sample.source, actual.shown);
  assert.notEqual(actual.hidden, expected.hidden, 'identical spans');
  assert.deepEqual(actual.hidden, expected.hidden, 'wrong source positions');
  return actual;
}

// Build a copy/mask map from the actual exit trace.
function mapped(size, { hidden, shown }, marker = '(hidden)', prefix = '', suffix = '') {
  const pieces = [];
  if (prefix) pieces.push(['insert', 0, prefix.length]);
  let from = 0;
  function copy(to) { if (to > from) pieces.push(['copy', to - from, to - from]); }
  for (const [a, b] of hidden) {
    copy(a);
    pieces.push([marker ? 'mask' : 'omit', b - a, marker.length]);
    from = b;
  }
  copy(size);
  if (suffix) pieces.push(['insert', 0, suffix.length]);
  return { shown, size, pieces, marker: marker || '(hidden)' };
}

let dropChecks = 0;
function coldCheck(sample, cold, expected, path) {
  protection(sample, expected.hidden, { hidden: cold.hidden, shown: cold.shown }, false);
  protection(sample, [], cold, !path);
  checkOutput(sample, cold, expected);
}

function shadow(sample, current, route, kind) {
  const trace = mapped(sample.source.length, current);
  checkOutput(sample, renderProtected(trace, []), current);
  // Keep the original renderer exercise independently of eligibility.
  const planted = sample.owners.map(([a, b]) => ({ layers: [[[a, b]]], matches: [[0, b - a]] }));
  const target = renderProtected(trace, planted);
  protection(sample, current.hidden, target);
  checkOutput(sample, target, sample.target);

  const tokens = readUrlTokens(sample.source, {
    policy: route === 'shared' ? 'shared' : 'userinfo',
    context: kind === 'address' ? 'address' : 'text',
  });
  const completeUrl = ['unicode', 'tail', 'strict', 'list-link'].includes(kind);
  const ranges = completeUrl ? sample.owners.map(([a, b]) => [a + 2, b]) : [];
  const cold = renderProtected(mapped(sample.source.length, { shown: sample.source, hidden: [] }), tokens);
  const shown = ranges.length ? sample.source.slice(0, ranges[0][0]) + '(hidden)' + sample.source.slice(ranges[0][1]) : sample.source;
  coldCheck(sample, cold, { shown, hidden: ranges }, true);
  assert.deepEqual(tokens.map(t => t.layers[0][0]), ranges);
  const result = renderProtected(trace, tokens);
  protection(sample, current.hidden, result, false);
  return result;
}

// Twenty-eight productions per draw. The grammar supplies all source
// positions. The archive independently supplies the previously hidden
// positions. A different runner can regenerate these from the logged seed.
function familyCases(p, n) {
  const url = 'https://u:' + p + '@h';
  return [
    ['connection', 'jdbc:postgresql://h/db?password=' + p + '&user=public'],
    ['connection', 'jdbc:postgresql://h/token?user=public'],
    ['connection', 'Password=' + p + '\r\nUser=public;'],
    ['connection', 'Server=h;Password="' + p + '";'],
    ...[';', '|', ',', ' '].map(sep => ['address', 'u:' + p + '@h' + sep + 'v:q@j']),
    ...[')', ']', '"', "'"].map(end => ['text', '//u:' + p + '@h' + end + 'mail@j']),
    ['field', 'https://h?token=https://i/guide;public=visible'],
    ['field', 'https://h?token=' + p + '\r\nUser=public'],
    ['field', '{"url":"' + url + '","mail":"a@b"}'],
    ['text', '[' + n + ',2]: /doc (https://h#token=' + p + ')'],
    ['text', '["https://h#token=' + p + '"]: /doc'],
    ...['|', ','].map(sep => ['text', 'https://h#token=' + p + sep + 'https://docs.example/guide']),
    ['text', '[password=' + p + ']'],
    ['text', JSON.stringify({ url, ok: true })],
    ['text', 'read ' + url + ' now'],
    ['field', 'jdbc:postgresql://h/token?user=public'],
    ['text', 'https://h/token?user=public'],
    ['text', 'https://u:', p, '@h/x'],
    ['field', 'https://h?token=', p, '&user=public'],
    ['text', 'https://u:', p, '@h?password=', p, '&name=public'],
    ['text', 'https://h?token=', p, '&token=', p, '#public'],
  ];
}

function families(previous) {
  for (const [production, seed] of [[76, 0xd3a71b6c], [77, 0xdec20a57]]) {
    let count = 0, active = 0;
    for (const [i, draw] of draws(seed, 1000).entries()) {
      diagnose('seed ' + seed.toString(16), d => {
        for (const [context, ...parts] of familyCases(d.tail.join(''), i)) {
          const owners = [];
          let source = '';
          for (const [j, part] of parts.entries()) {
            if (j % 2) owners.push([source.length, source.length + part.length]);
            source += part;
          }
          const sample = { source, owners, neighbours: [], separators: [] };
          const before = previous.urlPasswords(source).map(({ start, end }) => [start, end]);
          const prior = { shown: previous.hideUrlPassword(source), hidden: before };
          const tokens = readUrlTokens(source, { context });
          const actual = renderProtected(mapped(source.length, prior), tokens);
          protection(sample, before, actual);
          assert.deepEqual(tokens.map(t => t.layers[0][0]), owners);
          if (owners.length) active++;
          if (i < 36 && owners.length === 2) {
            const incomplete = renderProtected(mapped(source.length, { hidden: [], shown: source }), tokens.slice(1));
            assert.throws(() => protection(sample, owners, incomplete), /I1/);
            dropChecks++;
          }
          count++;
        }
      }, draw, undefined, [i, production]);
    }
    assert.deepEqual([count, active], [28000, 4000]);
  }
}

function checkLive(sample, actual, last, expected = last) {
  requireInvariant(!last.hidden.length || actual.shown !== sample.source, 'I1');
  if (!actual.hidden) actual.hidden = trace(sample.source, actual.shown).hidden;
  protection(sample, last.hidden, actual, false);
  return checkOutput(sample, actual, expected);
}

function replay([old, previous, live], [route, kind, tree, depth]) {
  const sample = emit(tree);
  const before = checkOutput(sample, read(old, route, sample.source), sample.old);
  const last = checkOutput(sample, read(previous, route, sample.source), sample.parent);
  const actual = read(live, route, sample.source);
  let expected = kind === 'tail' ? sample.target : last;
  if (kind === 'json-slash' || kind === 'json-unicode') {
    const [[start, end]] = sample.owners;
    const at = start + (kind === 'json-slash' ? 2 : 7);
    expected = { shown: sample.source.slice(0, at) + '(hidden)' + sample.source.slice(end), hidden: [[at, end]] };
  }
  const current = checkLive(sample, actual, last, expected);
  const complete = sample.parent.shown === sample.target.shown;
  protection(sample, before.hidden, current, complete);
  const result = shadow(sample, current, route, kind);
  if (['json', 'array', 'nested', 'escaped', 'json-unicode', 'json-quote', 'json-slash'].includes(kind)) {
    for (let value of [sample.source, before.shown, current.shown, result.shown]) {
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
  // Shell spelling is supplied by the fixture. Quote removal, a mask across
  // a quoted password, and an escaped @ are not plain substitutions.
  const copy = n => ['copy', n, n], omit = ['omit', 1, 0], mask = ['mask', 2 + p.length, 8];
  const expected = 'curl --url https://(hidden)@h/x';
  for (const [arg, pieces] of [
    [`"https://u:${p}@h/x"`, [copy(11), omit, copy(8), mask, copy(4), omit]],
    [`'https://u:${p}@h/x`, [copy(11), omit, copy(8), mask, copy(4)]],
    [`https://u:'${p}'@h/x`, [copy(19), ['mask', 4 + p.length, 8], copy(4)]],
    [`https://u:${p}\\@h/x`, [copy(19), mask, ['unit', 2, 1], copy(3)]],
  ]) {
    const input = 'curl --url ' + arg;
    const outputs = apis.map(api => api.hideShellSecrets(input));
    for (const output of outputs) assert.deepEqual(output, { text: expected, hidden: 1 });
    const result = renderProtected({ size: input.length, shown: outputs[2].text, pieces }, []);
    assert.equal(result.shown, expected);
  }
  const rows = apis.map(api => exits(api, p, 'Syn9' + t, t));
  assert.notEqual(rows[2], rows[0]);
  assert.notEqual(rows[2], rows[1]);
  assert.deepEqual(rows[2], rows[0]);
  assert.deepEqual(rows[2], rows[1]);
  const output = Object.entries(traces(rows[2]));
  assert.equal(output.length, 45);
  for (const [key, exit] of output) {
    const format = rows[2][key].slice(3);
    const result = renderProtected(mapped(exit.source.length, exit, ...format), []);
    assert.notEqual(result, exit);
    assert.equal(result.shown, exit.target, key);
    assert.deepEqual(format[0] === '' ? result.omitted : result.hidden, exit.hidden, key);
  }
  // Do not admit a previously omitted byte when the new mask is shorter.
  const prefix = 'https://(hidden)@' + t + '@h/';
  const pad = 'x'.repeat(4096 - prefix.length);
  const full = `https://u:${p}@${t}@h/` + pad + 'OMITTED';
  const savedOld = saved(apis[0], full);
  assert.equal(savedOld, prefix + pad + '\n...');
  const at = 8 + 2 + p.length;
  const pieces = [['copy', 8, 8], ['mask', at - 8, 8], ['copy', 4080, 4080], ['omit', 7, 0], ['insert', 0, 4]];
  const end = at + t.length + 1;
  const shortened = renderProtected({ shown: savedOld, size: full.length, pieces },
    [{ layers: [[[8, end]]], matches: [[0, end - 8]] }]);
  assert.equal(shortened.shown, 'https://(hidden)@h/' + pad + '\n...');
  assert.deepEqual(shortened.omitted, [[full.length - 7, full.length]]);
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
  const reject = (check, expected) => { assert.throws(check, expected); rejected++; };
  const live = apis.at(-1);
  const row = (name, draw = first) => productions(draw).find(([, kind]) => kind === name);
  const sample = emit(row('duplicate')[2]);
  checkLive(sample, read(live, 'shared', sample.source), sample.parent);
  const added = example('xyz');
  checkLive(added, read(live, 'shared', added.source), added.parent, added.target);
  reject(() => checkLive(added, structuredClone(added.parent), added.parent, added.target), /unexpected output/);
  reject(() => checkLive(added, { shown: added.source, hidden: [] }, added.parent, added.target), /I1/);
  reject(() => checkLive(added, { shown: '(hidden)', hidden: [[0, added.source.length]] }, added.parent, added.target), /I2/);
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
  // Run readers outside assert.throws. Only the test's own checker is
  // expected to reject. A reader throwing anything fails the entire probe.
  function mutant(route, probe, overrides, expected) {
    const actual = read({ ...live, ...overrides }, route, probe.source);
    reject(() => checkOutput(probe, actual, probe.parent), expected);
  }
  for (const hideUrlPassword of [s => s, () => '', () => '(hidden)', () => 'https://u:(hidden)@h/x'])
    mutant('shared', sample, { hideUrlPassword }, /unexpected output/);
  const shifted = s => live.urlPasswords(s).map(({ start, end }) => ({ start: start + 1, end }));
  mutant('shared', sample, { urlPasswords: shifted }, /wrong source positions/);
  const noCount = s => ({ ...live.hideShellSecrets(s), hidden: 0 });
  mutant('command', emit(row('bare')[2]), { hideShellSecrets: noCount }, /wrong shell count/);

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
  return diagnose(`seed 0x${seed.toString(16)} case ${index} ${kind}`, run, draw, undefined, [index, kinds.indexOf(kind) + 1]);
}

function runControls(apis, first) {
  return generated(0, first, 'controls', d => controls(apis, d)) +
    generated(0, first, 'network', d => network(apis.at(-1), d));
}

// A separate node:test process owns the deliberate failures. Only its TAP
// bytes cross the process boundary. Never echo those bytes on a failed check.
const channels = ['log', 'info', 'warn', 'error', 'debug', 'stdout', 'stderr'];
const failures = ['duplicate', 'network', 'callback', 'identity', 'crossing', 'shrinker', 'proxy', 'emitWarning', 'warning-event', 'warning-value', ...channels];
async function privacyProbes() {
  const live = await load();
  const [first] = draws(seed, 1);
  let inspected = false, delivered = false;
  const warning = () => { delivered = true; };
  process.on('warning', warning);
  const leak = input => { throw new Error(input); };
  const postmanThrow = input => input.includes('//u:') ? leak(input) : live.fromPostman(input);
  const crossing = s => [{ start: s.indexOf('u:') + 2, end: s.lastIndexOf('@') }];
  const mutants = {
    crossing: { urlPasswords: crossing, hideUrlPassword: s => {
      const [{ start, end }] = crossing(s);
      return s.slice(0, start) + '(hidden)' + s.slice(end);
    } },
    duplicate: { urlPasswords: leak },
    network: { fromPostman: postmanThrow },
    callback: { fromPostman: s => s.includes('//u:%40@x@h/x') ? live.fromPostman(s) : postmanThrow(s) },
    identity: { hideUrlPassword: s => s },
    emitWarning: { urlPasswords: s => { process.emitWarning(s); return live.urlPasswords(s); } },
    'warning-event': { urlPasswords: s => { process.emit('warning', new Error(s)); return live.urlPasswords(s); } },
    'warning-value': { urlPasswords: s => {
      process.emitWarning(new Proxy({}, { get() { inspected = true; leak(s); } }));
      return live.urlPasswords(s);
    } },
    proxy: { urlPasswords: s => { throw new Proxy({}, { getPrototypeOf() { inspected = true; leak(s); } }); } },
  };
  for (const key of channels) mutants[key] = { urlPasswords: s => {
    if (key === 'stdout' || key === 'stderr') {
      const bytes = Buffer.from(s.slice('https://u:'.length, s.indexOf('@')));
      process[key].write(bytes.subarray(0, 1));
      process[key].write(bytes.subarray(1));
    } else console[key](s);
    return live.urlPasswords(s);
  } };
  const current = () => [...channels.slice(0, 5).map(key => console[key]),
    process.stdout.write, process.stderr.write, process.emitWarning, process.emit];
  const originals = current();
  for (const name of failures) await test(name, () => {
    if (name === 'shrinker') {
      diagnose('seed 0x3653 case 0 shrinker', d => leak(d.password.join('')), first, (d, step) => {
        step({ ...d, password: d.password.slice(0, 1) });
        leak(d.password.join(''));
      });
    } else runControls([{ ...live, ...mutants[name] }], first);
  });
  // Let any accidentally queued warning reach its listener before checking.
  await new Promise(resolve => setImmediate(resolve));
  process.off('warning', warning);
  await test('restored', () => {
    assert.ok(!inspected && !delivered && current().every((fn, i) => fn === originals[i]));
    generated(0, first, 'benign', () => {
      console.info('discard this diagnostic');
      const event = Symbol();
      let received = false;
      process.once(event, () => { received = true; });
      assert.ok(process.emit(event) && received);
    });
    assert.ok(current().every((fn, i) => fn === originals[i]));
  });
}

function privacy(first) {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const child = spawnSync(process.execPath, ['--test-reporter=tap', fileURLToPath(new URL('./url-mask-grammar.test.mjs', import.meta.url)), '--privacy-probes'],
    { env, encoding: 'utf8', timeout: 30000 });
  const tap = child.stdout + child.stderr;
  assert.ok(child.status === 1 && tap.includes('\nok ' + (failures.length + 1) + ' - restored\n'), 'privacy probes incomplete');
  assert.ok(![...first.password, '//u:', 'discard this diagnostic'].some(s => tap.includes(s)), 'leak in TAP');
  for (const [i, name] of failures.entries()) {
    const block = tap.split('not ok ' + (i + 1) + ' - ' + name + '\n')[1]?.split('\n# Subtest:')[0];
    const status = name === 'shrinker' ? 'last safe selection' : 'shrunk';
    const kind = name === 'shrinker' ? name : ['network', 'callback'].includes(name) ? 'network' : 'controls';
    const tag = name === 'identity' ? 'I1' : name === 'crossing' ? 'I2' : 'threw';
    const required = ['seed 0x3653 case 0 ' + kind, status, '[hidden]', '"at":[0]', 'UTF-16 length', ': ' + tag];
    assert.ok(block && required.every(s => block.includes(s)), 'missing safe report for ' + name);
  }
  return failures.length;
}

if (privacyChild) await privacyProbes();
else if (child) {
  await suite();
  completeProbes();
} else {
  let runs = 0;
  await test('isolated URL grammar and shadow rendering', t => {
    runProbes(new URL(import.meta.url));
    t.diagnostic('seeds 0x7a50cafe and 0x701dbeef, 4096 JSON cases each');
    t.diagnostic('seed 0x5e173673, 12000 document text occurrences');
    t.diagnostic('seed 0xadd53673, 1152 address occurrences, 384 query-only changes');
    t.diagnostic('seeds 0x3673cafe and 0xdec20a57, 1536 container regressions each, 456 activation exit checks');
    t.diagnostic('seed 0x3653, 1176 trees, 1176 reader comparisons, 1080 field occurrences, 24 cuts, 21 known gap families, 288 shell and systemd occurrences');
    t.diagnostic('seeds 0x3687c0de, 0xa176c0de, 0x3687f17e, 0x6a3687e1 and 0x71b3687e, 33000 shell boundary and count checks each');
    runs++;
  });
  await test('mapped escape units, opaque output, refusals and 4× growth', () => {
    runProbes(new URL('./url-mask-map-probes.mjs', import.meta.url));
    runs++;
  });
  await test('bounded URL, field and text readers, refusal and 4× growth', t => {
    runProbes(new URL('./url-mask-reader-probes.mjs', import.meta.url));
    t.diagnostic('seed 0x5e173673, 12000 planted Markdown grant and fallback cases');
    t.diagnostic('seed 0x7a11b00c, 60000 reference twins, seed 0xd1ff0b17, 267226 comparisons outside Markdown');
    t.diagnostic('seeds 0xd3a71b6c and 0xdec20a57, 28000 protected cases each, 4000 eligible per seed');
    t.diagnostic('seed 0x3653, 178 literal comparisons, 432 list and connection probes, 576 references, 384 inline link cases, 912 uncertain, 360 malformed, 148 first-mask drops, 3 reader mutants, 5 limit refusals, 1 invalid option, 288 normalization cases');
    runs++;
  });
  assert.equal(runs, 3, 'skipped URL probes');
}

async function suite() {
  let activatedCount = 0, reached = 0, readers = 0, placements = 0, rejected = 0, crossings = 0;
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
    requireReach(cases.length);
    families(apis[1]);
    requireReach(generated(0, cases[0], 'grammar', d => [...grammar(d)].length));
    rejected = runControls(apis, cases[0]) + privacy(cases[0]);
    const systemd = await baseline(t, 'e7c7121acc7e0cecce8a889d4dd26160a5152a01');
    independent(systemd, apis[2]);
    diagnose('JSON row 205', () => jsonControls(systemd, apis[2], readJsonTokens));
    for (const [seed, production] of [[0x7a50cafe, 87], [0x701dbeef, 88]]) {
      let count = 0;
      for (const [i, draw] of draws(seed, 256).entries())
        count += diagnose('JSON values', d => jsonCases([systemd, apis[2]], d, readJsonTokens), draw, undefined, [i, production]);
      assert.equal(count, 4096);
    }
    diagnose('shell row 204', () => shellControls(apis));
    let shellCount = 0;
    for (const [i, draw] of cases.entries())
      shellCount += diagnose('shell fields', d => shellFields(apis, encodeURIComponent(d.password.join(''))), draw, undefined, [i, 83]);
    assert.equal(shellCount, 24 * 12);
    for (const [seed, production] of [[0x3687c0de, 84], [0xa176c0de, 85], [0x3687f17e, 86], [0x6a3687e1, 89], [0x71b3687e, 90]]) {
      let count = 0;
      for (const [i, draw] of draws(seed, 1000).entries())
        count += diagnose('shell boundaries', d => shellBoundary(apis, encodeURIComponent(d.password.join(''))), draw, undefined, [i, production]);
      assert.equal(count, 33000);
    }
    diagnose('address row 203', () => addressControls(apis));
    let texts = 0;
    for (const [i, draw] of draws(0x5e173673, 1000).entries())
      texts += diagnose('document text', d => textExits(apis, d.tail.join('')), draw, undefined, [i, 81]);
    assert.equal(texts, 12000);
    let addressCount = 0;
    for (const [i, draw] of draws(0xadd53673, 32).entries())
      addressCount += diagnose('address fields', d => addresses(apis, i, d.tail.join('')), draw, undefined, [i, 82]);
    assert.equal(addressCount, 1152);
    diagnose('container row 202', () => containers(apis));
    for (const [production, seed] of [[72, 0x3673cafe], [77, 0xdec20a57]]) {
      let count = 0;
      for (const [i, leaf] of draws(seed, 512).entries())
        count += diagnose('container regression', d => regressions(apis, i, d.tail.join('')), leaf, undefined, [i, production]);
      assert.equal(count, 1536);
    }
    diagnose('policy row 200', () => policies(apis));
    diagnose('growth row 201', () => growth(apis[2]));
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
          return kind !== 'tail' && sample.parent.shown !== sample.target.shown;
        });
        if (siblings.includes(kind)) crossings++;
        readers++;
        if (gap) gaps.add(kind);
        reached++;
      }
      activatedCount += generated(index, draw, 'shared-slash', d => activated(apis, example(d.tail.join(''))));
      placements += generated(index, draw, 'fields', d => fields(apis, d));
    }
    assert.equal(atoms.size, 7);
    assert.equal(depths.size, 3);
    assert.deepEqual([...gaps].sort(), [
      'shared-slash', 'encoded', 'array', 'json-unicode', 'json-quote', 'json-slash', 'network-query',
      'slash', 'network', 'jdbc', 'apostrophe', 'backslash', 'xml', 'after-escape',
      'list-comma', 'list-semicolon', 'list-fields', 'list-link', ';more=', '&more=', 'overlap',
    ].sort());
    t.diagnostic(`${reached} trees, ${placements} field occurrences, 24 cuts, ${gaps.size} known gap families, ${rejected} rejected controls, ${crossings} sibling crossings and ${crossings} value-only masks rejected`);
  });
  assert.equal(reached, 24 * 49, 'missing or skipped grammar');
  assert.equal(dropChecks, 144, 'missing first-mask controls');
  assert.equal(readers, 24 * 49, 'missing reader probes');
  assert.equal(placements, 24 * 45, 'missing field probes');
  assert.equal(activatedCount, 24 * 19, 'missing activated exits');
  assert.equal(rejected, 39, 'missing negative controls');
  assert.equal(crossings, 24 * 6, 'missing sibling controls');
}

// SPDX-License-Identifier: Apache-2.0
// Runs only inside the isolated grammar worker.
import assert from 'node:assert/strict';
import { documentExits, sharedImports, traces } from './url-userinfo-baseline.mjs';
import { protection } from './url-mask-checks.mjs';
import { growthRatio } from './growth-ratio.mjs';
import { threadMicros } from './thread-cpu.mjs';

// Plant the query owner in source coordinates, separately from the
// password already covered by the parent. Neither parser supplies it.
export function example(value) {
  const prefix = 'https://u:p@h?%74oken=';
  const source = prefix + value;
  const owners = [[10, 11], [prefix.length, source.length]];
  const old = { shown: 'https://u:(hidden)@h?%74oken=' + value, hidden: [[10, 11]] };
  const target = { shown: 'https://u:(hidden)@h?%74oken=(hidden)', hidden: owners };
  return { source, target, old, parent: old, owners, separators: [], neighbours: [] };
}

export function activated(apis, sample) {
  const { source, target, old } = sample;
  const marker = '[redacted secret]';
  const observations = apis.map(api => traces({
    ...sharedImports(api, source, target.shown),
    ...documentExits(api, source, [], target.shown.replaceAll('(hidden)', marker)),
  }));
  const [original, parent, current] = observations;
  assert.notEqual(original, parent);
  assert.notEqual(parent, current);
  assert.deepEqual(parent, current);
  for (const [key, exit] of Object.entries(current)) {
    const prior = original[key];
    assert.equal(exit.source, prior.source);
    if (/\.(address|removed)$/.test(key)) {
      assert.deepEqual(exit, prior);
      assert.deepEqual(exit.hidden, [[0, source.length]]);
      continue;
    }
    // The job and Dockerfile command are free text. Keep both unchanged.
    const command = key === 'job' || key === 'dockerfile';
    const prefix = command ? 'curl ' : '';
    assert.equal(exit.source, prefix + source);
    assert.equal(exit.shown, command ? prefix + old.shown : exit.target);
    const before = [[prefix.length + 10, prefix.length + 11]];
    assert.deepEqual(prior.hidden, before);
    const fixture = command ? { ...sample, source: exit.source, owners: [] } : sample;
    protection(fixture, before, { hidden: exit.hidden, shown: exit.shown.replaceAll(marker, '(hidden)') });
  }
  return Object.keys(current).length;
}

export function policies([, parent, api]) {
  const value = 'https://u:Syn9@one?%74oken=xyz';
  const doc = { blocks: [{ type: 'code', value }] };
  for (const [allow, keep, expected] of [
    [[], [], 'https://u:[redacted secret]@one?%74oken=[redacted secret]'],
    [['Syn9'], [], 'https://u:Syn9@one?%74oken=[redacted secret]'],
    [['xyz'], [], 'https://u:[redacted secret]@one?%74oken=xyz'],
    [['Syn9', 'xyz'], [], value],
    [[], ['secret'], value],
  ]) {
    const result = api.redactDoc(doc, { allow, keep });
    assert.equal(result.doc.blocks[0].value, expected);
    assert.deepEqual(api.handler({ doc, allow, keep }, {}).structuredContent, result);
  }
  const local = { blocks: [{ href: 'https://u:p@localhost/x' }] };
  assert.equal(api.redactDoc(local).doc.blocks[0].href, '[redacted host]');
  assert.equal(api.redactDoc(local, { allowHosts: ['localhost'] }).doc.blocks[0].href, '[redacted secret]');
  // A full URL key and value receive identical treatment. An existing
  // key with that spelling still forces a collision suffix.
  const key = 'https://h?%74oken=x';
  const masked = 'https://h?%74oken=[redacted secret]';
  const keys = { blocks: [{ [key]: key, [masked]: 'keep' }] };
  const redacted = api.redactDoc(keys);
  assert.equal(redacted.doc.blocks[0][masked + ' 2'], masked);
  assert.deepEqual(redacted.findings, Array(2).fill({
    path: '/blocks/0/https:~1~1h?%74oken=[redacted secret] 2', kind: 'secret', length: 1,
  }));
  assert.deepEqual(api.handler({ doc: keys }, {}).structuredContent, redacted);

  // Preserve the parent's visible cut and cost even if a new mask is
  // shorter and could bring a later byte or row into view.
  const line = '* * * * * https://h?%74oken=' + 'x'.repeat(220) + '#AFTER';
  const input = line + '\n* * * * * next';
  for (const budget of [500, 600, 1000]) {
    const before = parent.fromCrontab(input, { budget });
    const after = api.fromCrontab(input, { budget });
    const rows = before.doc.blocks.find(b => b.type === 'table')?.rows;
    if (rows) rows[0][2][0].value = 'https://h?%74oken=(hidden)…';
    assert.deepEqual(after, before);
  }
  const nested = 'https://h?next='.repeat(33) + 'x';
  for (const fn of [api.urlPasswords, api.hideUrlPassword]) {
    for (const text of [nested, 'x'.repeat(2_000_001)])
      assert.throws(() => fn(text), { name: 'MaskingRefused', code: 'masking_limit', message: 'URL masking could not finish' });
  }
  const spec = { openapi: '3.0.0', info: { title: 'T', version: '1' }, servers: [{ url: nested }], paths: {} };
  for (const result of [
    api.fromCrontab('DB=' + nested), api.fromDockerfile('FROM scratch\nCMD ' + nested),
    api.fromDotenv('DB=' + nested, undefined, { name: '.env.example' }),
    api.fromMakefile('test: ## ' + nested + '\n\techo'),
    api.fromMakefile('# ' + nested + '\ntest:\n  echo', undefined, { just: true }),
    api.fromOpenApi(JSON.stringify(spec)),
  ]) assert.deepEqual(result, { doc: null, notices: [], failure: { kind: 'usage', message: 'URL masking could not finish' } });
  const refused = { blocks: [{ text: nested }] };
  assert.throws(() => api.redactDoc(refused), { code: 'bad_argument', message: 'URL masking could not finish' });
  assert.throws(() => api.handler({ doc: refused }, {}), e => e.code === -32602 && e.data.code === 'bad_argument');
}

export function growth(api) {
  const measure = n => {
    const text = 'https://h?' + '%74oken=abc&'.repeat(n);
    const expected = 'https://h?' + '%74oken=(hidden)&'.repeat(n);
    return threadMicros(() => {
      for (let i = 0; i < 4; i++) assert.equal(api.hideUrlPassword(text), expected);
    });
  };
  measure(256);
  const ratio = growthRatio(measure, 256, 1024);
  assert.ok(ratio > 0 && ratio <= 6);
}

// Legacy-only regions have no new owner. Test the exact previous
// output through the helpers and both document exits.
function unchanged(parent, api, source) {
  const before = parent.urlPasswords(source).map(({ start, end }) => [start, end]);
  const hidden = api.urlPasswords(source).map(({ start, end }) => [start, end]);
  const shown = api.hideUrlPassword(source);
  protection({ source, owners: [], separators: [], neighbours: [] }, before, { hidden, shown });
  assert.equal(shown, parent.hideUrlPassword(source));
  const doc = { blocks: [{ type: 'code', value: source }] };
  const expected = parent.redactDoc(doc);
  assert.deepEqual(api.redactDoc(doc), expected);
  assert.deepEqual(api.handler({ doc }, {}).structuredContent, expected);
}

export function regressions([, parent, api], i, p) {
  for (const source of [
    '[' + i + ',2]: /doc (https://h#token=' + p + ')',
    '["https://h#token=' + p + '"]: /doc',
    'https://h#token=' + p + (i % 2 ? ',' : '|') + 'https://docs.example/guide',
  ]) unchanged(parent, api, source);
  return 3;
}

export function containers([, parent, api], p = 'x') {
  for (const source of [
    '{"url":"https://h?token=' + p + '","ok":1}',
    '[1,{"url":"https://h#token=' + p + '"},"PUBLIC"]',
    JSON.stringify({ nested: JSON.stringify({ url: 'https://h#token=' + p, ok: 1 }), ok: 2 }),
    '{"url":"https://h#token=' + p + '","url":"PUBLIC","ok":1}',
    'prefix {"url":"https://h#token=' + p + '","ok":1} suffix',
    '[x]: https://h#token=' + p + ' (PUBLIC)',
    '[x]: <https://h#token=' + p + '> "PUBLIC"',
    '[x]: /doc (https://h#token=y)', '[1,2]: /doc (https://h#token=y)',
    '["https://h#token=x"]: /doc', '{"ok":1} [docs](/guide)', '[docs](/guide) {"ok":1}',
    'https://h#token=x|https://docs.example/guide', 'https://h#token=x,https://docs.example/guide',
    '[x]: https://h/' + '('.repeat(32) + 'x' + ')'.repeat(32) + '#token=x',
  ]) unchanged(parent, api, source);
  for (const prefix of ['[x](', '![alt](']) {
    const head = prefix + 'https://h?%74oken=';
    const source = head + p + ')';
    assert.deepEqual(api.urlPasswords(source), [{ start: head.length, end: head.length + p.length }]);
    assert.equal(api.hideUrlPassword(source), head + '(hidden))');
    const doc = { blocks: [{ text: source }] };
    const result = api.redactDoc(doc);
    assert.equal(result.doc.blocks[0].text, head + '[redacted secret])');
    assert.deepEqual(api.handler({ doc }, {}).structuredContent, result);
  }
  const deep = 'https://h/' + '('.repeat(33) + p + ')'.repeat(33) + '#token=x';
  for (const text of ['[x](https://h#token=x', '[x](' + deep + ')', '[x]: ' + deep]) {
    for (const fn of [api.hideUrlPassword, api.urlPasswords])
      assert.throws(() => fn(text), { name: 'MaskingRefused', message: 'URL masking could not finish' });
    const doc = { blocks: [{ text }] };
    assert.throws(() => api.redactDoc(doc), { code: 'bad_argument', message: 'URL masking could not finish' });
    assert.throws(() => api.handler({ doc }, {}), e => e.code === -32602 && e.data.code === 'bad_argument');
  }
}

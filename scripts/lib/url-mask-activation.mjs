// SPDX-License-Identifier: Apache-2.0
// Runs only inside the isolated grammar worker.
import assert from 'node:assert/strict';
import { documentExits, sharedImports, traces } from './url-userinfo-baseline.mjs';
import { protection } from './url-mask-checks.mjs';
import { growthRatio } from './growth-ratio.mjs';
import { threadMicros } from './thread-cpu.mjs';

// The grammar planted the password before any reader ran. Rebase those
// coordinates independently at every occurrence, including keys and marks.
export function activated(apis, sample) {
  const { source, target } = sample;
  const marker = '[redacted secret]';
  const observations = apis.map(api => traces({
    ...sharedImports(api, source, target.shown),
    ...documentExits(api, source, [], target.shown.replace('(hidden)', marker)),
  }));
  const [original, parent, current] = observations;
  assert.notEqual(original, parent);
  assert.notEqual(parent, current);
  assert.deepEqual(original, parent);
  for (const [key, exit] of Object.entries(current)) {
    const prior = parent[key];
    assert.equal(exit.source, prior.source);
    assert.equal(exit.shown, exit.target);
    if (/\.(address|removed)$/.test(key)) {
      assert.deepEqual(exit, prior);
      assert.deepEqual(exit.hidden, [[0, source.length]]);
      continue;
    }
    const prefix = exit.source.startsWith('curl ') ? 'curl ' : '';
    assert.equal(exit.source, prefix + source);
    const offset = ranges => ranges.map(([a, b]) => [a + prefix.length, b + prefix.length]);
    assert.deepEqual(prior.hidden, offset(sample.old.hidden));
    const fixture = { source: exit.source, owners: offset(sample.owners), neighbours: offset(sample.neighbours),
      separators: offset(sample.separators) };
    protection(fixture, prior.hidden, { hidden: exit.hidden, shown: exit.shown.replace(marker, '(hidden)') });
  }
  return Object.keys(current).length;
}

export function policies([, parent, api]) {
  const value = 'https://u:Syn9@one/path@two';
  const doc = { blocks: [{ type: 'code', value }] };
  for (const [allow, keep, expected] of [
    [[], [], 'https://u:[redacted secret]@two'],
    [['Syn9'], [], 'https://u:[redacted secret]@two'],
    [['Syn9@one/path'], [], 'https://u:[redacted secret]@one/path@two'],
    [['Syn9', 'Syn9@one/path'], [], value],
    [[], ['secret'], value],
  ]) {
    const result = api.redactDoc(doc, { allow, keep });
    assert.equal(result.doc.blocks[0].value, expected);
    assert.deepEqual(api.handler({ doc, allow, keep }, {}).structuredContent, result);
  }
  const local = { blocks: [{ href: '//u:p@localhost/x' }] };
  assert.equal(api.redactDoc(local).doc.blocks[0].href, '[redacted host]');
  assert.equal(api.redactDoc(local, { allowHosts: ['localhost'] }).doc.blocks[0].href, '[redacted secret]');
  const key = '//u:p@h';
  const keys = { blocks: [{ [key]: key, '//u:[redacted secret]@h': 'keep' }] };
  const redacted = api.redactDoc(keys);
  assert.equal(redacted.doc.blocks[0]['//u:[redacted secret]@h 2'], '//u:[redacted secret]@h');
  assert.deepEqual(redacted.findings, Array(2).fill({
    path: '/blocks/0/~1~1u:[redacted secret]@h 2', kind: 'secret', length: 1,
  }));
  assert.deepEqual(api.handler({ doc: keys }, {}).structuredContent, redacted);

  // The old cut and charge survive a long new mask. A later byte or
  // newly affordable row would be an I1 failure even with no lost mask.
  const line = '* * * * * //u:' + 'x'.repeat(220) + '@h/AFTER';
  const input = line + '\n* * * * * next';
  for (const budget of [500, 600, 1000]) {
    const before = parent.fromCrontab(input, { budget });
    const after = api.fromCrontab(input, { budget });
    const rows = before.doc.blocks.find(b => b.type === 'table')?.rows;
    if (rows) rows[0][2][0].value = '//u:(hidden)…';
    assert.deepEqual(after, before);
  }
  const short = '//u:p@h/' + 'v'.repeat(192);
  assert.equal(api.fromCrontab('* * * * * ' + short).doc.blocks[1].rows[0][2][0].value,
    '//u:(hidden)@h/' + 'v'.repeat(192));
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
    const text = 'https://u://v:p@h/x //u:q@h '.repeat(n);
    const expected = 'https://u:(hidden)@h/x //u:(hidden)@h '.repeat(n);
    return threadMicros(() => {
      for (let i = 0; i < 4; i++) assert.equal(api.hideUrlPassword(text), expected);
    });
  };
  measure(256);
  const ratio = growthRatio(measure, 256, 1024);
  assert.ok(ratio > 0 && ratio <= 6);
}

// Positions come from the string leaf or destination planted by the
// generator. Neither the rendered answer nor the reader supplies an owner.
export function containers([, parent, api], p = 'x') {
  const title = '[x]: /doc (https://h#token=y)';
  for (const [prefix, suffix, unchanged] of [
    ['{"url":"https://h?token=', '","ok":1}'],
    ['[1,{"url":"https://h#token=', '"},"PUBLIC"]'],
    [String.raw`{"nested":"{\"url\":\"https://h#token=`, String.raw`\",\"ok\":1}","ok":2}`],
    ['{"url":"https://h#token=', '","url":"PUBLIC","ok":1}'],
    ['prefix {"url":"https://h#token=', '","ok":1} suffix'],
    ['[x]: https://h#token=', ' (PUBLIC)'],
    ['[x]: <https://h#token=', '> "PUBLIC"'],
    [title, '', true],
  ]) {
    const source = prefix + (unchanged ? '' : p) + suffix;
    const owners = unchanged ? [] : [[prefix.length, prefix.length + p.length]];
    const sample = { source, owners, separators: [], neighbours: [[0, prefix.length]] };
    const spans = fn => fn(source).map(({ start, end }) => [start, end]);
    const hidden = spans(api.urlPasswords);
    protection(sample, spans(parent.urlPasswords), { hidden, shown: api.hideUrlPassword(source) });
    assert.deepEqual(hidden, owners);
    const doc = { blocks: [{ type: 'code', value: source }] };
    const result = api.redactDoc(doc);
    assert.equal(result.doc.blocks[0].value, unchanged ? title : prefix + '[redacted secret]' + suffix);
    assert.deepEqual(api.handler({ doc }, {}).structuredContent, result);
    if (source.startsWith('{') || source.startsWith('[1')) JSON.parse(result.doc.blocks[0].value);
  }
  for (const text of ['[x](https://h#token=x', '[x](https://h/' + '('.repeat(33) + p + ')'.repeat(33) + '#token=x)']) {
    for (const fn of [api.hideUrlPassword, api.urlPasswords])
      assert.throws(() => fn(text), { name: 'MaskingRefused', message: 'URL masking could not finish' });
    const doc = { blocks: [{ text }] };
    assert.throws(() => api.redactDoc(doc), { code: 'bad_argument', message: 'URL masking could not finish' });
    assert.throws(() => api.handler({ doc }, {}), e => e.code === -32602 && e.data.code === 'bad_argument');
  }
}

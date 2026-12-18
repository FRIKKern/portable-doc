import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RENDER_TIMEOUT_MS, configFromEnv } from './index.js';
import { configWarnings } from './warnings.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readerUrl } from './render.js';

test('BARKPARK_TIMEOUT_MS takes a whole number of ms from 1 to 60000; anything else is the default', () => {
  assert.equal(configFromEnv({}).timeoutMs, RENDER_TIMEOUT_MS);
  for (const [value, ms] of [['1', 1], ['300', 300], ['60000', 60_000]]) assert.equal(configFromEnv({ BARKPARK_TIMEOUT_MS: value }).timeoutMs, ms);
  for (const value of ['', '0', '-5', '1.5', 'abc', '60001', '2147483648', ' ', '1e3x']) {
    assert.equal(configFromEnv({ BARKPARK_TIMEOUT_MS: value }).timeoutMs, RENDER_TIMEOUT_MS, value);
  }
});

test('BARKPARK_TOKEN is read as given', () => {
  assert.equal(configFromEnv({}).token, undefined);
  assert.equal(configFromEnv({ BARKPARK_TOKEN: 'synthetic' }).token, 'synthetic');
});

test('BARKPARK_URL: missing, not a URL, not http, with a user or password (never echoed), a path prefix, query and hash dropped', () => {
  assert.equal(configFromEnv({}).base, undefined);
  assert.match(readerUrl(undefined).error, /render needs BARKPARK_URL/);
  assert.match(readerUrl('').error, /render needs BARKPARK_URL/);
  assert.match(readerUrl('guerrilla').error, /is not a URL/);
  assert.match(readerUrl('ftp://x').error, /must be http or https/);
  for (const base of ['http://[secret9f3a', 'https://user:secret9f3a@h.example', 'https://secret9f3a@h.example', 'http://:secret9f3a@h.example']) {
    assert.doesNotMatch(readerUrl(base).error, /secret9f3a/, base);
  }
  for (const base of ['https://user:secret9f3a@h.example', 'https://secret9f3a@h.example', 'http://:secret9f3a@h.example']) {
    assert.match(readerUrl(base).error, /must not carry a user or password/, base);
  }
  assert.equal(readerUrl('https://h.example').url, 'https://h.example/v1/plugins/bulldocs/render');
  assert.equal(readerUrl('https://h.example/w/a/p/b//').url, 'https://h.example/w/a/p/b/v1/plugins/bulldocs/render');
  assert.equal(readerUrl('http://h.example:4000/?x=1#y').url, 'http://h.example:4000/v1/plugins/bulldocs/render');
});

test('BARKPARK_URL: a path holding a long run of / is read in linear time, its trailing slashes still dropped', () => {
  const run = '/'.repeat(100_000);
  const render = '/v1/plugins/bulldocs/render';
  assert.equal(underBudget(250, () => readerUrl(`https://h.example/a${run}b`)).url, `https://h.example/a${run}b${render}`);
  assert.equal(underBudget(250, () => readerUrl(`https://h.example/a${run}b${run}`)).url, `https://h.example/a${run}b${render}`);
  assert.equal(underBudget(250, () => readerUrl(`https://h.example${run}`)).url, `https://h.example${render}`);
  assert.equal(underBudget(250, () => readerUrl(`https://h.example/a${run}?x=1#y`)).url, `https://h.example/a${render}`);
  assert.equal(readerUrl('https://h.example/').url, `https://h.example${render}`);
  assert.equal(readerUrl('https://h.example//').url, `https://h.example${render}`);
  assert.equal(readerUrl('https://h.example/a/b').url, `https://h.example/a/b${render}`);
  assert.equal(readerUrl('https://h.example/a/%2F/').url, `https://h.example/a/%2F${render}`);
});

test('configWarnings names each ignored timeout and refused URL, one line each, never echoing the URL', () => {
  assert.deepEqual(configWarnings({}), []);
  assert.deepEqual(configWarnings({ BARKPARK_TIMEOUT_MS: '', BARKPARK_URL: '' }), []);
  assert.deepEqual(configWarnings({ BARKPARK_TIMEOUT_MS: '60000', BARKPARK_URL: 'https://h.example', BARKPARK_TOKEN: 'tok' }), []);
  for (const value of ['0', '1.5', 'abc', '60001']) {
    assert.deepEqual(configWarnings({ BARKPARK_TIMEOUT_MS: value }), [`BARKPARK_TIMEOUT_MS ${JSON.stringify(value)} is not a whole number from 1 to 60000; using ${RENDER_TIMEOUT_MS}`], value);
  }
  const [line, ...rest] = configWarnings({ BARKPARK_URL: 'https://user:secret9f3a@h.example', BARKPARK_TOKEN: 'tok' });
  assert.deepEqual(rest, []);
  assert.match(line, /must not carry a user or password.*html renders will fail/);
  assert.doesNotMatch(line, /secret9f3a/);
  assert.equal(configWarnings({ BARKPARK_TIMEOUT_MS: 'abc', BARKPARK_URL: 'not a url', BARKPARK_TOKEN: 'tok' }).length, 2);
});

test('configWarnings names a BARKPARK_TOKEN missing or not printable ASCII when BARKPARK_URL is set, never echoing it', () => {
  assert.deepEqual(configWarnings({ BARKPARK_TOKEN: 'has space' }), []);
  for (const env of [{ BARKPARK_URL: 'https://x.example' }, { BARKPARK_URL: 'https://x.example', BARKPARK_TOKEN: '' }]) {
    const lines = configWarnings(env);
    assert.equal(lines.length, 1);
    assert.match(lines[0], /BARKPARK_TOKEN is not; html renders will fail/);
  }
  for (const token of ['tok9f3a secret', 'tok9f3a\nsecret', 'tok9f3aé']) {
    const lines = configWarnings({ BARKPARK_URL: 'https://x.example', BARKPARK_TOKEN: token });
    assert.equal(lines.length, 1, JSON.stringify(token));
    assert.match(lines[0], /BARKPARK_TOKEN must be printable ASCII/);
    assert.doesNotMatch(lines[0], /tok9f3a/);
  }
});

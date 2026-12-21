// SPDX-License-Identifier: Apache-2.0
// A request line's closing HTTP/x version is cut in one pass (http-import.js dropVersion). Before, the
// address went through /\s+HTTP\/[\d.]+$/i, which tried again from each space of a long run inside the
// address and scanned to its end: 80,000 spaces took seconds. The cut is the same as that regex's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromHttp } from './http-import.js';

const RUN = 80_000;
const path = (line) => fromHttp(line).doc.blocks.find((b) => b.type === 'api-endpoint').path;
const old = (url) => url.replace(/\s+HTTP\/[\d.]+$/i, '');

test("http: trimEnd's white space is exactly \\s's, so the version's spaces are cut the same", () => {
  const differ = [];
  for (let c = 0; c <= 0xffff; c++) {
    const ch = String.fromCharCode(c);
    if (/\s/.test(ch) !== (ch.trimEnd() === '')) differ.push(c.toString(16));
  }
  assert.equal(differ.join(' '), '');
});

test('http: a request line with a long space run inside its address is read in linear time', () => {
  const line = `GET /a${' '.repeat(RUN)}b`;
  assert.equal(underBudget(50, () => path(line)), `/a${' '.repeat(RUN)}b`);
  const tabs = `/a${'\t'.repeat(RUN)}b HTTP/1.1`;
  assert.equal(underBudget(50, () => path(tabs)), `/a${'\t'.repeat(RUN)}b`);
});

test('http: the version is cut exactly as the old regex cut it', () => {
  const cases = [
    'GET /a HTTP/1.1', 'GET /a http/2', 'GET /a \t HTTP/1.1', 'GET /a HTTP/', 'GET /a HTTP/1.1x', 'GET /aHTTP/1.1',
    'GET /a HTTP/1.1 HTTP/2', 'GET HTTP/1.1', '/a  hTtP/..', '/a HTTP/3', '/a HTTP/3', 'GET /a HTTPS/1.1', 'GET /a HTTP/1.1HTTP/2',
  ];
  for (const c of cases) {
    const m = /^([A-Z]+)\s+(\S.*)$/.exec(c.trim());
    assert.equal(path(c), old(m ? m[2] : c.trim()), c);
  }
  // Random lines over the characters the regex cares about.
  const alphabet = [' ', '\t', ' ', 'H', 'T', 'P', 'h', 't', 'p', '/', '1', '.', 'x', 's'];
  let seed = 7;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
  for (let i = 0; i < 5000; i++) {
    let url = 'x';
    for (let n = next() % 16; n > 0; n--) url += alphabet[next() % alphabet.length];
    url += ['', ' HTTP/1.1', '\tHTTP/2', ' http/.', 'HTTP/1'][next() % 5];
    const trimmed = url.trim();
    assert.equal(path(`/${trimmed}`), old(`/${trimmed}`), JSON.stringify(trimmed));
  }
});

// SPDX-License-Identifier: Apache-2.0
// fromHar hides a URL's userinfo up to the last @ before the host, so a password holding an @ is hidden whole.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHar } from './har-import.js';

const entry = (url, headers = []) => ({ startedDateTime: '2026-03-04T10:00:01.000Z', time: 10, request: { method: 'GET', url, headers }, response: { status: 200, statusText: 'OK', headers: [], content: { mimeType: '', size: 0 } } });
const harOf = (...entries) => JSON.stringify({ log: { version: '1.2', entries } });
const paths = (doc) => doc.blocks.filter((b) => b.type === 'api-endpoint').map((b) => b.path);
const text = (doc) => JSON.stringify(doc);

test('a password with an @ in it is hidden whole, so https://alice:s3c@ret@host shows host, not ret@host', () => {
  const { doc } = fromHar(harOf(entry('https://alice:s3c@ret@api.example.com/items?page=2')));
  assert.deepEqual(paths(doc), ['https://(hidden)@api.example.com/items?page=2']);
  assert.doesNotMatch(text(doc), /s3c|ret@/);
});

test('a Referer address with an @ in its password is hidden whole too', () => {
  const { doc } = fromHar(harOf(entry('https://api.example.com/me', [{ name: 'Referer', value: 'https://bob:p@ss@shop.example.com/' }])));
  assert.match(text(doc), /https:\/\/\(hidden\)@shop\.example\.com\//);
  assert.doesNotMatch(text(doc), /p@ss|ss@shop/);
});

test('an @ after the host (in the path, query or fragment) is no userinfo and stays as written', () => {
  const { doc } = fromHar(harOf(entry('https://api.example.com/u/@me?to=a@b#x@y'), entry('https://ann@api.example.com/a@b')));
  assert.deepEqual(paths(doc), ['https://api.example.com/u/@me?to=a@b#x@y', 'https://(hidden)@api.example.com/a@b']);
});

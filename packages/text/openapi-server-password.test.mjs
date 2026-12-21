// SPDX-License-Identifier: Apache-2.0
// fromOpenApi shows each server's address as text: a password in its user part, or a secret query value, is
// (hidden), as every other importer shows one (url-secret.js); the user name, host, path and other pairs stay.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromOpenApi } from './openapi-import.js';

const PASS = ['Synth', 'Pass', '9'].join('');
const text = (v) => JSON.stringify(v);

const api = (servers) => JSON.stringify({ openapi: '3.0.3', info: { title: 'Synthetic API', version: '1' }, servers, paths: {} });

test("a password in a server's address is (hidden), the rest of the address kept", () => {
  const { doc } = fromOpenApi(api([
    { url: `https://deploy:${PASS}@api.example.com/v1`, description: 'Staging' },
    { url: `https://api.example.com/v2?api_key=${PASS}&region=eu` },
  ]));
  const out = text(doc);
  assert.ok(!out.includes(PASS), 'the password is not in the doc');
  assert.ok(out.includes('https://deploy:(hidden)@api.example.com/v1 — Staging'), out);
  assert.ok(out.includes('https://api.example.com/v2?api_key=(hidden)&region=eu'), out);
});

test('a server address with no secret is kept as written', () => {
  const { doc } = fromOpenApi(api([{ url: 'https://api.example.com/{version}', description: 'Live' }]));
  assert.ok(text(doc).includes('https://api.example.com/{version} — Live'));
});

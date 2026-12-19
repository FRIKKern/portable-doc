// SPDX-License-Identifier: Apache-2.0
// One synthetic matrix for the focused tests and scripts/compare-url-userinfo.mjs.
import assert from 'node:assert/strict';

export function postman(fromPostman, url, raw = false) {
  const info = { name: 'Synthetic', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' };
  const request = raw ? { method: 'POST', url: 'h', body: { mode: 'raw', raw: url } } : { method: 'GET', url };
  const item = [{ name: 'Read', request }];
  const { doc } = fromPostman(JSON.stringify({ info, item }));
  if (raw) return doc.blocks.find((b) => b.type === 'code').value;
  return doc.blocks.find((b) => b.type === 'api-endpoint').path;
}

// In an ambiguous token, a path or fragment ending in @x could itself be part of the password.
// Mask through that last @ even if this hides a host or port. Keep a clear trailing ?to=a@b.
export const passwords = [
  'pa@ss', 'pa=ss', 'pa;ss', 'pa&ss', 'pa:ss', 'pa/ss', 'pa%ss', 'pa%40ss', 'pa#ss', 'pa?ss',
  'p@TAIL==;more', 'p@TAIL==&more', '//AB=CD', '//AB', 'pa//ss', '//AB/CD', 'pa//', 'pa/?#ss', 'p@one@two', 'p@a=b',
  '123;ab=cd', 'p@TAIL;more=abc', 'pa/ss/', 'p@TAIL/ss',
];
export const destinations = [
  ['host/x=y', 'host/x=y'],
  ['host?to=a@b', 'host?to=a@b'],
  ['host#ref@x', 'x'],
  ['host//section@x?to=a@b', 'x?to=a@b'],
  ['host:8443/a@b?to=c@d', 'b?to=c@d'],
  ['[2001:db8::1]:443/x=y?to=a@b', '[2001:db8::1]:443/x=y?to=a@b'],
  ['host/x', 'host/x'],
  ['host', 'host'],
];

export const regressions = [
  ['https://team;ci:Synth9@host/x', 'https://(hidden)@host/x', 'https://team;ci:(hidden)@host/x'],
  ['https://glpat-Synthetic1234567890@host/x', 'https://(hidden)@host/x', 'https://(hidden)@host/x'],
  ['https://u:p@h?token=abc?x=1@Synth9', 'https://(hidden)', 'https://u:(hidden)'],
  ['{"url":"https://u:p@host/x","mail":"a@b"}', '{"url":"https://(hidden)@host/x","mail":"a@b"}'],
  ["https://u:pa'ss@host", 'https://(hidden)@host', 'https://u:(hidden)@host'],
  ['https://u:p@TAIL#token=abc@Synth9', 'https://(hidden)', 'https://u:(hidden)'],
  ['note=x\nhttps://u:p@TAIL;token=abc@host/x', 'note=x\nhttps://(hidden)'],
  ['https://guest@host/mod@v1', 'https://guest@host/mod@v1', 'https://guest@host/mod@v1'],
];

export const overlaps = ['123;token=abc', 'p@TAIL;token=abc', 'p@TAIL?password=abc'].map((password) =>
  [`https://u:${password}@Synth9`, 'https://(hidden)', 'https://u:(hidden)']);

export function casesFor(password, cases = destinations) {
  assert.ok(cases.length > 0, 'no destinations');
  return cases.map(([destination, visible]) => [
    `https://u:${password}@${destination}`, `https://(hidden)@${visible}`, `https://u:(hidden)@${visible}`,
  ]);
}

export function outputs(api, [input, masked, withUser]) {
  const actual = { raw: postman(api.fromPostman, input, true) };
  const expected = { raw: masked };
  if (withUser !== undefined) {
    Object.assign(actual, {
      postman: postman(api.fromPostman, input),
      shell: api.urlCredentials(input),
      command: api.hideShellSecrets(`curl --url ${input}`).text,
      bare: api.hideShellSecrets(`curl ${input}`).text,
      environment: api.hideValueSecrets(`DB=${input}`).text,
      shared: api.hideUrlPassword(input),
    });
    Object.assign(expected, {
      postman: masked,
      shell: masked,
      command: `curl --url ${masked}`,
      bare: `curl ${masked}`,
      environment: `DB=${masked}`,
      shared: withUser,
    });
  }
  return { actual, expected };
}

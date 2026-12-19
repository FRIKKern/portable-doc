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
// Keep a clear trailing ?to=a@b except where the legacy pass already covered it.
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

const nested = (url) => JSON.stringify({ nested: JSON.stringify({ url, mail: 'a@b' }) });

export const regressions = [
  ['https://a@b:Xy9@host/x', 'https://(hidden)@host/x', 'https://a@b:(hidden)@host/x'],
  ['https://u?x:Pa;ss@host/x', 'https://(hidden)@host/x', 'https://u?x:(hidden)@host/x'],
  ['https://u#x:Pa&ss@host/x', 'https://(hidden)@host/x', 'https://u#x:(hidden)@host/x'],
  ['https://h/#redirect=https://app?token=Synth9', 'https://h/#redirect=https://app?token=(hidden)', 'https://h/#redirect=https://app?token=(hidden)', { urls: ['https://app?token=Synth9'] }],
  ['url=https://u:p@host/x&other=https://v:q@second/y', 'url=https://(hidden)@host/x&other=https://(hidden)@second/y', undefined, { urls: ['https://u:p@host/x', 'https://v:q@second/y'] }],
  [nested('https://u:p@host/x'), nested('https://(hidden)@host/x')],
  ['https://team;ci:Synth9@host/x', 'https://(hidden)@host/x', 'https://team;ci:(hidden)@host/x'],
  ['https://glpat-Synthetic1234567890@host/x', 'https://(hidden)@host/x', 'https://(hidden)@host/x'],
  ['https://u:p@h?token=abc?x=1@Synth9', 'https://(hidden)', 'https://u:(hidden)'],
  ['{"url":"https://u:p@host/x","mail":"a@b"}', '{"url":"https://(hidden)@host/x","mail":"a@b"}'],
  ["https://u:pa'ss@host", 'https://(hidden)@host', 'https://u:(hidden)@host'],
  ['https://u:p@TAIL#token=abc@Synth9', 'https://(hidden)', 'https://u:(hidden)'],
  ['note=x\nhttps://u:p@TAIL;token=abc@host/x', 'note=x\nhttps://(hidden)'],
  ['https://guest@host/mod@v1', 'https://(hidden)@host/mod@v1', 'https://guest@host/mod@v1'],
];

export const overlaps = ['123;token=abc', 'p@TAIL;token=abc', 'p@TAIL?password=abc'].map((password) =>
  [`https://u:${password}@Synth9`, 'https://(hidden)', 'https://u:(hidden)']);

export function casesFor(password, cases = destinations) {
  assert.ok(cases.length > 0, 'no destinations');
  return cases.map(([destination, visible]) => {
    // I1 retains main's extra coverage. A single / before the first @ made
    // shell and shared scan to the recipient. With no path, shared also hid
    // it unless a leading // or earlier @ before a slash stopped the scan.
    const slash = !destination.includes('//') && ['pa/ss', 'pa/?#ss', 'pa/ss/'].includes(password);
    const shared = destination === 'host?to=a@b' && !password.startsWith('//') && password !== 'p@TAIL/ss';
    const tail = visible.slice(visible.lastIndexOf('@') + 1);
    return [
      `https://u:${password}@${destination}`, `https://(hidden)@${visible}`,
      `https://u:(hidden)@${slash || shared ? tail : visible}`, { shell: `https://(hidden)@${slash ? tail : visible}` },
    ];
  });
}

export function outputs(api, [input, masked, withUser, { shell = masked, bare = shell } = {}]) {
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
      shell,
      command: `curl --url ${shell}`,
      bare: `curl ${bare}`,
      environment: `DB=${shell}`,
      shared: withUser,
    });
  }
  return { actual, expected };
}

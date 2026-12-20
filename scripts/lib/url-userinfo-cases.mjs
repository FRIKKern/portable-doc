// SPDX-License-Identifier: Apache-2.0
// Synthetic #3653 matrix (233babf9). These historical targets measure the old
// proposal only. The fixed verdicts specify the approved replacements.
import assert from 'node:assert/strict';

export const passwords = [
  'pa@ss', 'pa=ss', 'pa;ss', 'pa&ss', 'pa:ss', 'pa/ss', 'pa%ss', 'pa%40ss', 'pa#ss', 'pa?ss',
  'p@TAIL==;more', 'p@TAIL==&more', '//AB=CD', '//AB', 'pa//ss', '//AB/CD', 'pa//', 'pa/?#ss', 'p@one@two', 'p@a=b',
  '123;ab=cd', 'p@TAIL;more=abc', 'pa/ss/', 'p@TAIL/ss',
];
export const destinations = [
  ['host/x=y', 'host/x=y'], ['host?to=a@b', 'host?to=a@b'], ['host#ref@x', 'x'],
  ['host//section@x?to=a@b', 'x?to=a@b'],
  ['host:8443/a@b?to=c@d', 'b?to=c@d'],
  ['[2001:db8::1]:443/x=y?to=a@b', '[2001:db8::1]:443/x=y?to=a@b'],
  ['host/x', 'host/x'], ['host', 'host'],
];

export const overlaps = ['123;token=abc', 'p@TAIL;token=abc', 'p@TAIL?password=abc'].map((password) =>
  [`https://u:${password}@Synth9`, 'https://(hidden)', 'https://u:(hidden)']);

export function casesFor(password, cases = destinations) {
  assert.ok(cases.length > 0, 'no destinations');
  return cases.map(([destination, visible]) => {
    // Retain legacy masks that already crossed into a recipient.
    const slash = !destination.includes('//') && ['pa/ss', 'pa/?#ss', 'pa/ss/'].includes(password);
    const shared = destination === 'host?to=a@b' && !password.startsWith('//') && password !== 'p@TAIL/ss';
    const tail = visible.slice(visible.lastIndexOf('@') + 1);
    return [
      `https://u:${password}@${destination}`, `https://(hidden)@${visible}`,
      `https://u:(hidden)@${slash || shared ? tail : visible}`, { shell: `https://(hidden)@${slash ? tail : visible}` },
    ];
  });
}

export const prefixes = [
  'ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_', 'glpat-', 'xoxa-', 'xoxb-', 'xoxp-', 'xoxr-', 'xoxs-',
  'npm_', 'sk_live_', 'sk_test_', 'rk_live_', 'rk_test_', 'sk-', 'AKIA', 'ASIA', 'AIza',
];
export const punctuation = [...'@=;&:/%#?"\'\\', '%40', '//', '@TAIL;more=abc', '@a=b'];
const masked = 'https://(hidden)@host/x';

function* contexts(input, withUser, shown = masked) {
  // Main's bare curl pair rule treats github_pat_ followed by = as a
  // secret name. Its value already includes the host in these six cases.
  const bare = /:github_pat_Synth(?:@a)?=/.test(input) ? 'https://(hidden)' : shown;
  yield [input, shown, withUser, { bare }];
  const form = (url) => `url=${JSON.stringify(url)}&mail=a@b`;
  const single = (url) => "url='" + url.replace(/['\\]/g, "\\$&") + "'&mail=a@b";
  for (const wrap of [json, form, single]) yield [wrap(input), wrap(shown)];
}

const first = 'https://u:p@host/x', second = 'https://v:q@second/y';
const shared = 'https://u:(hidden)@host/x', other = 'https://(hidden)@second/y';
const json = (url) => JSON.stringify({ url, mail: 'a@b' });
const nest = (value) => JSON.stringify({ nested: value });
const join = (a, sep, b) => (sep === '&other=' ? 'url=' : '') + a + sep + b;

export function* sweep() {
  for (const password of ['p', 'p@q', 'p=ss', 'pa%40ss', 'pa;ss']) {
    const input = `https://u:${password}@host/x`;
    for (const sep of [' ', ',', '|', '?next=', '?x=1&other=', '&other='])
      yield [join(input, sep, second), join(masked, sep, other), join(shared, sep, 'https://v:(hidden)@second/y')];
    const pair = (url, other) => JSON.stringify({ url, other, mail: 'a@b' });
    for (const wrap of [x => x, JSON.stringify, x => x.replaceAll('"', '\\"')])
      yield [wrap(pair(input, second)), wrap(pair(masked, other))];
    const form = (a, b) => `url="${a}"&other="${b}"&mail=a@b`;
    yield [form(input, second), form(masked, other)];
  }
  for (const key of ['url', 'link']) yield [first, masked, shared].map(url => key + '=' + url + '&mail=a@b');
  for (const field of ['?next=', '#redirect=']) {
    const prefix = 'https://outer/path' + field;
    for (const suffix of ['&other=a@b', '&x=1&other=a@b', '&other=' + second])
      yield [prefix + first + suffix, prefix + masked + suffix.replace(second, other)];
  }
  for (const sep of ['?flag', '?x=1', '?x=1&y=2']) yield [first, masked, shared].map(url => url + sep + '&mail=a@b');
  for (const user of ['u?x', 'u#x', 'a@b'])
    for (const password of ['Pa&ss=Syn9', 'p@a=b', 'p=//Synth9', 'p://Synth9'])
      yield* contexts(`https://${user}:${password}@host/x`, `https://${user}:(hidden)@host/x`);
  for (const name of ['u', 'a@b', 'u?x', 'u#x']) {
    for (const mark of punctuation) {
      const input = `https://${name}:Syn${mark}9@host/x`;
      const shown = `https://${name}:(hidden)@host/x`;
      yield* contexts(input, shown);
      for (const sep of ['?', '#']) yield [input, masked, shown].map(url => 'https://outer/path' + sep + 'redirect=' + url);
      for (const sep of [' ', '\n', '&other=', '?next=', ',']) yield [join(input, sep, second), join(masked, sep, other)];
      let pair = [json(input), json(masked)];
      for (let depth = 1; depth <= 3; depth++) yield (pair = pair.map(nest));
    }
  }
  for (const sep of ['?', '#']) {
    const prefix = 'https://h/' + sep + 'next=https://app?token=';
    yield [prefix + 'Synth9', prefix + '(hidden)', prefix + '(hidden)'];
  }
  for (const prefix of prefixes) {
    for (const suffix of ['Syn', 'Synthetic1234567890']) yield* contexts(`https://${prefix}${suffix}@host/x`, masked);
    for (const user of ['u', 'team;ci', 'team&ci'])
      for (const mark of punctuation) yield* contexts(`https://${user}:${prefix}Synth${mark}Tail9@host/x`, `https://${user}:(hidden)@host/x`);
  }
  for (const sep of ['?', '#', ';', '&'])
    for (const field of ['token', 'access_token', 'password'])
      for (const tail of ['x=1', 'to=a']) yield* contexts(`https://u:p@TAIL${sep}${field}=abc?${tail}@Synth9`, 'https://u:(hidden)', 'https://(hidden)');
  for (const name of ['token[]', 'access_token[0]', 'token' + 'x'.repeat(64)]) yield [`https://u:p@h?${name}=abc?x=1@Synth9`, 'https://(hidden)'];
  for (const token of ['Synth123', 'SyntheticWithoutDigit']) yield* contexts(`https://${token}@host/x`, masked);
}

// Approved verdicts. A gap names each exit whose bytes differ from its target.
// «…» bounds each permitted addition independently of the expected rendering.
// The JWT, allow-list and 16 Postman occurrences in exits() also pass round 6.
const whole = 'raw postman shell command bare environment';
const credential = (round, gaps, user, tail, name = 'u') => [
  round, gaps, 'https://«' + user + '»@' + tail, 'https://(hidden)@' + tail, 'https://' + name + ':(hidden)@' + tail,
];
export const verdicts = [
  credential(1, '', 'u:pa;ss', 'host/x=y'),
  credential(1, whole, 'u:p@TAIL==;more', 'host/x'),
  credential(1, whole + ' shared', 'u://AB=CD', 'host'),
  credential(1, whole + ' shared', 'u://AB', 'host?to=a@b'),
  credential(1, whole + ' shared', 'u://v:pass', 'host'),
  credential(2, '', 'u:123;ab=cd', 'host/x'),
  credential(2, whole, 'u:p@TAIL;more=abc', 'host/x'),
  credential(2, 'raw postman', 'u:pa/ss/', 'host'),
  credential(3, 'raw postman shared', "u:pa'ss", 'host'),
  // Hide the suspect host locally and the pair separately. Main's shared
  // mask already crosses the field name and must cover the pair tail too.
  [3, whole + ' shared', 'https://u:p@«TAIL»#token=«abc@Synth9»', 'https://(hidden)@(hidden)#token=(hidden)', 'https://u:(hidden)'],
  [3, 'raw', 'note=x\nhttps://u:p@«TAIL»;token=«abc@host/x»', 'note=x\nhttps://(hidden)@(hidden);token=(hidden)'],
  [3, '', 'https://guest@host/mod@v1', 'https://(hidden)@host/mod@v1', 'https://guest@host/mod@v1'],
  credential(4, '', 'team;ci:Synth9', 'host/x', 'team;ci'),
  [4, '', 'https://glpat-Synthetic1234567890@host/x', masked, masked],
  [4, whole + ' shared', 'https://u:p@«h»?token=«abc?x=1@Synth9»', 'https://(hidden)@(hidden)?token=(hidden)', 'https://u:(hidden)'],
  [4, '', json(first), json(masked)],
  credential(5, '', 'a@b:Xy9', 'host/x', 'a@b'),
  credential(5, 'raw postman', 'u?x:Pa;ss', 'host/x', 'u?x'),
  credential(5, 'raw postman', 'u#x:Pa&ss', 'host/x', 'u#x'),
  [5, 'raw postman shell environment', 'https://h/#redirect=https://app?token=«Synth9»', 'https://h/#redirect=https://app?token=(hidden)', 'https://h/#redirect=https://app?token=(hidden)'],
  [5, '', join(first, '&other=', second), join(masked, '&other=', other)],
  [5, '', nest(json(first)), nest(json(masked))],
  [6, '', first + ';' + second, masked + ';' + other, shared + ';https://v:(hidden)@second/y'],
  [6, '', JSON.stringify({ url: 'https://h?token=Syn9\\', mail: 'a@b' }), '{"url":"https://h?token=(hidden)","mail":"a@b"}'],
  ['stopgap', '', 'url=https://u:p@h&token=abc@TAIL', 'url=https://(hidden)@h&token=(hidden)'],
].map(([round, parentGaps, annotated, ...targets], i) => {
  // PR 5 closes the shared exit only. Postman, shell and raw stay pinned.
  const gaps = [3, 4, 5, 9, 10, 15].includes(i + 1) ? parentGaps.replace(' shared', '') : parentGaps;
  const owners = [];
  const input = annotated.replace(/«([^»]+)»/g, (_, token, at) => {
    const start = at - 2 * owners.length;
    owners.push([start, start + token.length]);
    return token;
  });
  return { round, parentGaps, gaps, owners, row: [input, ...targets] };
});

// Reconstruct #3653's original order and its three obsolete whole-field targets.
export const regressions = [5, 4, 3].flatMap(round => verdicts.filter(v => v.round === round).map(({ row: [input, target, ...rest] }) =>
  [input, target.replace(/@\(hidden\)[#?;]token=\(hidden\)$/, ''), ...rest]));

// Other URL expectations added or changed in #3653 outside its generated
// matrix. Pin the final historical targets, including superseded port rules.
// Round 0 is the opening patch. These are evidence, not activation criteria.
const overlap = 'https://u:ab@h;password=x@Synth9';
const port = 'https://a.example:8443';
export const history = [
  [0, 'raw', 'url=https://u:p@h;token=abc@TAIL', 'url=https://(hidden)@h;token=(hidden)'],
  ...['&', ';'].map(sep => [0, 'raw', `url=https://u:pa${sep}ss@h&token=abc@TAIL`, 'url=https://(hidden)@h&token=(hidden)']),
  ...['=', '=='].map(pad => [0, 'shell bare environment', `https://u:p@TAIL${pad}@host/x`, masked]),
  [0, 'shared', 'https://u://AB==@host/x', shared],
  ...['|', ','].flatMap(sep => ['', '?token=Synth8'].map(query => {
    const next = sep + 'https://docs.example/guide';
    return [0, 'shared', overlap + next + query, 'https://u:(hidden)' + next + (query && '?token=(hidden)')];
  })),
  ...['', ',more|still-secret'].map(tail => [0, 'shared', overlap + tail, 'https://u:(hidden)']),
  [0, 'shared', 'password=https://u:a#Synth9@host', 'password=(hidden)@host'],
  ...['?token', '&token', '?password', ';key'].map(pair => [2, 'command', `https://u:p@h${pair}=abc@SYNTHETIC`, 'https://(hidden)']),
  [2, 'command', 'https://u:p@h,secret=abc@SYNTHETIC', 'https://(hidden)@h,secret=(hidden)'],
  ...['#frag', '?q=1'].map(tail => [2, 'shell', `https://u:p@h${tail}@x`, 'https://(hidden)@x']),
  [2, 'shared', 'https://h:8443/a//u/@me', 'https://h:(hidden)@me'],
  [2, 'shared', 'jdbc:sqlserver://db.example:1433;user=sa;password=ab//cd@Synth9', 'jdbc:sqlserver://db.example:(hidden)'],
  [2, 'shared', port + '//p&password=user@Synth9', 'https://a.example:(hidden)'],
  [2, 'shared', port + '//password=user@Synth9', 'https://a.example:(hidden)@Synth9'],
  ...['//users/@me', '//users@me'].map(path => [2, 'shared', port + path, 'https://a.example:(hidden)@me']),
  [2, 'shared', 'https://a.example:p//a/b/@c', 'https://a.example:(hidden)@c'],
  [2, 'shared', 'https://h:8443/u/@me ?access_token=(hidden)', 'https://h:(hidden)@me ?access_token=(hidden)'],
  [3, 'shell bare environment', 'https://ghp_abcdefghijklmnop1234@github.com/mod@v1', 'https://(hidden)@github.com/mod@v1'],
  [6, 'shell', 'https://TOKEN@host:8443/u/@me', 'https://(hidden)@host:8443/u/@me'],
  [6, 'shared', port + '?next=//h&password=user@Synth9#frag', port + '?next=//h&password=(hidden)#frag'],
  [6, 'postman', 'https://ann@api.example.com/a@b', 'https://(hidden)@api.example.com/a@b'],
  [6, 'postman', 'https://api.example.com/u/@me?to=a@b#x@y', 'https://api.example.com/u/@me?to=a@b#x@y'],
  [6, 'postman', 'https://alice:s3c@ret@api.example.com/items?page=2', 'https://(hidden)@api.example.com/items?page=2'],
  [6, 'variable', 'postgres://app:va@r@db.example.com/app', 'postgres://(hidden)@db.example.com/app'],
  [6, 'header', 'DB=postgres://u:hd@r@db.example.com', 'DB=postgres://(hidden)@db.example.com'],
  [6, 'raw', '{"dsn": "mysql://u:bo@dy@db.example.com/app"}', '{"dsn": "mysql://(hidden)@db.example.com/app"}'],
];

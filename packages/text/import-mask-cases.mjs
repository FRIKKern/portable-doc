// SPDX-License-Identifier: Apache-2.0
// Addresses made from the parts of a URL (import-mask.test.mjs): each user, password and field value holds a sign that
// means something to a URL, to a format or to an importer. The secret is in two halves, one on each side of the
// sign, so half a password shown is found too. Synthetic values only, the same on every run.

export const HALVES = ['Synth9pwQ', 'Zeta7kvRm'];
const [A, B] = HALVES;
const SIGNS = ['', '?', '#', '//', '/', ',', '%', '%25', '@', ':', '\\', '{', '}', '$', '&', ';', '|', '=', '+', '~', '(', ')', '[', ']', '//,', '?#', '@/', '{}', '\\/', '1234?', ':1234#'];
// A user holds no / here: https://a/b:c@d is the host a and its path, as an image's name and digest are written.
const USERS = ['bob', 'john.doe', 'localhost', 'a-b', '', '1234', 'alice@example.com', 'us?er', 'us#er', 'us,er', 'us%er', 'us{er}', 'us$er', 'us\\er'];
const HOSTS = ['h.example.test', 'h.example.test:8443', 'registry:8080', '[::1]:8080', 'localhost', 'h'];
const SCHEMES = ['https', 'https', 'postgres', 'git+https', 'jdbc:postgresql'];
const FIELDS = ['token', 'password', 'sig', 'api_key', '%74oken'];
const AFTER = ['', '/x', '/@scope/name', '?package=@babel/core', '/x?email=a@b.example&c=1', '/x#@y'];
// A field's value ends at these, as the shared masking reads it. A user that is a token holds no : (that is a password).
const ENDS_FIELD = /[&;#]/;
const ENDS_TOKEN = /[/:]/;

/** `count` addresses as { address, field }, `field` the name of a query field that holds a secret, if any. */
export function addresses(seed, count, long = 0) {
  let state = seed;
  const pick = (list) => list[(state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) % 65521 % list.length];
  const pad = () => (long ? 'a'.repeat(pick([0, long])) : '');
  return Array.from({ length: count }, (_, i) => {
    const sign = SIGNS[i % SIGNS.length];
    const value = pick([`${A}${pad()}${sign}${pad()}${B}`, `${A}${pad()}${sign}${B}`, `${sign}${A}${pad()}${B}`, `${A}${pad()}${B}${sign}`]);
    const scheme = pick(SCHEMES);
    const host = pick(HOSTS);
    const kind = i % 5;
    if (kind === 0 && !ENDS_FIELD.test(value)) {
      const field = pick(FIELDS);
      return { address: `${scheme}://${host}/x?${pick(['', 'a=1&'])}${field}=${value}${pick(['', '&email=a@b.example', '&b=2'])}`, field };
    }
    if (kind === 1 && !ENDS_TOKEN.test(value)) return { address: `${scheme}://${value}@${host}${pick(AFTER)}` };
    return { address: `${scheme}://${pick(USERS)}:${value}@${host}${pick(AFTER)}` };
  });
}

/** Ordinary content that holds no password: each is read as it is written. */
export const ORDINARY = [
  'https://h.example.test/x', 'https://h.example.test:8443/a?b=1&c=2#top', 'http://[::1]:8080/x', 'http://[::1]:8080/@scope/name', 'http://[::1]:8080/x?email=alice@example.com', 'http://[fe80::1]?package=@babel/core',
  'http://registry:8080?package=@babel/core', 'http://api:3000?email=alice@example.com', 'http://localhost:3000#@scope', 'https://example.org?package=@babel/core', 'https://example.org:8443?package=@babel/core',
  'https://h.example.test/@scope/name@1.2', 'https://h.example.test:8443/u/@me', '@scope/name', 'npm:@scope/name@^1.0.0', 'alice@example.com', 'mailto:alice@example.com', 'ssh://git@h.example.test/a.git', 'git@h.example.test:a/b.git',
  'amqp://guest@h.example.test', 'https://${GH_USER}:${GH_TOKEN}@h.example.test/x', 'https://$GH_USER:$GH_TOKEN@h.example.test/x', 'https://%GH_USER%:%GH_TOKEN%@h.example.test/x', 'https://h.example.test/x?token=${GH_TOKEN}',
  'https://${HOST}:${PORT}/@x', 'https://$HOST:8080?email=a@b.example', 'https://%(user)s:%(password)s@h.example.test', 'http://my_host:80?x=@y', 'https://docs.example.com/a?b=c@d', 'https://h.example.test/a:b@c', 'https://h.example.test//a//b@c',
  '^https?://([^/]+)@h', 'postgres://user@localhost/db', 'http://localhost:3000/@fs/x', 'git+ssh://git@h.example.test/x/y.git#v1', 'docker://a/b@sha256:0123456789abcdef', 'C:\\a\\b@c',
  '${VAR:?password=missing}', 'cond?key=1:0', 'key=value', 'a|b;c=d', '$HOME/x', '*/5', '~/x', '^1.2.3', '../x/**/*.js',
];

const hex = (c) => c.charCodeAt(0).toString(16).padStart(4, '0');
const jsonText = (s) => JSON.stringify(s).slice(1, -1);
const xmlText = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rubyText = (s) => s.replace(/[\\"]/g, '\\$&').replace(/#(?=[{$@])/g, '\\#');
/** The ways each kind of place writes an address: plainly, and with the signs that matter escaped. */
export const WAYS = {
  plain: [(s) => s],
  command: [(s) => s],
  unit: [(s) => s],
  json: [jsonText, (s) => jsonText(s).replaceAll('/', '\\/'), (s) => jsonText(s).replace(/[/:@]/g, (c) => `\\u${hex(c)}`)],
  hcl: [(s) => jsonText(s).replace(/[$%](?=\{)/g, '$&$&'), (s) => jsonText(s).replace(/[$%](?=\{)/g, '$&$&').replaceAll('/', '\\u002f')],
  ruby: [rubyText, (s) => rubyText(s).replaceAll('/', '\\u002f'), (s) => rubyText(s).replaceAll('/', '\\x2f').replaceAll('@', '\\100')],
  xml: [xmlText, (s) => xmlText(s).replaceAll('/', '&#47;'), (s) => xmlText(s).replaceAll('/', '&#x2F;').replaceAll('@', '&#64;')],
};

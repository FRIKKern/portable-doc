// SPDX-License-Identifier: Apache-2.0
// Each settings import's own list of names whose value it hides, and the only values shown under one of them.
//
//   a name on the format's list ─► hidden, but for a value that is harmless by itself (harmless)
//   any other name ──────────────► the rule the imports share (secret-name.js)
//
// The lists stand here as each import has had them. They only grow: a name taken off one would show what was hidden.
// The imports of .http files, Postman, Insomnia, Bruno and HAR have rules of their own (hides-keys.js), and are not here.

import { isPlace, secretKind, secretSetting as sharedSetting, wordsOf } from './secret-name.js';

const FOUR = /KEY|TOKEN|SECRET|PASSWORD/i;
export const FLOOR = Object.freeze({
  caddyfile: FOUR,
  // hideSecrets, which package.json, Podfile, firebase.json, renovate.json and vercel.json use too; and a script's name.
  composer: /KEY|TOKEN|SECRET|PASSWORD|(?:^|[_-])AUTH(?:$|[_-])/i,
  'composer script': FOUR,
  crontab: FOUR,
  csproj: FOUR,
  dockerfile: FOUR,
  dotenv: /KEY|TOKEN|SECRET|PASSWORD|PASS|PRIVATE|SESSION|COOKIE|JWT|CREDENTIAL|(?:^|_)AUTH(?:$|_)/i,
  firebase: /KEY|TOKEN|SECRET|PASSWORD|COOKIE|AUTHORIZATION|(?:^|[_-])AUTH(?:$|[_-])/i,
  gomod: /KEY|TOKEN|SECRET|PASSW|(?:^|_)PASS(?:$|_)|(?:^|_)PAT(?:$|_)|AUTH(?!ORS?(?:$|_))|CREDENTIAL/i,
  makefile: FOUR,
  nginx: /key|password|passwd|secret|user_file/i,
  'nginx header': /^(?:authorization|cookie|proxy-authorization|set-cookie)$|key|token|secret|passw|auth/i,
  podfile: FOUR,
  pom: FOUR,
  redirects: FOUR,
  renovate: FOUR,
  'renovate host': /KEY|TOKEN|SECRET|PASSWORD|ENCRYPTED/i,
  // A command of an import that has hidden no names in one: there the shared rule alone.
  command: /(?!)/,
  // An environment's name and a header, in a unit file's command (shell-secrets.js).
  shell: /KEY|TOKEN|SECRET|PASSW|PASSPHRASE|(?:^|_)PASS(?:$|_)|(?:^|_)PWD(?:$|_)|AUTH(?!ORS?(?:$|_))|COOKIE|SESSION|SESSID|CREDENTIAL|PRIVATE|SID(?:$|_)|(?:^|_)PAT(?:$|_)/i,
  'shell header': /^(?:authorization|proxy-authorization|cookie|set-cookie)$|key|token|secret|passw|auth/i,
  'systemd key': /(?:Key|Token|Secret|Password)(?![a-z])|KEY|TOKEN|SECRET|PASSWORD/,
  terraform: /(?:password|passwd|pwd|secret|token|(?:api|access|secret|private)[_-]?key)$/i,
  vercel: /KEY|TOKEN|SECRET|PASSWORD|^(?:set-)?cookie$|^(?:proxy-)?authorization$/i,
});
// These also hide what a name that ends in PWD or PASS is set to (shortSecret).
const SHORT = new Set(['csproj', 'dotenv', 'makefile', 'pom']);

const NOTHING = /^(?:true|false|yes|no|on|off|null|none|\((?:hidden|set)\)|)$/i;
const REFERENCE = /^(?:\$\{[A-Za-z_][\w.]*\}|\$\([A-Za-z_][\w.]*\))$/;
const TIME = new Set('ttl timeout expiry expires expiration expire lifetime age maxage duration seconds minutes hours days interval ms'.split(' '));
const PLACE = /(?:^|[^a-z])(?:file|dir|path)$/i;
const AMOUNT = /^\d{1,7}(?: ?(ms|[smhdwy]|secs?|seconds?|mins?|minutes?|hours?|days?|weeks?|months?|years?))?$/i;

/**
 * Whether `value`, all of it, is harmless by itself under `name`: nothing, yes or no, ${NAME}, a time under a name that
 * ends as one (TOKEN_TTL), a path under one that ends in FILE, DIR or PATH. A bare number is not, where a password,
 * a PIN or a secret is named.
 */
export function harmless(name, value) {
  const inner = /^(["'])(.*)\1$/s.exec(value)?.[2] ?? value;
  if (inner.length > 1024) return false;
  if (NOTHING.test(inner) || REFERENCE.test(inner)) return true;
  const words = wordsOf(name);
  const last = words.at(-1) === 'in' ? words.at(-2) : words.at(-1);
  const amount = AMOUNT.exec(inner);
  if (amount && TIME.has(last)) return Boolean(amount[1]) || !/pass|pwd|pin|secret/i.test(name);
  return (PLACE.test(name) || /^(?:file|dir|path)$/.test(last ?? '')) && isPlace(inner);
}

// ---- A name whose last word is PWD or PASS

const HUMP = /(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu;
const PART = String.raw`(?:\.{1,2}|\.?(?:[A-Z][a-z]+|[a-z]+)(?:[-_.][a-z]+)*)`;
const REST = String.raw`(?:[\\/]${PART})*`;
const NAMED = String.raw`(?:\$\([\w.-]+\)|\$\{[\w.-]+\}|\$(?:PWD|HOME))`;
const FUNCTION = String.raw`\$\((?:shell (?:pwd|cd)|(?:abspath|realpath|dir) (?:${NAMED}|${PART})?${REST}[\\/]?)\)`;
const FOLDER = new RegExp(String.raw`^(?:(?:~|\.{1,2}|[A-Za-z]:|${NAMED}|${FUNCTION})${REST}|(?:[\\/]${PART})+)?[\\/]?$`);
const noPassword = (value) => value !== '' && (/^(?:true|false|ok|yes|no|\d{1,2})$/i.test(value) || FOLDER.test(value));

/**
 * True when the last word of `name` is PWD or PASS (COMPASS is one word), a number after it or not, so its `value` is a
 * password. Not after TO or BY (FLAGS_TO_PASS), and not for an empty value, a reference, or a value that is no password by
 * its look (PASS := ok, WORK_PWD := $(shell pwd)), in quotes or not.
 */
function shortSecret(name, value) {
  if (value === '' || !/pwd|pass/i.test(name) || /^\W*(?:old)?pwd$/i.test(name) || /^\$(?:\([\w.-]+\)|\{[\w.-]+\})$/.test(value) || noPassword(value) || noPassword(/^(["'])(.*)\1$/s.exec(value)?.[2] ?? '')) return false;
  const words = name.replace(HUMP, ' ').toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter((word) => /\D/.test(word));
  return /^(?:pwd|pass)\d*$/.test(words.at(-1)) && !(/^pass/.test(words.at(-1)) && /^(?:to|by)$/.test(words.at(-2)));
}

/**
 * The rule of one import, by its name in FLOOR: secretName(name) and secretSetting(name, value) say whether the value is
 * hidden, and floor(name) whether the name is on its list.
 */
export function ruleFor(format) {
  const floor = FLOOR[format];
  if (!floor) throw new Error(`no names for ${format}`);
  const secretSetting = (name, value) => {
    if (value === undefined) return floor.test(name) || secretKind(own(name)) === 'secret';
    if (value === '') return false;
    if (floor.test(name) || (SHORT.has(format) && shortSecret(name, value))) return !harmless(name, value);
    return sharedSetting(own(name), value);
  };
  return Object.freeze({
    floor: (name) => floor.test(name),
    secretName: secretSetting,
    secretSetting,
  });
}
// What stands before the = may be an address with a field in it: the shared rule reads the field's name.
const own = (name) => (name.includes('//') ? name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('?'), name.lastIndexOf('&')) + 1) : name);

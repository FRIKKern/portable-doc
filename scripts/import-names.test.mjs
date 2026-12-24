// SPDX-License-Identifier: Apache-2.0
// What a secret is called, on each import in the table (secret-name.js): whatever stands before a secret's word and
// after it (STRIPE_API_KEY_PROD, clientSecretValue), what it is set to is hidden. A name that says something about a
// secret (API_KEY_FILE, TOKEN_TTL) shows a value only when it fits: never a password. The places come from
// fixtures/import-table.mjs, so an import is in this test when it is in that table.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INPUT_FORMATS } from '../packages/cli/import-formats.js';
import { FLOOR, harmless } from '../packages/text/secret-floor.js';
import { ABOUT, secretName, secretSetting } from '../packages/text/secret-name.js';
import { secret as addressField } from '../packages/text/url-mask-readers.js';
import { IMPORTS } from './fixtures/import-table.mjs';

const BEFORE = ['', 'db', 'app', 'my', 'stripe', 'client', 'user', 'jwt', 'signing', 'session', 'x', 'openai', 'github', 'smtp', 'admin', 'private', 'google maps', 'aws secret access', 'webhook'];
const SECRETS = ['key', 'keys', 'token', 'tokens', 'secret', 'secrets', 'password', 'passwd', 'passphrase', 'pass', 'pwd', 'auth', 'cookie', 'credentials', 'authorization'];
// Where it is used, whose it is, or how it is written: still the secret.
const AFTER = ['', 'prod', 'test', '2', 'v2', 'old', 'new', 'current', 'backup', 'default', 'primary', 'value', 'data', 'code', 'string', 'hash', 'raw', 'base64', 'pem'];
// Whose it is, or a part of it: API_KEY_OPENAI, DB_PASSWORD_ROOT, AUTH_USER, KEY_ID.
const OWNERS = ['openai', 'user', 'server', 'service', 'client', 'app', 'root', 'main', 'admin', 'db', 'api', 'eu west', 'encrypted', 'confirm', 'repeat', 'id', 'username', 'x'];
// What a name about a secret may be set to and still be read, by the name; and what it may not.
const FITS = [
  ['JWT_SIGNATURE_ID', '1'], ['PRIVATE_SUBNET_ID', 'subnet-0a1b2c3d4e5f'], ['PRIVATE_SUBNETS', '10.0.1.0/24'], ['PRIVATE_SERVER_PORT', ':8081'], ['AUTH_SOURCE', 'admin'], ['KEY_USAGE', 'SIGN_VERIFY'],
  ['OAUTH_CLIENT_ID', 'shop-web'], ['OAUTH_SCOPES', 'read:user'], ['SSH_KEY_NAME', 'my-keypair'],
  ['SSH_KEY_PATH', '~/.ssh/id_ed25519'], ['JWT_ALGORITHM', 'RS512'], ['MAX_TOKENS', '128000'], ['SESSION_DOMAIN', '.example.com'], ['AUTH_CALLBACK_URL', '/auth/callback'],
  ['TOKEN_TTL', '3607'], ['JWT_EXPIRES_IN', '15m'], ['PASSWORD_MIN_LENGTH', '12'], ['KEY_DIR', './keys'], ['TOKEN_FILE', '/run/secrets/db_token'], ['AUTH_URL', 'https://auth.example.com/token'], ['JWT_ISSUER', 'auth.example.com'],
  ['SESSION_DRIVER', 'redis'], ['AUTH_PROVIDER', 'google'], ['COOKIE_SECURE', 'true'], ['MAX_TOKENS', '2048'],
];
const RANDOM = 'q7HdKx9vT2mWz5bNc8RfLp3Y';
const NO_FIT = [
  'Sommer1x', 'sommer', '/S3cr3t', '12345678', `/run/${RANDOM}`, `https://h.example.com/a/${RANDOM}`, 'https://ada:Sommer1x@h.example.com/a', 'https://h.example.com/a?token=x1', 'https://h.example.com/a?sig=x1', 'https://h.example.com/a?signature=x1',
  'https://h.example.com/a?key=x1', 'https://h.example.com/a?code=x1', 'https://hooks.example.com/services/a/b', 'https://discord.example.com/api/webhooks/1/a', 'https://a.webhook.office.com/webhookb2/a', '3f2b8c1e-9d4a-4e6f-8a7b-1c2d3e4f5a6b',
];
// In one piece, and as other languages write a password: secret, unless the word is one known to be none.
const JOINED = (
  'SMTP_PASSWORT DB_PASSWRD DB_PASSORD DBPASSPROD MOTDEPASSE MOT_DE_PASSE DB_PASWORD KEYPHRASE WALLET_KEYPHRASE KEYSEED KEYMATERIAL KEYPW SMTPPW KEYDATA PASSWERT PASSSALT DBPWDHASH ' +
  'PRIVATEEXPONENT PRIVATEPEM PRIVATESEED COOKIESALT SESSIONHASH SESSIONDATA TOKENDATA TOKENVALUE AUTHDATA AUTHHASH AUTHCODE OAUTHDATA SECRETSEED JWTSEED'
).split(' ');
const HARMLESS = 'KEYWORDS KEYBOARD KEYCLOAK_REALM KEYMAP KEYSPACE MONKEY TURKEY HOTKEY AUTHORITY AUTHORS COMPASS PASSENGER PASSIVE BYPASS TOKENIZER SECRETARY PASSWORDLESS'.split(' ');
// What a name of one kind doesn't show, though a name of another does; and what no key is shown as.
const OTHER_KIND = [
  ['TOKEN_TTL', '/Sommer2024'], ['TOKEN_TTL', '/run/secrets'], ['PASSWORD_HINT', '4711882'], ['SECRET_WORD', '/run/secrets'], ['PASSWORD_FILE', '4711882'], ['KEY_DIR', '4711882'], ['PASSWORD_FILE', '/Sommer2024'], ['AUTH_URL', '4711882'],
  ['SESSION_DRIVER', '4711882'], ['PASSWORD_LENGTH', 'https://auth.example.com/token'], ['SLACK_KEY', 'https://hooks.example.com/services/T0/B0/zebra9'], ['WEBHOOK_KEY', 'https://hc.example.com/3f2b8c1e-9d4a-4e6f-8a7b-1c2d3e4f5a6b'],
  ['SLACK_KEY', `https://h.example.com/a/${RANDOM}`], ['API_KEY', 'https://h.example.com/zebra9'], ['API_KEYS', '4711882299112233'], ['API_TOKENS', '4711882299'], ['API_TOKENS', '4711882'], ['API_KEY', '4711882'],
];
const WHOLE = ['no;Sommer9', 'none,Sommer9', 'yes;Sommer9', 'null:Sommer9', '3607;Sommer9', '/run/a;Sommer9', '${DB_PASSWORD:?Sommer9}', '${DB_PASSWORD:-Sommer9}', '${DB_PASSWORD}Sommer9', '{{Sommer9}}', '%Sommer9%', '[Sommer9]', 'ENV.Sommer9', 'data.Sommer9', '<Sommer9>'];
const STYLES = {
  UPPER_CASE: (words) => words.join('_').toUpperCase(),
  'dotted.name': (words) => words.join('.'),
  'kebab-case': (words) => words.join('-'),
  camelCase: (words) => words.map((word, i) => (i ? word[0].toUpperCase() + word.slice(1) : word)).join(''),
};
const split = (...parts) => parts.flatMap((part) => part.split(' ')).filter(Boolean);

const NAMES = [
  ...BEFORE.flatMap((before) => SECRETS.flatMap((word) => AFTER.map((after) => split(before, word, after)))),
  ...BEFORE.flatMap((before) => SECRETS.flatMap((word) => OWNERS.map((after) => split(before, word, after)))),
];
const ABOUT_NAMES = BEFORE.flatMap((before) => SECRETS.flatMap((word) => [...ABOUT].map((after) => split(before, word, after))));

test('a name with a secret in it is a secret\'s, however it is written, and one that is about a secret shows only what fits it', () => {
  assert.ok(NAMES.length > 8000 && ABOUT_NAMES.length > 30_000, `${NAMES.length} names, ${ABOUT_NAMES.length} about one`);
  for (const [style, write] of Object.entries(STYLES)) {
    for (const words of NAMES) assert.ok(secretName(write(words)), `${style}: ${write(words)}`);
    for (const words of ABOUT_NAMES) assert.ok(secretSetting(write(words), 'Sommer1x'), `${style}: ${write(words)}`);
  }
  for (const [name, value] of FITS) assert.ok(!secretSetting(name, value), `${name}=${value}`);
  for (const [name] of FITS) for (const value of NO_FIT) assert.ok(secretSetting(name, value), `${name}=${value}`);
  // A word that only looks like one hides no other: a secret's word before it counts.
  for (const name of ['TOKEN_MONKEY', 'secretPrivateThing', 'db_password_public_key', 'API_KEY_COMPASS']) assert.ok(secretName(name), name);
  for (const name of ['MONKEY', 'publicKey', 'PublicKeyToken', 'ORACLE_SID', 'keyword', 'author', 'ssh_authorized_keys', 'SSH_PUB_KEY']) assert.ok(!secretSetting(name, 'Sommer1x'), name);
  for (const [name, value] of [['proxy_pass', 'http://web:3000/api'], ['PROXY_PASS', 'http://web:3000']]) assert.ok(!secretSetting(name, value) && secretSetting(name, 'Sommer1x'), name);
  // The whole value fits, or none of it does.
  for (const value of WHOLE) for (const name of ['DB_PASSWORD', 'API_KEY', 'TOKEN_TTL', 'KEY_FILE']) assert.ok(secretSetting(name, value), `${name}=${value}`);
  for (const name of JOINED) for (const one of [name, name.toLowerCase()]) assert.ok(secretSetting(one, 'Sommer1x'), one);
  for (const name of HARMLESS) for (const one of [name, name.toLowerCase()]) assert.ok(!secretSetting(one, 'Sommer1x'), one);
  // A public key, a file of SSH's, and the name of a variable, but not a password that looks like one.
  for (const value of [`ssh-ed25519 AAAA${'aB3'.repeat(20)} ada@example.com`, '~/.ssh/id_ed25519', '{{Cx1_AuditSession}}']) assert.ok(!secretSetting('SSH_KEY', value), value);
  for (const value of ['ssh-rsa Sommer9', '~/.ssh/Sommer9x!', '{{Sommer9}}', '{{Sommer9x}}']) assert.ok(secretSetting('SSH_KEY', value), value);
  for (const name of ['busId', 'statusId', 'NikePlusId', 'accessId', 'NODE_TLS_REJECT_UNAUTHORIZED']) assert.ok(!secretName(name), name);
  for (const name of ['sessionId', 'TWILIO_ACCOUNT_SID', 'connect.sid', 'APPSID']) assert.ok(secretName(name), name);
  assert.ok(!secretSetting('NEXTAUTH_URL', '${DOMAIN}/api/auth') && !secretSetting('OAUTH_SCOPES', 'openid profile') && secretSetting('OAUTH_CLIENT_ID', 'sommer') && secretSetting('API_KEY_NAME', 'my-keypair'));
  for (const [name, value] of OTHER_KIND) assert.ok(secretSetting(name, value), `${name}=${value}`);
  // In one piece.
  for (const before of ['db', 'app', 'my', 'client', 'user', 'admin', 'stripe']) {
    for (const word of ['key', 'token', 'secret', 'password', 'passwd', 'pwd']) for (const name of [before + word, (before + word).toUpperCase()]) assert.ok(secretName(name), name);
  }
});

const rowOf = (id) => INPUT_FORMATS.find((row) => row.id === id) ?? INPUT_FORMATS.find((row) => row.id === id.replace(/-\w+$/, ''));
for (const [id, entry] of Object.entries(IMPORTS)) {
  for (const [where, write] of Object.entries(entry.setting ?? {})) {
    test(`${id}, ${where}: what each of them is set to is hidden, and a name about a secret shows only what fits it`, () => {
      const row = rowOf(id);
      const read = (words) => JSON.stringify(row.read(write(words, 'Sommer1x'), { name: entry.name }));
      // Each word with each that may follow it, what stands before them in turn.
      let turn = 0;
      const next = () => BEFORE[turn++ % BEFORE.length];
      for (const [followers, words] of [[AFTER, SECRETS], [OWNERS, SECRETS], [[...ABOUT], SECRETS]]) {
        for (const word of words) {
          for (const after of followers) {
            const before = next() || 'db';
            const name = split(before, word, after);
            assert.ok(!read(name).includes('Sommer1x'), name.join('_'));
          }
        }
      }
      for (const name of JOINED) assert.ok(!read(name.toLowerCase().split('_')).includes('Sommer1x'), name);
      for (const [name, value] of OTHER_KIND) assert.ok(!JSON.stringify(row.read(write(name.toLowerCase().split('_'), value), { name: entry.name })).includes(value), `${name}=${value}`);
      if (entry.hides?.includes(where)) return;
      const set = (name, value) => JSON.stringify(row.read(write(name.toLowerCase().split('_'), value), { name: entry.name }));
      for (const [name, value] of FITS) if (!entry.own?.test(name) && !(entry.address?.includes(where) && addressField(name)) && (!FLOOR[entry.floor ?? id]?.test(name) || harmless(name, value))) assert.ok(set(name, value).includes(value), `${name}=${value}`);
    });
  }
}

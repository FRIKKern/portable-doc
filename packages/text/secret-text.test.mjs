// SPDX-License-Identifier: Apache-2.0
// Where a secret stands in a text of a settings file (secret-text.js): the whole value and no more, and in a time that
// grows evenly with the text. Each import is tried on the same cases in scripts/import-table.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { growthOver } from '../../scripts/lib/growth-ratio.mjs';
import { threadCpu, threadMicrosSince } from '../../scripts/lib/thread-cpu.mjs';
import { hideText } from './masked-doc.js';
import { textSecrets } from './secret-text.js';

const shown = (text) => {
  let out = '';
  let at = 0;
  for (const { start, end } of textSecrets(text)) {
    out += `${text.slice(at, start)}(hidden)`;
    at = end;
  }
  return out + text.slice(at);
};

const CASES = {
  'DB_PASS=${DB_PASS:-x9} run': 'DB_PASS=(hidden) run',
  'A=${DB_PASS:-x9} run': 'A=${DB_PASS:-(hidden)} run',
  'A=${DB_PASS:-x9 run': 'A=${DB_PASS:-(hidden) run',
  '${DB_PASS:-${OTHER:-x9}} ${PORT:-8080}': '${DB_PASS:-${OTHER:-(hidden)}} ${PORT:-8080}',
  '${TOKEN_TTL:-3607} {$API_TOKEN:x9}': '${TOKEN_TTL:-3607} {$API_TOKEN:(hidden)}',
  'DB_PASSWORD={{x9}} b': 'DB_PASSWORD=(hidden) b',
  'DB_PASSWORD={{db_password}} b': 'DB_PASSWORD={{db_password}} b',
  '**Password:** x9': '**Password:** (hidden)',
  '`password`: `x9`': '`password`: `(hidden)`',
  'API key: Zebra': 'API key: (hidden)',
  'password:Zebra': 'password:(hidden)',
  'The `password` field is required': 'The `password` field is required',
  'io.jsonwebtoken:jjwt-api:0.12.3 and com.auth0:java-jwt': 'io.jsonwebtoken:jjwt-api:0.12.3 and com.auth0:java-jwt',
  'smtp.pass:x9 io.token:x9': 'smtp.pass:(hidden) io.token:(hidden)',
  'proxy to auth-service:8080 password:8080': 'proxy to auth-service:8080 password:(hidden)',
  'auth.example.com:443 password_prod:4711 db.password.prod:4711': 'auth.example.com:443 password_prod:(hidden) db.password.prod:(hidden)',
  'org.shop.password.prod:hunter': 'org.shop.password.prod:(hidden)',
  'Example "sessions": 200 OK. "password": 123': 'Example "sessions": 200 OK. "password": (hidden)',
  'Authentication: oauth2. Password: Sommer.': 'Authentication: oauth2. Password: (hidden)',
  'encrypted-media=(), midi=()': 'encrypted-media=(), midi=()',
  '${appassembler-maven-plugin.version} ${totp-starter.version}': '${appassembler-maven-plugin.version} ${totp-starter.version}',
  '{"totp": false, "session_id": 1, "token": 4711}': '{"totp": false, "session_id": 1, "token": (hidden)}',
  'Password: Contact support': 'Password: Contact support',
  'Password: the one in the vault': 'Password: the one in the vault',
  'password: required for login': 'password: required for login',
  'lösenord: Sommer9x, contraseña: Sommer9x': 'lösenord: (hidden), contraseña: (hidden)',
  '[{"key":"DB_PASSWORD","value":"x9"}]': '[{"key":"DB_PASSWORD","value":"(hidden)"}]',
  'primary_key: user_id, oauth2-proxy: v7.6.0, "passport": "required"': 'primary_key: user_id, oauth2-proxy: v7.6.0, "passport": "required"',
  'Pass: 12 of 14 tests': 'Pass: 12 of 14 tests',
  'host=h pass=483920 dbname=d': 'host=h pass=(hidden) dbname=d',
  'Pass: 483920 for ada': 'Pass: (hidden) for ada',
  'Tokens:\n- Access token, 15 min\nPassword:\nMust have twelve characters': 'Tokens:\n- Access token, 15 min\nPassword:\nMust have twelve characters',
  'npm run token:refresh': 'npm run token:refresh',
  "mysql -u root -p'x9' shop": "mysql -u root -p'(hidden)' shop",
  "ENV['TOKEN'] ||= \"x9\"": "ENV['TOKEN'] ||= \"(hidden)\"",
  "ENV.fetch('TOKEN', 'x9')": "ENV.fetch('TOKEN', '(hidden)')",
  "ENV.fetch('PORT', '80')": "ENV.fetch('PORT', '80')",
  'curl -su ada:x9 https://h.example.com': 'curl -su ada:(hidden) https://h.example.com',
  'SLACK_KEY: https://h.example.com/a/zebra9 b': 'SLACK_KEY: (hidden) b',
  'auth: https://example.com/docs': 'auth: https://example.com/docs',
  'echo ada:x9 | chpasswd': 'echo ada:(hidden) | chpasswd',
  "ALTER USER a IDENTIFIED BY 'x9'": "ALTER USER a IDENTIFIED BY '(hidden)'",
  '//ada:x9@h.example.com/a': '//ada:(hidden)@h.example.com/a',
};
test('what is secret in a text is hidden, and what stands around it stays', () => {
  for (const [text, want] of Object.entries(CASES)) assert.equal(shown(text), want, text);
});

test('four times the text takes about four times the time, whatever is repeated in it', () => {
  const pieces = ['name:a,value:', '{"token":{', '"token":["a",', 'pass1: x1 ', 'key1: a1 b2\n', '# key1: a1 b2\n', ':token_a', 'key1: a1 key2: b2 ', 'token==a ', 'password=[a ', 'https:\\/\\/a:b@h ', '{"key":"db_password","value":"a"},', '--password=', '-Dpassword=', 'password=${X:-', 'password=', 'password:', 'password: a ', '"password":"', 'password=[', 'password="a', '${DB_PASS:-', '${DB_PASS:-}', '{', '//a:b@', 'https://a:b', 'https://', 'name="password"\n', "fetch('TOKEN','", "mysql -p'", 'curl -u a:', 'echo a:b', '**password:** ', 'requirepass ', '--token ', ';Password=', 'password=a.', 'IDENTIFIED BY \''];
  const time = (piece) => (size) => {
    const text = piece.repeat(size / piece.length);
    const started = threadCpu();
    hideText(text);
    return threadMicrosSince(started);
  };
  // Four times the text: four times the time when it grows evenly, sixteen when it grows with the square.
  for (const piece of pieces) assert.ok(growthOver(8, time(piece), 60_000, 240_000, () => {}) < 8, piece);
  // And two million characters of what has been slow.
  for (const piece of pieces.slice(0, 9)) underBudget(4000, () => hideText(piece.repeat(2_000_000 / piece.length)));
});

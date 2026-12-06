// SPDX-License-Identifier: Apache-2.0
// The secrets import-secrets.test.mjs plants in each fixture here, where a fixture writes @@name@@. All synthetic:
// each is built from parts at run time, so no token-shaped string sits in the repository for a scanner to flag,
// and each value is unique and no part of another, so finding one in an import's output names what leaked.
const join = (...parts) => parts.join('');

/** name → the planted value. */
export const PLANTED = {
  'github-token': join('gh', 'p_', 'PlantedGuardToken', '0'.repeat(21), '1'),
  'aws-key': join('AK', 'IA', 'PLANTEDGUARD0001'),
  'api-key': join('sk', '-', 'plantedguardapikey', '0'.repeat(11), '1'),
  jwt: join('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJ', 'zdWIiOiJwbGFudGVkIn0', '.', 'cGxhbnRlZGd1YXJkc2ln'),
  'bare-jwt': join('eyJ', 'hbGciOiJFUzI1NiJ9', '.', 'eyJ', 'iYXJlIjoicGxhbnRlZCJ9', '.', 'YmFyZWd1YXJkc2lnbmF0dXJl'),
  password: join('Planted', 'Guard', 'Passw0rd1'),
  'plain-password': join('Planted', 'Guard', 'PlainBodyPass1'),
  'tap-password': join('Planted', 'Guard', 'TapPass1'),
  'npm-token': join('npm', '_', 'PlantedGuardNpmToken', '0'.repeat(15), '1'),
  'quoted-secret': join('Planted', 'Guard', 'QuotedSecret1'),
  'flag-password': join('Planted', 'Guard', 'FlagPass1'),
  'raw-body-password': join('Planted', 'Guard', 'RawBodyPass1'),
  'response-password': join('Planted', 'Guard', 'ResponsePass1'),
  'variable-url-password': join('Planted', 'Guard', 'VarUrlPass1'),
  cookie: join('Planted', 'Guard', 'Cookie1'),
  'dsn-password': join('Planted', 'Guard', 'DsnPass1'),
  // base64 of planted:PlantedGuardBasic1, an Authorization: Basic value.
  'basic-auth': join('cGxhbnRlZDpQ', 'bGFudGVkR3VhcmRCYXNpYzE='),
  'query-token': join('Planted', 'Guard', 'QueryToken1'),
  'client-secret': join('Planted', 'Guard', 'ClientSecret1'),
  'session-id': join('Planted', 'Guard', 'Session1'),
};

/** `text` with each @@name@@ replaced by its planted value; an unknown name throws, so a typo cannot plant nothing. */
export function plant(text) {
  return text.replace(/@@([a-z-]+)@@/g, (m, name) => {
    if (!Object.hasOwn(PLANTED, name)) throw new Error(`no planted secret named ${name}`);
    return PLANTED[name];
  });
}

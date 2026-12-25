// SPDX-License-Identifier: Apache-2.0
// What a secret is called, and what may be shown under such a name: the rule the imports of settings files share, on
// top of each one's own list of names (secret-floor.js). An import with rules of its own is marked so (hides-keys.js).
//
//   a name with one of WORDS in it, anywhere ─► a secret's: its value is hidden
//     but not a name on the short list of whole words that only look like one (PLAIN: keyword, author, keycloak)
//     and not a value that is harmless for that kind of name (fits: a time for TOKEN_TTL, a path for KEY_FILE)
//   an object or a list under such a name ─► all of it, but under a word that names more than a secret (WIDE) (secretGroup)
//
// In a request, a few more names are a secret's: code, otp, pin (requestKind).
//
// A name nobody has thought of is hidden. The whole value must fit, never its beginning. Each call is linear in the name
// and the value.

const list = (words) => new Set(words.split(' '));

// What the name of a secret holds, in one piece with other words or not: DB_PASS, dbPassword, KEYPHRASE, SESSIONHASH.
export const WORDS = 'key token secret pass pwd private session sessid cookie jwt bearer credential creds auth encrypted'.split(' ');
// The same in other languages, and as it is misspelled.
const ALSO = 'pasword kennwort wachtwoord contrasen losenord mnemonic'.split(' ');
const holding = (words) => new RegExp(`${words.join('|')}|(?:pw|sid)$`);
const HOLDS = holding([...WORDS, ...ALSO]);
// Short ones, which are a secret only as a word of their own.
const ALONE = list('pat sid psk sig signature totp cred');
/** Every word that makes a name a secret's, but for those that need another beside them (user_pin, totp_seed). */
export const ALL_WORDS = [...WORDS, ...ALSO, ...ALONE];
/**
 * Those that name more than a secret: an object or a list under one holds ordinary things too, as a session has a title and a
 * signature a date. Under a name with any other word, all of it is hidden (secretGroup).
 */
export const WIDE = list('key private session cookie auth encrypted bearer sig signature');
const PIN = /^(?:admin|user|login|card|sim|door|unlock|security)$/;
// Whole words that only look like one.
const PLAIN = list(
  'passport keyword keywords keyboard keyboards keymap keymaps keycloak keyspace keyspaces keystone keynote keydb hotkey hotkeys monkey monkeys turkey donkey hockey whiskey ' +
    'author authors authored authority authorities compass bypass overpass passenger passengers passive passthrough passthru passing passed passwordless tokenizer tokenizers tokenization secretary authorized unauthorized authuser appassembler tracecompass pubkey pubkeys',
);
// Names that only look like one, whole: what a systemd unit, turbo.json or Oracle calls something else.
const PLAIN_NAME = /^(?:set|load|import) credential(?: encrypted)?$|^oracle sid$/;
// An .editorconfig's rules, for private fields and for blank lines after a token.
const EDITOR_RULE = /^(?:dotnet|csharp)_(?:naming|style|space|new_line|preserve|prefer)_[a-z._]*$/;
const NAMES_LIST = /^(?:PassEnvironment|passThroughEnv|globalPassThroughEnv)$/;

// What a word after the secret's says of the value: a time, a count, a place in the file system, an address, a kind.
const KINDS = {
  time: 'ttl timeout expiry expires expiration expire lifetime age maxage duration second seconds minute minutes hour hours day days interval rotation delay cooldown',
  count: 'length len size sizes bits count limit limits max min minimum maximum chars characters words rounds iterations rate threshold ratio retries attempts decimals index port version per batches',
  place: 'file files filename path paths dir directory folder location home store ring bin socket sock',
  address: 'url urls uri uris host hostname endpoint endpoints domain issuer audience origin location server upstream upstreams jwks',
  kind: 'driver store provider providers type types kind mode format algorithm algorithms alg algo method flow strategy samesite backend name usage spec source mechanism',
  none: 'names prefix suffix rule rules map class handler helper command cmd env environment prompt hint label description placeholder field column table alias fingerprint error message help symbol generator validator ' +
    'separator delimiter originator regex through purpose status state scope scopes policy enabled disabled enable disable required optional secure httponly support allowed reset lock vault character char word arn order supply strength binding bindings stdin program',
};
const KIND_OF = new Map();
for (const [kind, words] of Object.entries(KINDS)) for (const word of words.split(' ')) KIND_OF.set(word, [...(KIND_OF.get(word) ?? []), kind]);
/** The words after a secret's that say something about it: PASSWORD_FILE, TOKEN_TTL. */
export const ABOUT = new Set(KIND_OF.keys());
// The same at the end of a word in one piece: tokenttl, keystore, secretfile.
const ENDS = [
  [/(?:ttl|timeout|expiry|expires|expiration)$/, 'time'], [/(?:length|len|size|count|limit)$/, 'count'], [/(?:file|path|dir|store|ring)$/, 'place'], [/(?:url|uri|host)$/, 'address'], [/(?:type|mode|driver|alg)$/, 'kind'],
];
// What stands before a word that is counted: MAX_TOKENS, prompt_tokens.
const COUNTED = list('max min maximum minimum total num number count prompt completion input output used limit context chunk new batched budget window reserved speculative thinking reasoning');

// ---- Values

// Yes or no, nothing, and a mark that something is hidden.
const NOTHING = /^(?:true|false|yes|no|on|off|ok|null|none|nil|\((?:hidden|set)\)|hidden|\*{2,}|)$/i;
// A plain ${NAME} or $(NAME), and one with nothing in its place: ${NAME:-}.
const NAMED_VALUE = /^(?:\$\([A-Za-z_][\w.-]*\)|\$\{[A-Za-z_][\w.-]*(?::?[-=?])?\})$/;
// Another way to name a value: {{password}}, %DB_PASSWORD%, {env.API_KEY}, @API_KEY@, ${{ secrets.TOKEN }}, var.db_password, <your key>.
// It is one only when the name in it is a secret's too: {{Sommer9}} may be the password itself.
const OTHER_NAMED = /^(?:\{\{ ?([\w.$[\]' -]+?) ?\}\}|\$\{\{ ?([\w.-]+) ?\}\}|%([A-Za-z_]\w*)%|\{\$?([A-Za-z_][\w.-]*)\}|\{\$([A-Za-z_][\w.-]*)\}|@([A-Za-z_][\w.-]*)@|#\{([\w.[\]' -]+)\}|<([A-Za-z][A-Za-z_ -]*)>|((?:var|local|module|data|secrets|env|ENV|process\.env|os\.environ)(?:\.[A-Za-z_][\w-]*)+))$/;
const PLAIN_WORDS = /^(?:[A-Za-z]+|\d|[A-Za-z]+\d(?=[_-]))(?:[^A-Za-z\d]+(?:[A-Za-z]+\d?|\d))*$/;

/** Whether `value`, all of it, only names another value. */
export function namesValue(value) {
  if (value.length > 200) return false;
  if (NAMED_VALUE.test(value)) return true;
  const inner = OTHER_NAMED.exec(value)?.slice(1).find(Boolean);
  return inner !== undefined && PLAIN_WORDS.test(inner.trim().replace(/^[^A-Za-z\d]+|[^A-Za-z\d]+$/g, '')) && (HOLDS.test(inner.toLowerCase()) || /^your\b/i.test(inner));
}

// A folder of plain words (/workspace, ./build, C:\work), or one that begins with a reference or a function that gives a
// folder ($(CURDIR)/build, $(shell pwd), $(abspath ..)). A word with a digit or a capital inside is no plain one.
const PART = String.raw`(?:\.{1,2}|\.?(?:[A-Z][a-z]+|[a-z]+)(?:[-_.][a-z]+)*)`;
const REST = String.raw`(?:[\\/]${PART})*`;
const NAMED = String.raw`(?:\$\([\w.-]+\)|\$\{[\w.-]+\}|\$(?:PWD|HOME))`;
const FUNCTION = String.raw`\$\((?:shell (?:pwd|cd)|(?:abspath|realpath|dir) (?:${NAMED}|${PART})?${REST}[\\/]?)\)`;
const FOLDER = new RegExp(String.raw`^(?:(?:~|\.{1,2}|[A-Za-z]:|${NAMED}|${FUNCTION})${REST}|(?:[\\/]${PART})+)?[\\/]?$`);
// Parts that are plain words and numbers, and none that is long and random.
const PLAIN_PART = /^(?:[a-z]{1,20}\d{0,4}|[A-Z]{1,20}\d{0,4}|[A-Z][a-z]{1,20}\d{0,4}|v?\d{1,8}|\d{1,3}[a-z]|(?:id_?)?ed25519|x25519)?$/;
export const plainParts = (value) => value.split(/[^A-Za-z\d]+/).every((part) => PLAIN_PART.test(part));
const START = String.raw`(?:[~.]{1,2}|%\w|[A-Za-z]:|\$\{\w+\}|\$\(\w+\)|\$[A-Z_]+)`;
const PLACE = new RegExp(String.raw`^(?:${START}(?:[\\/][\w.@-]+)+|[\\/][\w.@-]+(?:[\\/][\w.@-]+)+|[\\/]?[\w.-]+(?:\/[\w.-]+)*\.(?:pem|key|crt|cer|pfx|p12|snk|jks|keystore|json|ya?ml|txt|env|conf|token|pub))[\\/]?$`);
const ADDRESS = /^(?:[a-z][a-z\d+.-]*:\/\/[\w.-]+(?::\d{1,5})?(?:\/[\w./-]*)?|\.?(?:localhost|[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,})(?::\d{1,5})?)$/;
// An address that is a secret itself.
const HOOK = /hook|discord|slack|\.office\.com|\.logic\.azure/i;
const KIND_WORDS = list(
  'env file database db redis memcached memory array cookie header query session local default custom auto lax strict single-user multi-user mysql postgres postgresql sqlite mongodb dynamodb ' +
    'vault keycloak auth0 okta cognito firebase supabase google github gitlab azure basic bearer jwt oauth oauth2 oidc saml ldap string text uuid eddsa bcrypt argon2 sha256 sha512 oauth1 awsv4 hawk ntlm digest apikey inherit noauth login plain starttls tls ssl admin external scram-sha-1 scram-sha-256 enabled disabled required optional',
);
const withoutStart = (value) => value.replace(new RegExp(`^${START}`), '');
const CHECKS = {
  time: (value) => /^\d{1,7}(?: ?(?:ms|[smhdwy]|secs?|seconds?|mins?|minutes?|hours?|days?|weeks?|months?|years?))?$/i.test(value),
  count: (value) => /^\d{1,7}(?: ?(?:[kmg]i?b?|%))?$/i.test(value) || /^v?\d{1,4}(?:\.\d{1,5}){1,3}(?:-[a-z]{1,9}\d{0,3}|\/\d{1,2})?$/.test(value),
  place: (value) => FOLDER.test(value) || (PLACE.test(value) && plainParts(withoutStart(value))),
  address: (value) => /^:\d{2,5}$/.test(value) || (ADDRESS.test(value) && !HOOK.test(value) && plainParts(value)) || (/^\$\{\w+\}\//.test(value) && plainParts(withoutStart(value)) && /^[\w./-]+$/.test(withoutStart(value))) || (/^\//.test(value) && FOLDER.test(value)),
  kind: (value) => KIND_WORDS.has(value.toLowerCase()) || /^(?:[HREP]S(?:256|384|512)|A(?:128|192|256)[A-Z\d]{2,8}|SYMMETRIC_DEFAULT|ENCRYPT_DECRYPT|SIGN_VERIFY|GENERATE_VERIFY_MAC|(?:RSA|HMAC|ECC)_[A-Z\d_]{3,20})$/i.test(value),
  none: () => false,
  // What an app or a key pair is called, and what an app may do: shop-web, openid profile. Never one word alone.
  label: (value) => value.length <= 100 && (/^(?:openid|email|profile)$/.test(value) || (/^[a-z]+(?:[-_.:/, ]{1,2}[a-z\d]{1,20})+$/.test(value) && plainParts(value))),
  network: (value) => /^(?:subnet|vpc|eni|igw|nat|rtb|sg|i)-[a-f\d]{8,17}$/.test(value),
  release: (value) => /^v?\d{1,4}(?:\.\d{1,5}){1,3}$/.test(value),
  row: (value) => /^\d{1,2}$/.test(value),
  proxy: (value) => (/^https?:\/\//.test(value) || /:\d{2,5}\/?$/.test(value)) && CHECKS.address(value),
  // PWD is a password, and the folder one is in: a folder, or a number of one or two digits.
  pwd: (value) => FOLDER.test(value) || /^\d{1,2}$/.test(value),
};
/** Whether `value`, all of it, is an address with nothing secret in it: no login, query, webhook or random part. */
export const isAddress = (value) => /^https?:\/\//i.test(value) && CHECKS.address(value);
/** Whether `value`, all of it, is a folder or a file with nothing random in it. */
export const isPlace = (value) => CHECKS.place(value);
/** Whether `value`, all of it, is harmless for one of `kinds`. */
// Nothing secret whatever the name: a public key of SSH's, a file in its folder, and an address of a network.
const OPEN = /^(?:(?:ssh-(?:rsa|dss|ed25519)|ecdsa-sha2-nistp\d{3}) AAAA[A-Za-z\d+/]{20,2000}={0,3}(?: [\w.@+-]{1,100})?|~\/\.ssh\/(?:id_)?[a-z\d]{1,12}(?:\.pub)?|\d{1,3}(?:\.\d{1,3}){3}(?:\/\d{1,2})?)$/;
/** Whether `value`, all of it, is no secret under any name. */
export const isOpen = (value) => OPEN.test(value);
const fits = (value, kinds) => OPEN.test(value) || NOTHING.test(value) || (kinds.length > 0 && /^[01]$/.test(value)) || namesValue(value) || (value.length <= 4096 && kinds.some((kind) => CHECKS[kind](value)));

// ---- Names

// Where a name written in one piece starts a new word: dbPwd, DBPwd.
const HUMP = /(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/gu;
// contraseña and lösenord are looked for without their marks.
const plainLetters = (name) => (/^[\x00-\x7f]*$/.test(name) ? name : name.normalize('NFD').replace(/\p{M}/gu, ''));
/** The words of a name, in lowercase: dbPass and DB_PASS are db pass. */
export const wordsOf = (name) => plainLetters(name).replace(HUMP, ' ').toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter(Boolean);
const bare = (word) => word.replace(/\d+$/, '') || word;

const NETWORK = /^(?:subnets?|ips?|cidrs?|networks?|zones?|dns|endpoints?|ports?|clusters?|nodes?|connections?|links?|gateways?|vpcs?|routes?|servers?)$/;
/** Whether the word at `i` is a secret's. */
function holdsSecret(words, i) {
  const word = words[i];
  const before = words[i - 1] ?? '';
  // A key that is there to be given away: public_key, PublicKeyToken, ssh_authorized_keys.
  if (/^keys?$/.test(word) && /^(?:public|publishable|pub|authorized)$/.test(before)) return false;
  if (word === 'token' && before === 'key' && words[i - 2] === 'public') return false;
  if (HOLDS.test(word)) return !PLAIN.has(word);
  return ALONE.has(word) || (word === 'pin' && PIN.test(before)) || (word === 'seed' && /^(?:totp|otp|mfa|wallet|recovery)$/.test(before)) || (word === 'login' && before === 'sonar' && i === words.length - 1);
}

/** What `name` says: null when it is no secret's, else the kinds of value that may be shown under it (none for the secret itself). */
function kindsOf(name) {
  if (name.length > 512) name = name.slice(-512);
  if (NAMES_LIST.test(name)) return null;
  const words = wordsOf(name).map(bare);
  if (PLAIN_NAME.test(words.join(' ')) || EDITOR_RULE.test(name)) return null;
  let last = words.length - 1;
  while (last >= 0 && !holdsSecret(words, last)) last--;
  if (last === -1) {
    // With a capital in an odd place, a word is seen only in one piece: toKen, seCret.
    const odd = name.toLowerCase().split(/[^\p{L}\p{M}\d]+/u).some((piece) => HOLDS.test(piece) && !/(?<!ses)sid$/.test(piece) && !PLAIN.has(bare(piece)) && !wordsOf(name).some((word) => HOLDS.test(word) && piece.includes(word)));
    return odd ? [] : null;
  }
  const kinds = [];
  for (const word of words.slice(last + 1)) for (const kind of KIND_OF.get(word) ?? []) kinds.push(kind);
  for (const [end, kind] of ENDS) if (end.test(words[last]) && words[last].length > 4) kinds.push(kind);
  // A key of a table, a cache or a list names a column: primary_key: user_id.
  if (/^keys?$/.test(words[last]) && /^(?:primary|foreign|partition|sort|range|unique|composite|routing)$/.test(words[last - 1] ?? '')) kinds.push('label');
  if (/^(?:proxy|server|client|plugin|library|lib|sdk|image)$/.test(words.at(-1)) && last < words.length - 1) kinds.push('release');
  if (COUNTED.has(words[last - 1]) && /^(?:tokens|keys)$/.test(words[last])) kinds.push('count');
  // The version of a library that is named for one: version.jose-jwt.
  if (/^version\./.test(name) && !/pass|secret/i.test(name)) kinds.push('count');
  // proxy_pass takes an address, GOOGLE_APPLICATION_CREDENTIALS a file.
  if (words[last] === 'pass' && /^(?:proxy|fastcgi|uwsgi|scgi|grpc|memcached)$/.test(words[last - 1] ?? '')) kinds.push('proxy');
  if (/^authenticat(?:e|ion)$/.test(words[last])) kinds.push('kind');
  // The id and the scopes of an app that signs in with OAuth are no secret, nor is the name of a key pair.
  const rest = words.slice(last + 1).join(' ');
  if (/^o?auth$/.test(words[last]) && /(?:^| )(?:client id|scopes?)$/.test(rest)) kinds.push('label', 'address');
  // A private network and its parts: private_subnet_ids.
  if (words[last] === 'private' && NETWORK.test(words[last + 1] ?? '')) kinds.push('address', 'count', 'label', 'network');
  // The number of a row: "session_id": 1.
  if (/^(?:session|signature)$/.test(words[last]) && rest === 'id') kinds.push('row');
  if (words[last] === 'token' && words[last - 1] === 'metadata') kinds.push('kind');
  if (/^ur[il]s?$/.test(words[last - 1] ?? '')) kinds.push('address');
  if (words[last] === 'key' && /^(?:pair )?name$/.test(rest) && /^(?:x )?(?:|ssh|ec2|aws)$/.test(words.slice(0, last).join(' '))) kinds.push('label');
  if (words[last] === 'credentials' && words[last - 1] === 'application') kinds.push('place');
  if (words[last] === 'pwd' && last === words.length - 1) kinds.push('pwd');
  return kinds;
}

// ---- An object or a list under a name

// The least that makes a secret's name one of a group too, however it is written: what is said below only adds to it.
const ALWAYS = /passw|secret|token|credential|(?:api|private|access)[_-]?key/i;
const NARROW_WORDS = [...WORDS, ...ALSO].filter((word) => !WIDE.has(word));
const NARROW = holding(NARROW_WORDS);
// What a key is for, where it is a secret: signing_key, sshKey. A sort_key or a cache_key is none.
const KEY_FOR = 'api private access secret auth session encryption encrypt encrypted decryption signing sign ssh master license licence service client app application account storage shared webhook deploy admin root gpg pgp rsa aes hmac crypto cipher'.split(' ');
const BEFORE_KEY = new Set(KEY_FOR);
const SECRET_KEY = new RegExp(`(?:${KEY_FOR.join('|')})keys?$|^keyphrase`);
// Words with a pass in them that is no password; and beside pass, before it what a ticket is for, and after it what is let through or counted.
const OTHER_PASS = /^pass(?:es|ages?|ions?|ionate|ers?|erby|over|band|able|fail)$|(?:tres|sur|encom|com|by|under|over|band)pass(?:e[sd]|ing)?$|^impasse$/;
const TICKET = list('boarding ski season day week weekend month monthly year annual bus train rail travel park parking museum event press backstage festival gate hall lift city first second third render shadow vip lounge');
const RESULT = list('through thru rate rates ratio count counts percent percentage fail failed type types score mark marks criteria threshold total number holder holders');

/** The words that make a group's name an ordinary one, or a key a secret, for the test that holds them to ALWAYS. */
export const GROUP_WORDS = { ticket: [...TICKET], result: [...RESULT], keyFor: KEY_FOR };

/** Whether the word at `i` is a secret's and none of WIDE. */
function isNarrow(words, i) {
  if (!holdsSecret(words, i)) return false;
  const word = words[i];
  if (/^keys?$/.test(word)) return BEFORE_KEY.has(words[i - 1]);
  if (NARROW.test(word)) return NARROW.test(word.replace('pass', ' ')) || (!OTHER_PASS.test(word) && !(word === 'pass' && (TICKET.has(words[i - 1]) || RESULT.has(words[i + 1]))));
  return HOLDS.test(word) ? SECRET_KEY.test(word) : !WIDE.has(word);
}

/** Whether all in an object or a list under `name` is a secret's: `name` is one (secretName), and by more than a word of WIDE. */
export function secretGroup(name) {
  if (kindsOf(name) === null) return false;
  if (ALWAYS.test(name)) return true;
  const said = name.slice(-512);
  const words = wordsOf(said).map(bare);
  if (words.some((_, i) => isNarrow(words, i))) return true;
  // A word in capitals with small letters right after it is cut in two: PWDkey is pw dkey.
  if (NARROW_WORDS.some((word) => said.includes(word.toUpperCase()) && !words.some((one) => one.includes(word)))) return true;
  if (words.some((_, i) => holdsSecret(words, i))) return false;
  // With a capital in another odd place: pAssphrase.
  const pieces = wordsOf(said.toLowerCase()).map(bare);
  return pieces.some((_, i) => isNarrow(pieces, i));
}

/** 'secret' for a secret's name, 'about' for one that says something about it (TOKEN_TTL, KEY_FILE), '' for any other. */
export function secretKind(name) {
  const kinds = kindsOf(name);
  return kinds === null ? '' : kinds.length ? 'about' : 'secret';
}

/** Whether `name` is a secret's, or says something about one: what it holds is hidden, unless secretSetting says it may be shown. */
export const secretName = (name, value) => (value === undefined ? kindsOf(name) !== null : secretSetting(name, value));

// PWD and OLDPWD, written so, are the shell's folder: set to one, or to what gives one.
const PWD = /^\W*(?:OLD)?PWD$/;
const isFolder = (value) => /^(?:\/|[A-Za-z]:[\\/])[\w@.\\/-]*$/.test(value) || (value !== '' && FOLDER.test(value)) || /^\$?[(`]+ ?pwd ?[)`]+$/.test(value);

/** secretSetting for many values under one `name`, which is read once: a function of the value. */
export function settingsUnder(name) {
  const kinds = kindsOf(name);
  if (kinds === null) return () => false;
  const shell = PWD.test(name);
  const noNumber = /pass|pwd|pin|secret/i.test(name);
  return (value) => {
    if (value === '') return false;
    const inner = /^(["'])(.*)\1$/s.exec(value)?.[2] ?? value;
    if (shell && isFolder(inner)) return false;
    // A bare number is no harmless one where a password, a PIN or a secret is named.
    if (noNumber && /^\d{3,}$/.test(inner)) return true;
    return !fits(inner, kinds);
  };
}

/** Whether `value`, set under `name`, is hidden: under a secret's name, all that is not harmless for that kind of name. */
export const secretSetting = (name, value) => value !== '' && settingsUnder(name)(value);

// ---- The fields of a request

// Names that are a secret's in a request, and may be an ordinary word anywhere else: a one-time code, a PIN, a card, and a
// password in more languages. Each in one piece: mfa_code, mfaCode and user[mfa-code] all end in mfacode.
const CODE_OF =
  'mfa otp totp 2fa sms verification verify confirmation confirm recovery backup security access auth login signin activation pairing device user invite reset email pin onetime oob twofactor 2factor';
const PIN_OF = 'new old current confirm repeat verify onetime my account customer member bank payment phone mobile device access parental temporary sms wallet';
const IN_REQUEST = new Set([
  ...'otp hotp csrf xsrf cvc cvv csc samlrequest samlresponse clientassertion codeverifier relaystate ssn seedphrase recoveryphrase backupphrase'.split(' '),
  ...'cardnumber cardno cardnum ccnumber ccnum ccno creditcard kortnummer'.split(' '),
  ...'engangskode pinkode smskode bekreftelseskode sikkerhetskode verifiseringskode innloggingskode tilgangskode aktiveringskode gjenopprettingskode einmalcode'.split(' '),
  ...'fodselsnummer fødselsnummer foedselsnummer personnummer personnr fnr'.split(' '),
  ...'adgangskode kodeord salasana senha clave parool parola haslo hasło heslo sifre jelszo mdp пароль парол 密码'.split(' '),
  ...CODE_OF.split(' ').flatMap((word) => [`${word}code`, `${word}codes`]),
  ...PIN_OF.split(' ').map((word) => `${word}pin`),
]);
// What a login's ticket is called, but for ticket alone.
const LOGIN_TICKET = list('loginticket authticket serviceticket ssoticket casticket sessionticket');
// A name that is one of these and no more: a code in more languages, and what may be a sentence too.
const WHOLE = new Map([['pin', 'secret'], ['code', 'code'], ['kode', 'code'], ['codigo', 'code'], ['ticket', 'ticket'], ['assertion', 'ticket']]);

/** What `name` says in a request: 'secret', 'code' or 'ticket' for one that may be another thing's too, '' for any other. */
export function requestKind(name) {
  const said = name.slice(-200);
  // Of user[code] and login.code, the field itself.
  for (const one of new Set([said, said.split(/[.[]/).at(-1)])) {
    const words = wordsOf(one).map(bare);
    if (words[0] === 'x') words.shift();
    while (words.length > 1 && /^(?:\d+|value|input)$/.test(words.at(-1))) words.pop();
    for (let n = 1, end = ''; n <= Math.min(4, words.length); n++) {
      end = words.at(-n) + end;
      if (IN_REQUEST.has(end)) return 'secret';
      if (n === words.length && WHOLE.has(end)) return WHOLE.get(end);
      if (LOGIN_TICKET.has(end)) return 'ticket';
      // The pin of a circuit board has a number too, and a country a phone code: up to three digits, as a code's status.
      if (end === 'pinnumber' || end === 'phonecode') return 'code';
    }
  }
  return '';
}

// No code to sign in with: 404, +47, NO, NOK, nok, B2, nb, nb-NO, not_found, ERR_NOT_FOUND. No ticket to sign in with: 1042, SUP-1042.
const OTHER_CODE = /^(?:[+ ]?\d{1,3}|[A-Z]{2,3}|[a-z]{2}(?:[-_][A-Z]{2})?|eur|usd|gbp|nok|sek|dkk|chf|jpy|[ABC][12]|[a-z]+(?:_[a-z]+)+|[A-Z]+(?:_[A-Z]+)+)$/;
const OTHER_TICKET = /^(?:\d{1,5}|[A-Z]{2,10}-\d{1,6})$/;
// A piece of a program: "code": "let x = go(1);". Two looks, each once through the text; the signs of a {{variable}} are none of it.
const isProgram = (value) => (/\s/.test(value) && /[(){};=<>]/.test(value.replace(/\{\{[^{}]*\}\}/g, '')) && !/^\s*\d/.test(value)) || COMMAND.test(value) || CALL.test(value);
// One line of it with no number: import os, npm install, SELECT * FROM users, print("hi").
const COMMAND = /^(?:import|from|npm|npx|yarn|pnpm|pip|git|SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER) [A-Za-z_.,*/@ -]{1,300}$/;
const CALL = /^[A-Za-z_.]{2,40}\((?:"[A-Za-z ,.!?]{0,100}"|'[A-Za-z ,.!?]{0,100}')?\);?$/;
const inSecret = settingsUnder('secret');

// A variable of the request's tool that says no more than the key beside it: ?code={{code}}, "ticket":"{{ticketId}}". Each word in
// it is one of the key's, one of IN_REQUEST or one of these, so none is a secret: {{Sommer9}} may be the code itself.
const SAYS = list(
  `${CODE_OF} ${PIN_OF} code codes kode codigo ticket tickets assertion id ids value number no nr key name text input param var variable field the a your user admin client first last next test dummy example sample valid ` +
    'invalid wrong expired correct generated saved stored received temp current authorization authentication oauth sso saml cas oidc verifier challenge request response relay state card credit debit coupon promo ' +
    'promotion voucher gift discount country currency language lang locale product project order issue jira support error status postal zip area sku grant ' +
    'redirect return url uri two factor second seed phrase body header headers data json result process env dotenv global environment',
);
// What an earlier request was answered, or sent: {{login.response.body.$.code}}. The words are the file's own,
// with no number but the place in a list.
const ANSWERED = /^[A-Za-z][A-Za-z_-]{0,60}\.(?:response|request)\.(?:body|headers)\.(?:[A-Za-z_.$*-]|\[[\d*]\])+$/;
// What the tool makes itself: {{$guid}}, {{$randomInt 100000 999999}}, {{$random.integer(1000, 9999)}}. Only round numbers.
const MADE = /^\$(?:guid|uuid|timestamp|isoTimestamp|randomInt|random\.(?:uuid|integer|numeric|alphabetic|alphanumeric))(?:[ (,]{1,2}(?:\d|[1-9]0{1,9}|9{2,10})){0,2}\)?$/;
/** Whether `value`, all of it, is {{…}} with nothing in it that the key `name` or a list here doesn't say. */
function saysNoMore(value, name) {
  const said = /^(["']?)\{\{([^{}]{1,160})\}\}\1$/.exec(value)?.[2].trim();
  if (said === undefined) return false;
  if (MADE.test(said) || ANSWERED.test(said)) return true;
  // One digit at most, and that at the end of a word: {{code2}}.
  const plain = said.replace(/2fa/i, 'mfa');
  if (!/^[A-Za-z\s_.$[\]*-]*(?:\d(?![A-Za-z]))?[A-Za-z\s_.$[\]*-]*$/.test(plain)) return false;
  const words = wordsOf(plain).map(bare);
  const own = new Set(wordsOf(name.slice(-200)).map(bare));
  return words.length > 0 && words.length <= 6 && words.every((word) => own.has(word) || SAYS.has(word) || IN_REQUEST.has(word));
}

/**
 * Whether a value of the field `name` of a request is hidden, as a function of the value, or null for a name that is none of
 * requestKind's. `inJson`: a program or a sentence is shown there; in a query or a form, a + in a code reads as a space.
 */
export function requestUnder(name, inJson = false) {
  const kind = requestKind(name);
  if (!kind) return null;
  const other = { secret: () => false, code: (value) => OTHER_CODE.test(value) || (inJson && isProgram(value)), ticket: (value) => OTHER_TICKET.test(value) || (inJson && isSentence(value)) }[kind];
  return (value) => inSecret(value) && !isAddress(value) && !other(value) && !saysNoMore(value, name);
}

// What an answer's code says beside a message or an error: UNAUTHENTICATED, NotFound, E1001, 1001, -32601, auth/user-not-found.
// Of five digits, which a code to sign in with may have, only those a database is known by: 23505, 42P01.
const SQL = '2350[235]|23514|42501|42601|42703|42883|40001|(?:22|25|40|42|55|57)P0[1-9]';
const ERROR_CODE = new RegExp(String.raw`^(?:\d{1,4}|-\d{1,5}|[a-z]{2,20}/[a-z]{1,20}(?:-[a-z]{1,20}){1,6}|${SQL}|[A-Z]{1,6}-?\d{1,5}|[A-Za-z]{2,40}(?:[_.-][A-Za-z]{1,40}){0,8})$`);
export const isErrorCode = (value) => ERROR_CODE.test(value);

// Words of a dictionary with a secret's word in them, that are never one, and what may stand beside one: passage_title.
// With any other word beside it (passage_pin, passage_id), the name is a secret's still.
const ORDINARY = list(
  'passage passages passion passions passionate compassion compassionate encompass encompasses encompassed encompassing surpass surpassed trespass trespassing impasse ' +
    'obsession obsessions possession possessions authentic coauthor coauthors authorship passasje passasjer passasjerer passer passende tilpasse tilpasser tilpasset kompass',
);
const BESIDE = list('name names title titles text label heading of the and in to for');
/** Whether `name` only looks like a secret's: compassion, passage_title, and what a talk is called, session_title. */
export function isOrdinary(name) {
  if (name.length > 200) return false;
  const words = wordsOf(name);
  return /^session (?:title|name)$/.test(words.join(' ')) || (words.some((word) => ORDINARY.has(word)) && words.every((word) => ORDINARY.has(word) || BESIDE.has(word)));
}
const A_WORD = /^[("“«]?(?:\p{Lu}?\p{Ll}{1,24}(?:[-'’]\p{Ll}{1,24}){0,3}|\p{Lu})[.,;:!?)"”»]{0,3}$/u;
/** Whether `value`, all of it, is two words or more, with no number and no sign in them. */
export function isSentence(value) {
  const words = value.trim().split(/\s+/);
  return words.length > 1 && words.every((word) => A_WORD.test(word));
}

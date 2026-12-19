// SPDX-License-Identifier: Apache-2.0
// The secrets in a command line, found by one linear pass: the line is split into shell words once (quotes and
// backslash escapes kept with their word), and each word is judged by a fixed table, never by a pattern that could
// rescan it. Only whole values are hidden, as "(hidden)"; every other character is kept as written. Used by the
// systemd import for Exec lines, Environment values and other key values; nothing is run or expanded.

export const HIDDEN = '(hidden)';

// A flag's name (no dashes, lower case) whose value is a secret: by its last part, or a secret word anywhere in it.
const SECRET_LAST = new Set(['token', 'password', 'passwd', 'pass', 'passphrase', 'pwd', 'pw', 'pat', 'secret', 'key', 'apikey', 'credential', 'credentials', 'auth', 'authtoken', 'cookie', 'bearer', 'encrypt', 'requirepass', 'masterauth', 'storepass', 'keypass', 'srcstorepass', 'deststorepass', 'srckeypass', 'destkeypass', 'passin', 'passout']);
// A flag whose value is an address that may carry user:password@ (--dsn u:p@h, --database-url, --uri).
const ADDRESS_LAST = new Set(['dsn', 'url', 'uri', 'connection', 'conn', 'endpoint']);
const SECRET_PART = ['password', 'passwd', 'passphrase', 'secret', 'apikey', 'credential'];
// A flag that names where a secret is, or switches one off, not the secret itself.
const NOT_A_VALUE = new Set(['file', 'path', 'dir', 'stdin', 'env', 'name', 'id', 'length', 'type', 'prompt', 'helper', 'command', 'cmd']);
const PASS_THROUGH = new Set(['pass-through', 'passthrough', 'bypass', 'cache-key', 'sort-key', 'partition-key', 'primary-key', 'routing-key', 'hash-key', 'range-key']);
// An environment name whose value is a secret.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSW|PASSPHRASE|(?:^|_)PASS(?:$|_)|(?:^|_)PWD(?:$|_)|AUTH(?!ORS?(?:$|_))|COOKIE|SESSION|SESSID|CREDENTIAL|PRIVATE|SID(?:$|_)|(?:^|_)PAT(?:$|_)/i;
// A header whose value is a secret.
const SECRET_HEADER = /^(?:authorization|proxy-authorization|cookie|set-cookie)$|key|token|secret|passw|auth/i;
// Commands whose -p is a flag of its own, never a password (mkdir -p, cp -p, ssh -p 2222, docker -p 8080:80), unless a
// mysql-family command comes later in the same command (docker exec db mysql -pX).
// Judged by the name the -p comes right after (mkdir -p, ssh -p), never by the line's first command: java -jar a.jar
// -p X, python3 bot.py -p X and docker run img app -p X give the -p to the program, whose -p may be a password.
const P_FLAG = new Set(['nginx', 'mkdir', 'cp', 'mv', 'install', 'ln', 'rsync', 'scp', 'ssh', 'sftp', 'git', 'tar', 'nc', 'ncat', 'socat', 'nmap', 'ping', 'ps', 'pgrep', 'pkill', 'kill', 'uvicorn', 'gunicorn', 'patch', 'diff', 'touch', 'chmod', 'chown', 'mount', 'sed', 'grep', 'renice', 'taskset', 'journalctl', 'ss', 'netstat', 'lsof', 'top', 'htop', 'du', 'df', 'ls', 'find', 'unzip']);
// Commands whose -P is a flag of its own (a port, parallel jobs, Perl regex, a directory prefix), never a password.
const P_UPPER_FLAG = new Set(['ssh', 'scp', 'sftp', 'docker', 'podman', 'rsync', 'cp', 'ln', 'find', 'grep', 'egrep', 'xargs', 'ls', 'du', 'tar', 'curl', 'wget', 'nmap', 'mysql', 'mysqldump', 'mysqladmin', 'mariadb', 'psql', 'make', 'parallel', 'ps', 'top', 'pstree', 'iptables', 'ip6tables', 'cut', 'sort', 'uniq', 'nc', 'ncat', 'socat']);
const MYSQL = new Set(['mysql', 'mysqldump', 'mysqladmin', 'mysqlimport', 'mysqlshow', 'mariadb', 'mariadb-dump', 'mariadb-admin', 'sshpass']);
// A -p value that is a flag cluster (-pv, -pr) or a port (-p2222, -p 8080:80, -p 53/udp), never a password.
const P_SAFE_VALUE = /^(?:[A-Za-z]{1,3}|\d+(?::\d+){0,2}(?:\/\w+)?)$/;
// Short flags whose value is a password for these commands only (-P is a port or a switch elsewhere).
const SHORT_SECRET = { '-a': new Set(['redis-cli', 'keydb-cli']), '-P': new Set(['mosquitto_pub', 'mosquitto_sub', 'sqlcmd', 'bcp', 'zip', 'unzip', 'ldapsearch', 'ldapmodify']), '-w': new Set(['ldapsearch', 'ldapmodify', 'ldapadd', 'ldapdelete']), '-k': new Set(['openssl']), '-N': new Set(['ssh-keygen']) };
// Short flags whose value is user:password for these commands (curl -u, curl -U and httpie -a).
const USER_FLAG = { '-u': new Set(['curl', 'wget', 'http', 'https', 'lftp', 'ftp']), '-U': new Set(['curl', 'smbclient', 'rpcclient']), '-a': new Set(['http', 'https']) };
const COOKIE_FLAG = new Set(['curl', 'wget']);
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh', 'ksh', 'ash']);
const SEPARATORS = new Set(['&&', '||', ';', '|', '&']);
// The tables a command's names are looked up in, by label: a name seen once marks its label for the whole command, so
// each word is judged in constant time however many names came before it.
const TABLES = { mysql: MYSQL, cookie: COOKIE_FLAG, '-u': USER_FLAG['-u'], '-U': USER_FLAG['-U'], '-a user': USER_FLAG['-a'], '-a': SHORT_SECRET['-a'], '-P': SHORT_SECRET['-P'], '-w': SHORT_SECRET['-w'], '-k': SHORT_SECRET['-k'], '-N': SHORT_SECRET['-N'], login: new Set(['login']), htpasswd: new Set(['htpasswd']), env: new Set(['docker', 'podman', 'nerdctl', 'kubectl']) };
// Each name's labels, looked up once per word.
const LABELS = new Map();
for (const [label, names] of Object.entries(TABLES)) for (const name of names) LABELS.set(name, [...(LABELS.get(name) ?? []), label]);
const WRAPPERS = /^(?:env|exec|sudo|nohup|doas|nice|timeout|flock|chroot|setsid|stdbuf|ionice|runuser|su)$/;
const flagTail = (name) => name.slice(Math.max(name.lastIndexOf('-'), name.lastIndexOf('_')) + 1);

/** Whether `name` (a flag with its dashes taken off) carries a secret value. */
export function secretFlag(name) {
  const n = name.toLowerCase();
  if (n.startsWith('no-') || PASS_THROUGH.has(n) || n.endsWith('less')) return false;
  const last = flagTail(n);
  if (NOT_A_VALUE.has(last)) return false;
  // camelCase too: --accessToken, --apiToken, --clientSecret, --dbPassword.
  return SECRET_LAST.has(last) || SECRET_PART.some((p) => n.includes(p)) || n.includes('api-key') || n.includes('api_key') || /[a-z0-9](?:Token|Password|Passwd|Secret|Key|Pat|Auth)$/.test(name);
}

/** Whether an environment or option name carries a secret value. */
export const secretName = (name) => SECRET_NAME.test(name);

// A letter, digit or _ cannot come right before a JWT (a - may, as in -eyJ... after a flag).
const isNameChar = (c) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95;

/**
 * Whether `s` holds a JWT (a JWS: three base64url parts, the first two starting eyJ; or a JWE: five parts, the first
 * starting eyJ) that starts where no word character comes before. One pass: each character is looked at a bounded
 * number of times, however the text is built.
 */
export function holdsJwt(s) {
  for (let i = s.indexOf('eyJ'); i !== -1; ) {
    if (i === 0 || !isNameChar(s.charCodeAt(i - 1))) {
      // Count the parts without allocating a string for every dot in a long run.
      let parts = 1;
      let firstLength = 0;
      let secondStartsWithEyJ = false;
      let j = i;
      for (; j < s.length; j++) {
        const c = s.charCodeAt(j);
        if (c === 45 || isNameChar(c)) continue;
        if (c !== 46) break;
        if (parts === 1) {
          firstLength = j - i;
          secondStartsWithEyJ = s.startsWith('eyJ', j + 1);
        }
        parts++;
        if (firstLength > 3 && (parts === 5 || (parts === 3 && secondStartsWithEyJ))) return true;
      }
      i = s.indexOf('eyJ', Math.max(j, i + 1));
    } else i = s.indexOf('eyJ', i + 1);
  }
  return false;
}

/**
 * The shell words of `line`: { start, end, value }, where line.slice(start, end) is the word as written and value is
 * it with quotes and backslash escapes taken off. One pass; an unclosed quote runs to the end of the line.
 */
export function shellWords(line) {
  const words = [];
  const n = line.length;
  const space = (c) => c === ' ' || c === '\t' || c === '\n';
  const bare = /[^ \t\n'"\\]+/y;
  const quoted = /[^"\\]*/y;
  const escaped = /(?:\\[\s\S])+/y;
  const unescape = (start) => {
    escaped.lastIndex = start;
    const [run] = escaped.exec(line);
    return run.length === 2 ? run[1] : run.replace(/\\([\s\S])/g, '$1');
  };
  let i = 0;
  while (i < n) {
    while (i < n && space(line[i])) i++;
    if (i >= n) break;
    const start = i;
    let value = '';
    while (i < n && !space(line[i])) {
      const c = line[i];
      if (c === "'") {
        const close = line.indexOf("'", i + 1);
        const end = close === -1 ? n : close;
        value += line.slice(i + 1, end);
        i = close === -1 ? n : close + 1;
      } else if (c === '"') {
        // Runs between escapes are taken as slices, so a long quoted word costs one pass, not one append per character.
        i++;
        for (;;) {
          quoted.lastIndex = i;
          value += quoted.exec(line)[0];
          i = quoted.lastIndex;
          if (i < n && line[i] === '\\' && i + 1 < n) {
            value += unescape(i);
            i = escaped.lastIndex;
            continue;
          }
          break;
        }
        i++;
      } else if (c === '\\' && i + 1 < n) {
        value += unescape(i);
        i = escaped.lastIndex;
      } else if (c === '\\') {
        value += c;
        i++;
      } else {
        bare.lastIndex = i;
        value += bare.exec(line)[0];
        i = bare.lastIndex;
      }
    }
    words.push({ start, end: Math.min(i, n), value });
  }
  return words;
}

/**
 * `line` (a command line) with each secret value shown as (hidden), and how many were. The words are read once, in
 * commands split at && || ; | &; within a command every name seen so far (docker exec db mysql) decides its flags:
 * a secret flag's value (--token X, --db-password=X, -token X, -storepass X, "--password" "X", --password -X), a
 * -D...password=X, a user:password (-u, -U, --user, httpie -a), a cookie (-b, --cookie), a secret header's value
 * (-H "Authorization: Bearer X"), a -p password (mysql -pX, an app's -p X; not mkdir -pv or ssh -p2222), redis-cli -a,
 * a secret NAME=value (env DB_PASS=X), a word holding a JWT, a URL's user and password, and the same inside a shell
 * script (sh -c, bash -lc, env -S). `depth` stops a script nested three deep.
 */
export function hideShellSecrets(line, depth = 0) {
  const words = shellWords(line);
  const replace = new Map(); // word index → its new text
  let hidden = 0;
  const set = (k, text) => {
    if (!replace.has(k)) hidden++;
    replace.set(k, text);
  };
  const script = (k, value) => {
    if (depth >= 2 || value === undefined) return;
    const inner = hideShellSecrets(value, depth + 1);
    if (inner.hidden) {
      set(k, `'${inner.text.replace(/'/g, "'\\''")}'`);
      hidden += inner.hidden - 1;
    }
  };
  let command = ''; // the command's first name
  let seen = new Set(); // the labels of TABLES the names in this command so far are in
  let shell = false; // a shell named in this command
  let lastName = '';
  let resetNext = false;
  const scrubbed = new Set(); // words the last rule already read for pairs and URLs
  for (let k = 0; k < words.length; k++) {
    if (resetNext) (command = ''), (seen = new Set()), (shell = false), (resetNext = false);
    const w = words[k];
    const v = w.value;
    const raw = w.end - w.start <= 2 || line[w.end - 1] === ';' ? line.slice(w.start, w.end) : '';
    if (SEPARATORS.has(raw)) {
      command = '';
      seen = new Set();
      shell = false;
      continue;
    }
    // A word that starts with a separator glued on (&&/usr/bin/app, ;app) starts a new command.
    if (/^(?:&&|\|\||;|\|)/.test(v) && v.length > 2) (command = ''), (seen = new Set()), (shell = false);
    // A word ending in ; (not an escaped \;) ends its command: the next word starts a new one.
    if (raw.length > 1 && raw.endsWith(';') && raw[raw.length - 2] !== '\\') resetNext = true;
    const next = words[k + 1];
    const nextValue = next && !(next.end - next.start <= 2 && SEPARATORS.has(line.slice(next.start, next.end))) ? next.value : undefined;
    const eqAt = v.indexOf('=');
    if (v[0] !== '-' && !(eqAt > 0 && /^[A-Za-z_][\w.]*=/.test(v))) {
      const name = v.slice(v.lastIndexOf('/') + 1).replace(/^[-@+!:&|;]+/, '');
      if (name) {
        const labels = LABELS.get(name);
        if (labels) for (const label of labels) seen.add(label);
        lastName = name;
        if (SHELLS.has(name)) shell = true;
        if (!command && !WRAPPERS.test(name)) command = name;
      }
    }
    const has = (label) => seen.has(label);
    if (v[0] === '-' && v[1] === '-' && v.length > 2) {
      const eq = v.indexOf('=');
      const rawName = (eq === -1 ? v.slice(2) : v.slice(2, eq)).trim();
      const name = rawName.toLowerCase();
      const value = eq === -1 ? nextValue : v.slice(eq + 1);
      const take = (shown) => {
        if (value === undefined || shown === value) return;
        if (eq === -1) set(k + 1, shown), k++;
        else set(k, `--${name}=${shown}`);
      };
      const last = flagTail(name);
      if (name === 'user' || name === 'proxy-user') take(value === undefined ? value : userPassword(value));
      else if (name === 'env' || name === 'build-arg' || name === 'set-env') take(value === undefined ? value : namedPair(value));
      else if (ADDRESS_LAST.has(last)) take(value === undefined ? value : userAtHost(urlCredentials(value)));
      else if (name === 'cookie') take(HIDDEN);
      else if (name === 'header') take(value === undefined ? value : header(value));
      // A --key or --tls-key that names a file (/etc/k, ./k) is a path, not the key.
      else if (secretFlag(rawName) && (eq !== -1 || (value !== undefined && !value.startsWith('--'))) && !(last === 'key' && value !== undefined && /^\.{0,2}\//.test(value))) take(HIDDEN);
      // A value holding pairs (--from-literal=password=X, --set db.password=X, --config=a,token=X).
      else if (value !== undefined && value.includes('=')) take(hidePairs(value));
      continue;
    }
    if (v[0] === '-' && /^-[A-Za-z]/.test(v)) {
      const flag = v.slice(0, 2);
      const joined = v.slice(2);
      // -Dname=value (a Java property): hidden when its name is a secret one.
      if (flag === '-D' && joined.includes('=')) {
        const name = joined.slice(0, joined.indexOf('='));
        if (secretName(name) || secretFlag(name.slice(name.lastIndexOf('.') + 1))) set(k, `-D${name}=${HIDDEN}`);
        continue;
      }
      // A single-dash flag with = (-token=X, -api-key=X, -encrypt=X): hidden after its = when its last part is secret.
      const eqd = v.indexOf('=');
      if (eqd > 2 && /^-[A-Za-z][\w-]*=/.test(v) && SECRET_LAST.has(flagTail(v.slice(1, eqd).toLowerCase()))) {
        set(k, `${v.slice(0, eqd)}=${HIDDEN}`);
        continue;
      }
      // docker -e NAME=X / -eNAME=X: the pair's value when its name is secret.
      if (flag === '-e' && has('env')) {
        const pair = joined || nextValue;
        if (pair !== undefined && pair.includes('=')) {
          const shown = namedPair(pair);
          if (shown !== pair) joined ? set(k, `-e${shown}`) : (set(k + 1, shown), k++);
        }
        continue;
      }
      // A single-dash long flag (-token X, -storepass X, -password X, -passin pass:X).
      // Only by its whole last part (a joined -pVALUE that merely holds a secret word is -p's value, not a flag).
      if (joined.length > 1 && v.length <= 64 && /^[A-Za-z][\w-]*$/.test(v.slice(1)) && SECRET_LAST.has(flagTail(v.slice(1).toLowerCase())) && secretFlag(v.slice(1))) {
        if (nextValue !== undefined && !nextValue.startsWith('--')) set(k + 1, HIDDEN), k++;
        continue;
      }
      const value = joined || nextValue;
      const take = (shown) => {
        if (value === undefined || shown === value) return;
        if (joined) set(k, `${flag}${shown}`);
        else set(k + 1, shown), k++;
      };
      if ((flag === '-u' || flag === '-U') && has(flag)) take(value === undefined ? value : userPassword(value));
      else if (flag === '-a' && has('-a user')) take(value === undefined ? value : userPassword(value));
      else if (flag === '-b' && has('cookie')) take(HIDDEN);
      else if (flag === '-H') take(value === undefined ? value : header(value));
      else if (SHORT_SECRET[flag] && has(flag)) take(HIDDEN);
      else if (has('htpasswd') && v.length <= 8 && v.includes('b')) {
        // htpasswd -b FILE USER PASSWORD, or -nb USER PASSWORD (no file).
        const off = v.includes('n') ? 2 : 3;
        if (words[k + off]) set(k + off, HIDDEN), (k += off);
      }
      else if (flag === '-P' && v === '-P' && !P_UPPER_FLAG.has(command) && nextValue !== undefined && !nextValue.startsWith('-') && !/^\d+$/.test(nextValue)) take(HIDDEN);
      else if (flag === '-p' && (has('mysql') || has('login') || !P_FLAG.has(lastName)) && value !== undefined && !value.startsWith('-') && !P_SAFE_VALUE.test(value)) take(HIDDEN);
      else if (shell && v.length <= 16 && v.includes('c') && /^-[A-Za-z]+$/.test(v) && next) script(k + 1, nextValue), k++;
      else if (flag === '-S' && lastName === 'env' && next) script(k + 1, nextValue), k++;
      // -o username=u,password=X / -opassword=X: a flag's value holding pairs.
      else if (joined.includes('=') || (!joined && nextValue !== undefined && nextValue.includes('='))) take(hidePairs(joined || nextValue));
      continue;
    }
    if (eqAt > 0 && /^[A-Za-z_][\w.-]*=/.test(v) && secretName(v.slice(0, eqAt))) {
      set(k, `${v.slice(0, eqAt)}=${HIDDEN}`);
    } else if (eqAt > 0 && /header=/i.test(v.slice(0, eqAt + 1)) && header(v.slice(eqAt + 1)) !== v.slice(eqAt + 1)) {
      // git -c http.extraheader="AUTHORIZATION: bearer X"
      set(k, `${v.slice(0, eqAt)}=${header(v.slice(eqAt + 1))}`);
    } else if (/:_(?:authtoken|auth|password)$/i.test(v) && nextValue !== undefined) {
      // npm config set //host/:_authToken X
      set(k + 1, HIDDEN), k++;
    } else if (/:_(?:authtoken|auth|password)=/i.test(v)) {
      set(k, `${v.slice(0, v.indexOf('=', v.search(/:_(?:authtoken|auth|password)=/i)))}=${HIDDEN}`);
    } else if (secretName(v) && /^(?:set|config|get-secret)$/.test(words[k - 1]?.value ?? '') && nextValue !== undefined) {
      // aws configure set aws_secret_access_key X, git config KEY X: a secret-named setting and its value.
      set(k + 1, HIDDEN), k++;
    } else if (v.length === 14 && /^authorization:$/i.test(v) && next) {
      // An unquoted header: the scheme word stays, the credential after it goes.
      const scheme = /^(?:bearer|basic|token|digest)$/i.test(next.value) ? 1 : 0;
      if (words[k + 1 + scheme]) set(k + 1 + scheme, HIDDEN), (k += 1 + scheme);
    } else if (v.length > 8 && v.includes('eyJ') && holdsJwt(v)) set(k, HIDDEN);
    else if (v.includes('=') || v.includes('//')) {
      // Pairs anywhere in a word (a connection string, a ?api_key= query, -o a,password=X) and a URL's user and password.
      const shown = urlCredentials(v.includes('=') ? hidePairs(v) : v);
      if (shown !== v) set(k, shown);
      scrubbed.add(k);
    }
  }
  // Every word, whatever rule judged it, is scrubbed last for what any value can hold: a JWT after a flag's =, a
  // URL's user and password, and secret pairs inside it (--proxy=http://u:X@h, -Dapp.url=jdbc:x://u:X@h, -Dapp.jwt=eyJ..).
  for (let k = 0; k < words.length; k++) {
    if (scrubbed.has(k)) continue;
    const before = replace.has(k) ? replace.get(k) : words[k].value;
    if (before === HIDDEN || !(before.includes('=') || before.includes('//') || before.includes('eyJ'))) continue;
    const after = scrub(before);
    if (after !== before) set(k, after);
  }
  if (!replace.size) return { text: line, hidden: 0 };
  let out = '';
  let at = 0;
  for (let k = 0; k < words.length; k++) {
    if (!replace.has(k)) continue;
    out += line.slice(at, words[k].start) + replace.get(k);
    at = words[k].end;
  }
  return { text: out + line.slice(at), hidden };
}

/** `word` with a JWT after its first = (or the whole word when it holds one), URL credentials and secret pairs hidden. */
function scrub(word) {
  const eq = word.indexOf('=');
  if (word.includes('eyJ')) {
    if (eq > 0 && holdsJwt(word.slice(eq + 1))) return `${word.slice(0, eq)}=${HIDDEN}`;
    if (holdsJwt(word)) return HIDDEN;
  }
  return word.includes('=') ? hidePairs(urlCredentials(word)) : urlCredentials(word);
}

/** NAME=value with the value hidden when NAME is a secret one. */
const namedPair = (pair) => (pair.indexOf('=') > 0 && secretName(pair.slice(0, pair.indexOf('='))) ? `${pair.slice(0, pair.indexOf('='))}=${HIDDEN}` : pair);

/** user:password@host (no scheme) with the password hidden. */
function userAtHost(value) {
  const atSign = value.lastIndexOf('@');
  const colon = value.indexOf(':');
  return atSign > 0 && colon > 0 && colon < atSign && !value.slice(0, atSign).includes('/') ? `${value.slice(0, colon)}:${HIDDEN}${value.slice(atSign)}` : value;
}

/**
 * The NAME=value pairs in `s` (split at spaces, ; , & and ?) with each secret one's value hidden; a pair's name is what
 * comes between its last = and the = before it (--from-literal=password=X, db.password=X, -opassword=X).
 */
function hidePairs(s) {
  // Check for the words used by SECRET_NAME before splitting runs of ordinary pairs. Boundaries
  // such as PASS at the end of a name are checked below, within each name.
  if (!/key|token|secret|pass|pwd|auth|cookie|session|credential|private|sid|pat/i.test(s)) return s;
  return s.replace(/[^;\s,&?]+/g, (part) => {
    const last = part.lastIndexOf('=');
    if (last <= 0 || last === part.length - 1) return part;
    const name = part.slice(part.lastIndexOf('=', last - 1) + 1, last).replace(/^-+/, '');
    return name && secretName(name) ? `${part.slice(0, last + 1)}${HIDDEN}` : part;
  });
}

/** A user:password value with its password hidden; a numeric uid:gid (docker -u 1000:1000) or a bare user stays. */
function userPassword(value) {
  // smbclient -U user%password
  const colon = value.includes(':') ? value.indexOf(':') : value.indexOf('%');
  if (colon === -1 || /^\d+:\d+$/.test(value)) return value;
  return `${value.slice(0, colon)}${value[colon]}${HIDDEN}`;
}

/** A Name: value header with the value hidden when the name is a secret one. */
function header(value) {
  const colon = value.indexOf(':');
  if (colon === -1) return value;
  const name = value.slice(0, colon).trim();
  if (!SECRET_HEADER.test(name)) return value;
  // An Authorization value keeps its scheme word (Bearer, Basic): the credential after it is what is secret.
  const rest = value.slice(colon + 1).trimStart();
  const scheme = /^(bearer|basic|token|digest)\s+/i.exec(rest);
  return `${name}: ${scheme ? `${scheme[1]} ` : ''}${HIDDEN}`;
}

// Where a password's tail after an @ stops: the host's /, a query, a fragment, a pair or white space.
const PASSWORD_TAIL_END = /[/?#&;,=\s]/;
const EQUALS = /=/g;
const SPACE = /[ \t\n]/g;

/**
 * `word` with each URL's user and password (scheme://user:password@host) hidden. From each //, to the end of its
 * word: the first @ before the host's first / ends the user part (https://TOKEN@host/mod@v1 keeps its path); with none
 * there, the last @ does when a : comes before that first / (a password holding / # ? , or @). With user:password (a :
 * before that first @), the user part runs on over a password holding @ to the last @ before the host: over text with
 * no / ? # & ; , = or white space, so it never reaches into a pair (?token=a@b keeps its pair for hidePairs). It runs
 * on only when no = follows in the word: a pair's name is checked by what comes before its =, so text cut from before
 * an = could take a secret word out of that name (u:p@c@secret@h=X). Each character is read at most twice per //,
 * and the next = and the word's end are each found once for the whole word.
 */
export function urlCredentials(word) {
  if (!word.includes('@')) return word;
  let out = '';
  let at = 0;
  // The next = and the next white space at or after a point, kept as the walk moves on, so each is searched once.
  let nextEq = -2;
  let nextSpace = -2;
  const from = (found, re, k) => {
    if (found !== -2 && (found === -1 || found >= k)) return found;
    re.lastIndex = k;
    return re.exec(word)?.index ?? -1;
  };
  for (let i = word.indexOf('//'); i !== -1; ) {
    // Read to the end of the word, or to the next // (the next URL of a list, a,b or a|b), so each character is read
    // once whatever the number of URLs.
    let firstSlash = -1;
    let atBeforeSlash = -1;
    let lastAt = -1;
    let colonBeforeSlash = false;
    let firstColon = -1;
    let j = i + 2;
    for (; j < word.length && word[j] !== ' ' && word[j] !== '\t' && word[j] !== '\n' && !(word[j] === '/' && word[j + 1] === '/'); j++) {
      const c = word[j];
      if (c === '/' && firstSlash === -1) firstSlash = j;
      else if (c === '@') {
        lastAt = j;
        if (firstSlash === -1 && atBeforeSlash === -1) atBeforeSlash = j;
      } else if (c === ':' && firstSlash === -1) {
        colonBeforeSlash = true;
        if (firstColon === -1) firstColon = j;
      }
    }
    let end = atBeforeSlash !== -1 ? atBeforeSlash : colonBeforeSlash ? lastAt : -1;
    // user:pass@word@host: the password holds the @, so the last @ before the host ends it.
    if (atBeforeSlash !== -1 && firstColon !== -1 && firstColon < atBeforeSlash) {
      nextEq = from(nextEq, EQUALS, atBeforeSlash);
      nextSpace = from(nextSpace, SPACE, atBeforeSlash);
      const noPairAfter = nextEq === -1 || (nextSpace !== -1 && nextSpace < nextEq);
      if (noPairAfter) for (let k = atBeforeSlash + 1; k < j && !PASSWORD_TAIL_END.test(word[k]); k++) if (word[k] === '@') end = k;
    }
    if (end > i + 2) {
      out += word.slice(at, i + 2) + HIDDEN;
      at = end;
    }
    i = word.indexOf('//', Math.max(j, end, i + 2));
  }
  return at ? out + word.slice(at) : word;
}

/**
 * A key's value (an Environment pair's, a mount's Options, a SetCredential) with its secrets hidden: comma- or
 * space-separated NAME=value or NAME:value pairs whose name is secret, a JWT, URL credentials.
 */
export function hideValueSecrets(value) {
  let hidden = 0;
  // URL credentials first, over the whole value, so a password holding , is not split before it is read.
  const urls = urlCredentials(value);
  if (urls !== value) hidden++;
  const text = urls.replace(/[^,\s]+/g, (part) => {
    const eq = part.search(/[=:]/);
    if (eq > 0 && part[eq] === '=' && secretName(part.slice(0, eq))) return hidden++, `${part.slice(0, eq + 1)}${HIDDEN}`;
    if (holdsJwt(part)) return hidden++, HIDDEN;
    return part;
  });
  return { text, hidden };
}

// SPDX-License-Identifier: Apache-2.0
// The secrets in a command line, found by one linear pass: the line is split into shell words once (quotes and
// backslash escapes kept with their word), and each word is judged by a fixed table, never by a pattern that could
// rescan it. Only whole values are hidden, as "(hidden)"; every other character is kept as written. Used by the
// systemd import for Exec lines, Environment values and other key values; nothing is run or expanded.

export const HIDDEN = '(hidden)';

// A flag's name (no dashes, lower case) whose value is a secret: by its last part, or a secret word anywhere in it.
const SECRET_LAST = new Set(['token', 'password', 'passwd', 'pass', 'passphrase', 'pwd', 'pw', 'secret', 'key', 'apikey', 'credential', 'credentials', 'auth', 'cookie', 'bearer', 'storepass', 'keypass', 'srcstorepass', 'deststorepass', 'srckeypass', 'destkeypass', 'passin', 'passout']);
const SECRET_PART = ['password', 'passwd', 'passphrase', 'secret', 'apikey', 'credential'];
// A flag that names where a secret is, or switches one off, not the secret itself.
const NOT_A_VALUE = new Set(['file', 'path', 'dir', 'stdin', 'env', 'name', 'id', 'length', 'type', 'prompt', 'helper', 'command', 'cmd']);
const PASS_THROUGH = new Set(['pass-through', 'passthrough', 'bypass']);
// An environment name whose value is a secret.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSW|PASSPHRASE|(?:^|_)PASS(?:$|_)|(?:^|_)PWD(?:$|_)|(?:^|_)AUTH(?:$|_)|COOKIE|SESSION|CREDENTIAL|PRIVATE|(?:^|_)SID(?:$|_)/i;
// A header whose value is a secret.
const SECRET_HEADER = /^(?:authorization|proxy-authorization|cookie|set-cookie)$|key|token|secret|passw|auth/i;
// Commands whose -p is a flag of its own, never a password (mkdir -p, cp -p, ssh -p 2222, docker -p 8080:80), unless a
// mysql-family command comes later in the same command (docker exec db mysql -pX).
const P_FLAG = new Set(['mkdir', 'cp', 'mv', 'install', 'ln', 'rsync', 'scp', 'ssh', 'sftp', 'docker', 'podman', 'nerdctl', 'kubectl', 'git', 'tar', 'nc', 'ncat', 'socat', 'nmap', 'ping', 'ps', 'pgrep', 'pkill', 'kill', 'python', 'python3', 'node', 'npm', 'pip', 'pip3', 'uvicorn', 'gunicorn', 'patch', 'diff', 'xargs', 'touch', 'chmod', 'chown', 'mount', 'perl', 'ruby', 'java', 'sed', 'grep', 'nice', 'renice', 'taskset', 'systemd-run', 'journalctl', 'ss', 'netstat', 'lsof', 'top', 'htop', 'watch', 'du', 'df', 'ls', 'find', 'unzip']);
const MYSQL = new Set(['mysql', 'mysqldump', 'mysqladmin', 'mysqlimport', 'mysqlshow', 'mariadb', 'mariadb-dump', 'mariadb-admin', 'sshpass']);
// A -p value that is a flag cluster (-pv, -pr) or a port (-p2222, -p 8080:80, -p 53/udp), never a password.
const P_SAFE_VALUE = /^(?:[A-Za-z]{1,3}|\d+(?::\d+){0,2}(?:\/\w+)?)$/;
// Short flags whose value is a password for these commands only (-P is a port or a switch elsewhere).
const SHORT_SECRET = { '-a': new Set(['redis-cli', 'keydb-cli']), '-P': new Set(['mosquitto_pub', 'mosquitto_sub', 'sqlcmd', 'bcp', 'zip', 'unzip', 'ldapsearch', 'ldapmodify']), '-w': new Set(['ldapsearch', 'ldapmodify', 'ldapadd', 'ldapdelete']) };
// Short flags whose value is user:password for these commands (curl -u, curl -U and httpie -a).
const USER_FLAG = { '-u': new Set(['curl', 'wget', 'http', 'https', 'lftp', 'ftp']), '-U': new Set(['curl']), '-a': new Set(['http', 'https']) };
const COOKIE_FLAG = new Set(['curl', 'wget']);
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh', 'ksh', 'ash']);
const SEPARATORS = new Set(['&&', '||', ';', '|', '&']);
// The tables a command's names are looked up in, by label: a name seen once marks its label for the whole command, so
// each word is judged in constant time however many names came before it.
const TABLES = { mysql: MYSQL, cookie: COOKIE_FLAG, '-u': USER_FLAG['-u'], '-U': USER_FLAG['-U'], '-a user': USER_FLAG['-a'], '-a': SHORT_SECRET['-a'], '-P': SHORT_SECRET['-P'], '-w': SHORT_SECRET['-w'] };
// Each name's labels, looked up once per word.
const LABELS = new Map();
for (const [label, names] of Object.entries(TABLES)) for (const name of names) LABELS.set(name, [...(LABELS.get(name) ?? []), label]);
const WRAPPERS = /^(?:env|exec|sudo|nohup|doas|nice|timeout|flock|chroot|setsid|stdbuf|ionice|runuser|su)$/;

/** Whether `name` (a flag with its dashes taken off) carries a secret value. */
export function secretFlag(name) {
  const n = name.toLowerCase();
  if (n.startsWith('no-') || PASS_THROUGH.has(n)) return false;
  const parts = n.split(/[-_]/);
  const last = parts.at(-1);
  if (NOT_A_VALUE.has(last)) return false;
  return SECRET_LAST.has(last) || SECRET_PART.some((p) => n.includes(p)) || n.includes('api-key') || n.includes('api_key');
}

/** Whether an environment or option name carries a secret value. */
export const secretName = (name) => SECRET_NAME.test(name);

const isWordChar = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_' || c === '-';

/**
 * Whether `s` holds a JWT (a JWS: three base64url parts, the first two starting eyJ; or a JWE: five parts, the first
 * starting eyJ) that starts where no word character comes before. One pass: each character is looked at a bounded
 * number of times, however the text is built.
 */
export function holdsJwt(s) {
  for (let i = s.indexOf('eyJ'); i !== -1; ) {
    if (i === 0 || !isWordChar(s[i - 1])) {
      // Read the dotted run from here once: its parts and where it ends.
      const parts = [];
      let start = i;
      let j = i;
      for (; j <= s.length; j++) {
        const c = s[j];
        if (j < s.length && isWordChar(c)) continue;
        parts.push(s.slice(start, j));
        if (c !== '.') break;
        start = j + 1;
      }
      const jws = parts.length >= 3 && parts[0].length > 3 && parts[1].startsWith('eyJ');
      const jwe = parts.length >= 5 && parts[0].length > 3;
      if (jws || jwe) return true;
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
        for (let from = i; ; ) {
          while (i < n && line[i] !== '"' && line[i] !== '\\') i++;
          value += line.slice(from, i);
          if (i < n && line[i] === '\\' && i + 1 < n) {
            value += line[i + 1];
            i += 2;
            from = i;
            continue;
          }
          break;
        }
        i++;
      } else if (c === '\\' && i + 1 < n) {
        value += line[i + 1];
        i += 2;
      } else {
        const from = i++;
        while (i < n && !space(line[i]) && line[i] !== "'" && line[i] !== '"' && line[i] !== '\\') i++;
        value += line.slice(from, i);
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
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    const v = w.value;
    const raw = w.end - w.start <= 2 || line[w.end - 1] === ';' ? line.slice(w.start, w.end) : '';
    if (SEPARATORS.has(raw)) {
      command = '';
      seen = new Set();
      shell = false;
      continue;
    }
    const ends = raw.endsWith(';') && !raw.endsWith('\;');
    const next = words[k + 1];
    const nextValue = next && !(next.end - next.start <= 2 && SEPARATORS.has(line.slice(next.start, next.end))) ? next.value : undefined;
    const eqAt = v.indexOf('=');
    if (v[0] !== '-' && !(eqAt > 0 && /^[A-Za-z_][\w.]*=/.test(v))) {
      let name = v.slice(v.lastIndexOf('/') + 1);
      while (name && '-@+!:'.includes(name[0])) name = name.slice(1);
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
      const name = (eq === -1 ? v.slice(2) : v.slice(2, eq)).trim().toLowerCase();
      const value = eq === -1 ? nextValue : v.slice(eq + 1);
      const take = (shown) => {
        if (value === undefined || shown === value) return;
        if (eq === -1) set(k + 1, shown), k++;
        else set(k, `--${name}=${shown}`);
      };
      if (name === 'user' || name === 'proxy-user') take(value === undefined ? value : userPassword(value));
      else if (name === 'cookie') take(HIDDEN);
      else if (name === 'header') take(value === undefined ? value : header(value));
      else if (secretFlag(name) && (eq !== -1 || (value !== undefined && !value.startsWith('--')))) take(HIDDEN);
      if (ends) (command = ''), (seen = new Set()), (shell = false);
      continue;
    }
    if (v[0] === '-' && /^-[A-Za-z]/.test(v)) {
      const flag = v.slice(0, 2);
      const joined = v.slice(2);
      // -Dname=value (a Java property): hidden when its name is a secret one.
      if (flag === '-D' && joined.includes('=')) {
        const name = joined.slice(0, joined.indexOf('='));
        if (secretName(name) || secretFlag(name.split('.').at(-1))) set(k, `-D${name}=${HIDDEN}`);
        continue;
      }
      // A single-dash long flag (-token X, -storepass X, -password X, -passin pass:X).
      // Only by its whole last part (a joined -pVALUE that merely holds a secret word is -p's value, not a flag).
      if (joined.length > 1 && /^[A-Za-z][\w-]*$/.test(v.slice(1)) && !P_SAFE_VALUE.test(joined) && SECRET_LAST.has(v.slice(1).toLowerCase().split(/[-_]/).at(-1)) && secretFlag(v.slice(1))) {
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
      else if (flag === '-p' && (has('mysql') || !P_FLAG.has(command)) && value !== undefined && !value.startsWith('-') && !P_SAFE_VALUE.test(value)) take(HIDDEN);
      else if (shell && /^-[A-Za-z]*c[A-Za-z]*$/.test(v) && next) script(k + 1, nextValue), k++;
      else if (flag === '-S' && lastName === 'env' && next) script(k + 1, nextValue), k++;
      continue;
    }
    if (eqAt > 0 && /^[A-Za-z_][\w.-]*=/.test(v) && secretName(v.slice(0, eqAt))) {
      set(k, `${v.slice(0, eqAt)}=${HIDDEN}`);
    } else if (v.length === 14 && /^authorization:$/i.test(v) && next) {
      // An unquoted header: the scheme word stays, the credential after it goes.
      const scheme = /^(?:bearer|basic|token|digest)$/i.test(next.value) ? 1 : 0;
      if (words[k + 1 + scheme]) set(k + 1 + scheme, HIDDEN), (k += 1 + scheme);
    } else if (v.length > 8 && v.includes('eyJ') && holdsJwt(v)) set(k, HIDDEN);
    else if (v.includes('//')) {
      const url = urlCredentials(v);
      if (url !== v) set(k, url);
    }
    if (ends) (command = ''), (seen = new Set()), (shell = false);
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

/** A user:password value with its password hidden; a numeric uid:gid (docker -u 1000:1000) or a bare user stays. */
function userPassword(value) {
  const colon = value.indexOf(':');
  if (colon === -1 || /^\d+:\d+$/.test(value)) return value;
  return `${value.slice(0, colon)}:${HIDDEN}`;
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

/**
 * `word` with each URL's user and password (scheme://user:password@host) hidden: from each //, the last @ before the
 * host's first / ? or # ends the user part (so a raw @ in the password is hidden too). Each character is read once.
 */
export function urlCredentials(word) {
  let out = '';
  let at = 0;
  for (let i = word.indexOf('//'); i !== -1; ) {
    let j = i + 2;
    let lastAt = -1;
    for (; j < word.length && word[j] !== '/' && word[j] !== '?' && word[j] !== '#'; j++) if (word[j] === '@') lastAt = j;
    if (lastAt > i + 2) {
      out += word.slice(at, i + 2) + HIDDEN;
      at = lastAt;
    }
    i = word.indexOf('//', Math.max(j, i + 2));
  }
  return at ? out + word.slice(at) : word;
}

/**
 * A key's value (an Environment pair's, a mount's Options, a SetCredential) with its secrets hidden: comma- or
 * space-separated NAME=value or NAME:value pairs whose name is secret, a JWT, URL credentials.
 */
export function hideValueSecrets(value) {
  let hidden = 0;
  const text = value.replace(/[^,\s]+/g, (part) => {
    const eq = part.search(/[=:]/);
    if (eq > 0 && part[eq] === '=' && secretName(part.slice(0, eq))) return hidden++, `${part.slice(0, eq + 1)}${HIDDEN}`;
    if (holdsJwt(part)) return hidden++, HIDDEN;
    const url = urlCredentials(part);
    if (url !== part) hidden++;
    return url;
  });
  return { text, hidden };
}

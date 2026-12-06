// SPDX-License-Identifier: Apache-2.0
// The secrets in a command line, found by one linear pass: the line is split into shell words once (quotes and
// backslash escapes kept with their word), and each word is judged by a fixed table, never by a pattern that could
// rescan it. Only whole values are hidden, as "(hidden)"; every other character is kept as written. Used by the
// systemd import for Exec lines, Environment values and other key values; nothing is run or expanded.

export const HIDDEN = '(hidden)';

// A flag's name (no dashes, lower case) whose value is a secret: by its last part, or a secret word anywhere in it.
const SECRET_LAST = new Set(['token', 'password', 'passwd', 'pass', 'passphrase', 'pwd', 'secret', 'key', 'apikey', 'credential', 'credentials', 'auth', 'cookie']);
const SECRET_PART = ['token', 'password', 'passwd', 'passphrase', 'secret', 'apikey', 'credential'];
// A flag that names where a secret is, or switches one off, not the secret itself.
const NOT_A_VALUE = new Set(['file', 'path', 'dir', 'stdin', 'env', 'name', 'id', 'length', 'type', 'prompt', 'helper', 'command', 'cmd']);
const PASS_THROUGH = new Set(['pass-through', 'passthrough', 'bypass']);
// An environment name whose value is a secret.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSW|PASSPHRASE|(?:^|_)PASS(?:$|_)|(?:^|_)PWD(?:$|_)|(?:^|_)AUTH(?:$|_)|COOKIE|SESSION|CREDENTIAL|PRIVATE|(?:^|_)SID(?:$|_)/i;
// A header whose value is a secret.
const SECRET_HEADER = /^(?:authorization|proxy-authorization|cookie|set-cookie)$|key|token|secret|passw|auth/i;
// Commands whose -p is a flag of its own, never a password (mkdir -p, cp -p, ssh -p 2222, docker -p 8080:80).
const P_FLAG = new Set(['mkdir', 'cp', 'mv', 'install', 'ln', 'rsync', 'scp', 'ssh', 'sftp', 'docker', 'podman', 'nerdctl', 'kubectl', 'git', 'tar', 'nc', 'ncat', 'socat', 'nmap', 'ping', 'ps', 'pgrep', 'pkill', 'kill', 'python', 'python3', 'node', 'npm', 'pip', 'pip3', 'uvicorn', 'gunicorn', 'patch', 'diff', 'xargs', 'touch', 'chmod', 'chown', 'mount', 'unzip', 'zip', 'perl', 'ruby', 'java', 'sed', 'grep', 'nice', 'renice', 'taskset', 'timeout', 'systemd-run', 'journalctl', 'ss', 'netstat', 'lsof', 'top', 'htop', 'watch', 'du', 'df', 'ls', 'find']);
// A -p value that is a flag cluster (-pv, -pr) or a port (-p2222, -p 8080:80, -p 53/udp), never a password.
const P_SAFE_VALUE = /^(?:[A-Za-z]{1,3}|\d+(?::\d+){0,2}(?:\/\w+)?)$/;
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh', 'ksh', 'ash']);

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
 * `line` (a command line) with each secret value shown as (hidden), and how many were: a secret flag's value
 * (--token X, --db-password=X, "--password" "X", --password -X), curl's -u/--user user:PASSWORD (joined or quoted) and
 * -b/--cookie value, a secret header's value (-H "Authorization: Bearer X", -H X-Api-Key:X), mysql's -pX, a NAME=value
 * whose name is secret (env DB_PASS=X), a word holding a JWT, a URL's user and password, and the same inside a
 * sh -c script. `depth` stops a script nested in a script nested in a script.
 */
export function hideShellSecrets(line, depth = 0) {
  const words = shellWords(line);
  const replace = new Map(); // word index → its new text
  let hidden = 0;
  const set = (k, text) => {
    if (!replace.has(k)) hidden++;
    replace.set(k, text);
  };
  const base = (w) => w.value.replace(/^.*\//, '');
  let command = '';
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    const v = w.value;
    if (!command && !/^[A-Za-z_][\w]*=/.test(v) && !/^(?:env|exec|sudo|nohup)$/.test(base(w).replace(/^[-@+!:]+/, ''))) command = base(w).replace(/^[-@+!:]+/, '');
    const next = words[k + 1];
    if (v.startsWith('--') && v.length > 2) {
      const eq = v.indexOf('=');
      const name = (eq === -1 ? v.slice(2) : v.slice(2, eq)).trim();
      if (name === 'user' || name === 'cookie' || name === 'header') {
        const value = eq === -1 ? next?.value : v.slice(eq + 1);
        const shown = name === 'user' ? userPassword(value) : name === 'cookie' ? HIDDEN : header(value);
        if (value !== undefined && shown !== value) {
          if (eq === -1) set(k + 1, shown), k++;
          else set(k, `--${name}=${shown}`);
        }
        continue;
      }
      if (secretFlag(name)) {
        if (eq !== -1) set(k, `--${name}=${HIDDEN}`);
        else if (next && !next.value.startsWith('--')) set(k + 1, HIDDEN), k++;
        continue;
      }
    } else if (/^-[A-Za-z]/.test(v)) {
      const flag = v.slice(0, 2);
      const joined = v.slice(2);
      if (flag === '-u' || flag === '-b' || flag === '-H') {
        const value = joined || next?.value;
        if (value === undefined) continue;
        const shown = flag === '-u' ? userPassword(value) : flag === '-b' ? HIDDEN : header(value);
        if (shown !== value) {
          if (joined) set(k, `${flag}${shown}`);
          else set(k + 1, shown), k++;
        }
        continue;
      }
      if (flag === '-p' && !P_FLAG.has(command)) {
        // A -p VALUE or -pVALUE is a password (mysql -pX, sshpass -p X, an app's own -p) unless the value reads as a
        // flag cluster or a port; a -p followed by another flag has no value.
        const value = joined || (next && !next.value.startsWith('-') ? next.value : undefined);
        if (value !== undefined && !P_SAFE_VALUE.test(value)) {
          if (joined) set(k, `-p${HIDDEN}`);
          else set(k + 1, HIDDEN), k++;
        }
        continue;
      }
      if (flag === '-c' && SHELLS.has(command) && next && depth < 2) {
        const inner = hideShellSecrets(next.value, depth + 1);
        if (inner.hidden) {
          set(k + 1, `'${inner.text.replace(/'/g, "'\\''")}'`);
          hidden += inner.hidden - 1;
          k++;
        }
        continue;
      }
    }
    if (/^[A-Za-z_][\w.-]*=/.test(v) && secretName(v.slice(0, v.indexOf('=')))) {
      set(k, `${v.slice(0, v.indexOf('='))}=${HIDDEN}`);
      continue;
    }
    if (/^authorization:$/i.test(v) && next) {
      // An unquoted header: the scheme word stays, the credential after it goes.
      const scheme = /^(?:bearer|basic|token|digest)$/i.test(next.value) ? 1 : 0;
      const cred = words[k + 1 + scheme];
      if (cred) set(k + 1 + scheme, HIDDEN), (k += 1 + scheme);
      continue;
    }
    if (holdsJwt(v)) {
      set(k, HIDDEN);
      continue;
    }
    const url = urlCredentials(v);
    if (url !== v) set(k, url);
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

// SPDX-License-Identifier: Apache-2.0
// The secrets in a URL: its user part's password (scheme://user:password@host, any scheme), a token used as the user
// (https://TOKEN@host), and a secret query or ;-pair value (?password=x, &token=x, jdbc:...;password=x;). Found by
// urlPasswords as spans and shown as (hidden) by hideUrlPassword; the user name, host, port, path and other pairs are
// kept as written. The one masker: the importers and redact (packages/cli/commands/redact.js) use it.

// Where a URL's word ends: white space, a quote or a character a written URL does not hold.
const WORD_END = /[\s"'`<>\\]/;
// A password already shown hidden, by these importers or by redact: not one to find again.
const SHOWN_HIDDEN = /^(?:\(hidden\)|%28hidden%29|hidden|\[redacted [a-z]+\])$/i;
// A pair whose name holds a secret word, and its value: after ? & or ; (spaces allowed after it) or at a word's start
// (libpq "host=h password=x", ADO "Password=x;Server=h", Azure AccountKey=, a ?sig=). Its name is bounded.
// One separator character before the name, never a run of them, so a long run of white space is not rescanned.
// A comma or pipe ends a value only when it introduces another URL. Keep reading that URL's own pairs.
const PAIR = /(^|[?&;\s])([A-Za-z_][\w.-]{0,64})=((?:[^&;#\s"'`<>\\,|]|[,|](?![A-Za-z][A-Za-z0-9+.-]*:\/\/))*)/g;
const SECRET_PAIR = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;

// Read just the scheme immediately before //, never the entire prefix.
function hasScheme(text, i) {
  if (text[i - 1] !== ':') return false;
  for (let j = i - 2; j >= 0 && /[a-z0-9+.-]/i.test(text[j]); j--) if (/[a-z]/i.test(text[j])) return true;
  return false;
}

// A separator may start a new URL in a list or a new field in a form. The field name
// stops at the next @ or path boundary, so an = in a path cannot end the password.
const NEXT_URL = /[,|](?:[a-z][a-z0-9+.-]*:)?\/\//iy;
const NEXT_FIELD = /[&;,][^=?&#;,\s"'@/]*=/y;

/**
 * User parts in order. Postman and shell also accept // without a scheme and read form
 * fields around a URL. A bare host or a numeric port ends at / ? #. After user: those
 * characters can belong to a password until an @ has been seen. Then the first / ? #
 * ends the authority and the last @ so far separates the password from the host.
 */
function* userParts(text, embedded = false) {
  for (let i = text.indexOf('//'); i !== -1; ) {
    const start = i + 2;
    // In an embedded value, // can start an address on its own. A // within a path
    // (host//section@x) does not introduce another authority.
    const bare = embedded && (i === 0 || !/[\w.\/\]-]/.test(text[i - 1]));
    if (!bare && !hasScheme(text, i)) {
      i = text.indexOf('//', start);
      continue;
    }
    let colon = -1;
    let firstAt = -1;
    let end = -1;
    let firstSlash = -1;
    let digits = true;
    let j = start;
    for (; j < text.length && !WORD_END.test(text[j]); j++) {
      const c = text[j];
      const port = colon !== -1 && j > colon + 1 && digits;
      if (colon !== -1 && (c < '0' || c > '9')) digits = false;
      if (c === '@') {
        if (firstAt === -1) firstAt = j;
        end = j;
      } else if (c === ':' && colon === -1 && end === -1 && text[start] !== '[') {
        colon = j;
      } else if (c === '/' || c === '?' || c === '#') {
        if (end !== -1 || colon === -1 || port) break;
        // A /@handle after earlier path segments is a path, as in host:p//a/b/@me.
        if (c === '/') {
          if (firstSlash === -1) firstSlash = j;
          else if (j > firstSlash + 1 && text[j - 1] !== '/' && text[j + 1] === '@') break;
        }
      } else if (c === ',' || c === '|' || c === ';' || c === '&') {
        NEXT_URL.lastIndex = NEXT_FIELD.lastIndex = j;
        if (NEXT_URL.test(text)) break;
        const afterHost = end !== -1 ? embedded : colon === -1 || port;
        if (afterHost && NEXT_FIELD.test(text)) break;
      }
    }
    if (end > start) yield { start, colon, firstAt, end };
    i = text.indexOf('//', j);
  }
}

/** Hide the whole user part. Shell may defer the tail until its JWT and name checks have read it. */
export function hideUrlUserinfo(text, deferTail = false) {
  if (!text.includes('@')) return text;
  let out = '';
  let from = 0;
  for (const { start, firstAt, end } of userParts(text, true)) {
    out += text.slice(from, start) + '(hidden)';
    from = deferTail ? firstAt : end;
  }
  return from ? out + text.slice(from) : text;
}

/** The secret spans of the URLs in `text`: [{ start, end }], in order, not overlapping; one shown hidden already is left out. */
export function urlPasswords(text) {
  const spans = [];
  if (typeof text !== 'string') return spans;
  for (const { start: userStart, colon, end } of userParts(text)) {
    // A bare user is a token only when long or when it includes a digit and has at least eight characters.
    const user = text.slice(userStart, end);
    const start = colon !== -1 ? colon + 1 : user.length >= 20 || (user.length >= 8 && /\d/.test(user)) ? userStart : end;
    if (start < end && !SHOWN_HIDDEN.test(text.slice(start, end))) spans.push({ start, end });
  }
  // Secret query and ;-pair values anywhere (?password=x, &token=x, jdbc:...;password=x;).
  PAIR.lastIndex = 0;
  const pairs = [];
  for (let m; (m = PAIR.exec(text)); ) {
    // A name that names the secret (SharedAccessKeyName, PasswordFile) is not one.
    if (!m[3] || !SECRET_PAIR.test(m[2]) || /(?:name|file|path)$/i.test(m[2]) || SHOWN_HIDDEN.test(m[3])) continue;
    const start = m.index + m[1].length + m[2].length + 1;
    pairs.push({ start, end: start + m[3].length });
  }
  if (!pairs.length) return spans;
  // Union overlapping spans in either order. A password pair may extend past the last @ of the user part.
  const all = [];
  for (let a = 0, b = 0; a < spans.length || b < pairs.length; ) {
    const take = b >= pairs.length || (a < spans.length && spans[a].start <= pairs[b].start) ? spans[a++] : pairs[b++];
    const last = all.at(-1);
    if (last && take.start < last.end) last.end = Math.max(last.end, take.end);
    else all.push(take);
  }
  return all;
}

/** `text` with each URL secret shown as (hidden): scheme://user:(hidden)@host…, ?password=(hidden); a URL with none is unchanged. */
export function hideUrlPassword(text) {
  if (typeof text !== 'string') return text;
  let out = '';
  let from = 0;
  for (const { start, end } of urlPasswords(text)) (out += `${text.slice(from, start)}(hidden)`), (from = end);
  return from ? out + text.slice(from) : text;
}

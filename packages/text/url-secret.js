// SPDX-License-Identifier: Apache-2.0
// The secrets in a URL: its user part's password (scheme://user:password@host, any scheme), a token used as the user
// (https://ghp_…@host), and a secret query, fragment or ;-pair value (?password=x, &token=x, jdbc:...;password=x;). Found by
// urlPasswords as spans and shown as (hidden) by hideUrlPassword; the user name, host, port, path and other pairs are
// kept as written. The one masker: the importers and redact (packages/cli/commands/redact.js) use it.

// A quote, backtick or backslash can be part of a password.
const WORD_END = /\s/;
// Keep the original token rule for unknown providers as well as recognizable short prefixes.
const TOKEN_USER = /^(?:gh[pousr]_|github_pat_|glpat-|xox[abprs]-|npm_|[rs]k_(?:live|test)_|sk-|AKIA|ASIA|AIza)/i;
const tokenUser = (s) => s.length >= 20 || (s.length >= 8 && /\d/.test(s)) || TOKEN_USER.test(s);
// A password already shown hidden, by these importers or by redact: not one to find again.
const SHOWN_HIDDEN = /^(?:\(hidden\)|%28hidden%29|hidden|\[redacted [a-z]+\])$/i;
// A pair whose name holds a secret word, and its value: after ? # & or ; (spaces allowed after it) or at a word's start
// (libpq "host=h password=x", ADO "Password=x;Server=h", Azure AccountKey=, a ?sig=). Its name is bounded.
// One separator character before the name, never a run of them, so a long run of white space is not rescanned.
// A comma or pipe ends a value only when it introduces another URL. Keep reading that URL's own pairs.
const PAIR = /(^|[?#&;\s])([A-Za-z_][\w.-]{0,64})=((?:[^&;#\s"'`<>\\,|]|[,|](?![A-Za-z][A-Za-z0-9+.-]*:\/\/))*)/g;
const SECRET_PAIR = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;

// Read just the scheme immediately before //, never the entire prefix.
function hasScheme(text, i) {
  if (text[i - 1] !== ':') return false;
  for (let j = i - 2; j >= 0 && /[a-z0-9+.-]/i.test(text[j]); j--) if (/[a-z]/i.test(text[j])) return true;
  return false;
}

// A list may contain more than one URL. A trailing recipient query after userinfo
// has its own @. Require the whole address to reach the word's end, so another @
// or a path after it makes the token ambiguous again.
const NEXT_URL = /[,|](?:[a-z][a-z0-9+.-]*:)?\/\//iy;
const RECIPIENT = /\?to=[\w.+%-]+@[\w.-]+/iy;
const FIELD = /[&;]([^=?&#;\s"'@/]+)=/y;

// Only a quote opened outside the URL can delimit it. Walk quoted values once,
// skipping escaped characters, including in JSON strings that contain several words.
function* quotedValues(text) {
  for (let i = 0; i < text.length; i++) {
    const quote = text[i];
    if (quote !== '"' && quote !== "'") continue;
    if (i > 0 && !/[\s=:,\[{]/.test(text[i - 1])) continue;
    const start = ++i;
    while (i < text.length && text[i] !== quote) i += text[i] === '\\' ? 2 : 1;
    yield { start, end: i };
  }
}

/**
 * Scan each word once. A colon in the authority may start a password even if
 * followed by digits. Until the last @, / ? # ; and = can all be password text.
 * With no colon, a plain user or token still ends before the path or query.
 * Postman can reserve a field that its next pass will mask in full.
 */
function* userParts(text, embedded = false, formSecret = null) {
  const quotes = quotedValues(text);
  let quoted;
  for (let i = text.indexOf('//'); i !== -1; ) {
    const start = i + 2;
    // In an embedded value, // can start an address on its own. A // within a path
    // (host//section@x) does not introduce another authority.
    const bare = embedded && (i === 0 || !/[\w.\/\]-]/.test(text[i - 1]));
    if (!bare && !hasScheme(text, i)) {
      i = text.indexOf('//', start);
      continue;
    }
    while (!quoted || quoted.end < i) {
      quoted = quotes.next().value ?? { start: text.length, end: text.length };
    }
    const inQuote = quoted.start <= i;
    const limit = inQuote ? quoted.end : text.length;
    let colon = -1;
    let firstAt = -1;
    let end = -1;
    let inField = false;
    let j = start;
    for (; j < limit && !WORD_END.test(text[j]); j++) {
      const c = text[j];
      if (c === '@') {
        if (firstAt === -1) firstAt = j;
        end = j;
        inField = false;
      } else if (c === ':' && colon === -1 && end === -1 && text[start] !== '[') {
        colon = j;
      } else if (c === ',' || c === '|') {
        NEXT_URL.lastIndex = j;
        if (NEXT_URL.test(text)) break;
      } else if (c === '?' || c === '/' || c === '#' || c === '&' || c === ';') {
        // A username may contain & or ; before its colon (team;ci:password).
        if (colon === -1 && end === -1 && (c === '&' || c === ';')) continue;
        if (colon === -1) break;
        if (end === -1) continue;
        // Only a first query after the prospective host can be a recipient.
        // A nested ?to= may be part of a secret value such as ?token=abc?to=a@b.
        if (c === '?' && !inField) {
          RECIPIENT.lastIndex = j;
          if (RECIPIENT.test(text) && (RECIPIENT.lastIndex === limit || WORD_END.test(text[RECIPIENT.lastIndex]))) break;
        }
        if (c !== '/') inField = true;
        // A separator inside a quoted form value is still part of the URL.
        if (formSecret && !inQuote) {
          FIELD.lastIndex = j;
          const field = FIELD.exec(text);
          if (field && formSecret(field[1])) break;
        }
      }
    }
    if (end > start && (colon !== -1 || tokenUser(text.slice(start, end)))) {
      yield { start, colon, firstAt, end, limit };
    }
    i = text.indexOf('//', j);
  }
}

// A secret pair beginning inside the password may extend past its last @.
// Keep its full value covered even when the user part is removed before pair redaction.
function coveredEnd(text, { start, colon, end: at, limit }, secretField) {
  // A second ? can belong to the value of the first field. Look for the
  // enclosing secret name after the last hard separator, then read its value.
  const user = text.slice(start, at);
  const sep = Math.max(user.lastIndexOf('#'), user.lastIndexOf('&'), user.lastIndexOf(';'));
  const names = /[?#&;]([^=?&#;\s"']+)=/g;
  names.lastIndex = Math.max(0, sep);
  for (let name; (name = names.exec(user)); ) {
    // A candidate spanning the user:password separator is not a field name.
    if (start + name.index < colon && colon < start + names.lastIndex) continue;
    if (!secretField(name[1])) continue;
    // Use the importer's name check above, including long and bracketed names.
    // A closing quote, the next field or the next URL bounds the overlap.
    let end = at;
    while (end < limit && !/[&#;\s]/.test(text[end])) {
      if (text[end] === ',' || text[end] === '|') {
        NEXT_URL.lastIndex = end;
        if (NEXT_URL.test(text)) break;
      }
      end++;
    }
    return end;
  }
  return at;
}

/** Hide the whole user part. Shell may defer the tail until its JWT and name checks have read it. */
export function hideUrlUserinfo(text, { deferTail = false, form = false, secretField = (name) => SECRET_PAIR.test(name) } = {}) {
  if (!text.includes('@')) return text;
  let out = '';
  let from = 0;
  for (const part of userParts(text, true, form ? secretField : null)) {
    const { start, firstAt, end } = part;
    // A pair check can remove the last @. Cover an overlap before deferring
    // any tail, otherwise the next pass could leave the middle of it visible.
    const through = coveredEnd(text, part, secretField);
    // Only a deferred password carries a colon into the shell's final pass.
    // A masked token or a plain username cannot be mistaken for a partial password.
    const defer = deferTail && firstAt < end && through === end;
    out += text.slice(from, start) + (defer ? '(hidden):' : '(hidden)');
    from = defer ? firstAt : through;
  }
  return from ? out + text.slice(from) : text;
}

/** The secret spans of the URLs in `text`: [{ start, end }], in order, not overlapping; one shown hidden already is left out. */
export function urlPasswords(text) {
  const spans = [];
  if (typeof text !== 'string') return spans;
  for (const { start: userStart, colon, end } of userParts(text)) {
    const start = colon === -1 ? userStart : colon + 1;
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

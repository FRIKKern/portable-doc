// SPDX-License-Identifier: Apache-2.0
// Coverage floor from main after #3654. Keep the original detectors independent
// of the new token grammar. Importer passes return source offsets instead of
// writing (hidden) so later detections cannot erase a previous one.
const SCHEME = /[A-Za-z0-9+.-]/;
// A character a base64 or URL-safe password holds (= is padding, checked apart).
const PASSWORD_CHAR = /[A-Za-z0-9+_.~%-]/;
// Where a URL's word ends: white space, a quote or a character a written URL does not hold.
const WORD_END = /[\s"'`<>\\]/;
// A password already shown hidden, by these importers or by redact: not one to find again.
const SHOWN_HIDDEN = /^(?:\(hidden\)|%28hidden%29|hidden|\[redacted [a-z]+\])$/i;
// A pair whose name holds a secret word, and its value: after ? & or ; (spaces allowed after it) or at a word's start
// (libpq "host=h password=x", ADO "Password=x;Server=h", Azure AccountKey=, a ?sig=). Its name is bounded.
// One separator character before the name, never a run of them, so a long run of white space is not rescanned.
const PAIR = /(^|[?&;\s])([A-Za-z_][\w.-]{0,64})=([^&;#\s"'`<>\\]*)/g;
const SECRET_PAIR = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;

/** The secret spans of the URLs in `text`: [{ start, end }], in order, not overlapping; one shown hidden already is left out. */
export function legacyPasswords(text) {
  const spans = [];
  if (typeof text !== 'string') return spans;
  // The user-part spans found only by reading through a // (none would be found without it).
  const readThrough = new Set();
  for (let at = text.indexOf('://'); at !== -1; ) {
    let s = at;
    while (s > 0 && SCHEME.test(text[s - 1])) s--;
    while (s < at && !/[A-Za-z]/.test(text[s])) s++;
    // Read the rest of the URL's word once: the host part's first /, the first @ before it, the last @, and a :.
    let firstSlash = -1;
    let atBeforeSlash = -1;
    let lastAt = -1;
    let colonBeforeSlash = -1;
    let lastAtBeforeSlash = -1;
    let j = at + 3;
    // A // stops the walk (the next URL of a list), but one // inside a base64 password (user:Zm9v//YmFy==@host) is
    // read through: only when every character from the word's start to the @ is a letter, digit or + _ . ~ % -, the
    // one : and the // itself, with = only as padding (before another = or the @). Any other character (/ ? # , | ; &,
    // a pair's =) before or after the // stops the walk as a // would, so a query, a pair or the next URL is never read
    // as the user part. Digits alone between the : and the // are a port (host:8443//users/@me), not a password.
    // Stopping inside the password is the same as stopping at its //: nothing is noted while reading it.
    let plain = true;
    let inPassword = false;
    let pastSlashes = false;
    for (; j < text.length && !WORD_END.test(text[j]); j++) {
      const c = text[j];
      if (c === '/' && text[j + 1] === '/') {
        if (pastSlashes || !plain || colonBeforeSlash === -1 || /^\d*$/.test(text.slice(colonBeforeSlash + 1, j))) break;
        pastSlashes = inPassword = true;
        j++;
        continue;
      }
      const passwordChar = PASSWORD_CHAR.test(c) || (c === '=' && (text[j + 1] === '=' || text[j + 1] === '@'));
      if (inPassword) {
        // Past the //: the @ ends the password, and any character not a password's (a / too) stops the walk.
        if (c === '@') inPassword = false;
        else if (!passwordChar) break;
      } else if (plain && !passwordChar && !(c === ':' && colonBeforeSlash === -1)) plain = false;
      if (c === '/' && firstSlash === -1) firstSlash = j;
      else if (c === '@') {
        lastAt = j;
        if (firstSlash === -1 && atBeforeSlash === -1) atBeforeSlash = j;
        if (firstSlash === -1) lastAtBeforeSlash = j;
      } else if (c === ':' && firstSlash === -1 && colonBeforeSlash === -1) colonBeforeSlash = j;
    }
    // The user part ends at the first @ before the host's first / (https://TOKEN@host/mod@v1 keeps its path); with
    // none there, at the last @ when a : comes before that / (a password holding / # ? or @).
    // With user:password (a : first), the last @ before the host's / ends it, so a password holding @ is hidden whole.
    // A : before the first / that is only a port (h:8443/u/@me) is no password.
    const portOnly = colonBeforeSlash !== -1 && atBeforeSlash === -1 && firstSlash !== -1 && /^\d+$/.test(text.slice(colonBeforeSlash + 1, firstSlash));
    const userEnd = colonBeforeSlash !== -1 && lastAtBeforeSlash !== -1 && colonBeforeSlash < lastAtBeforeSlash ? lastAtBeforeSlash : atBeforeSlash !== -1 ? atBeforeSlash : colonBeforeSlash !== -1 && !portOnly ? lastAt : -1;
    if (s !== at && userEnd > at + 3) {
      const colon = text.indexOf(':', at + 3);
      // The password after user:, or the whole user part when it has no : and reads as a token (a digit and 8 or more
      // characters, or 20 or more: https://ghp_...@github.com), not a plain name (amqp://guest@host).
      const user = text.slice(at + 3, userEnd);
      const start = colon !== -1 && colon < userEnd ? colon + 1 : (user.length >= 8 && /\d/.test(user)) || user.length >= 20 ? at + 3 : userEnd;
      if (start < userEnd && !SHOWN_HIDDEN.test(text.slice(start, userEnd))) {
        spans.push({ start, end: userEnd });
        if (pastSlashes) readThrough.add(spans.at(-1));
      }
    }
    // The next URL: its :// starts one before the // the walk stopped at.
    const next = text.indexOf('://', Math.max(j - 1, at + 3));
    at = next;
  }
  // Secret query and ;-pair values anywhere (?password=x, &token=x, jdbc:...;password=x;), outside the spans above.
  PAIR.lastIndex = 0;
  const pairs = [];
  for (let m; (m = PAIR.exec(text)); ) {
    // A name that names the secret (SharedAccessKeyName, PasswordFile) is not one.
    if (!m[3] || !SECRET_PAIR.test(m[2]) || /(?:name|file|path)$/i.test(m[2]) || SHOWN_HIDDEN.test(m[3])) continue;
    const start = m.index + m[1].length + m[2].length + 1;
    pairs.push({ start, end: start + m[3].length });
  }
  if (!pairs.length) return spans;
  // Merge the two ordered lists, dropping a pair inside a user-part span. A pair that starts inside a span found by
  // reading through a // and ends past it grows that span to the pair's end: without the read-through the pair was
  // hidden whole, so none of its value is shown now either.
  const all = [];
  for (let a = 0, b = 0; a < spans.length || b < pairs.length; ) {
    const take = b >= pairs.length || (a < spans.length && spans[a].start <= pairs[b].start) ? spans[a++] : pairs[b++];
    const last = all.at(-1);
    if (last && take.start < last.end) {
      if (readThrough.has(last) && take.end > last.end) all[all.length - 1] = { start: last.start, end: take.end };
      continue;
    }
    all.push(take);
  }
  return all;
}

const URL_CREDENTIALS = /\/\/[^\s/?#@'"]{1,256}@/g;
// A query, fragment or form pair: after ? & # ; or the start of a form body.
// A name never holds ? & # ; or =, so a run of them is never scanned from each start; a value stops at a quote.
const QUERY_PAIR = /([?&#;])([^=?&#;\s"']*)=([^&#;\s"']*)/g;

export function postmanUsers(text) {
  const spans = [];
  for (const m of text.matchAll(URL_CREDENTIALS)) spans.push({ start: m.index + 2, end: m.index + m[0].length - 1 });
  return spans;
}

export function postmanPairs(text, secret) {
  const spans = [];
  for (const m of text.matchAll(QUERY_PAIR)) {
    if (!secret(m[2])) continue;
    const end = m.index + m[0].length;
    spans.push({ start: end - m[3].length, end });
  }
  return spans;
}

export function shellUsers(word) {
  const spans = [];
  if (!word.includes('@')) return spans;
  for (let i = word.indexOf('//'); i !== -1; ) {
    // Read to the end of the word, or to the next // (the next URL of a list, a,b or a|b), so each character is read
    // once whatever the number of URLs.
    let firstSlash = -1;
    let atBeforeSlash = -1;
    let lastAt = -1;
    let colonBeforeSlash = false;
    let j = i + 2;
    for (; j < word.length && word[j] !== ' ' && word[j] !== '\t' && word[j] !== '\n' && !(word[j] === '/' && word[j + 1] === '/'); j++) {
      const c = word[j];
      if (c === '/' && firstSlash === -1) firstSlash = j;
      else if (c === '@') {
        lastAt = j;
        if (firstSlash === -1 && atBeforeSlash === -1) atBeforeSlash = j;
      } else if (c === ':' && firstSlash === -1) colonBeforeSlash = true;
    }
    const end = atBeforeSlash !== -1 ? atBeforeSlash : colonBeforeSlash ? lastAt : -1;
    if (end > i + 2) {
      spans.push({ start: i + 2, end });
    }
    i = word.indexOf('//', Math.max(j, end, i + 2));
  }
  return spans;
}

// Where a password's tail after an @ stops: the host's /, a query, a fragment, a pair, white space or a quote.
const AT_TAIL = /\/\/\(hidden\)@[^/?#&;,=\s"'`\\]*@/g;

export function shellTails(text) {
  const spans = [];
  for (const m of text.matchAll(AT_TAIL)) spans.push({ start: m.index + 2, end: m.index + m[0].length - 1 });
  return spans;
}

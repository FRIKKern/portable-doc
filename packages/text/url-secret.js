// SPDX-License-Identifier: Apache-2.0
// Shared URL masking. Preserve every previously hidden source position,
// then project new credential and field matches onto the protected output.
// The original pair order and overlap rules live in previousPasswords.

import { readJsonTokens, readUrlTokens } from './url-mask-readers.js';
import { MaskingRefused, renderProtected } from './url-mask-map.js';

const SCHEME = /[A-Za-z0-9+.-]/;
// A character a base64 or URL-safe password holds (= is padding, checked apart).
const PASSWORD_CHAR = /[A-Za-z0-9+_.~%-]/;
// Where a URL's word ends: white space, a quote or a character a written URL does not hold.
const WORD_END = /[\s"'`<>\\]/;
// A password already shown hidden, by these importers or by redact: not one to find again.
export const SHOWN_HIDDEN = /^(?:\(hidden\)|%28hidden%29|hidden|\[redacted [a-z]+\])$/i;
const SHOWN_HIDDEN_AT = /(?:\(hidden\)|%28hidden%29|hidden|\[redacted [a-z]+\])/iy;
// A pair whose name holds a secret word, and its value: after ? & or ; (spaces allowed after it) or at a word's start
// (libpq "host=h password=x", ADO "Password=x;Server=h", Azure AccountKey=, a ?sig=). Its name is bounded.
// One separator character before the name, never a run of them, so a long run of white space is not rescanned.
const PAIR = /(^|[?&;\s])([A-Za-z_][\w.-]{0,64})=([^&;#\s"'`<>\\]*)/g;
const SECRET_PAIR = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;
// A pair read again inside another pair's value: only a ? starts one there (a value holds no & ; or white space).
const INNER_PAIR = /\?([A-Za-z_][\w.-]{0,64})=/y;

// A name that names the secret (SharedAccessKeyName, PasswordFile) is not one.
function secretPair(name, value) {
  return !!value && SECRET_PAIR.test(name) && !/(?:name|file|path)$/i.test(name) && !SHOWN_HIDDEN.test(value);
}

/** The secret spans of the URLs in `text`: [{ start, end }], in order, not overlapping; one shown hidden already is left out. */
function previousPasswords(text) {
  const spans = [];
  if (typeof text !== 'string') return spans;
  // The user-part spans found only by reading through a // (none would be found without it).
  const readThrough = new Set();
  // Where each URL with a scheme starts, in order: the next URL of a list.
  const urlStarts = [];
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
    if (s !== at) urlStarts.push(s);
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
    if (!secretPair(m[2], m[3])) continue;
    const start = m.index + m[1].length + m[2].length + 1;
    pairs.push({ start, end: start + m[3].length });
  }
  if (!pairs.length) return spans;
  // Merge the two ordered lists, dropping a pair inside a user-part span. A pair that starts inside a span found by
  // reading through a // and ends past it grows that span to the pair's end: without the read-through the pair was
  // hidden whole, so none of its value is shown now either. Any other pair that starts inside a span and ends past
  // it is kept aside: its tail is hidden below.
  const all = [];
  const dropped = [];
  for (let a = 0, b = 0; a < spans.length || b < pairs.length; ) {
    const isPair = !(b >= pairs.length || (a < spans.length && spans[a].start <= pairs[b].start));
    const take = isPair ? pairs[b++] : spans[a++];
    const last = all.at(-1);
    if (last && take.start < last.end) {
      if (readThrough.has(last) && take.end > last.end) all[all.length - 1] = { start: last.start, end: take.end };
      else if (isPair && take.end > last.end) dropped.push(take);
      continue;
    }
    all.push(take);
  }
  if (!dropped.length) return all;
  return union(all, pairTails(text, dropped, spans, readThrough, urlStarts));
}

// The tails of the pairs that start inside a user-part span (https://u:ab@h;password=x@tail) and run past it. Such
// a pair's value is hidden up to the next URL of a list and its | or , separator, never into them, and the pairs that
// value held from that URL on are read again, as if the value had ended before it (|https://a:p@d/x?token=t2 hides t2).
// Only spans are added: every position hidden before stays hidden. A value holds no & ; # or white space, so each
// pair read again ends where the dropped pair ends, and every walk below moves forward only: linear time.
function pairTails(text, dropped, spans, readThrough, urlStarts) {
  const tails = [];
  let k = 0;
  let u = 0;
  for (const { start, end } of dropped) {
    let from = start;
    let secret = true;
    for (;;) {
      while (k < spans.length && spans[k].end <= from) k++;
      const inside = k < spans.length && spans[k].start <= from && !readThrough.has(spans[k]);
      while (u < urlStarts.length && urlStarts[u] <= from) u++;
      const cut = inside && u < urlStarts.length ? Math.min(urlStarts[u], end) : end;
      // The list's | or , just before the next URL stays shown (u:(hidden)|https://docs.example/guide).
      const hideTo = cut < end && cut - 1 > from && (text[cut - 1] === '|' || text[cut - 1] === ',') ? cut - 1 : cut;
      if (secret && from < hideTo) tails.push({ start: from, end: hideTo });
      if (cut === end) break;
      // The next pair from that URL on, after a ?.
      let m = null;
      for (let q = cut; q < end && !m; q++) {
        if (text[q] !== '?') continue;
        INNER_PAIR.lastIndex = q;
        m = INNER_PAIR.exec(text);
      }
      if (!m) break;
      from = m.index + m[0].length;
      // As secretPair, without copying the value: one shown hidden already fills it from here to its end.
      SHOWN_HIDDEN_AT.lastIndex = from;
      const shownHidden = SHOWN_HIDDEN_AT.test(text) && SHOWN_HIDDEN_AT.lastIndex === end;
      secret = from < end && SECRET_PAIR.test(m[1]) && !/(?:name|file|path)$/i.test(m[1]) && !shownHidden;
    }
  }
  return tails;
}

// Two ordered span lists as one: in order, overlaps joined.
function union(a, b) {
  const all = [];
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    const take = j >= b.length || (i < a.length && a[i].start <= b[j].start) ? a[i++] : b[j++];
    const last = all.at(-1);
    if (last && take.start < last.end) {
      if (take.end > last.end) all[all.length - 1] = { start: last.start, end: take.end };
      continue;
    }
    all.push(take);
  }
  return all;
}

// The original scanner makes every decision on original text. A document
// caller can combine its legacy URL spans with all its other detectors.
// Apply permission to each new candidate independently, before rendering.
export function protectUrls(text, { scan, permitted, cut = Infinity } = {}) {
  const json = readJsonTokens(text);
  const tokens = (json.length ? json : readUrlTokens(text)).filter(({ layers }) => {
    const [a, b] = layers[0][0];
    const value = text.slice(a, b);
    return !SHOWN_HIDDEN.test(value) && !permitted?.(value);
  });
  const prior = previousPasswords(text);
  const old = scan ? scan(prior) : prior;
  if (!tokens.length && !old.length) return { previous: text, shown: text.slice(0, cut), spans: [] };
  const marker = scan ? '[redacted secret]' : '(hidden)';
  const pieces = [], other = [];
  let previous = '', from = 0;
  // Freeze the old visible prefix, including a cut through a marker.
  function piece(n, value, kind) {
    const shown = Math.max(0, Math.min(cut - previous.length, value.length));
    previous += value;
    if (!n) return;
    if (kind === 'copy') {
      if (shown) pieces.push(['copy', shown, shown]);
      if (shown < n) pieces.push(['omit', n - shown, 0]);
    } else if (kind === 'secret' && shown === value.length) pieces.push(['mask', n, shown]);
    else {
      pieces.push(['omit', n, 0]);
      if (shown) pieces.push(['insert', 0, shown]);
    }
  }
  for (const { start, end, kind = 'secret' } of old) {
    piece(start - from, text.slice(from, start), 'copy');
    piece(end - start, scan ? '[redacted ' + kind + ']' : marker, kind);
    if (kind !== 'secret') other.push({ start, end, kind });
    from = end;
  }
  piece(text.length - from, text.slice(from), 'copy');
  const shown = previous.slice(0, cut);
  const result = renderProtected({ size: text.length, shown, marker, pieces, joinTail: true }, tokens);
  const spans = result.hidden.map(([start, end]) => scan ? { start, end, kind: 'secret' } : { start, end });
  if (other.length) {
    for (const span of other) spans.push(span);
    spans.sort((a, b) => a.start - b.start);
  }
  return { previous, shown: result.shown, spans };
}

/** previousPasswords for an importer, for a text of any size (decision 0025). */
export const passwordsOfAnySize = (text) => previousPasswords(text);

export function urlPasswords(text) {
  return typeof text === 'string' ? protectUrls(text).spans : [];
}

export function hideUrlPassword(text) {
  return typeof text === 'string' ? protectUrls(text).shown : text;
}

// Decision 0022. A caller must discard every partially constructed block.
export function maskedImport(read, source, limits, options) {
  try {
    return read(source, limits, options);
  } catch (error) {
    if (!(error instanceof MaskingRefused)) throw error;
    return { doc: null, notices: [], failure: { kind: 'usage', message: error.message } };
  }
}

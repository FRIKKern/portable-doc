// SPDX-License-Identifier: Apache-2.0
// The secrets in a URL: its user part's password (scheme://user:password@host, any scheme), a token used as the user
// (https://ghp_…@host), and a secret query, fragment or ;-pair value (?password=x, &token=x, jdbc:...;password=x;). Found by
// urlPasswords as spans and shown as (hidden) by hideUrlPassword; the user name, host, port, path and other pairs are
// kept as written. The one masker: the importers and redact (packages/cli/commands/redact.js) use it.

import { legacyPasswords } from './url-secret-legacy.js';
import { mask, stages, union } from './url-secret-spans.js';

// Keep the original token rule for unknown providers as well as recognizable short prefixes.
const TOKEN_USER = /^(?:gh[pousr]_|github_pat_|glpat-|xox[abprs]-|npm_|[rs]k_(?:live|test)_|sk-|AKIA|ASIA|AIza)/i;
const tokenUser = (s) => s.length >= 20 || (s.length >= 8 && /\d/.test(s)) || TOKEN_USER.test(s);
// A password already shown hidden, by these importers or by redact: not one to find again.
const SHOWN_HIDDEN = /^(?:\(hidden\)|%28hidden%29|hidden|\[redacted [a-z]+\])$/i;
const SECRET_PAIR = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;

// Read just the scheme immediately before //, never the entire prefix.
function hasScheme(text, i) {
  if (text[i - 1] !== ':') return false;
  for (let j = i - 2; j >= 0 && /[a-z0-9+.-]/i.test(text[j]); j--) if (/[a-z]/i.test(text[j])) return true;
  return false;
}

const NEXT_URL = /[,|=](?:[a-z][a-z0-9+.-]*:)?\/\//iy;
const QUERY = /[?#][^=?&#;:\s"'@/]*(?=[=&])/y;
const FIELD = /[&;,]([^=?&#;,\s"'@/]+)=/y;
const RECIPIENT = /\?to=[\w.+%-]+@[\w.-]+$/i;

// Split before detecting any additional secret. Opening and closing delimiters
// at the same JSON escape depth match, including strings inside strings.
// A single apostrophe in a bare password cannot close an unopened value.
function* tokens(text, form, secretField) {
  const quotes = [];
  let start = 0;
  let inUrl = false;
  let query = false;
  let assignment = -1;
  for (let i = 0; i < text.length; i++) {
    const at = i;
    while (text[i] === '\\') i++;
    const c = text[i];
    if (!c) break;
    let end = i;
    let next = i + 1;
    if (c === '"' || c === "'") {
      const level = i - at;
      const open = quotes.at(-1);
      if (open && open.c === c && open.level === level) quotes.pop();
      else if (!inUrl && (!open || level > open.level) && (!at || /[\s=:,\[{]/.test(text[at - 1]))) {
        quotes.push({ c, level });
      } else continue;
      end = at;
    } else if (c === ',' || c === '|' || c === '=') {
      // A protocol-relative target needs a field name. Otherwise =// may
      // be literal password text.
      if (c === '=' && inUrl && text[i + 1] === '/' && i !== assignment) continue;
      NEXT_URL.lastIndex = i;
      if (!NEXT_URL.test(text)) {
        // Shell also accepts comma-delimited secret pairs.
        if (c !== ',' || !secretField) continue;
        FIELD.lastIndex = i;
        const field = FIELD.exec(text);
        if (!field || !secretField(field[1])) continue;
      }
      if (c === '=') end = i + 1;
    } else if (c === '?' || c === '#') {
      // A flag without '=' also opens a query. A URL embedded in its value
      // inherits that boundary until the next field, closing quote or space.
      QUERY.lastIndex = i;
      if (QUERY.test(text)) {
        query = true;
        assignment = QUERY.lastIndex;
      }
      continue;
    } else if (c === '&' || c === ';') {
      FIELD.lastIndex = i;
      const field = FIELD.exec(text);
      if (!field) continue;
      assignment = FIELD.lastIndex - 1;
      const formPair = form && !quotes.length && (c === '&' || (secretField ?? sharedField)(field[1]));
      if (!formPair && !(query && c === '&')) continue;
      next = i; // keep the separator for the new field's own secret check
    } else if (!/\s/.test(c)) {
      if (c === '/' && text[i + 1] === '/') inUrl = true;
      continue;
    }
    if (end > start) yield [start, end];
    start = next;
    if (c !== '&' && c !== '=') query = false;
    inUrl = false;
  }
  if (start < text.length) yield [start, text.length];
}

function userPart(word, embedded) {
  let i = word.indexOf('//');
  while (i !== -1 && !hasScheme(word, i) && !(embedded && (!i || !/[\w.\/\]-]/.test(word[i - 1])))) {
    i = word.indexOf('//', i + 2);
  }
  if (i === -1) return;
  const start = i + 2;
  const firstAt = word.indexOf('@', start);
  if (firstAt < start) return;
  const slash = word.indexOf('/', start);
  const colon = word.indexOf(':', start);
  let end = word.lastIndexOf('@');
  // An @, ? or # in the username does not rule out a later password.
  // A port or an IPv6 host after a username alone is not a password.
  if (colon < start || colon >= end || (slash >= 0 && colon > slash) || word[start] === '[' ||
      (firstAt < colon && word[firstAt + 1] === '[' && word.indexOf(']', firstAt) > colon) ||
      (firstAt < colon && slash > colon && /^\d+$/.test(word.slice(colon + 1, slash)))) {
    const name = word.slice(start, firstAt);
    if (!/[/?#]/.test(name) && tokenUser(name)) return { start, end: firstAt };
    return;
  }
  const query = word.lastIndexOf('?');
  const host = word.lastIndexOf('@', query);
  if (host > colon && RECIPIENT.test(word.slice(query)) && !/[?#&;]/.test(word.slice(host, query))) end = host;
  if (end <= colon) return;
  if (!embedded && (end === colon + 1 || SHOWN_HIDDEN.test(word.slice(colon + 1, end)))) return;
  return { start: embedded ? start : colon + 1, end, colon };
}

const sharedField = (name) => SECRET_PAIR.test(name) && !/(?:name|file|path)$/i.test(name);

// A leading name=value selects form separators. Callers pass one line or
// shell word at a time and can remove an outer environment assignment first.
export const isForm = (s) => /^\s*[^=?&#;:/\s"'{[<]+=/.test(s);

// Work only on the bounded slice. Even a malformed value cannot consume a
// neighbouring URL. A second ? inside a secret belongs to that secret.
function additions(text, secretField, form = isForm(text)) {
  if (!text.includes('//')) return [];
  const users = [];
  const pairs = [];
  for (const [offset, limit] of tokens(text, form, secretField)) {
    const word = text.slice(offset, limit);
    const user = userPart(word, !!secretField);
    if (user) users.push({ start: offset + user.start, end: offset + user.end });
    const names = /[?#&;]([^=?&#;\s"']+)=/g;
    for (let m; (m = names.exec(word)); ) {
      const start = names.lastIndex;
      if (user && m.index < user.colon && user.colon < start) continue;
      if (!(secretField ?? sharedField)(m[1])) continue;
      let end = start;
      while (end < word.length && !/[&#;]/.test(word[end])) end++;
      if (end > start && !SHOWN_HIDDEN.test(word.slice(start, end))) pairs.push({ start: offset + start, end: offset + end });
      names.lastIndex = end;
    }
  }
  return union(users, pairs);
}

/** Preserve every original importer mask, even if the new scanner disagrees. */
export function hideUrlUserinfo(text, passes, secretField, form) {
  return mask(text, union(stages(text, passes), additions(text, secretField, form)));
}

/** Ordered, non-overlapping URL secret spans in the original text. */
export function urlPasswords(text) {
  if (typeof text !== 'string') return [];
  return union(legacyPasswords(text), additions(text));
}

export function hideUrlPassword(text) {
  return typeof text === 'string' ? mask(text, urlPasswords(text)) : text;
}

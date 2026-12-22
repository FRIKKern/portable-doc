// SPDX-License-Identifier: Apache-2.0
// maskedDoc: an importer whose finished doc goes through the shared URL masking (url-secret.js) before it is
// handed on, so no place in the format (a note, an option, a name, a line kept as code) is left out. The
// importers of dependency and settings files use it; import-mask.test.mjs fails for one that does not.
//
// The shared masking finds the passwords, one address at a time. Two of its finds are left as written, since no
// password is there: a value outside an address (`key=value` in a note, `token=ENV["T"]` in a line of Ruby), and
// one that only names a variable (https://#{user}:#{token}@host). All other text is unchanged.

import { maskedImport, protectUrls, urlPasswords } from './url-secret.js';

const HIDDEN = '(hidden)';
// The same, as the shared masking reads it inside a whole address: brackets would end one.
const HIDDEN_IN_URL = '%28hidden%29';
// The word an address is written in, up to white space, a quote or a character no URL holds. Then an address by
// itself, without the brackets, commas and name= around it: only then does the shared masking read a field after
// name=https://… and a name written with %.
const WORD = /[^\s"'`<>\\]+/g;
const ADDRESS = /(?:\(hidden\)|[^(){}[\],;|])+/g;
const AFTER_NAME = /(?<==)(?=[a-z][a-z\d+.:-]*:\/\/)/i;
// A password ends at an @ or follows an = : a word with neither, or with only passwords hidden already, holds none.
const MAY_HOLD = /(?<![:/]\(hidden\))@|=/;
// Where a query or fragment starts right after what reads as a host (a dotted name, localhost or an [IPv6], and a
// port): what follows is never a user or password. After any other word it may be one that holds the ? or #.
const AFTER_HOST = /:\/\/(?:\[[0-9a-f:.]{2,45}\]|localhost|[a-z\d-]+(?:\.[a-z\d-]+)+)(?::\d{1,5})?(?=[?#])/gi;

// A value filled in later, #{name}, ${NAME}, {$NAME} or {name}, or one the importer has hidden already;
// the punctuation of the text around it may follow.
const FILLED = String.raw`(?:[#$]?\{[^{}]*\}|\(hidden\))`;
const namesOnly = (one) => ({ value: new RegExp(`^(?:${one})+[()[\\]:;,.…]*$`), user: new RegExp(`^(?:(?:${one}|[\\w.~%-])*:)?(?:${one})+$`) });
const BRACES = namesOnly(FILLED);
const BRACES_OR_DOLLAR = namesOnly(String.raw`${FILLED}|\$\w+`);

// The names written with % are what `permitted` decides on.
const AS_IN_COMMANDS = { permitted: () => true };

// One word, or a part of one, with the passwords in its addresses hidden.
function hide(text, { dollar = false, commands = false } = {}) {
  const { shown, spans } = protectUrls(text, commands ? AS_IN_COMMANDS : undefined);
  if (!spans.length) return text;
  const names = dollar ? BRACES_OR_DOLLAR : BRACES;
  const kept = [];
  // What comes before a span is read from the span before it on: linear in the text.
  let from = 0;
  let inAddress = false;
  let user = -1;
  for (const span of spans) {
    const before = text.slice(from, span.start);
    const scheme = before.lastIndexOf('://');
    if (scheme !== -1) user = from + scheme + 3;
    inAddress ||= scheme !== -1 || before.includes('?');
    from = span.end;
    const isName = names.value.test(text.slice(span.start, span.end)) || (user !== -1 && text[span.end] === '@' && names.user.test(text.slice(user, span.end)));
    if (inAddress && !isName) kept.push(span);
  }
  if (kept.length === spans.length) return shown;
  let out = '';
  let at = 0;
  for (const { start, end } of kept) (out += text.slice(at, start) + HIDDEN), (at = end);
  return out + text.slice(at);
}

// A word with an @ in it is read in parts, split after a host, so the @ of ?package=@org/name ends no user part.
function parts(word, format) {
  if (!word.includes('@')) return hide(word, format);
  let out = '';
  let at = 0;
  for (const m of word.matchAll(AFTER_HOST)) (out += hide(word.slice(at, m.index + m[0].length), format)), (at = m.index + m[0].length);
  return out + hide(word.slice(at), format);
}

// An address by itself, where the importer may have hidden one password already.
function whole(address, format) {
  if (!address.includes(HIDDEN) || address.includes(HIDDEN_IN_URL)) return parts(address, format);
  return parts(address.replaceAll(HIDDEN, HIDDEN_IN_URL), format).replaceAll(HIDDEN_IN_URL, HIDDEN);
}

/**
 * `text` with the passwords in its addresses shown as (hidden). `format.dollar`: $name is a variable in it.
 * `format.commands`: it holds shell commands, where the shared masking leaves a name written with % as it is.
 */
export function hideInAddresses(text, format) {
  if (!text.includes('://') && !text.includes('?')) return text;
  return text.replace(WORD, (word) => {
    if ((!word.includes('://') && !word.includes('?')) || !MAY_HOLD.test(word)) return word;
    const alone = word.replace(ADDRESS, (one) => (one.includes('://') && (one.includes('%') || AFTER_NAME.test(one)) ? one.split(AFTER_NAME).map((address) => whole(address, format)).join('') : one));
    return parts(alone, format);
  });
}

// Hides them in every string of a doc just read, but a node's type. Only a string that changes is written.
function maskIn(node, format) {
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (value && typeof value === 'object') maskIn(value, format);
    else if (typeof value === 'string' && key !== 'type') {
      const shown = hideInAddresses(value, format);
      if (shown !== value) node[key] = shown;
    }
  }
}

// An address whose password holds // is hidden before the reader sees it: a reader that takes the // for a comment, or
// for an address of its own, would show half of it. `format.halves` finds what else splits a word in the format.
function beforeReading(source, { halves = /\/\//, ...format }) {
  if (!source.includes('@') || !source.includes('://')) return source;
  return source.replace(WORD, (word) => {
    const scheme = word.indexOf('://');
    if (scheme === -1 || !word.includes('@') || !halves.test(word.slice(scheme + 3))) return word;
    return urlPasswords(word).some(({ start, end }) => halves.test(word.slice(start, end)) && word.slice(start, end) !== HIDDEN) ? hideInAddresses(word, format) : word;
  });
}

/**
 * What `read` (an importer's reader: source, limits, options → { doc, notices }) gives, with the passwords in every
 * address its doc and notices show hidden. `format.linesFirst` hides them all in the source too, for a reader that
 * splits a line at a character an address may hold. Masking that cannot finish is a usage failure,
 * never a throw (decision 0022).
 */
export function maskedDoc(read, source, limits, options, format = {}) {
  return maskedImport(() => {
    const text = typeof source !== 'string' ? source : format.linesFirst ? hideInAddresses(source, format) : beforeReading(source, format);
    const result = read(text, limits, options);
    if (result.doc) maskIn(result.doc, format);
    for (const notice of result.notices ?? []) if (typeof notice.fix === 'string') notice.fix = hideInAddresses(notice.fix, format);
    return result;
  });
}

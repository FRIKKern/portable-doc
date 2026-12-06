// SPDX-License-Identifier: Apache-2.0
// The password in a URL's user part (scheme://user:password@host…, any scheme: postgres, mysql, redis, mongodb+srv,
// amqp, https, …): found by urlPasswords and shown as (hidden) by hideUrlPassword, the user, host, port, path and
// query kept as written. The one masker: the importers and redact (packages/cli/commands/redact.js) use it.
// Linear in the text: each "://" is looked at once and the walk goes on from the end of its host part.

const SCHEME = /[A-Za-z0-9+.-]/;
// A host part ends at the path, query or fragment, or at a character a written URL does not hold.
const AUTHORITY_END = /[/?#\s"'`<>\\]/;
// A password already shown hidden, by these importers or by redact: not one to find again.
const SHOWN_HIDDEN = /^(?:\(hidden\)|\[redacted [a-z]+\])$/;

/** The passwords in the URLs of `text`: [{ start, end }], in order, each the characters between user: and @; one shown hidden already is left out. */
export function urlPasswords(text) {
  const spans = [];
  if (typeof text !== 'string') return spans;
  let from = 0;
  for (let at = text.indexOf('://'); at !== -1; at = text.indexOf('://', from)) {
    let s = at;
    while (s > 0 && SCHEME.test(text[s - 1])) s--;
    while (s < at && !/[A-Za-z]/.test(text[s])) s++;
    let end = at + 3;
    while (end < text.length && !AUTHORITY_END.test(text[end])) end++;
    from = Math.max(end, at + 3);
    if (s === at) continue;
    // The user part ends at the last @ of the host part; a password is after its first :.
    const authority = text.slice(at + 3, end);
    const userEnd = authority.lastIndexOf('@');
    const colon = authority.indexOf(':');
    if (userEnd === -1 || colon === -1 || colon >= userEnd - 1 || SHOWN_HIDDEN.test(authority.slice(colon + 1, userEnd))) continue;
    spans.push({ start: at + 3 + colon + 1, end: at + 3 + userEnd });
  }
  return spans;
}

/** `text` with the password of each URL in it shown as (hidden): scheme://user:(hidden)@host…; a URL with no password is unchanged. */
export function hideUrlPassword(text) {
  if (typeof text !== 'string') return text;
  let out = '';
  let from = 0;
  for (const { start, end } of urlPasswords(text)) (out += `${text.slice(from, start)}(hidden)`), (from = end);
  return from ? out + text.slice(from) : text;
}

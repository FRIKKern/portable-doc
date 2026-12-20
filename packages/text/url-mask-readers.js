// SPDX-License-Identifier: Apache-2.0
// Internal, shadow only. A complete URL is the unit of authority. Never
// search arbitrary text for a plausible prefix or borrow a sibling's @.
import { MaskingRefused } from './url-mask-map.js';

const SECRET = /pass(?:word|wd)?$|^pwd$|secret|token|api[-_]?key|^key$|^auth$|credential|accountkey|accesskey|^sig$|signature/i;
const secret = name => SECRET.test(name) && !/(?:name|file|path)$/i.test(name);
const absolute = /^[a-z][a-z\d+.-]*:\/\//i;
const mark = (kind, a, b) => ({ kind, layers: [[[a, b]]], matches: [[0, b - a]] });

// URL does not expose offsets. Require an exact decomposition into the
// parser's components. The only tolerated changes are an implicit root
// slash and password encoding proved by setting the same URL property.
function complete(source, base, charge) {
  if (!absolute.test(source) || /[\s<>"'(){}[\]\\`,;|]/.test(source)) return [];
  let url;
  try { url = new URL(source); } catch { return []; }
  if (!url.host) return [];
  const prefix = url.protocol + '//' + (url.password ? url.username + ':' : url.username ? url.username + '@' : '');
  const tail = url.search + url.hash;
  const host = (url.password ? '@' : '') + url.host;
  if (url.href !== prefix + url.password + host + url.pathname + tail || !source.startsWith(prefix)) return [];
  let suffix = host + url.pathname + tail;
  if (url.pathname === '/' && !source.endsWith(suffix)) suffix = host + tail;
  if (!source.endsWith(suffix) || source.length < prefix.length + suffix.length) return [];
  const end = source.length - suffix.length;
  const password = source.slice(prefix.length, end);
  if (password.includes('&') || !!password !== !!url.password) return [];
  const proof = new URL(url.href);
  proof.password = password;
  if (proof.href !== url.href) return [];
  const tokens = [];
  if (password) tokens.push(mark('password', base + prefix.length, base + end));
  if (!url.search) return tokens;

  // The URL's own ordered searchParams are authoritative. Associate
  // each occurrence with one complete raw field, including duplicate
  // names. A disagreement discards every provisional grant in this URL.
  const entries = url.searchParams.entries();
  let pos = source.length - tail.length + 1;
  for (const raw of url.search.slice(1).split('&')) {
    if (raw) {
      charge(8);
      const entry = entries.next().value;
      const [field] = new URLSearchParams('?' + raw);
      if (!entry || !field || entry[0] !== field[0] || entry[1] !== field[1]) return [];
      const [key, value] = entry;
      const eq = raw.indexOf('=');
      if (value && eq >= 0 && secret(key)) tokens.push(mark('field', base + pos + eq + 1, base + pos + raw.length));
      // Nested URLs can exhaust the depth budget, but do not inherit
      // ownership of the outer field or cause additional grants.
      if (absolute.test(value)) depthLimit(value, charge, 2);
    }
    pos += raw.length + 1;
  }
  return entries.next().done ? tokens : [];
}

function depthLimit(value, charge, depth) {
  charge(value.length, depth);
  let url;
  try { url = new URL(value); } catch { return; }
  for (const child of url.searchParams.values()) if (absolute.test(child)) depthLimit(child, charge, depth + 1);
}

export function readUrlTokens(text, { policy = 'shared', context = 'text', work = 16_000_000 } = {}) {
  if (typeof text !== 'string' || !['shared', 'userinfo'].includes(policy) ||
      !['text', 'field', 'address', 'connection'].includes(context) || !Number.isSafeInteger(work) || work < 0)
    throw new MaskingRefused('masking_boundary');
  function charge(n, depth = 0) {
    if ((work -= n) < 0 || depth > 32) throw new MaskingRefused('masking_limit');
  }
  if (text.length > 2_000_000 || work > 16_000_000) throw new MaskingRefused('masking_limit');
  charge(5 * text.length);
  if (context === 'connection' || text.includes('[')) return [];
  return complete(text, 0, charge);
}

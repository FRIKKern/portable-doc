// SPDX-License-Identifier: Apache-2.0
// link-local: an address (a link, an image's src, an embed's url, a card's action) that works on the writer's
// machine and nowhere else: a file: address, or a host that is localhost, a loopback, private, link-local or
// unique-local IP address, or a name ending .local, .internal, .lan, .home.arpa or .localhost. Read from the
// address text alone with the WHATWG URL parser, which reads every IPv4 spelling (2130706433, 0x7f.1,
// 0177.0.0.1) as the dotted form; no name is looked up and nothing is fetched. portable-doc.json's
// lint.allowHosts exempts a team's own hosts. Nothing Node-only, so the playground bundles it.

import { isAllowedHost } from './lint-domains.js';
import { links } from './link-list.js';

// IPv4 ranges a reader cannot reach, each as [first address, prefix length, what it is].
const V4 = [
  ['0.0.0.0', 8, 'this network'],
  ['10.0.0.0', 8, 'a private address'],
  ['127.0.0.0', 8, 'a loopback address'],
  ['169.254.0.0', 16, 'a link-local address'],
  ['172.16.0.0', 12, 'a private address'],
  ['192.168.0.0', 16, 'a private address'],
];

// Names that resolve on the writer's own machine or network only.
const LOCAL_NAMES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa'];

// A dotted IPv4 address as one unsigned 32-bit number.
const v4Number = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

/** What the dotted IPv4 address `ip` is when a reader cannot reach it, such as 'a loopback address'; null for a public one. */
function v4Local(ip) {
  const n = v4Number(ip);
  const hit = V4.find(([first, prefix]) => n >>> (32 - prefix) === v4Number(first) >>> (32 - prefix));
  return hit ? hit[2] : null;
}

/** The eight 16-bit groups of an IPv6 address as URL writes it (lower case, :: for zeros, no dotted tail). */
function v6Groups(ip) {
  const read = (part) => (part ? part.split(':').map((g) => parseInt(g, 16)) : []);
  if (!ip.includes('::')) return read(ip);
  const [head, tail] = ip.split('::');
  const left = read(head);
  const right = read(tail);
  return [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
}

/** What the IPv6 address `ip` is when a reader cannot reach it; null for any other. An IPv4-mapped one is judged by its IPv4 address. */
function v6Local(ip) {
  const g = v6Groups(ip);
  const zeros = (from, to) => g.slice(from, to).every((x) => x === 0);
  if (zeros(0, 8)) return 'the unspecified address';
  if (zeros(0, 7) && g[7] === 1) return 'a loopback address';
  if (zeros(0, 5) && g[5] === 0xffff) return v4Local(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  if ((g[0] & 0xfe00) === 0xfc00) return 'a unique-local address';
  if ((g[0] & 0xffc0) === 0xfe80) return 'a link-local address';
  return null;
}

/** What `host` (as URL gives it: lower case, IPv6 in brackets) is when only the writer reaches it, such as 'a private address'; null otherwise. */
export function localHost(host) {
  if (host.startsWith('[')) return v6Local(host.slice(1, -1));
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return v4Local(host);
  if (host === 'localhost' || LOCAL_NAMES.some((end) => host.endsWith(end))) return 'a name only the local machine or network knows';
  return null;
}

/** `href` read by the URL parser, // addresses as https; null for a relative address or one it refuses. */
function parsed(href) {
  const text = href.trim();
  try {
    return new URL(text.startsWith('//') ? `https:${text}` : text);
  } catch {
    return null;
  }
}

// `s` with its trailing dots left off, in one walk back from the end: /\.+$/ tries again from every dot of a run
// that ends before the end, so a host or entry holding a long run of dots in its middle took a square.
const undotted = (s) => {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 46) end -= 1;
  return end === s.length ? s : s.slice(0, end);
};

// A host or allowHosts entry with IPv6 brackets and trailing dots left off.
const bare = (host) => undotted(host.replace(/^\[(.*)\]$/, '$1'));

/**
 * isAllowedHost (lint-domains.js) over `allowed` as one lookup built once, so each local link costs its host's
 * length, not that times the entries: every entry's base (lower case, a leading *. left off) for an equal host,
 * and the bases written with *. as a tree of their characters from the end, walked back along the host, for a
 * host under one. An entry that is not text keeps isAllowedHost itself.
 */
function allowedHost(allowed) {
  if (!allowed.every((entry) => typeof entry === 'string')) return (host) => isAllowedHost(host, allowed);
  const equal = new Set();
  const under = new Map();
  allowed.forEach((entry) => {
    const base = entry.toLowerCase().replace(/^\*\./, '');
    equal.add(base);
    if (!entry.startsWith('*.')) return;
    let node = under;
    for (let i = base.length - 1; i >= 0; i--) {
      const c = base.charCodeAt(i);
      if (!node.has(c)) node.set(c, new Map());
      node = node.get(c);
    }
    node.end = true;
  });
  return (host) => {
    if (equal.has(host)) return true;
    // host ends with .base for a *. entry: a . just before a whole base read back from the end.
    let node = under;
    for (let i = host.length - 1; i >= 0 && node; i--) {
      const c = host.charCodeAt(i);
      if (c === 46 && node.end) return true;
      node = node.get(c);
    }
    return false;
  };
}

/** link-local's problems in `blocks`, with `allowHosts` the hosts portable-doc.json's lint.allowHosts exempts: { rule, path, message }, in document order. */
export function localProblems(blocks, allowHosts, show = String) {
  const allowed = Array.isArray(allowHosts) ? allowHosts.map(bare) : [];
  let allows;
  const out = [];
  for (const l of links(blocks)) {
    const url = parsed(l.href);
    if (!url) continue;
    if (url.protocol === 'file:') {
      out.push({ rule: 'link-local', path: l.path, message: `the address ${show(l.href)} is a file on the writer's machine, which no reader can open; link to a published copy` });
      continue;
    }
    const host = undotted(url.hostname);
    const why = host === '' ? null : localHost(host);
    if (!why || (allows ??= allowedHost(allowed))(bare(host))) continue;
    out.push({ rule: 'link-local', path: l.path, message: `the address ${show(l.href)} goes to ${show(host)}, ${why}, which works on the writer's machine and nowhere else; link to a public address, or add the host to lint.allowHosts` });
  }
  return out;
}

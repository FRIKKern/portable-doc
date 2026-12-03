// SPDX-License-Identifier: Apache-2.0
// `portable-doc relink --domain`: every http and https link on one host moved to another, nothing fetched.

import { UsageError } from './shared.js';
import { shown } from './words.js';

/** A bare host: no scheme, path, port, user or spaces. */
const HOST = /^[^\s/?#@:[\]\\]+$/;

/** The old and new host from the words after --domain, checked; the old one case folded. */
export function domainHosts(words) {
  if (words.length < 2) throw new UsageError('--domain needs the old host and the new one, such as old.example.com new.example.com');
  const [from, to] = words;
  for (const h of [from, to]) if (!HOST.test(h)) throw new UsageError(`--domain takes a bare host, such as docs.example.com, not ${shown(h)}`);
  if (from.toLowerCase() === to.toLowerCase()) throw new UsageError('--domain needs two different hosts');
  return { from: from.toLowerCase(), to };
}

const URL_PARTS = /^(https?):\/\/([^/?#]*)([\s\S]*)$/i;

/**
 * `href` moved from host `from` (lower case) to `to`, or null when it is not an http(s) link on that host.
 * The host is case folded; with `subdomains` a host ending .`from` moves too, keeping its own labels.
 * Path, query, fragment, user and port stay exactly; the scheme too, unless `https` upgrades it.
 */
export function movedHost(href, from, to, { subdomains = false, https = false } = {}) {
  const m = URL_PARTS.exec(href);
  if (!m) return null;
  const [, scheme, authority, rest] = m;
  const at = authority.lastIndexOf('@');
  const user = authority.slice(0, at + 1);
  const hostPort = authority.slice(at + 1);
  const colon = hostPort.indexOf(':');
  const host = colon === -1 ? hostPort : hostPort.slice(0, colon);
  const port = colon === -1 ? '' : hostPort.slice(colon);
  const folded = host.toLowerCase();
  let next;
  if (folded === from) next = to;
  else if (subdomains && folded.endsWith(`.${from}`)) next = `${host.slice(0, host.length - from.length)}${to}`;
  else return null;
  return `${https ? 'https' : scheme}://${user}${next}${port}${rest}`;
}

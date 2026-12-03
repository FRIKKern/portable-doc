// SPDX-License-Identifier: Apache-2.0
// `relink --domain <old host> <new host>`: every http and https link on a site moved to its new host,
// the rest of each address (path, query, #fragment, port, user@) kept exactly as written. Nothing is fetched.

import { shown } from './shown.js';
import { UsageError } from './usage-error.js';

/** A host as given: letters, digits, dots, dashes (and other non-ASCII letters), no scheme, port, path or user@. */
const HOST = /^[^\s/?#@:\\[\]]+$/u;

/** A usage error when `host` (named `which`) is not a bare host, else the host. */
export function checkHost(host, which) {
  if (host === undefined || host === '') throw new UsageError(`give the old host and the new one, such as --domain old.example.com new.example.com`);
  if (!HOST.test(host) || host.startsWith('.') || host.endsWith('.')) {
    throw new UsageError(`--domain takes a bare host, such as old.example.com, not ${shown(host)} (the ${which} host)`);
  }
  return host;
}

/** An http or https address cut into scheme, user@ part, host, :port and the rest; null for any other address. */
const URL_PARTS = /^(https?):\/\/([^/?#@]*@)?([^/?#:@]*)(:\d*)?([/?#].*)?$/is;

/**
 * A function from an address to its new one, or null when it is not on `from`: an http or https
 * address whose host is `from` (case folded), or with `subdomains` one under it, moved to `to`
 * (a subdomain keeps its own part: api.old.com to api.new.com); with `https`, the scheme becomes https.
 */
export function domainMove(from, to, { subdomains = false, https = false } = {}) {
  const old = from.toLowerCase();
  return (href) => {
    const m = URL_PARTS.exec(href);
    if (!m) return null;
    const [, scheme, user = '', host, port = '', rest = ''] = m;
    const lower = host.toLowerCase();
    let head;
    if (lower === old) head = '';
    else if (subdomains && lower.endsWith(`.${old}`) && lower.length > old.length + 1) head = host.slice(0, host.length - old.length);
    else return null;
    return `${https ? 'https' : scheme}://${user}${head}${to}${port}${rest}`;
  };
}

// SPDX-License-Identifier: Apache-2.0
// MCP relink's from_host and to_host: every http and https link on a host moved to a new one, by the
// rewrite portable-doc relink --domain runs (packages/cli/relink-domain.js), not a copy of it.

import { checkHost, domainMove } from '../cli/relink-domain.js';
import { bad } from './tool-kit.js';

const HOST_ARGS = ['from_host', 'to_host', 'include_subdomains', 'https'];

/** Whether `args` asks for a host move: one of from_host, to_host, include_subdomains or https is given. */
export const byHost = (args) => HOST_ARGS.some((key) => Object.hasOwn(args, key));

/** The host `args[key]`, checked as relink --domain checks its hosts; InvalidParams naming `key` otherwise. */
function host(args, key) {
  const rule = `${key} must be a bare host, such as old.example.com, with no scheme, port, path or user@`;
  if (typeof args[key] !== 'string') throw bad(rule);
  try {
    return checkHost(args[key], key);
  } catch {
    throw bad(rule);
  }
}

function flag(args, key) {
  if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  return args[key] === true;
}

/**
 * The move a host call makes: an address to its new one, or null when it is not on from_host (or, with
 * include_subdomains, a host under it) or would not change. from, to or prefix beside it is InvalidParams.
 */
export function hostMove(args) {
  for (const key of ['from', 'to', 'prefix']) {
    if (Object.hasOwn(args, key)) throw bad(`${key} goes without from_host and to_host: give from and to, or from_host and to_host`);
  }
  const from = host(args, 'from_host');
  const to = host(args, 'to_host');
  const subdomains = flag(args, 'include_subdomains');
  const https = flag(args, 'https');
  if (from.toLowerCase() === to.toLowerCase() && !https) throw bad('from_host and to_host are the same host');
  const move = domainMove(from, to, { subdomains, https });
  return (href) => {
    const next = move(href);
    return next === href ? null : next;
  };
}

// SPDX-License-Identifier: Apache-2.0
// Which addresses `import <web address>` may fetch: public ones only. A doc, a README or an agent can
// hand import an address, so without this it would fetch from the machine's own network: a router's
// admin page, a cloud's metadata service (169.254.169.254), a dev server on localhost.
//
// The check is made where the connection is made. pinnedFetch gives node:http(s) a lookup that resolves
// the host once, refuses it when any address it resolves to is not public, and hands the connection
// exactly those addresses, so a host cannot answer the check with a public address and the connection
// with a private one (DNS rebinding). A host written as an address (127.1, 2130706433, [::1]) is never
// looked up, so hostRefusal checks it, after URL has read its every spelling (0x7f.1, 0177.0.0.1) as
// the dotted form.

import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable, pipeline } from 'node:stream';
import zlib from 'node:zlib';

// IPv4 ranges that are not the public internet, each with what it is.
const V4 = [
  ['0.0.0.0', 8, 'this network'],
  ['10.0.0.0', 8, 'private'],
  ['100.64.0.0', 10, 'shared address space (carrier-grade NAT)'],
  ['127.0.0.0', 8, 'loopback'],
  ['169.254.0.0', 16, 'link-local (cloud metadata)'],
  ['172.16.0.0', 12, 'private'],
  ['192.0.0.0', 24, 'IETF protocol assignments'],
  ['192.0.2.0', 24, 'documentation'],
  ['192.88.99.0', 24, '6to4 relay'],
  ['192.168.0.0', 16, 'private'],
  ['198.18.0.0', 15, 'benchmarking'],
  ['198.51.100.0', 24, 'documentation'],
  ['203.0.113.0', 24, 'documentation'],
  ['224.0.0.0', 4, 'multicast'],
  ['240.0.0.0', 4, 'reserved'],
].map(([address, prefix, what]) => {
  const list = new net.BlockList();
  list.addSubnet(address, prefix, 'ipv4');
  return { list, what: `${address}/${prefix}, ${what}` };
});

// IPv6: only global unicast (2000::/3) is public, less these parts of it. Everything else (::1, ::,
// fc00::/7, fe80::/10, ff00::/8, ...) is refused as outside 2000::/3. IPv4-mapped (::ffff:0:0/96),
// NAT64 (64:ff9b::/96) and 6to4 (2002::/16) addresses are judged by the IPv4 address inside them.
const V6 = [
  ['2001::', 23, 'IETF protocol assignments (Teredo, benchmarking)'],
  ['2001:db8::', 32, 'documentation'],
  ['3fff::', 20, 'documentation'],
].map(([address, prefix, what]) => {
  const list = new net.BlockList();
  list.addSubnet(address, prefix, 'ipv6');
  return { list, what: `${address}/${prefix}, ${what}` };
});

/** The eight 16-bit groups of a valid IPv6 address, a dotted IPv4 tail read as two. */
function groups(address) {
  let text = address.toLowerCase();
  const tail = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (tail) {
    const [a, b, c, d] = tail.slice(1).map(Number);
    text = `${text.slice(0, tail.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const read = (part) => (part ? part.split(':').map((g) => parseInt(g, 16)) : []);
  if (!text.includes('::')) return read(text);
  const [head, rest] = text.split('::');
  const left = read(head);
  const right = read(rest);
  return [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
}

const dotted = (high, low) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;

/** Why `address` (an IP address) may not be fetched, such as '127.0.0.0/8, loopback', or null when it is public. Not an IP address: refused. */
export function addressRefusal(address) {
  const ip = String(address);
  if (net.isIPv4(ip)) return V4.find((r) => r.list.check(ip, 'ipv4'))?.what ?? null;
  if (!net.isIPv6(ip)) return 'not an IP address';
  const g = groups(ip);
  const zeros = (from, to) => g.slice(from, to).every((x) => x === 0);
  const inner = (v4, what) => {
    const why = addressRefusal(v4);
    return why && `${what} ${v4}: ${why}`;
  };
  if (zeros(0, 5) && g[5] === 0xffff) return inner(dotted(g[6], g[7]), 'IPv4-mapped');
  if (g[0] === 0x64 && g[1] === 0xff9b && zeros(2, 6)) return inner(dotted(g[6], g[7]), 'NAT64');
  if (g[0] === 0x2002) return inner(dotted(g[1], g[2]), '6to4');
  if ((g[0] & 0xe000) !== 0x2000) return zeros(0, 8) ? '::/128, unspecified' : zeros(0, 7) && g[7] === 1 ? '::1/128, loopback' : 'outside 2000::/3, not global unicast (loopback, link-local, unique local, multicast or reserved)';
  return V6.find((r) => r.list.check(ip, 'ipv6'))?.what ?? null;
}

/**
 * Why the host of a URL (`url.hostname`: lowercased, IPv6 in brackets, every IPv4 spelling read as dotted)
 * may not be fetched without looking it up, or null: localhost and *.localhost, and an address that is not public.
 */
export function hostRefusal(hostname, refusal = addressRefusal) {
  const host = hostname.replace(/^\[(.*)\]$/, '$1').replace(/\.+$/, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost')) return 'localhost';
  return net.isIP(host) ? refusal(host) : null;
}

/** An Error for a host refused as `why`, coded ERR_NOT_PUBLIC. */
export const refused = (host, why, address) =>
  Object.assign(new Error(`${host}${address && address !== host ? ` resolves to ${address}, which` : ''} is not a public address (${why})`), { code: 'ERR_NOT_PUBLIC' });

/**
 * A lookup for node:net that resolves with `lookup` (dns.lookup's shape) and fails, coded ERR_NOT_PUBLIC,
 * when any address the host resolves to is refused by `refusal`; else it gives the connection those addresses.
 */
export function vettedLookup(lookup = dns.lookup, refusal = addressRefusal) {
  return (hostname, options, callback) => {
    const done = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'object' && options !== null ? options : {};
    lookup(hostname, { ...opts, all: true }, (error, list) => {
      if (error) return done(error);
      const found = Array.isArray(list) ? list : [];
      if (!found.length) return done(Object.assign(new Error(`${hostname} does not resolve`), { code: 'ENOTFOUND' }));
      for (const { address } of found) {
        const why = refusal(address);
        if (why) return done(refused(hostname, why, address));
      }
      if (opts.all) return done(null, found);
      done(null, found[0].address, found[0].family);
    });
  };
}

const NULL_BODY = new Set([101, 204, 205, 304]);
// Decoders that end quietly on a body that stops short (an empty 3xx, a cut-off answer), as browsers and
// undici read one, instead of failing with "unexpected end of file".
const SYNC = { flush: zlib.constants.Z_SYNC_FLUSH, finishFlush: zlib.constants.Z_SYNC_FLUSH };
const BROTLI_SYNC = { flush: zlib.constants.BROTLI_OPERATION_FLUSH, finishFlush: zlib.constants.BROTLI_OPERATION_FLUSH };
const DECODERS = { gzip: () => zlib.createGunzip(SYNC), 'x-gzip': () => zlib.createGunzip(SYNC), deflate: () => zlib.createInflate(SYNC), br: () => zlib.createBrotliDecompress(BROTLI_SYNC) };

/**
 * A fetch for one request, no redirect followed, made with node:http(s) so the connection goes only to an
 * address `vettedLookup` passed: (url, { method, headers, signal }) to a Response. A host written as an
 * address is checked with hostRefusal, as it is never looked up. `lookup` and `refusal` are for tests.
 */
export function pinnedFetch({ lookup = dns.lookup, refusal = addressRefusal } = {}) {
  const vetted = vettedLookup(lookup, refusal);
  return (href, init = {}) =>
    new Promise((resolve, reject) => {
      const url = new URL(href);
      const client = url.protocol === 'https:' ? https : url.protocol === 'http:' ? http : null;
      if (!client) return reject(new TypeError(`${url.protocol} is not fetched`));
      const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
      if (net.isIP(host)) {
        const why = refusal(host);
        if (why) return reject(refused(host, why));
      }
      // agent: false, so no pooled socket made for an earlier lookup is reused.
      const request = client.request(url, { method: init.method ?? 'GET', headers: init.headers, signal: init.signal, lookup: vetted, agent: false }, (res) => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(res.headers)) for (const v of [value].flat()) if (v !== undefined) headers.append(name, v);
        try {
          // A HEAD or a 1xx/204/205/304 answer has no body: nothing is decoded, so its content-encoding can
          // start no decoder that would fail on the empty stream.
          const bodyless = NULL_BODY.has(res.statusCode) || init.method === 'HEAD';
          if (bodyless) {
            res.resume();
            return resolve(new Response(null, { status: res.statusCode, statusText: res.statusMessage ?? '', headers }));
          }
          const decode = DECODERS[String(res.headers['content-encoding'] ?? '').trim().toLowerCase()];
          const stream = decode ? pipeline(res, decode(), () => {}) : res;
          resolve(new Response(Readable.toWeb(stream), { status: res.statusCode, statusText: res.statusMessage ?? '', headers }));
        } catch (error) {
          res.destroy();
          reject(error);
        }
      });
      request.on('error', reject);
      request.end();
    });
}

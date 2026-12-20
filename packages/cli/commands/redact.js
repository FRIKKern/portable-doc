// SPDX-License-Identifier: Apache-2.0
// `portable-doc redact`: takes out what must not be published, before a doc goes out: email addresses,
// phone numbers, keys and tokens, internal addresses and private blocks. Every scan is linear in the text
// (indexOf walks and patterns with bounded repeats only). The MCP redact tool answers from redactDoc too.

import fs from 'node:fs';
import path from 'node:path';
import { MaskingRefused, redactUrlText } from '@portable-doc/text/url-mask';
import { MAX_VALUE_DEPTH, walkDepth } from '@portable-doc/validate';
import { isHeading, levelOf } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { isAllowedHost } from '../lint-domains.js';
import { localHost } from '../lint-local.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const KINDS = ['email', 'phone', 'secret', 'host', 'private'];

export const order = 7.614;
export const synopsis = '<file or folder> [-o <out>] [--check] [--keep <kinds>] [--json]';
export const summary = 'take out emails, phone numbers, keys and tokens, internal hosts and private blocks before a doc goes out';
export const usage = `Usage: portable-doc redact <file or folder> [-o <out>] [--check] [--keep <kinds>] [--json]

Finds, in a doc's words, code and link addresses: email addresses, phone numbers (+47 912 34 567,
(555) 123-4567), keys and tokens by their shapes (AKIA..., ghp_..., xoxb-..., sk_live_..., a private
key block), the password in a URL (postgres://user:password@host), long hex or base64 strings in
code that look random, and addresses only the writer's network reaches, as lint's link-local reads
them (localhost, private IPs, .internal, .local, file:).
Each becomes [redacted <kind>], its marks kept; a link to such an address becomes its words. A block
with role "private" or meta.private true is taken out (a heading so marked with the blocks under it),
and links to it become their words. Prints file: path: kind (N characters) for each finding, never
what was found. Strings in portable-doc.json's redact.allow, and hosts in lint.allowHosts, are kept.
  -o <out>        write the redacted doc there; for a folder, a folder of them laid out the same
  --check         write nothing; exit 1 when anything would be redacted, for CI
  --keep <kinds>  leave these kinds, comma-separated: ${KINDS.join(', ')}
  --json          print a JSON list of { file, path, kind, length }
Exit: 0 listed or written, 1 found with --check, 2 usage error, unreadable file, bad JSON, not a doc,
a doc nested deeper than MAX_VALUE_DEPTH (1,000) levels or itself private, which is refused, or a doc
that cannot be written. When any doc of a folder is refused or unreadable, none is written.`;

export const flags = { '-o': 'out=', '--check': 'check', '--keep': 'keep=', '--json': 'json' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Keys whose strings name a shape, not words a reader sees: never scanned.
const PLAIN = new Set(['type', 'id', 'lang', 'role', 'align', 'variant', 'level']);
const ADDRESS = new Set(['href', 'src', 'poster', 'url']);
const SECRET = new RegExp(`(?<![\\w-])(?:${[
  '(?:AKIA|ASIA)[A-Z0-9]{16}', 'gh[pousr]_[A-Za-z0-9]{36,255}', 'github_pat_\\w{22,255}', 'xox[abprs]-[A-Za-z0-9-]{10,255}',
  '[rs]k_(?:live|test)_[A-Za-z0-9]{16,255}', 'sk-[\\w-]{20,255}', 'AIza[\\w-]{35}', 'glpat-[\\w-]{20,255}', 'npm_[A-Za-z0-9]{36}',
  'eyJ[\\w-]{8,}\\.eyJ[\\w-]{8,}\\.[\\w-]{8,}', '-----BEGIN [A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?-----',
].join('|')})`, 'g');
const PHONE = /(?<![\w+])(?:\+\d[\d ().-]{6,22}\d|\(\d{2,4}\) ?\d{3,4}[-. ]\d{4})(?!\d)/g;
const URL_IN_TEXT = /(?<![\w.+-])(?:https?|ftp):\/\/[^\s<>"'`]{1,2048}/gi;
const RANDOM = /[\w+/=-]{32,}/g;
const LOCAL_PART = /[\w.%+-]/;
const DOMAIN_PART = /[A-Za-z0-9.-]/;
const NOT_A_TLD = /^(?:png|jpe?g|gif|svg|webp|avif)$/i;
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const isCode = (v) => v.type === 'code' || (Array.isArray(v.marks) && v.marks.some((m) => m === 'code' || (isMap(m) && m.type === 'code')));
const TOKEN_TAIL = /[\w-]/;
const isPrivate = (v) => isMap(v) && typeof v.type === 'string' && (v.role === 'private' || (isMap(v.meta) && v.meta.private === true));

/** Bits per character of `s`: how random it looks. */
function entropy(s) {
  const counts = new Map();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) bits -= (n / s.length) * Math.log2(n / s.length);
  return bits;
}

/** The host `href` goes to when only the writer's network reaches it ('file' for a file: address); null otherwise. */
function internal(href, allowHosts) {
  let url;
  try {
    url = new URL(href.trim().startsWith('//') ? `https:${href.trim()}` : href.trim());
  } catch {
    return null;
  }
  if (url.protocol === 'file:') return 'file';
  const host = url.hostname.replace(/\.+$/, '');
  return host !== '' && localHost(host) && !isAllowedHost(host.replace(/^\[(.*)\]$/, '$1'), allowHosts) ? host : null;
}

/** Thrown by redactDoc for a value it cannot read to the end, so nothing of it is passed on unredacted. */
export class RedactRefused extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/**
 * `input` (not changed) with what must not be published taken out: { doc, findings: [{ path, kind, length }] }, in document
 * order, path the JSON pointer of the string (or the private block) in `input`, length its characters; never the text found.
 * `keep` the kinds left alone, `allow` the strings never redacted, `allowHosts` lint.allowHosts.
 * Fails closed: throws RedactRefused for a value nested deeper than MAX_VALUE_DEPTH (by walkDepth, as validate and
 * the MCP argument check count it; a cycle counts as too deep), code too_deep as validate's, or holding an object
 * that is not a plain JSON one, code bad_argument.
 */
export function redactDoc(input, { keep = [], allow = [], allowHosts = [] } = {}) {
  if (walkDepth(input) > MAX_VALUE_DEPTH) throw new RedactRefused(`nested deeper than ${MAX_VALUE_DEPTH} levels`, 'too_deep');
  if (!keep.includes('private') && isPrivate(input)) throw new RedactRefused('the doc itself is private; nothing of it can go out', 'bad_argument');
  const doc = structuredClone(input);
  const deeper = (depth) => {
    if (depth >= MAX_VALUE_DEPTH) throw new RedactRefused(`nested deeper than ${MAX_VALUE_DEPTH} levels`, 'too_deep');
  };
  const skip = new Set(keep);
  const allowed = new Set(allow);
  const hosts = allowHosts.map((h) => h.replace(/^\[(.*)\]$/, '$1').replace(/\.+$/, ''));
  const findings = [];
  // The private blocks (and the blocks under a private heading), and the ids in them, which links lose.
  const hidden = new Set();
  const anchors = new Set();
  const ids = (v, depth) => {
    if (typeof v !== 'object' || v === null) return;
    deeper(depth);
    if (isMap(v) && typeof v.id === 'string') anchors.add(v.id);
    for (const x of Object.values(v)) ids(x, depth + 1);
  };
  const mark = (v, depth) => {
    if (typeof v !== 'object' || v === null) return;
    deeper(depth);
    if (!Array.isArray(v)) {
      for (const x of Object.values(v)) if (isPrivate(x)) hidden.add(x);
    } else {
      for (let i = 0; i < v.length; i++) {
        if (!isPrivate(v[i])) continue;
        hidden.add(v[i]);
        if (isHeading(v[i])) for (let j = i + 1; j < v.length && !(isMap(v[j]) && isHeading(v[j]) && levelOf(v[j]) <= levelOf(v[i])); j++) hidden.add(v[j]);
      }
    }
    for (const x of Object.values(v)) mark(x, depth + 1);
  };
  if (!skip.has('private')) mark(doc, 0);
  for (const b of hidden) ids(b, 0);

  /** The spans of `text` to redact: [{ start, end, kind }], in order, none overlapping. */
  const scan = (text, code, prior) => {
    const spans = [];
    const add = (start, end, kind) => void (skip.has(kind) || allowed.has(text.slice(start, end)) || spans.push({ start, end, kind }));
    const each = (pattern, found) => {
      pattern.lastIndex = 0;
      for (let m = pattern.exec(text); m; m = pattern.exec(text)) found(m);
    };
    for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
      let start = at;
      while (start > 0 && LOCAL_PART.test(text[start - 1])) start--;
      while (text[start] === '.') start++;
      let end = at + 1;
      while (end < text.length && DOMAIN_PART.test(text[end])) end++;
      while (end > at + 1 && (text[end - 1] === '.' || text[end - 1] === '-')) end--;
      const domain = text.slice(at + 1, end);
      const tld = domain.slice(domain.lastIndexOf('.') + 1);
      if (start < at && domain.lastIndexOf('.') > 0 && /^[A-Za-z]{2,24}$/.test(tld) && !NOT_A_TLD.test(tld)) add(start, end, 'email');
    }
    each(PHONE, (m) => (m[0].startsWith('(') || (m[0].match(/\d/g).length >= 8 && m[0].match(/\d/g).length <= 15)) && add(m.index, m.index + m[0].length, 'phone'));
    const lastEnd = text.lastIndexOf('-----END');
    each(SECRET, (m) => {
      let end = m.index + m[0].length;
      if (m[0].startsWith('-----BEGIN')) {
        // To the end of its -----END line, or with no END after it, to the end of the string: never a key body left in.
        const close = lastEnd >= end ? text.indexOf('-----', text.indexOf('-----END', end) + 8) : -1;
        end = close === -1 ? text.length : close + 5;
      } else {
        // A token longer than its pattern's bound is taken to its end, not cut with its tail left in.
        while (end < text.length && TOKEN_TAIL.test(text[end])) end++;
      }
      SECRET.lastIndex = end;
      add(m.index, end, 'secret');
    });
    // A URL's password (scheme://user:password@host), found by the masker the importers hide it with.
    for (const p of prior) add(p.start, p.end, 'secret');
    each(URL_IN_TEXT, (m) => {
      const url = m[0].replace(/[).,;:!?\]]+$/, '');
      if (internal(url, hosts)) add(m.index, m.index + url.length, 'host');
    });
    if (code) {
      each(RANDOM, (m) => {
        const hex = /^[0-9a-f]+$/i.test(m[0]);
        if (hex ? entropy(m[0]) >= 3 : m[0].length >= 40 && entropy(m[0]) >= 4.5) add(m.index, m.index + m[0].length, 'secret');
      });
    }
    spans.sort((a, b) => a.start - b.start || b.end - a.end);
    // Overlapping spans merge into their union, so text one finding covers in part is never left in.
    const kept = [];
    for (const s of spans) {
      if (kept.length && s.start < kept.at(-1).end) kept.at(-1).end = Math.max(kept.at(-1).end, s.end);
      else kept.push({ ...s });
    }
    return kept;
  };
  const found = (spans, at) => spans.forEach((s) => findings.push({ path: at, kind: s.kind, length: s.end - s.start }));
  const protect = (text, code) => {
    try {
      let legacy;
      const result = redactUrlText(text, {
        scan: prior => (legacy = scan(text, code, prior)),
        permitted: value => skip.has('secret') || allowed.has(value),
      });
      return { ...result, legacy };
    } catch (error) {
      if (!(error instanceof MaskingRefused)) throw error;
      throw new RedactRefused(error.message, 'bad_argument');
    }
  };
  const words = (text, at, code) => {
    const { spans, shown } = protect(text, code);
    found(spans, at);
    return shown;
  };
  // Only the old decision can remove an address or unwrap a link.
  // A retained mark is walked normally, so its href reports exactly once.
  const address = (href, at, mark = false) => {
    if (href.startsWith('#') && anchors.has(href.slice(1))) return { remove: 'private' };
    if (!skip.has('host') && !allowed.has(href) && internal(href, hosts)) {
      findings.push({ path: at, kind: 'host', length: href.length });
      return { remove: 'host' };
    }
    const { legacy, spans, shown } = protect(href, false);
    if (legacy.length) {
      found(legacy, at);
      return { remove: legacy[0].kind };
    }
    if (!mark) found(spans, at);
    return { shown };
  };
  const unwrap = new WeakSet();
  const walk = (v, ptr, code, depth) => {
    deeper(depth);
    if (!Array.isArray(v) && ![Object.prototype, null].includes(Object.getPrototypeOf(v))) throw new RedactRefused(`${ptr || '/'}: not a JSON object or array`, 'bad_argument');
    if (Array.isArray(v)) {
      const out = [];
      v.forEach((x, i) => {
        const at = `${ptr}/${i}`;
        if (hidden.has(x)) return void findings.push({ path: at, kind: 'private', length: JSON.stringify(x).length });
        const next = typeof x === 'string' ? words(x, at, code) : typeof x === 'object' && x !== null ? walk(x, at, code, depth + 1) : x;
        if (!unwrap.has(next)) out.push(next);
        else if (Array.isArray(next.children)) for (const child of next.children) out.push(child);
      });
      return out;
    }
    const inCode = code || isCode(v);
    for (let [k, x] of Object.entries(v)) {
      // A newly protected key must not reappear in the findings for
      // itself or its descendants. Leave unrelated pointers unchanged.
      const key = protect(k, false);
      const named = key.shown;
      const original = k;
      if (named !== k) {
        delete v[k];
        k = named;
        for (let n = 2; Object.hasOwn(v, k); n++) k = `${named} ${n}`;
        v[k] = x;
      }
      const at = `${ptr}/${step(key.changed ? k : original)}`;
      found(key.spans, at);
      if (hidden.has(x)) {
        delete v[k];
        findings.push({ path: at, kind: 'private', length: JSON.stringify(x).length });
        continue;
      }
      // A shape key (type, id, lang...) is read too: redact does not validate, so any text can sit there.
      if (PLAIN.has(k) && typeof x === 'string') {
        v[k] = words(x, at, false);
        continue;
      }
      if (k === 'marks' && Array.isArray(x)) {
        const marks = [];
        x.forEach((m, j) => {
          const mat = `${at}/${j}`;
          if (hidden.has(m)) return void findings.push({ path: mat, kind: 'private', length: JSON.stringify(m).length });
          if (isMap(m) && m.type === 'link' && typeof (m.attrs?.href ?? m.href) === 'string' && address(m.attrs?.href ?? m.href, `${mat}/href`, true).remove) return;
          marks.push(typeof m === 'string' ? words(m, mat, false) : typeof m === 'object' && m !== null ? walk(m, mat, inCode, depth + 1) : m);
        });
        v.marks = marks;
      } else if (typeof x === 'string' && ADDRESS.has(k)) {
        const { remove: kind, shown } = address(x, at);
        if (kind && k === 'href' && v.type === 'link') unwrap.add(v);
        v[k] = kind ? `[redacted ${kind}]` : shown;
      } else if (typeof x === 'string') v[k] = words(x, at, inCode);
      else if (typeof x === 'object' && x !== null) v[k] = walk(x, at, inCode, depth + 1);
    }
    return v;
  };
  return { doc: walk(doc, '', false, 0), findings };
}

/** --keep's kinds, each one of KINDS. */
function keptKinds(value) {
  if (value === undefined) return [];
  const kinds = value.split(',').map((k) => k.trim());
  for (const kind of kinds) if (!KINDS.includes(kind)) throw new UsageError(`--keep: unknown kind ${shown(kind)}; the kinds: ${KINDS.join(', ')}`);
  return kinds;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one doc or folder to redact');
  if (files[0] === '-') throw new UsageError('redact reads a file or folder, not stdin');
  if (opts.check && opts.out !== undefined) throw new UsageError('--check writes nothing, so it cannot go with -o');
  const keep = keptKinds(opts.keep);
  const input = files[0];
  const folder = isFolder(input);
  const config = readConfig(folder ? input : path.dirname(path.resolve(input)));
  const options = { keep, allow: config?.redact?.allow ?? [], allowHosts: config?.lint?.allowHosts ?? [] };
  const rows = [];
  const writes = [];
  let code = 0;
  for (const file of folder ? jsonFiles(input, config) : [input]) {
    const loaded = await loadDoc(file, io);
    if (loaded.failure) {
      io.stderr(`${loaded.name}: ${loaded.failure.message}\n`);
      code = 2;
      continue;
    }
    // redactDoc fails closed: a doc it cannot read to the end is refused, never passed or written with text unread.
    let redacted;
    try {
      redacted = redactDoc(loaded.doc, options);
    } catch (error) {
      if (!(error instanceof RedactRefused)) throw error;
      io.stderr(`${loaded.name}: ${error.message}\n`);
      code = 2;
      continue;
    }
    const { doc, findings } = redacted;
    for (const f of findings) rows.push({ file: loaded.name, ...f });
    if (opts.out !== undefined) writes.push([folder ? path.join(opts.out, path.relative(input, file)) : opts.out, doc]);
  }
  // Every doc read and redacted to the end before any is written: one refused leaves the whole output unwritten.
  if (code && writes.length) io.stderr(`portable-doc redact: nothing written, as not every doc could be redacted\n`);
  for (const [out, doc] of code ? [] : writes) {
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, jsonText(doc));
    } catch (error) {
      io.stderr(`${shown(out)}: cannot write: ${writeWords(error)}\n`);
      code = 2;
    }
  }
  if (opts.json) io.stdout(jsonText(rows));
  else io.stdout(rows.map((r) => `${r.file}: ${r.path}: ${r.kind} (${r.length} characters)\n`).join(''));
  return code || (opts.check && rows.length ? 1 : 0);
}

export const readme = `## Redact

\`\`\`console
$ npx portable-doc redact guide.json -o public/guide.json
guide.json: /blocks/1/content/0/value: email (17 characters)
guide.json: /blocks/5: private (212 characters)
\`\`\`

Takes out, before a doc goes out, email addresses, phone numbers, keys and tokens
(by their shapes, and long random hex or base64 in code), addresses only the
writer's network reaches (as lint's \`link-local\` reads them) and blocks with role
\`private\` or \`meta.private: true\`. Each finding becomes \`[redacted <kind>]\` and is
printed by file, path, kind and length, never the text found. \`-o\` writes the
result, \`--check\` exits 1 when anything would go, for CI, \`--keep\` leaves kinds,
and portable-doc.json's \`redact.allow\` lists strings never redacted.`;

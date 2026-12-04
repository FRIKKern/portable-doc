// SPDX-License-Identifier: Apache-2.0
// What `portable-doc redact` and the MCP redact tool take out of a doc before it goes out: email
// addresses, phone numbers, keys and tokens, internal hosts (link-local's rules) and blocks marked
// private. Each scan walks the text once with hand-written loops (no backtracking pattern), so a
// long run costs time in step with its length. No file or process access.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { outline } from './doc-anchors.js';
import { fragment } from './link-list.js';
import { localHost } from './lint-local.js';

export const KINDS = ['email', 'phone', 'secret', 'host', 'private'];

const TEXT_KEYS = new Set(['text', 'value', 'code', 'content', 'alt', 'caption', 'title', 'label']);
const ADDRESS_KEYS = new Set(['href', 'src', 'url', 'poster']);
// Key and token prefixes: AWS, GitHub, GitLab, Slack, Stripe and OpenAI, Google, npm, SendGrid.
const PREFIXES = ['AKIA', 'ASIA', 'ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_', 'glpat-', 'xoxb-', 'xoxp-', 'xoxa-', 'xoxs-', 'xapp-', 'sk_live_', 'sk_test_', 'rk_live_', 'sk-', 'AIza', 'npm_', 'SG.'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const step = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');
const between = (c, a, b) => c >= a.charCodeAt(0) && c <= b.charCodeAt(0);
const isDigit = (c) => between(c, '0', '9');
const isAlnum = (c) => isDigit(c) || between(c, 'a', 'z') || between(c, 'A', 'Z');
const isIn = (chars) => (c) => isAlnum(c) || chars.includes(String.fromCharCode(c));
const isLocal = isIn('._%+-');
const isDomain = isIn('.-');
const isToken = isIn('_-+/.');
const isPhone = (c) => isDigit(c) || '+()-. '.includes(String.fromCharCode(c));

/** Each maximal run of `inside` characters in `text`, its ends trimmed of `edge`: visit(start, end). */
function runs(text, inside, edge, visit) {
  for (let i = 0; i < text.length; ) {
    if (!inside(text.charCodeAt(i))) {
      i++;
      continue;
    }
    let j = i;
    while (j < text.length && inside(text.charCodeAt(j))) j++;
    let s = i;
    let e = j;
    while (s < e && edge.includes(text[s])) s++;
    while (e > s && edge.includes(text[e - 1])) e--;
    if (e > s) visit(s, e);
    i = j;
  }
}

/** Email addresses: from each @, the local part to its left and the domain to its right. */
function emails(text, out) {
  for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
    let s = at;
    while (s > 0 && isLocal(text.charCodeAt(s - 1))) s--;
    while (s < at && text[s] === '.') s++;
    let e = at + 1;
    while (e < text.length && isDomain(text.charCodeAt(e))) e++;
    while (e > at + 1 && '.-'.includes(text[e - 1])) e--;
    const domain = text.slice(at + 1, e);
    const dot = domain.lastIndexOf('.');
    if (s < at && dot > 0 && /^[a-z]{2,}$/i.test(domain.slice(dot + 1))) out.push([s, e, 'email']);
  }
}

/** Phone numbers: +, then 8 to 15 digits; or digit groups of 3-3-4 or 1-3-3-4, as (555) 123-4567. */
function phones(text, out) {
  runs(text, isPhone, ' -.()', (s, e) => {
    if (text[s - 1] === '(') s--;
    if (s > 0 && isAlnum(text.charCodeAt(s - 1))) return;
    const part = text.slice(s, e);
    if (part.lastIndexOf('+') > 0) return;
    const groups = part.split(/[^0-9]+/).filter(Boolean).map((g) => g.length);
    const digits = groups.reduce((n, g) => n + g, 0);
    const shape = groups.join('-');
    if (part.startsWith('+') ? digits >= 8 && digits <= 15 : shape === '3-3-4' || shape === '1-3-3-4') out.push([s, e, 'phone']);
  });
}

/** Shannon entropy of `t` in bits per character. */
function entropy(t) {
  const counts = new Map();
  for (const c of t) counts.set(c, (counts.get(c) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) bits -= (n / t.length) * Math.log2(n / t.length);
  return bits;
}

/** Is the token `t` a key or token: a known prefix with 16 more characters holding a digit, a JWT, or in code a long hex or high-entropy base64 string. */
function isSecret(t, code) {
  for (const p of PREFIXES) if (t.startsWith(p) && t.length - p.length >= 16 && /[0-9]/.test(t.slice(p.length))) return true;
  if (t.startsWith('eyJ') && t.split('.').length === 3) return true;
  if (!code || t.length < 32) return false;
  if (/^[0-9a-f]+$/i.test(t)) return /[0-9]/.test(t) && /[a-f]/i.test(t);
  return /^[A-Za-z0-9+/_-]+$/.test(t) && /[A-Z]/.test(t) && /[a-z]/.test(t) && /[0-9]/.test(t) && entropy(t) >= 4.3;
}

const secrets = (text, code, out) => runs(text, isToken, '.-/+', (s, e) => e - s >= 20 && isSecret(text.slice(s, e), code) && out.push([s, e, 'secret']));
const hosts = (text, out) => runs(text, isDomain, '.-', (s, e) => text.slice(s, e).includes('.') && localHost(text.slice(s, e).toLowerCase()) && out.push([s, e, 'host']));

/** The kind of finding the address `href` is, or null: mailto and tel, a file: or internal host, a key in it, a link to a private anchor. */
function addressKind(href, ctx) {
  const text = href.trim();
  if (text.startsWith('#')) return ctx.hidden.has(fragment(text)) ? 'private' : null;
  if (/^mailto:/i.test(text)) return ctx.allowed(text.slice(7)) ? null : 'email';
  if (/^tel:/i.test(text)) return 'phone';
  const found = [];
  secrets(text, false, found);
  if (found.length) return 'secret';
  let url;
  try {
    url = new URL(text.startsWith('//') ? `https:${text}` : text);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/\.+$/, '');
  if (url.protocol === 'file:' || (host !== '' && localHost(host))) return ctx.allowed(host) || ctx.allowed(text) ? null : 'host';
  return null;
}

/** `text` with each finding not kept or allowed replaced by [redacted kind]; findings are noted at `at`. */
function scrub(text, at, code, ctx) {
  const found = [];
  emails(text, found);
  phones(text, found);
  secrets(text, code, found);
  hosts(text, found);
  if (!found.length) return text;
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let out = '';
  let last = 0;
  for (const [s, e, kind] of found) {
    if (s < last) continue;
    out += text.slice(last, s);
    last = e;
    if (ctx.keep.has(kind) || ctx.allowed(text.slice(s, e))) out += text.slice(s, e);
    else {
      ctx.findings.push({ path: at, kind, length: e - s });
      out += `[redacted ${kind}]`;
    }
  }
  return out + text.slice(last);
}

/** A link address's finding at `at`, when it has one not kept: true to drop the link. */
function linkFinding(href, at, ctx) {
  const kind = typeof href === 'string' ? addressKind(href, ctx) : null;
  if (!kind || ctx.keep.has(kind)) return false;
  ctx.findings.push({ path: at, kind, length: href.length });
  return true;
}

function walk(v, path, depth, code, ctx) {
  if (depth >= MAX_VALUE_DEPTH) return;
  if (Array.isArray(v)) {
    const next = [];
    v.forEach((x, i) => {
      const at = `${path}/${i}`;
      if (ctx.private.has(at)) return void ctx.findings.push({ path: at, kind: 'private', length: JSON.stringify(x).length });
      walk(x, at, depth + 1, code, ctx);
      const kids = ctx.unwrap.has(x) ? (Array.isArray(x.children) ? x.children : Array.isArray(x.content) ? x.content : []) : [x];
      for (const kid of kids) next.push(kid);
    });
    if (next.length !== v.length || next.some((x, i) => x !== v[i])) {
      v.length = 0;
      for (const x of next) v.push(x);
    }
    return;
  }
  if (!isMap(v)) return;
  const inCode = code || v.type === 'code';
  for (const [k, x] of Object.entries(v)) {
    const at = `${path}/${step(k)}`;
    if (ctx.private.has(at)) {
      ctx.findings.push({ path: at, kind: 'private', length: JSON.stringify(x).length });
      delete v[k];
    } else if (typeof x === 'string' && ADDRESS_KEYS.has(k)) {
      const kind = addressKind(x, ctx);
      if (!kind || ctx.keep.has(kind)) continue;
      ctx.findings.push({ path: at, kind, length: x.length });
      if (v.type === 'link') ctx.unwrap.add(v);
      else v[k] = `[redacted ${kind}]`;
    } else if (typeof x === 'string' && TEXT_KEYS.has(k)) v[k] = scrub(x, at, inCode || k === 'code', ctx);
    else if (k === 'marks' && Array.isArray(x)) {
      const kept = x.filter((m, i) => !(isMap(m) && m.type === 'link' && linkFinding((isMap(m.attrs) ? m.attrs.href : undefined) ?? m.href, `${at}/${i}`, ctx)));
      if (kept.length === x.length) continue;
      if (kept.length) v.marks = kept;
      else delete v.marks;
    } else walk(x, at, depth + 1, inCode, ctx);
  }
}

const isPrivate = (b) => b.role === 'private' || (isMap(b.meta) && b.meta.private === true);

/**
 * `doc` (an object with blocks, or a blocks array) with what should not be published taken out, on a
 * copy: { doc, findings: [{ path, kind, length }] } in document order, length the characters taken out
 * (never the text itself). `keep` lists kinds to leave in; `allow` strings never redacted (case aside).
 */
export function redact(doc, { keep = [], allow = [] } = {}) {
  const copy = structuredClone(doc);
  const blocks = Array.isArray(copy) ? copy : copy.blocks;
  const allowed = new Set(allow.map((s) => s.toLowerCase()));
  const ctx = { keep: new Set(keep), allowed: (s) => allowed.has(s.toLowerCase()), private: new Set(), hidden: new Set(), unwrap: new Set(), findings: [] };
  // A block under a private one: its path starts with that one's path and a /.
  const under = (path) => {
    for (let i = path.indexOf('/', 1); i !== -1; i = path.indexOf('/', i + 1)) if (ctx.private.has(path.slice(0, i))) return true;
    return ctx.private.has(path);
  };
  if (!ctx.keep.has('private')) {
    eachBlock(blocks, (b, path) => isPrivate(b) && !under(path) && ctx.private.add(path));
    eachBlock(blocks, (b, path) => typeof b.id === 'string' && b.id !== '' && under(path) && ctx.hidden.add(b.id));
    const heads = outline(blocks);
    anchors(heads).forEach((name, i) => under(heads[i].path) && ctx.hidden.add(name));
  }
  walk(blocks, '/blocks', 0, false, ctx);
  return { doc: copy, findings: ctx.findings };
}

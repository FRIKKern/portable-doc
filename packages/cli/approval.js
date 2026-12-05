// SPDX-License-Identifier: Apache-2.0
// A doc's approval: meta.approval, { by, date, hash, note? }, written by `portable-doc approve`. The hash is a
// sha256 of the doc's content with meta.approval left out and its keys sorted, so a new layout or key order
// keeps it, and any changed word makes it stale. A record of who approved which text, not a signature:
// nothing is signed or sent, and whoever can edit the file can edit the record.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { globRegex } from './config.js';
import { shown } from './shown.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Each object's keys in sorted order, so key order never changes the hash.
const sortKeys = (key, value) => (isMap(value) ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]])) : value);

/** The sha256, in hex, of `doc`'s content: a blocks array as { blocks }, meta.approval left out, and meta with it when that was all. */
export function contentHash(doc) {
  const body = Array.isArray(doc) ? { blocks: doc } : { ...doc };
  if (isMap(body.meta)) {
    const { approval, ...meta } = body.meta;
    if (Object.keys(meta).length) body.meta = meta;
    else delete body.meta;
  }
  return crypto.createHash('sha256').update(JSON.stringify(body, sortKeys)).digest('hex');
}

/** `doc`'s meta.approval when it holds a by, a date and a hash, else null. */
export function approvalOf(doc) {
  const a = isMap(doc) && isMap(doc.meta) ? doc.meta.approval : null;
  return isMap(a) && ['by', 'date', 'hash'].every((k) => typeof a[k] === 'string') ? a : null;
}

/** `doc`'s state: { state: 'unapproved' }, or 'approved' or 'stale' (content changed since) with its `approval`. */
export function approvalState(doc) {
  const approval = approvalOf(doc);
  if (!approval) return { state: 'unapproved' };
  return { state: approval.hash === contentHash(doc) ? 'approved' : 'stale', approval };
}

/** `doc` with meta.approval set to `approval` ({ by, date, note? }) and the hash of its content. */
export function approved(doc, { by, date, note }) {
  const base = Array.isArray(doc) ? { blocks: doc } : doc;
  const hash = contentHash(base);
  return { ...base, meta: { ...(isMap(base.meta) ? base.meta : {}), approval: { by, date, hash, ...(note === undefined ? {} : { note }) } } };
}

/** check's approval problems for `doc`: none when approved; one naming the approver and date when stale. */
export function approvalProblems(doc) {
  const { state, approval } = approvalState(doc);
  if (state === 'unapproved') return [{ rule: 'unapproved', path: '', message: 'needs an approval: portable-doc approve <file> --by <name> records one' }];
  if (state === 'stale') return [{ rule: 'approval-stale', path: '/meta/approval', message: `approved by ${shown(approval.by)} on ${shown(approval.date)}, and the content changed since` }];
  return [];
}

/** portable-doc.json's approvals (`config`) for check: { required(file) }, whether the file's path from the config's folder matches a required glob; null when none is set. */
export function approvalsOf(config) {
  const globs = (config?.approvals?.required ?? []).map((g) => globRegex(g.replace(/^\.\//, '')));
  if (!globs.length) return null;
  const required = (file) => {
    if (file === undefined || file === '-') return false;
    let at = path.resolve(file);
    try {
      at = path.join(fs.realpathSync(path.dirname(at)), path.basename(at));
    } catch {}
    const rel = path.relative(config.dir, at).split(path.sep).join('/');
    return globs.some((re) => re.test(rel));
  };
  return { required };
}

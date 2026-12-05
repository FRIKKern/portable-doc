// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's codelists: a codelist block's value checked against its list, and its missing
// label filled from it. `lists` is a Map of each codelistId to a Map of code to label, as config.js's
// codelistsOf reads them. Nothing Node-only, so check's rule names stay bundleable.

import { eachBlock } from './block-walk.js';
import { shown } from './shown.js';

/** check's codelist rules: a value not in its list, and a stored label other than the list's. */
export const CODELIST_RULES = ['codelist-unknown', 'codelist-label'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
const codeOf = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? `${v}` : '');
const stored = (b) => (typeof b._code_label === 'string' ? b._code_label.trim() : '');
const unescape = (k) => k.replace(/~1/g, '/').replace(/~0/g, '~');

/** Each codelist block of `doc` whose codelistId has a list in `lists` and whose value is set: visit(block, path, list, code). */
function eachListed(doc, lists, visit) {
  if (!lists?.size) return;
  eachBlock(blocksOf(doc), (b, at) => {
    if (b.type !== 'codelist' || typeof b.codelistId !== 'string' || !lists.has(b.codelistId)) return;
    const code = codeOf(b.value);
    if (code !== '') visit(b, at, lists.get(b.codelistId), code);
  });
}

/** check's codelist problems in one doc, { rule, path, message }: a value its list lacks, and a stored label other than the list's. */
export function codelistProblems(doc, lists) {
  const out = [];
  eachListed(doc, lists, (b, at, list, code) => {
    const id = shown(b.codelistId);
    if (!list.has(code)) out.push({ rule: 'codelist-unknown', path: `${at}/value`, message: `"${shown(code)}" is not in codelist "${id}"` });
    else if (stored(b) !== '' && stored(b) !== list.get(code)) out.push({ rule: 'codelist-label', path: `${at}/_code_label`, message: `the label "${shown(stored(b))}" is not codelist "${id}"'s "${shown(list.get(code))}" for "${shown(code)}"` });
  });
  return out;
}

/** `doc` with each listed codelist block that has no label given its list's, copied along the paths it changes; `doc` itself when none is filled. */
export function fillCodelists(doc, lists) {
  const fills = [];
  eachListed(doc, lists, (b, at, list, code) => {
    if (stored(b) === '' && list.has(code)) fills.push([at, list.get(code)]);
  });
  if (!fills.length) return doc;
  // Each object on a path is copied once, so a doc with many codelist blocks costs one copy of each.
  const copied = new Set();
  const copy = (v) => {
    const c = Array.isArray(v) ? [...v] : { ...v };
    copied.add(c);
    return c;
  };
  const root = copy({ blocks: blocksOf(doc) });
  for (const [at, label] of fills) {
    let node = root;
    for (const key of at.split('/').slice(1).map(unescape)) {
      if (!copied.has(node[key])) node[key] = copy(node[key]);
      node = node[key];
    }
    node._code_label = label;
  }
  return Array.isArray(doc) ? root.blocks : { ...doc, blocks: root.blocks };
}

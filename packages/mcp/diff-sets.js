// SPDX-License-Identifier: Apache-2.0
// The diff tool on two lists of { name, doc }: the docs paired by name and the moved ones paired, by the
// same code portable-doc diff runs on two folders (../cli/diff-folders.js compareSets), each changed doc
// in the view asked for (./diff-ids.js). tools/diff.js takes the arguments.

import { asDoc } from '../cli/diff-core.js';
import { compareSets } from '../cli/diff-folders.js';
import { diffView } from './diff-ids.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_SET_DOCS = 200;

/** Whether a side is a list of { name, doc }, not a doc: an array whose first item holds a doc and is no block. */
export const isSet = (side) => Array.isArray(side) && isMap(side[0]) && Object.hasOwn(side[0], 'doc') && !Object.hasOwn(side[0], 'type');

// The list as a Map of name → doc as sent; InvalidParams for a bad entry, a name given twice or too many docs.
function named(list, size, side) {
  if (list.length > MAX_SET_DOCS) throw bad(`${side} lists ${list.length} docs; give 1 to ${MAX_SET_DOCS}`, 'too_many');
  const docs = new Map();
  list.forEach((entry, i) => {
    if (!isMap(entry) || typeof entry.name !== 'string' || entry.name === '') throw bad(`${side}[${i}] must be { name, doc } with a name that is not empty`);
    if (docs.has(entry.name)) throw bad(`${side} names ${JSON.stringify(entry.name.slice(0, 80))} twice`);
    checkDoc(entry.doc, size, `${side}[${i}].doc`);
    docs.set(entry.name, entry.doc);
  });
  return docs;
}

/**
 * { added, removed, moved, changed, same } between lists a and b, as portable-doc diff --json gives for two
 * folders holding the same docs under those names: changed rows are { name, summary } with the doc's changes
 * (view rows) or its text, markdown or html; same lists the names whose docs are equal. { error } when a
 * changed doc's view cannot be given.
 */
export async function diffSets(a, b, size, view, ignoreIds) {
  const [olds, news] = [named(a, size, 'a'), named(b, size, 'b')];
  const { out, same } = await compareSets(olds, news, ignoreIds, async (doc) => ({ doc: asDoc(doc) }));
  const key = view === 'rows' ? 'changes' : view;
  const changed = [];
  for (const { path: name, summary } of out.changed) {
    const shown = diffView(olds.get(name), news.get(name), view, ignoreIds);
    if (shown.error) return { error: `${JSON.stringify(name.slice(0, 80))}: ${shown.error}` };
    changed.push({ name, summary, [key]: shown[key] });
  }
  return { added: out.added, removed: out.removed, moved: out.moved, changed, same };
}

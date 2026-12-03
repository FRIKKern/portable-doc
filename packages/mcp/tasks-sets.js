// SPDX-License-Identifier: Apache-2.0
// The tasks tool on a list of { name, doc }: the checklist items across the set, each row with its doc's
// name, by the item walk portable-doc tasks <folder> runs (../cli/commands/tasks.js). tools/tasks.js takes
// the arguments.

import path from 'node:path';
import { tasks } from '../cli/commands/tasks.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_TASKS_DOCS = 200;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as notes/monday.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/** The list checked and sorted by name, as tasks <folder> sorts its files; InvalidParams for a bad entry, a name given twice or too many docs. */
function named(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TASKS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_TASKS_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as notes/monday.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  return [...docs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * { items: [{ name, path, index, checked, text, under }] } for a list of { name, doc }: each doc's checklist
 * items in document order, the docs sorted by name, the open ones unless `all`; owner and due on an item that
 * names them. The rows portable-doc tasks <folder> --json prints for a folder holding those docs under those
 * names, with name for file.
 */
export function tasksSets(docs, size, { all = false } = {}) {
  const items = [];
  for (const { name, doc } of named(docs, size)) {
    for (const r of tasks(Array.isArray(doc) ? doc : doc.blocks)) if (all || !r.checked) items.push({ name, ...r });
  }
  return { items };
}

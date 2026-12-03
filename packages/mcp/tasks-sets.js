// SPDX-License-Identifier: Apache-2.0
// The tasks tool on a list of { name, doc }: each doc's checklist items under its name, in the order sent, by the
// walk portable-doc tasks runs on a folder (../cli/commands/tasks.js). tools/tasks.js takes the arguments.

import path from 'node:path';
import { tasks } from '../cli/commands/tasks.js';
import { bad, checkDoc, isMap } from './tool-kit.js';

export const MAX_TASKS_DOCS = 200;

const quoted = (s) => JSON.stringify(s.slice(0, 80));
// A name a folder could hold: a relative path such as notes/standup.json, no .. and no backslash.
const isName = (name) => typeof name === 'string' && name !== '' && !name.includes('\\') && !path.posix.isAbsolute(name) && path.posix.normalize(name) === name && !name.split('/').includes('..');

/** InvalidParams for a bad entry, a name given twice or too many docs. */
function check(docs, size) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_TASKS_DOCS) throw bad(`docs must be an array of 1 to ${MAX_TASKS_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name must be a relative file name such as notes/standup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
}

/**
 * { items: [{ name, path, index, checked, text, under }] } for a list of { name, doc }, the docs in the order sent:
 * the rows portable-doc tasks --json prints for those docs as files under those names, name for file; the done
 * items too when `all`.
 */
export function tasksSets(docs, size, { all = false } = {}) {
  check(docs, size);
  const items = [];
  for (const { name, doc } of docs) {
    for (const r of tasks(Array.isArray(doc) ? doc : doc.blocks)) if (all || !r.checked) items.push({ name, ...r });
  }
  return { items };
}

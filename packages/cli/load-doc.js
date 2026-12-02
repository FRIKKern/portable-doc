// SPDX-License-Identifier: Apache-2.0
// Reading one input that must be a doc, for the commands that list what docs hold.

import { isRenderable, load } from './shared.js';

const NOT_A_DOC = 'not a doc: a blocks array or { "blocks": [...] }';

/**
 * Read and parse one input as a doc: { name, doc }, or { name, failure } when it cannot be read,
 * is bad JSON, or parses to a value that is not a doc ({ kind: 'doc', message }). `opts` as load's.
 */
export async function loadDoc(file, io, opts) {
  const input = await load(file, io, opts);
  if (input.failure || isRenderable(input.doc)) return input;
  return { name: input.name, failure: { kind: 'doc', message: NOT_A_DOC } };
}

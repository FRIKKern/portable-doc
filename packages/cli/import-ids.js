// SPDX-License-Identifier: Apache-2.0
// `portable-doc import --ids`: an id on every block of the new doc, as `portable-doc ids` gives them.

import { fillIds } from './commands/ids.js';
import { shown } from './words.js';

/** `doc` with an id on every block, in place; each added id joins `notices` as { code: 'id_added', path, id }. */
export function withIds(doc, notices = []) {
  const added = fillIds(doc);
  for (const { path, id } of added) notices.push({ code: 'id_added', path, id });
  return { doc, notices, added };
}

/** An id_added notice as the line `portable-doc ids` writes for it. */
export const idLine = (name, n) => `${name}: ${shown(n.path)}: id ${shown(n.id)}\n`;

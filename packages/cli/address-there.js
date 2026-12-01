// SPDX-License-Identifier: Apache-2.0
// Whether a relative address is there from a doc's folder, as links --check looks it up, and the nearest one that is.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { fragment, isRelative, target } from './commands/links.js';
import { anchorsOf } from './doc-anchors.js';
import { closest, parseDoc } from './shared.js';

// The anchors and ids of the .json doc at `file`, null when it is not one that parses.
function anchorsAt(file) {
  if (!/\.json$/i.test(file) || !fs.statSync(file).isFile()) return null;
  const parsed = parseDoc(file, fs.readFileSync(file, 'utf8'));
  return parsed.failure ? null : anchorsOf(parsed.doc);
}

/**
 * null when `href`, linked from the doc at `file`, is there, or is not looked up (a URL, a /path, a #name alone,
 * a doc read from stdin); else { near }: the nearest #name in the doc it names or file in its folder, within
 * 2 edits and written as an address, or null when nothing is close.
 */
export function notThere(file, href) {
  if (file === '-' || !isRelative(href)) return null;
  const at = path.resolve(path.dirname(file), target(href));
  const part = href.replace(/[?#][\s\S]*$/, '');
  if (fs.existsSync(at)) {
    const name = fragment(href);
    const names = name === '' ? null : anchorsAt(at);
    if (names === null || names.has(name)) return null;
    const near = closest(name, names);
    return { near: near === undefined ? null : `${part}#${near}` };
  }
  const near = closest(path.basename(at), isFolder(path.dirname(at)) ? fs.readdirSync(path.dirname(at)) : []);
  return { near: near === undefined ? null : part.slice(0, part.lastIndexOf('/') + 1) + near + href.slice(part.length) };
}

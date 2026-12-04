// SPDX-License-Identifier: Apache-2.0
// Every file a doc references, as images and links read them, and whether each stays inside the doc's
// folder. Paths only: nothing is read from disk and no address is fetched. The MCP assets tool lists these.

import path from 'node:path';
import { eachBlock } from './block-walk.js';
import { addresses, target } from './link-list.js';
import { images } from './commands/images.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// Fields that hold a file a block shows but that links and images do not read: an embed's target, a chart's data file.
const EXTRA = { embed: ['target'], chart: ['data'] };

/**
 * Every reference under `blocks`, in document order: { path, kind, ref }, path the block's JSON pointer,
 * kind its type, ref the address as written. Images come as images() lists them (a field-image's value too),
 * then each link and address field addresses() finds in that block, then an embed's target and a chart's data.
 * A bare #name (a place in the doc itself) and an empty address are left out.
 */
export function assetRefs(blocks) {
  const byPath = new Map();
  const add = (at, kind, ref) => {
    if (typeof ref !== 'string' || ref.trim() === '' || ref.trim().startsWith('#')) return;
    if (!byPath.has(at)) byPath.set(at, []);
    byPath.get(at).push({ path: at, kind, ref });
  };
  const seen = new Map();
  for (const row of images(blocks)) {
    add(row.path, row.type, row.src);
    seen.set(`${row.path}\n${row.src}`, (seen.get(`${row.path}\n${row.src}`) ?? 0) + 1);
  }
  const typeAt = new Map();
  eachBlock(blocks, (b, at) => typeAt.set(at, isMap(b) && typeof b.type === 'string' ? b.type : 'block'));
  for (const { href, path: at } of addresses(blocks)) {
    const key = `${at}\n${href}`;
    if (seen.get(key)) seen.set(key, seen.get(key) - 1); // the image row already lists it
    else add(at, typeAt.get(at) ?? 'block', href);
  }
  const out = [];
  eachBlock(blocks, (b, at) => {
    for (const field of EXTRA[b?.type] ?? []) add(at, b.type, b[field]);
    out.push(...(byPath.get(at) ?? []));
  });
  return out;
}

/**
 * Whether `ref`, written in the doc at relative path `name` (such as guide/doc.json), names a file inside the
 * doc's folder: null for a web (http, https) or data: address, false for any other scheme, a /path or //host,
 * or a relative path that leaves the folder once its .. segments are resolved, as links and images resolve it.
 */
export function isInside(name, ref) {
  const r = ref.trim();
  if (/^(?:https?|data):/i.test(r)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(r) || /^[/\\]/.test(r)) return false;
  const folder = path.posix.dirname(path.posix.normalize(name));
  const at = path.posix.normalize(path.posix.join(folder, target(r).replace(/\\/g, '/')));
  if (at === '..' || at.startsWith('../') || at.startsWith('/')) return false;
  return folder === '.' || at === folder || at.startsWith(`${folder}/`);
}

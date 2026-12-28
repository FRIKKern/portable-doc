// SPDX-License-Identifier: Apache-2.0
// merge's link rewrite: a link from one input to another (b.json, b.json#setup), or to its own
// #name, becomes the #anchor that place has in the merged doc, so no link points at a joined file; any
// other relative address is written for the folder the merged doc goes to (split's parts use it too).

import path from 'node:path';
import { fragment, isRelative, target } from './commands/links.js';
import { eachBlock } from './commands/outline.js';
import { canonicalInside, realPath, under } from './inside-folder.js';
import { addresses } from './link-list.js';
import { hash, headingAnchors, hrefTo } from './move-section-core.js';
import { VAR_NAME } from './vars.js';

export { hash, headingAnchors };

const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';

// The names of this run's own open files, which a shell may lead to a plain file (< guide.json) or a pipe (<(...)).
const STREAM = /^\/(?:dev\/(?:stdin|stdout|stderr|fd\/\d+)|proc\/self\/fd\/\d+)$/;
/**
 * The one rule for which input or output is a stream: `file`, or null for - and an open file of this run by name,
 * which are in no folder a relative address could be read from. A named pipe is in the folder that holds it.
 */
export const placed = (file) => (file === '-' || STREAM.test(path.resolve(file)) ? null : file);

/**
 * Each input as merge reads it, before any id is renamed: { name, file, list, base, places }, file
 * resolved (null for a stream: placed), places each #name the input's own links can reach mapped to its block.
 */
export function targetsOf(docs) {
  return docs.map(({ name, file, doc }) => {
    const list = Array.isArray(doc) ? doc : doc.blocks;
    const places = new Map();
    for (const [anchor, b] of headingAnchors(list)) if (!places.has(anchor)) places.set(anchor, b);
    eachBlock(list, (b) => void (hasId(b) && !places.has(b.id) && places.set(b.id, b)));
    return { name, file: placed(file) === null ? null : path.resolve(file), list, base: Array.isArray(doc) ? '' : '/blocks', places };
  });
}

// Half a surrogate pair, which encodeURIComponent throws on.
const HALF = /\p{Surrogate}/u;
/** Whether `href` holds a {{name}} from vars (vars.js), escaped or not: what it names is known only once filled. */
const hasVar = (href) => [...href.matchAll(/\{\{([^{}]+)\}\}/g)].some(([, name]) => VAR_NAME.test(name));
/** The folder `dir` and each one above it, deepest first. */
const upFrom = (dir) => (path.dirname(dir) === dir ? [dir] : [dir, ...upFrom(path.dirname(dir))]);
/** The real path the folder `dir` has, or would have once made. */
const real = (dir) => canonicalInside(path.parse(dir).root, dir, { self: true }) ?? dir;

/**
 * (href) => how the doc `to` names the file `href` names in the doc `from`, its ?query and #fragment kept. As
 * written when both docs are in one folder (by real path), when it names no file beside its doc (a URL, /path or
 * #name), when it holds a {{name}} or half a character, and when it was written ahead for the new folder: no such
 * file beside `from`, but one beside `to`, there now or in `made`, the full paths this run writes.
 */
export function rebaser(from, to, made = new Set([path.resolve(to)])) {
  const [was, now] = [from, to].map((file) => path.dirname(path.resolve(file)));
  const same = real(was) === real(now);
  // The new folder as a path from each folder both docs are under, deepest first: one of them may be reached
  // through a linked folder (/tmp and /private/tmp), and an address goes up no further than they share.
  const above = upFrom(was).map((dir) => [dir, real(dir)]);
  const shared = upFrom(now).flatMap((dir) => {
    const at = real(dir);
    return above.filter(([, r]) => r === at).map(([top]) => ({ top, dir: path.join(top, path.relative(dir, now)) }));
  });
  return (href) => {
    // Trimmed, as a browser reads it: ' https://a.example' is a URL, not a file.
    const at = href.trim();
    const part = at.replace(/[?#][\s\S]*$/, '');
    if (same || part === '' || !isRelative(at) || hasVar(at)) return href;
    const [file, ahead] = [was, now].map((dir) => path.resolve(dir, target(at)));
    if (HALF.test(file)) return href;
    if (realPath(file) === null && (made.has(ahead) || realPath(ahead) !== null)) return href;
    const near = shared.find(({ top }) => under(top, file));
    // Another drive: no relative address leads there.
    if (near === undefined) return href;
    // hrefTo gives '' for the folder `to` is in.
    return (hrefTo(near.dir, file, part, path) || '.') + at.slice(part.length);
  };
}

/**
 * Rewrite, in place, each link from an input to an input (its file, file#name, or its own #name)
 * to the #anchor that place has in `blocks`, the merged doc; a bare file goes to the block the
 * input's `top` names (its --headings heading, else its first block) when that has an anchor. Any other
 * relative address is written for `output`, the file the merged doc goes to (rebaser, with `made`), and left
 * when that is null (stdout); URLs and own #names no input has are left. Returns [{ input, path, from, to }].
 */
export function relinkInputs(blocks, inputs, output = null, made = undefined) {
  const now = new Map(headingAnchors(blocks).map(([anchor, b]) => [b, anchor]));
  const nameOf = (b) => now.get(b) ?? (hasId(b) ? b.id : null);
  const byFile = new Map();
  for (const i of inputs) if (i.file !== null && !byFile.has(i.file)) byFile.set(i.file, i);
  const out = [];
  for (const input of inputs) {
    const rebased = output === null || input.file === null ? null : rebaser(input.file, output, made);
    for (const a of addresses(input.list)) {
      const own = a.href.startsWith('#');
      if (!own && !(isRelative(a.href) && input.file !== null)) continue;
      const to = own ? input : byFile.get(path.resolve(path.dirname(input.file), target(a.href)));
      const name = fragment(a.href);
      const block = name === '' ? (own ? undefined : to?.top) : to?.places.get(name);
      const anchor = block === undefined ? null : nameOf(block);
      let href = a.href;
      if (anchor !== null) href = hash(anchor);
      else if (!own && rebased) href = rebased(a.href);
      if (href === a.href) continue;
      for (const set of a.sets) set(href);
      out.push({ input: input.name, path: input.base + a.path.slice('/blocks'.length), from: a.href, to: href });
    }
  }
  return out;
}

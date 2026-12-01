// SPDX-License-Identifier: Apache-2.0
// Every address a doc holds, with its words and block path, as `portable-doc links` lists them.
// Pure: no I/O, so the playground bundles it for the browser as well as the CLI.

import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { eachBlock } from './blocks.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isLinkMark = (m) => m === 'link' || (isMap(m) && m.type === 'link');

/** A text leaf's link address ('' for a bare link mark), or null when no mark links it. */
export function markHref(n) {
  const m = Array.isArray(n.marks) ? n.marks.find(isLinkMark) : undefined;
  if (m === undefined) return null;
  const href = isMap(m) ? ((isMap(m.attrs) ? m.attrs.href : undefined) ?? m.href) : '';
  return typeof href === 'string' ? href : '';
}

// The fields that hold an address, as @portable-doc/text names them (ADDRESS_KEYS).
const ADDRESS = ['href', 'src', 'poster', 'url'];
const LABEL = ['alt', 'label', 'caption', 'title', 'text', 'name'];
// One JSON Pointer step: ~ and / escaped, as eachBlock writes block paths.
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

/** The flat text of an inline tree: each leaf's value (or its old name text), children read through. */
function words(v, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map((x) => words(x, depth + 1)).join('');
  if (!isMap(v)) return '';
  if (typeof v.value === 'string') return v.value;
  return typeof v.text === 'string' ? v.text : words(v.children, depth + 1);
}

const hrefOf = (n) => {
  const href = (isMap(n.attrs) ? n.attrs.href : undefined) ?? n.href;
  return typeof href === 'string' ? href : '';
};
const labelOf = (n) => LABEL.map((k) => n[k]).find((v) => typeof v === 'string' && v !== '') ?? '';

// Write an address back where it was read: attrs.href when that holds it, else href.
const setHref = (n) => (href) => {
  if (isMap(n.attrs) && typeof n.attrs.href === 'string') n.attrs.href = href;
  else n.href = href;
};
// The mark markHref reads: the first link mark.
const markOf = (n) => n.marks.find((m) => m === 'link' || (isMap(m) && m.type === 'link'));

/**
 * Every address under `blocks`, in document order, nested blocks too: { href, text, path, sets },
 * path the block's, sets the writers that put a new address in each place it is held. A link node
 * is one; neighbouring text leaves under one link mark are one, with a writer for each leaf's mark.
 */
export function addresses(blocks) {
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const out = [];
  eachBlock(blocks, (block, path) => {
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        let run = null;
        v.forEach((x, i) => {
          if (paths.has(`${at}/${i}`)) return void (run = null);
          const href = isMap(x) && x.type !== 'link' ? markHref(x) : null;
          const set = href === null ? null : isMap(markOf(x)) ? setHref(markOf(x)) : () => {};
          if (href === null) run = null;
          else if (run !== null && run.href === href) (run.text += words(x)), run.sets.push(set);
          else out.push((run = { href, text: words(x), path, sets: [set] }));
          walk(x, `${at}/${i}`, depth + 1);
        });
        return;
      }
      if (!isMap(v)) return;
      if (v.type === 'link' && v !== block) return void out.push({ href: hrefOf(v), text: words(v.children), path, sets: [setHref(v)] });
      for (const k of ADDRESS) if (typeof v[k] === 'string') out.push({ href: v[k], text: labelOf(v), path, sets: [(href) => void (v[k] = href)] });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && !paths.has(`${at}/${step(k)}`)) walk(x, `${at}/${step(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return out;
}

/** Every link under `blocks`, as addresses finds them: { href, text, path }, text trimmed. */
export const links = (blocks) => addresses(blocks).map(({ href, text, path }) => ({ href, text: text.trim(), path }));

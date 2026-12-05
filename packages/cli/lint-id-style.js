// SPDX-License-Identifier: Apache-2.0
// id-style: with portable-doc.json's lint.idStyle, each block id that breaks the team's pattern (Setup_Steps,
// setupSteps where ids are kebab-case) is named. lint --fix renames it to its kebab or snake form, -2, -3 for a
// clash, and moves the doc's own #links and contents entries with it; lint --fix over a folder moves the other
// docs' links too (lint-fix.js, with heading-relink.js). A regular expression flags only. Nothing Node-only, so
// the playground bundles it.

import { toPlainText } from '@portable-doc/text';
import { slug } from './anchors.js';
import { eachBlock, isHeading } from './block-walk.js';
import { addresses } from './link-list.js';

/** The named styles lint.idStyle takes; any other value is a regular expression an id must match. */
// Letters with no case, as Japanese ones, count as lowercase.
export const ID_STYLES = { kebab: /^(?!.*[\p{Lu}\p{Lt}])[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u, snake: /^(?!.*[\p{Lu}\p{Lt}])[\p{L}\p{N}]+(?:_[\p{L}\p{N}]+)*$/u };
/** The most characters a lint.idStyle regular expression may have. */
export const MAX_ID_PATTERN = 200;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Does `p` repeat a group that itself repeats, as (a+)+ or (\w*)* do: a pattern that can take time exponential in the id.
function nestedQuantifier(p) {
  const groups = [{ repeats: false }];
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\') i++;
    else if (c === '[') for (i++; i < p.length && p[i] !== ']'; i++) i += p[i] === '\\' ? 1 : 0;
    else if (c === '(') groups.push({ repeats: false });
    else if (c === ')' && groups.length > 1) {
      const inner = groups.pop().repeats;
      const outer = '*+{'.includes(p[i + 1] ?? '');
      if (inner && outer) return true;
      if (inner) groups.at(-1).repeats = true;
    } else if ('*+{'.includes(c)) groups.at(-1).repeats = true;
  }
  return false;
}

/** Why `v` is no lint.idStyle (kebab, snake, or an anchored, safe regular expression of at most MAX_ID_PATTERN characters), or null when it is one. */
export function idStyleWrong(v) {
  if (typeof v !== 'string' || v === '') return 'must be "kebab", "snake" or a regular expression such as "^[a-z][a-z0-9-]*$"';
  if (Object.hasOwn(ID_STYLES, v)) return null;
  if (v.length > MAX_ID_PATTERN) return `is a regular expression of ${v.length} characters, more than ${MAX_ID_PATTERN}`;
  try {
    new RegExp(v, 'u');
  } catch (error) {
    return `is not a regular expression (${error.message})`;
  }
  if (!v.startsWith('^') || !v.endsWith('$') || v.endsWith('\\$')) return 'must start with ^ and end with $, so it holds the whole id';
  if (nestedQuantifier(v)) return 'repeats a group that repeats, as (a+)+ does, which can take very long on one id; write it without';
  return null;
}

/** `id` in `style`'s form: words split at case changes and at every run of other characters, lowercased, joined by - or _; '' when it has no letter or digit. */
export function styledId(id, style) {
  const kebab = slug(id.replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1-$2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1-$2'));
  return style === 'snake' ? kebab.replaceAll('-', '_') : kebab;
}

/**
 * Each block id under `blocks` that `style` (lint.idStyle) does not match, in document order: { block, path, from, to },
 * `to` its kebab or snake form with -2, -3 when another id or heading anchor has it, null for a regular expression or
 * an id with no letter or digit. None when `style` is unset.
 */
export function idRenames(blocks, style) {
  if (typeof style !== 'string' || style === '') return [];
  const named = Object.hasOwn(ID_STYLES, style);
  const test = named ? ID_STYLES[style] : new RegExp(style, 'u');
  const taken = new Set();
  const found = [];
  eachBlock(blocks, (block, path) => {
    const id = typeof block.id === 'string' ? block.id : '';
    if (id !== '') taken.add(id);
    else if (isHeading(block)) taken.add(slug(toPlainText([block]).trim()));
    if (id !== '' && !test.test(id)) found.push({ block, path, from: id });
  });
  for (const f of found) {
    const base = named ? styledId(f.from, style) : '';
    if (base === '') f.to = null;
    else {
      const tie = style === 'snake' ? '_' : '-';
      let to = base;
      for (let n = 2; taken.has(to); n++) to = `${base}${tie}${n}`;
      taken.add(to);
      f.to = to;
    }
  }
  return found;
}

/** id-style: each block id under `blocks` that lint.idStyle (`style`) does not match, with the id it would take. */
export function idStyleProblems(blocks, style, show = String) {
  const named = Object.hasOwn(ID_STYLES, style) ? `${style}-case` : `the pattern ${show(style)}`;
  return idRenames(blocks, style).map((f) => ({
    rule: 'id-style',
    path: f.path,
    message: `the id "${show(f.from)}" is not ${named} (lint.idStyle)${f.to === null ? '; rename it, and the links to it' : `; make it "${show(f.to)}"`}`,
  }));
}

/**
 * lint --fix's id-style repair on `blocks` in place: each id lint.idStyle (`style`) names a form for gets it, and each of the
 * doc's own #links and contents entries to the old id moves to the new one. { fixes: [{ rule, path, message }], renames: [{ from, to }], links }
 * with `links` how many addresses moved. Nothing under a regular expression, nor with id-style in `skip`.
 */
export function fixIdStyle(blocks, style, skip = new Set()) {
  const found = skip.has('id-style') ? [] : idRenames(blocks, style).filter((f) => f.to !== null);
  // A repeated id's links reach its first block only, so they move with that one.
  const to = new Map();
  for (const f of found) {
    f.block.id = f.to;
    if (!to.has(f.from)) to.set(f.from, f.to);
  }
  let links = 0;
  if (to.size) {
    for (const a of addresses(blocks)) {
      const next = a.href.startsWith('#') ? to.get(a.href.slice(1)) : undefined;
      if (next === undefined) continue;
      for (const set of a.sets) set(`#${next}`);
      links++;
    }
    eachBlock(blocks, (b) => {
      if (b.type !== 'toc' || !Array.isArray(b.items)) return;
      for (const item of b.items) if (isMap(item) && to.has(item.anchor)) (item.anchor = to.get(item.anchor)), links++;
    });
  }
  return { fixes: found.map((f) => ({ rule: 'id-style', path: f.path, message: `${f.from} -> ${f.to}` })), renames: [...to].map(([from, next]) => ({ from, to: next })), links };
}

// SPDX-License-Identifier: Apache-2.0
// `portable-doc types --usage`: which block types, inline marks and fields a folder of docs uses, in one pass.

import { blockSchema } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { shown } from './words.js';

const BLOCKS = blockSchema.definitions?.blocks ?? {};
const ALIASES = blockSchema.definitions?.aliases ?? {};
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The fields that hold inline nodes (and so marks), as the schema has them.
const INLINE_KEYS = ['content', 'text', 'value', 'code', 'items'];

/** A type name's current name: an alias (h2, bullet_list) gives the type it stands for. */
export const currentType = (type) => (Object.hasOwn(ALIASES, type) ? (ALIASES[type]['x-alias-of'] ?? type) : type);
const isBlockType = (type) => typeof type === 'string' && (Object.hasOwn(BLOCKS, type) || Object.hasOwn(ALIASES, type));
const isSet = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);
const markName = (m) => (typeof m === 'string' ? m : isMap(m) && typeof m.type === 'string' ? m.type : null);

/** `where` as a name to count: a type or type.field with its type's alias opened, or the name itself (a mark). */
export function whereKey(where) {
  const dot = where.indexOf('.');
  return dot === -1 ? currentType(where) : `${currentType(where.slice(0, dot))}${where.slice(dot)}`;
}

/** Each mark name on the inline nodes under `value`, not entering a nested block (eachBlock visits it). */
function eachMark(value, visit) {
  const stack = [value];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      for (const x of v) stack.push(x);
      continue;
    }
    if (!isMap(v) || isBlockType(v.type)) continue;
    if (Array.isArray(v.marks)) for (const m of v.marks) if (markName(m) !== null) visit(markName(m));
    for (const k of ['content', 'children']) if (Array.isArray(v[k])) stack.push(v[k]);
  }
}

/**
 * Counts over `docs` ([{ file, blocks }]): { blocks, marks, fields }, each a Map name → { count, files },
 * blocks' entries with aliases (old name → count); and `places`, each { file, path } that uses `where`.
 */
export function countUsage(docs, where) {
  const want = where === undefined ? null : whereKey(where);
  const counts = { blocks: new Map(), marks: new Map(), fields: new Map() };
  const places = [];
  const add = (kind, name, file, path) => {
    let e = counts[kind].get(name);
    if (!e) counts[kind].set(name, (e = { count: 0, files: new Set(), aliases: new Map() }));
    e.count++;
    e.files.add(file);
    if (name === want) places.push({ file, path });
    return e;
  };
  for (const { file, blocks } of docs) {
    eachBlock(blocks, (b, path) => {
      const type = currentType(b.type);
      const e = add('blocks', type, file, path);
      if (type !== b.type) e.aliases.set(b.type, (e.aliases.get(b.type) ?? 0) + 1);
      const required = new Set(BLOCKS[type]?.required ?? []);
      for (const [k, v] of Object.entries(b)) {
        if (k !== 'type' && !required.has(k) && isSet(v)) add('fields', `${type}.${k}`, file, `${path}/${k}`);
        if (INLINE_KEYS.includes(k) && Array.isArray(v)) eachMark(v, (m) => add('marks', m, file, path));
      }
    });
  }
  return { ...counts, places };
}

const byCount = (rows) => rows.sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
const rowsOf = (map, key) =>
  byCount([...map].map(([name, e]) => ({ name, count: e.count, docs: e.files.size, ...(e.aliases.size ? { aliases: Object.fromEntries(e.aliases) } : {}) }))).map(({ name, ...r }) => ({ [key]: name, ...r }));

/** The --json shape: { blocks: [{ type, count, docs, aliases? }], marks: [{ type, count, docs }], fields: [{ field, count, docs }] }. */
export const usageJson = (u) => ({ blocks: rowsOf(u.blocks, 'type'), marks: rowsOf(u.marks, 'type'), fields: rowsOf(u.fields, 'field') });

/** The spec's block types no doc uses, by name. */
export const unusedTypes = (u) => Object.keys(BLOCKS).sort().filter((type) => !u.blocks.has(type));

const docsWord = (n) => `${n} ${n === 1 ? 'doc' : 'docs'}`;
const aliasNote = (aliases) => `(${Object.entries(aliases).map(([old, n]) => `${n} as ${shown(old)}`).join(', ')})`;

function section(title, rows, key) {
  if (!rows.length) return `${title}:\n  none\n`;
  const cells = rows.map((r) => [shown(r[key]), `${r.count}`, docsWord(r.docs), r.aliases ? aliasNote(r.aliases) : '']);
  const widths = [0, 1, 2].map((i) => cells.reduce((w, c) => Math.max(w, c[i].length), 0));
  const line = (c) => `  ${c[0].padEnd(widths[0])}  ${c[1].padStart(widths[1])}  ${c[2].padEnd(widths[2])}  ${c[3]}`.trimEnd();
  return `${title}:\n${cells.map(line).join('\n')}\n`;
}

/** The text table: blocks, marks and fields, most used first, with the number of docs using each. */
export function usageText(u, docCount) {
  const json = usageJson(u);
  return `${section(`Block types in ${docsWord(docCount)}`, json.blocks, 'type')}\n${section('Marks', json.marks, 'type')}\n${section('Fields', json.fields, 'field')}`;
}

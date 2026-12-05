// SPDX-License-Identifier: Apache-2.0
// `types --usage`: which block types, inline marks and fields a folder of docs uses, how often and in how
// many docs, in one pass through the shared block walk; --where lists the blocks using one, --unused the
// spec types no doc uses.

import { blockSchema } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { docsAndNotes, isFolder } from './check.js';
import { loadDoc } from './load-doc.js';
import { jsonText } from './shared.js';

const BLOCKS = blockSchema.definitions?.blocks ?? {};
const ALIASES = blockSchema.definitions?.aliases ?? {};
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** A block type's current name: an alias (h2, quote…) gives the type it stands for. */
export const currentType = (type) => (Object.hasOwn(ALIASES, type) ? ALIASES[type]['x-alias-of'] : type);
const required = (type) => (Object.hasOwn(BLOCKS, type) ? BLOCKS[type].required ?? [] : []);
// A map with a string type and one of these keys is an inline node (text, strong, link…), not a table column or such.
const INLINE_KEYS = ['children', 'value', 'text', 'marks', 'href', 'target'];
const markName = (m) => (typeof m === 'string' ? m : isMap(m) && typeof m.type === 'string' ? m.type : undefined);

/** A tally: each name's count and the number of docs using it, a doc counted once. */
function tally() {
  const rows = new Map();
  return {
    rows,
    add(name, doc) {
      let row = rows.get(name);
      if (!row) rows.set(name, (row = { count: 0, docs: 0, last: -1 }));
      row.count += 1;
      if (row.last !== doc) (row.docs += 1), (row.last = doc);
      return row;
    },
  };
}

const sorted = (t, key) =>
  [...t.rows].sort((a, b) => b[1].count - a[1].count || (a[0] < b[0] ? -1 : 1)).map(([name, r]) => ({ [key]: name, count: r.count, docs: r.docs, ...(r.as ? { aliases: Object.fromEntries([...r.as].sort()) } : {}) }));

/**
 * Usage over `docs` ([{ file, blocks }]): { blocks, marks, fields } sorted by count, each row with the docs using it;
 * a block row also has tier, and aliases { h2: n } when some blocks used an old name. With `where` (a type, an alias,
 * type.field or a mark), `where` lists { file, path, type } of each block using it.
 */
export function usage(docs, { where } = {}) {
  const blocks = tally();
  const marks = tally();
  const fields = tally();
  const dot = where === undefined ? -1 : where.indexOf('.');
  const whereType = where === undefined ? undefined : currentType(dot < 0 ? where : where.slice(0, dot));
  const whereField = dot < 0 ? undefined : where.slice(dot + 1);
  const whereMark = where !== undefined && dot < 0 && !Object.hasOwn(BLOCKS, whereType) ? where : undefined;
  const found = [];
  docs.forEach(({ file, blocks: top }, doc) => {
    const seen = new Set();
    eachBlock(top, (b) => void seen.add(b));
    eachBlock(top, (b, path) => {
      const type = currentType(b.type);
      const row = blocks.add(type, doc);
      if (type !== b.type) (row.as ??= new Map()).set(b.type, (row.as.get(b.type) ?? 0) + 1);
      const need = required(type);
      for (const key of Object.keys(b)) if (key !== 'type' && !need.includes(key)) fields.add(`${type}.${key}`, doc);
      // The block's own inline nodes and marks; a nested block is walked as its own block.
      let hit = whereType === type && (whereField === undefined || Object.hasOwn(b, whereField));
      const stack = Object.entries(b).filter(([k]) => k !== 'type').map(([, v]) => v);
      while (stack.length) {
        const v = stack.pop();
        if (Array.isArray(v)) for (const x of v) stack.push(x);
        else if (isMap(v) && !seen.has(v)) {
          if (typeof v.type === 'string' && INLINE_KEYS.some((k) => Object.hasOwn(v, k))) {
            if (v.type !== 'text') marks.add(v.type, doc), (hit ||= v.type === whereMark);
            for (const m of Array.isArray(v.marks) ? v.marks : []) {
              const name = markName(m);
              if (name !== undefined) marks.add(name, doc), (hit ||= name === whereMark);
            }
          }
          for (const [k, x] of Object.entries(v)) if (k !== 'marks' && typeof x === 'object') stack.push(x);
        }
      }
      if (hit) found.push({ file, path, type: b.type });
    });
  });
  const out = { blocks: sorted(blocks, 'type').map((r) => ({ type: r.type, tier: BLOCKS[r.type]?.['x-tier'] ?? null, ...r })), marks: sorted(marks, 'type'), fields: sorted(fields, 'field') };
  return { ...out, unused: Object.keys(BLOCKS).filter((t) => !blocks.rows.has(t)).sort(), where: found };
}

const docsWord = (n) => `${n} doc${n === 1 ? '' : 's'}`;
const aliasNote = (as) => (as ? `(${Object.entries(as).map(([name, n]) => `${n} as ${name}`).join(', ')})` : '');
function table(rows) {
  if (!rows.length) return '  none';
  const widths = rows[0].map((_, i) => rows.reduce((w, r) => Math.max(w, r[i].length), 0));
  return rows.map((r) => `  ${r.map((cell, i) => (i === r.length - 1 ? cell : cell.padEnd(widths[i]))).join('  ')}`.trimEnd()).join('\n');
}

/** The usage as text: block types (an old name noted), marks, then fields, each with its count and docs. */
export function usageText(u) {
  const rows = (list, key) => table(list.map((r) => [r[key], String(r.count), docsWord(r.docs), aliasNote(r.aliases)]));
  return `Block types:\n${rows(u.blocks, 'type')}\n\nMarks:\n${rows(u.marks, 'type')}\n\nFields:\n${rows(u.fields, 'field')}\n`;
}

/** `types --usage [folder...]`: 0 counted, 1 nothing uses the --where name, 2 an unreadable doc. */
export async function usageCommand(names, opts, io) {
  const inputs = (names.length ? names : ['.']).flatMap((f) => (isFolder(f) ? docsAndNotes(f) : [f]));
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file: input.name, blocks: blocksOf(input.doc) });
  }
  const u = usage(docs, { where: opts.where });
  const { blocks, marks, fields } = u;
  if (opts.where !== undefined) {
    io.stdout(opts.json ? jsonText({ blocks, marks, fields, where: u.where }) : u.where.map((w) => `${w.file}  ${w.path}  ${w.type}\n`).join(''));
    if (!u.where.length) io.stderr(`portable-doc types: no doc uses ${opts.where}\n`);
  } else if (opts.unused) io.stdout(opts.json ? jsonText({ blocks, marks, fields, unused: u.unused }) : u.unused.map((t) => `${t}\n`).join(''));
  else io.stdout(opts.json ? jsonText({ blocks, marks, fields }) : usageText(u));
  return failed ? 2 : opts.where !== undefined && !u.where.length ? 1 : 0;
}

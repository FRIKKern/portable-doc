// SPDX-License-Identifier: Apache-2.0
// The table edits of `portable-doc table`, the MCP table tool and the playground's table grid: sort,
// transpose, add or remove a column, drop the empty rows. Nothing Node-only, so the playground bundles it.

import { shown } from './shown.js';

/** A table these edits cannot change, or a column it has not; its message says why. */
export class Refused extends Error {}

/** An inline list's words: text and code values, through marks and links. */
const textOf = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : Array.isArray(n.children) ? textOf(n.children) : '')).join('');
const rowCells = (row) => (Array.isArray(row) ? row : row.cells);

/** The 0-based column `word` names in projection `p`: a number from 1, else a head cell's text. */
function columnOf(p, word) {
  const width = p.rows[0].length;
  if (/^[1-9][0-9]*$/.test(word) && Number(word) <= width) return Number(word) - 1;
  const heads = (p.head ?? []).map((c) => textOf(c).trim());
  const exact = heads.indexOf(word.trim());
  if (exact >= 0) return exact;
  const loose = heads.flatMap((h, i) => (h.toLowerCase() === word.trim().toLowerCase() ? [i] : []));
  if (loose.length === 1) return loose[0];
  const has = heads.length ? `its columns are ${heads.map((h) => `"${shown(h)}"`).join(', ')}` : 'it has no head row';
  throw new Refused(`no column "${shown(word)}"; ${has}, or give a number from 1 to ${width}`);
}

/** The number a cell's text means as sort --numeric reads it (trimmed, finite), or null; the playground's chart grid reads values the same way. */
export function numberOf(text) {
  const n = String(text).trim() === '' ? NaN : Number(String(text).trim());
  return Number.isFinite(n) ? n : null;
}

/** Body row order for sort: stable, ties keep their order, and with --numeric cells that are not numbers go last. */
function sortOrder(cells, { desc, numeric }) {
  const dir = desc ? -1 : 1;
  const keys = cells.map((c) => {
    const text = textOf(c);
    return { text, n: numeric ? (numberOf(text) ?? NaN) : NaN };
  });
  const cmp = (a, b) => {
    if (!numeric) return (a.text < b.text ? -1 : a.text > b.text ? 1 : 0) * dir;
    const [fa, fb] = [Number.isFinite(a.n), Number.isFinite(b.n)];
    if (fa !== fb) return fa ? -1 : 1;
    return fa ? Math.sign(a.n - b.n) * dir : 0;
  };
  return keys.map((k, i) => i).sort((i, j) => cmp(keys[i], keys[j]));
}

/** `table` after `action`, or throws Refused; `t` is the table with an id, as the MCP table ops need one. */
function edit({ applyAction, mergeCells, project }, t, action, word, opts) {
  if (Array.isArray(t.spans) && t.spans.length) throw new Refused('it has merged cells (spans), which these edits would misplace');
  const p = project(t);
  if (!p) throw new Refused('it is not a grid these edits read: rows as wide as each other and the head, each cell inline content (edit it with set --block)');
  const width = p.rows[0].length;
  const step = (table, act) => applyAction(table, project(table).shape, act);
  const cols = Array.isArray(t.cols) ? t.cols : null;
  switch (action) {
    case 'sort': {
      const c = columnOf(p, word);
      return { table: { ...t, rows: sortOrder(p.rows.map((r) => r[c]), opts).map((i) => t.rows[i]) }, did: `sorted by column ${c + 1}` };
    }
    case 'transpose': {
      const grid = [...(p.head ? [t.head] : []), ...t.rows.map(rowCells)];
      const flipped = grid[0].map((_, j) => grid.map((r) => r[j]));
      const rest = { ...t };
      for (const k of ['head', 'headCol', 'cols']) delete rest[k];
      const out = t.headCol === true ? { ...rest, head: flipped[0], rows: flipped.slice(1) } : { ...rest, rows: flipped };
      if (p.head) out.headCol = true;
      if (!project(out)) throw new Refused('transposed, it would have no body row');
      return { table: out, did: 'transposed' };
    }
    case 'add-column': {
      if (!p.head) throw new Refused('it has no head row to hold the title');
      const at = opts.after === undefined ? width : columnOf(p, opts.after) + 1;
      let out = step(t, 'add-column');
      for (let k = width; k > at; k--) out = step(out, `left-column:${k}`);
      if (word !== '') out = mergeCells(out, project(out).shape, [{ area: 'head', row: 0, column: at, content: [{ type: 'text', value: word }] }]);
      if (cols && cols.length > at) out.cols = cols.toSpliced(at, 0, {});
      return { table: out, did: `added column ${at + 1}` };
    }
    case 'remove-column': {
      const c = columnOf(p, word);
      const out = step(t, `remove-column:${c}`);
      if (!out) throw new Refused('a table keeps at least one column');
      if (cols && cols.length > c) out.cols = cols.toSpliced(c, 1);
      return { table: out, did: `removed column ${c + 1}` };
    }
    case 'drop-empty-rows': {
      const empty = p.rows.flatMap((r, i) => (r.every((c) => textOf(c).trim() === '') ? [i] : []));
      if (empty.length === p.rows.length) throw new Refused('every body row is empty; remove the table instead');
      const out = empty.reduceRight((table, i) => step(table, `remove-row:${i}`), t);
      return { table: out, did: `dropped ${empty.length} empty row${empty.length === 1 ? '' : 's'}` };
    }
  }
}

/**
 * `block`, a table, after `action` (sort, transpose, add-column, remove-column, drop-empty-rows) with its
 * column or title `word` and `opts` ({ desc, numeric, after }): { table, did }, the table keeping its own id
 * (or none). Throws Refused for a column it has not or a table these edits cannot change. `ops` are the MCP
 * table ops (ops/table.js), which the caller loads: the cli imports them lazily, the playground bundles them.
 */
export function editTableWith(ops, block, action, word, opts) {
  // The MCP table ops address a table by its id, so one without gets a stand-in while it is edited.
  const done = edit(ops, { ...block, id: 'table' }, action, word, opts);
  if (Object.hasOwn(block, 'id')) done.table.id = block.id;
  else delete done.table.id;
  return done;
}

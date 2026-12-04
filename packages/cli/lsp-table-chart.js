// SPDX-License-Identifier: Apache-2.0
// Tables to charts and back in `portable-doc lsp`, as `portable-doc table to-chart / from-chart` turns them
// (table-chart.js). On the innermost table under the cursor, Make a chart; a table the chart cannot be made
// from (a cell that is not a number, no head row) gets it disabled, its reason saying why. On a chart, Show
// as table. Each is laid out as format writes it and offered only when the doc it gives validates; a doc
// over MAX_DOC_BYTES, or one a rewrite would change a value of, gets none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { chartToTable, tableToChart } from './table-chart.js';

// A sub-kind of the table refactors, so a client asking for those gets these too.
const KIND = 'refactor.rewrite.table.chart';
const TURNS = { table: ['Make a chart', tableToChart, 'chart'], chart: ['Show as table', chartToTable, 'table'] };

/** Make a chart or Show as table for `params` (an LSP codeAction request's) over `text`, on the innermost table or chart under the cursor. */
export function tableChartActions(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  let offset = offsetAt(text, starts, params.range?.start);
  while (offset < text.length && (text[offset] === ' ' || text[offset] === '\t')) offset++;
  const offsets = pointerOffsets(body);
  // Blocks come parent first, so the last table or chart holding the cursor is the innermost.
  let found = null;
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b, path) => {
    if (!Object.hasOwn(TURNS, b.type)) return;
    const pointer = docPointer(doc, path);
    const start = offsets.get(pointer);
    if (start === undefined || start + shift > offset || valueEnd(body, start) + shift < offset) return;
    found = { block: b, pointer, start };
  });
  if (!found) return [];
  const { block, pointer, start } = found;
  const [title, turn, gives] = TURNS[block.type];
  const turned = turn(block);
  if (turned.reason) return [{ title, kind: KIND, disabled: { reason: `Not a ${gives}: ${turned.reason}` } }];
  const next = turned[gives];
  const steps = pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  const copy = JSON.parse(body);
  steps.slice(0, -1).reduce((node, step) => node[step], copy)[steps.at(-1)] = next;
  if (!validate(copy).ok) return [];
  const at = start + shift;
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, at).line]))[0];
  const range = { start: positionAt(starts, at), end: positionAt(starts, valueEnd(body, start) + shift) };
  const newText = laidWith(next, '  ').trimEnd().replace(/\n/g, `\n${indent}`);
  return [{ title, kind: KIND, edit: { changes: { [params.textDocument.uri]: [{ range, newText }] } } }];
}

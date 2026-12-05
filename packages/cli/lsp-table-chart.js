// SPDX-License-Identifier: Apache-2.0
// Tables to charts and back in `portable-doc lsp`: on a table, Make a chart turns it into a chart block as
// table --to-chart does (table-chart.js); on a chart, Show as table turns it back. When the block cannot be
// converted (a cell that is not a number, say) the action is still listed, disabled, with the reason.
// Each is laid out as format writes it and offered only when the doc it gives validates; a doc over
// MAX_DOC_BYTES, or one a rewrite would change a value of, gets none.

import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { laidWith } from './format-indent.js';
import { lossyAt } from './json.js';
import { isRenderable } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { chartToTable, tableToChart } from './table-chart.js';

// Sub-kinds of the table refactors, so a client asking for those gets these too.
const KINDS = { table: 'refactor.rewrite.table.chart', chart: 'refactor.rewrite.chart.table' };
const TITLES = { table: 'Make a chart', chart: 'Show as table' };

/** Make a chart or Show as table for `params` (an LSP codeAction request's) over `text`, on the table or chart under the cursor. */
export function tableChartActions(text, params) {
  const only = params.context?.only;
  const wanted = (kind) => !only || only.some((k) => kind === k || kind.startsWith(`${k}.`));
  if (!wanted(KINDS.table) && !wanted(KINDS.chart)) return [];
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
    if (b.type !== 'table' && b.type !== 'chart') return;
    const pointer = docPointer(doc, path);
    const start = offsets.get(pointer);
    if (start !== undefined && start + shift <= offset && offset <= valueEnd(body, start) + shift) found = { block: b, pointer, start };
  });
  if (!found || !wanted(KINDS[found.block.type])) return [];
  const { block, pointer, start } = found;
  const [kind, title] = [KINDS[block.type], TITLES[block.type]];
  const made = block.type === 'table' ? tableToChart(block) : chartToTable(block);
  if (made.reason) return [{ title, kind, disabled: { reason: `Not converted: ${made.reason}` } }];
  const copy = JSON.parse(body);
  const steps = pointer.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  steps.slice(0, -1).reduce((node, step) => node[step], copy)[steps.at(-1)] = made.block;
  if (!validate(copy).ok) return [];
  const at = start + shift;
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, at).line]))[0];
  const range = { start: positionAt(starts, at), end: positionAt(starts, valueEnd(body, start) + shift) };
  const newText = laidWith(made.block, '  ').trimEnd().replace(/\n/g, `\n${indent}`);
  return [{ title, kind, edit: { changes: { [params.textDocument.uri]: [{ range, newText }] } } }];
}

// The playground's Check tab: validate, lint and the doc's own links in one list, the rows MCP check
// gives (packages/mcp/check-core.js, the same code bundled), each with the block a click selects and
// the top-level section it sits in, filterable by check and by rule. Plain functions, so tests run them in node.
import { toPlainText } from '@portable-doc/text';
import { eachBlock, isHeading, levelOf } from '../../packages/cli/block-walk.js';
import { checkRows } from '../../packages/mcp/check-core.js';
import { blocksOf } from './parse.js';

/** The checks the tab runs, in MCP check's order. */
export const CHECK_NAMES = ['validate', 'lint', 'links'];

const TOP = /^\/(?:blocks\/)?(\d+)(?=\/|$)/;

/**
 * The Check tab's rows for `doc` (a blocks array or { blocks }): { rows, counts, skipped }. Each row is
 * MCP check's { check, rule, path, message } plus `target`, the JSON pointer of its block in the doc as
 * written (/blocks/0, or /0 for a bare array), `section`, the words of the top-level heading it sits under, and `sectionAt`, that heading's index
 * (-1 before the first heading, -2 for the doc itself).
 */
export function checkTabOf(doc) {
  const { counts, problems, skipped } = checkRows(doc);
  const bare = Array.isArray(doc);
  const blocks = blocksOf(doc);
  // lint and links point at /blocks/N even in a bare array; validate points into the doc as written.
  const asWritten = (row) => (bare && row.check !== 'validate' && row.path.startsWith('/blocks') ? row.path.slice('/blocks'.length) : row.path);
  const paths = new Set();
  eachBlock(blocks, (_, at) => paths.add(bare ? at.slice('/blocks'.length) : at));
  const sections = sectionsOf(blocks);
  const rows = problems.map((row) => {
    const at = asWritten(row);
    const top = TOP.exec(at);
    let target = at;
    while (target !== '' && !paths.has(target)) target = target.slice(0, target.lastIndexOf('/'));
    if (target === '' && top) target = top[0];
    const { title, at: start } = top ? (sections[Number(top[1])] ?? DOC) : DOC;
    return { ...row, target, section: title, sectionAt: start };
  });
  return { rows, counts, skipped };
}

const DOC = { title: '(the doc)', at: -2 };

// Each top-level block's section, { title, at } with `at` the index of its heading: the words of the top-level heading before it, at the doc's top heading level.
function sectionsOf(blocks) {
  const heads = blocks.filter((b) => typeof b === 'object' && b !== null && typeof b.type === 'string' && isHeading(b));
  const tops = new Set(heads);
  const level = heads.reduce((min, b) => Math.min(min, levelOf(b)), Infinity);
  let now = { title: '(before the first heading)', at: -1 };
  return blocks.map((b, at) => {
    if (tops.has(b) && levelOf(b) === level) now = { title: toPlainText([b]).trim() || '(untitled heading)', at };
    return now;
  });
}

/** The rows `filter` keeps: { check, rule }, each null for all. */
export const filterRows = (rows, { check = null, rule = null } = {}) => rows.filter((r) => (check === null || r.check === check) && (rule === null || r.rule === rule));

/** Each rule among `rows` with its count, in first-seen order: [[rule, count]]. */
export function ruleCounts(rows) {
  const counts = new Map();
  for (const r of rows) counts.set(r.rule, (counts.get(r.rule) ?? 0) + 1);
  return [...counts];
}

/** `rows` grouped by section, sections in doc order, rows in list order within each: [{ section, at, rows }]. */
export function bySection(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (!groups.has(r.sectionAt)) groups.set(r.sectionAt, { section: r.section, at: r.sectionAt, rows: [] });
    groups.get(r.sectionAt).rows.push(r);
  }
  return [...groups.values()].sort((a, b) => a.at - b.at);
}

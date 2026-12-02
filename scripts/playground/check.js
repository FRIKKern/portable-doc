// The playground's Check tab: validate, lint and the doc's own links in one list, the rows the MCP
// check tool gives (its checkRows, from packages/mcp/check-rows.js, bundled as it is), each with the
// path a click selects and the top-level section it sits in, as `portable-doc stats --sections` cuts them.
import { checkRows } from '../../packages/mcp/check-rows.js';
import { sectionStats } from '../../packages/cli/section-stats.js';
import { blocksOf, prettyBytes } from './parse.js';
import { MAX_DOC_BYTES } from './share.js';

/** The checks the tab runs, in the order it lists their chips. */
export const CHECKS = ['validate', 'lint', 'links'];

/**
 * The Check tab's list for `doc`: { rows, sections, skipped }, or null for a doc whose laid-out JSON
 * (`bytes`) is over the playground's size limit. rows: [{ check, rule, path, message, jump, section }],
 * the first four as MCP check gives its problems; jump the path the editor selects (/N in a bare array),
 * section the index in sections ([{ heading, path }], heading null before the first) or -1 for the doc itself.
 * skipped: { check: why } for the checks a doc that does not validate skips, as MCP check names them.
 */
export function checkOf(doc, bytes = prettyBytes(doc, MAX_DOC_BYTES)) {
  if (bytes > MAX_DOC_BYTES) return null;
  const { valid, problems, skipped } = checkRows(doc, { run: CHECKS });
  const bare = Array.isArray(doc);
  const parts = valid ? sectionStats(blocksOf(doc)) : [];
  const starts = parts.map((p) => Number(p.path.slice('/blocks/'.length)));
  const rows = problems.map((p) => {
    // lint and links give /blocks/N in a bare array too; validate gives the array's own /N.
    const jump = bare && p.check !== 'validate' && p.path.startsWith('/blocks') ? p.path.slice('/blocks'.length) : p.path;
    const top = (bare ? /^\/(\d+)/ : /^\/blocks\/(\d+)/).exec(jump);
    const section = top ? starts.findLastIndex((at) => at <= Number(top[1])) : -1;
    return { ...p, jump, section };
  });
  return { rows, sections: parts.map((p) => ({ heading: p.heading, path: p.path })), skipped };
}

/** The rows the chips leave: those of a check in `checks` and a rule in `rules`, an empty set leaving all. */
export const filterRows = (rows, { checks = new Set(), rules = new Set() } = {}) =>
  rows.filter((r) => (checks.size === 0 || checks.has(r.check)) && (rules.size === 0 || rules.has(r.rule)));

/** Each rule in `rows` once, in the order first met: the rule chips. */
export const rulesOf = (rows) => [...new Set(rows.map((r) => r.rule))];

/** `rows` by section, in the doc's order, the doc itself first: [{ heading, path, rows }], empty groups left out. */
export function groupRows(rows, sections) {
  const groups = [{ heading: null, path: '', rows: [] }, ...sections.map((s) => ({ ...s, rows: [] }))];
  for (const r of rows) groups[r.section + 1].rows.push(r);
  return groups.filter((g) => g.rows.length);
}

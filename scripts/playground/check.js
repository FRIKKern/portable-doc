// The playground's Check tab: validate, lint and the doc's own links in one list, the rows MCP check
// gives (checkRows from packages/mcp/check-core.js, bundled, not copied), each in its top-level
// section, with the chips that filter them by check and by rule. No browser needed: tests call these.
import { checkRows, lintRows } from '../../packages/mcp/check-core.js';
import { sectionStats } from '../../packages/cli/section-stats.js';
import { blocksOf, prettyBytes } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** The checks the tab runs, in check's order. */
export const CHECKS = ['validate', 'lint', 'links'];

/**
 * MCP check's rows for `doc` (a blocks array or { blocks }): { rows, skipped }, each row
 * { check, rule, path, message, part, section }. path points into the doc as written (/blocks/3, or /3 for
 * a bare array), the block a click selects; part the index of its top-level section (-1 for the doc
 * itself) and section that section's heading (null for the intro, '' for the doc itself).
 * A doc whose blocks pass the editor's cap is not checked: { tooBig: true }. `lintOptions` are lint's, from the
 * Settings (settings.js lintOptionsOf), as MCP check takes them from its config.
 */
export function checkTabOf(doc, cap = MAX_DOC_BYTES, lintOptions = {}) {
  if (doc === undefined) return { rows: [], skipped: {} };
  const blocks = blocksOf(doc);
  if (overCap(prettyBytes(blocks, cap), cap)) return { tooBig: true };
  const { problems, skipped } = checkRows(doc, CHECKS, { lint: (d) => lintRows(d, lintOptions) });
  const bare = Array.isArray(doc);
  // Each top-level block's section, as stats --sections cuts the doc; a doc it cannot cut is one section.
  const partOf = [];
  const headings = [];
  try {
    for (const s of sectionStats(blocks, (part) => ({ count: part.length }))) {
      headings.push(s.heading);
      for (let i = 0; i < s.count; i++) partOf.push(headings.length - 1);
    }
  } catch {
    partOf.length = 0;
  }
  const rows = problems.map((p) => {
    // validate's paths point into the doc as given; lint's and links' into { blocks }.
    const path = bare && p.check !== 'validate' ? p.path.slice('/blocks'.length) : p.path;
    const top = bare || path.startsWith('/blocks/') ? path.split('/')[bare ? 1 : 2] : undefined;
    const part = partOf[Number(top)] ?? -1;
    return { ...p, path, part, section: part < 0 ? '' : headings[part] };
  });
  return { rows, skipped };
}

/** The chips: each check and each rule with how many rows it has, in the order they first show. */
export function chipsOf(rows) {
  const count = (key) => [...rows.reduce((m, r) => m.set(r[key], (m.get(r[key]) ?? 0) + 1), new Map())];
  return { checks: count('check'), rules: count('rule') };
}

/** The rows the chips leave: those of a chosen check (any, none chosen) and of a chosen rule (any, none chosen). */
export function filterRows(rows, { checks = [], rules = [] } = {}) {
  return rows.filter((r) => (checks.length === 0 || checks.includes(r.check)) && (rules.length === 0 || rules.includes(r.rule)));
}

/** The rows in sections, in doc order, each section's rows in check's order: [{ section, rows }]. */
export function groupRows(rows) {
  const groups = new Map();
  for (const r of [...rows].sort((a, b) => a.part - b.part)) {
    if (!groups.has(r.part)) groups.set(r.part, { section: r.section, rows: [] });
    groups.get(r.part).rows.push(r);
  }
  return [...groups.values()];
}

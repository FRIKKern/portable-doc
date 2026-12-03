// The playground's Check tab: validate, lint and the doc's own links in one list, the rows MCP check
// gives (checkRows from packages/mcp/check-core.js, bundled, not copied), each in its top-level
// section, with the chips that filter them by check and by rule, and which are new since the doc was opened
// (by check's fingerprint, packages/cli/check-fingerprint.js). No browser needed: tests call these.
import { checkRows, lintRows } from '../../packages/mcp/check-core.js';
import { sectionStats } from '../../packages/cli/section-stats.js';
import { fingerprintKeys } from '../../packages/cli/check-fingerprint.js';
import { asDoc } from '../../packages/cli/diff-core.js';
import { matchBlocks } from '../../packages/cli/diff-match.js';
import { citeRows } from './citations.js';
import { blocksOf, parseJson, prettyBytes } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** The checks the tab runs, in check's order. */
export const CHECKS = ['validate', 'lint', 'links'];

/**
 * MCP check's rows for `doc` (a blocks array or { blocks }): { rows, skipped }, each row
 * { check, rule, path, message, part, section }. path points into the doc as written (/blocks/3, or /3 for
 * a bare array), the block a click selects; part the index of its top-level section (-1 for the doc
 * itself) and section that section's heading (null for the intro, '' for the doc itself).
 * A doc whose blocks pass the editor's cap is not checked: { tooBig: true }. `lintOptions` are lint's, from the
 * Settings (settings.js lintOptionsOf), as MCP check takes them from its config. With the Citations setting on,
 * `cite` ({ style, references }, citations.js), each [@key] the references doc has not is a cite row too.
 */
export function checkTabOf(doc, cap = MAX_DOC_BYTES, lintOptions = {}, cite = null) {
  if (doc === undefined) return { rows: [], skipped: {} };
  const blocks = blocksOf(doc);
  if (overCap(prettyBytes(blocks, cap), cap)) return { tooBig: true };
  const { problems, skipped } = checkRows(doc, CHECKS, { lint: (d) => lintRows(d, lintOptions) });
  for (const row of citeRows(doc, cite)) problems.push(row);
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

/**
 * The rows the chips leave: those of a chosen check (any, none chosen) and of a chosen rule (any, none chosen);
 * with `fresh` (newRowsOf's set, when New only is on) only the rows in it.
 */
export function filterRows(rows, { checks = [], rules = [], fresh = null } = {}) {
  return rows.filter((r) => (checks.length === 0 || checks.includes(r.check)) && (rules.length === 0 || rules.includes(r.rule)) && (!fresh || fresh.has(r)));
}

// A row's path with its top-level block's index swapped by `swap` (null when that block has no partner), a path
// outside the blocks as it is: '#3/content/0', so a bare array's /3 and a doc's /blocks/3 compare alike.
function placed(path, bare, swap) {
  const top = (bare ? /^\/(\d+)(?=\/|$)/ : /^\/blocks\/(\d+)(?=\/|$)/).exec(path);
  if (!top) return path;
  const at = swap(Number(top[1]));
  return at === undefined ? null : `#${at}${path.slice(top[0].length)}`;
}

/**
 * The doc as it was opened, kept to tell new problems from old: `base` is its JSON (the text the Changes tab
 * compares against; null when it was not opened from anything). { blocks, prints }, prints check's fingerprint key
 * of each of its problems; null when there is nothing to compare with (not a doc, or over the cap).
 */
export function openedOf(base, lintOptions = {}, cite = null) {
  if (typeof base !== 'string') return null;
  const parsed = parseJson(base);
  const doc = parsed.ok ? asDoc(parsed.value) : null;
  if (!doc) return null;
  const found = checkTabOf(parsed.value, undefined, lintOptions, cite);
  if (found.tooBig) return null;
  const bare = Array.isArray(parsed.value);
  const rows = found.rows.map((r) => ({ ...r, path: placed(r.path, bare, (i) => i) }));
  return { blocks: doc.blocks, prints: new Set(fingerprintKeys(rows, () => '')) };
}

/**
 * Which of `rows` (checkTabOf(doc).rows) are new since `opened` (openedOf's): a Set of those rows. Each row's
 * block is taken back to where it was in the opened doc, by diff's block match (so a moved or edited block keeps
 * its old problems), and the row is new when check's fingerprint of it there is not among the opened doc's; a
 * row in a block added since is new. No opened doc marks none.
 */
export function newRowsOf(opened, doc, rows) {
  const now = opened && asDoc(doc);
  if (!now) return new Set();
  const back = new Map(matchBlocks(opened.blocks, now.blocks).map(([i, j]) => [j, i]));
  const bare = Array.isArray(doc);
  const paths = rows.map((r) => placed(r.path, bare, (j) => back.get(j)));
  const kept = rows.flatMap((r, k) => (paths[k] === null ? [] : [{ ...r, path: paths[k], k }]));
  const prints = fingerprintKeys(kept, () => '');
  const old = new Set(kept.filter((r, n) => opened.prints.has(prints[n])).map((r) => r.k));
  return new Set(rows.filter((r, k) => !old.has(k)));
}

/** The Check tab's title: the label, how many rows, and how many of them are new since the doc was opened. */
export const checkTitleOf = (label, found, fresh) =>
  found.tooBig ? label : `${label} (${found.rows.length}${fresh?.size ? `, ${fresh.size} new since opened` : ''})`;

/** The rows in sections, in doc order, each section's rows in check's order: [{ section, rows }]. */
export function groupRows(rows) {
  const groups = new Map();
  for (const r of [...rows].sort((a, b) => a.part - b.part)) {
    if (!groups.has(r.part)) groups.set(r.part, { section: r.section, rows: [] });
    groups.get(r.part).rows.push(r);
  }
  return [...groups.values()];
}

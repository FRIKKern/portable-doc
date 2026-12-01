// The playground's Lint tab: what a valid doc does that readers suffer from, nested blocks too,
// each with its fix and the JSON pointer of its block, as `portable-doc lint` lists them (the
// same lint(), from the CLI's browser-safe part).
import { lint } from '../../packages/cli/lint-core.js';
import { blocksOf } from './parse.js';

/** How many problems the tab lists; past it, like the Blocks tab, it only counts the rest. */
export const MAX_PROBLEMS = 1000;

/**
 * The problems in `doc` (a blocks array or { blocks }): { list: [{ rule, path, message }], more },
 * list capped at `cap`, more the count past it. Paths point into the doc as written: /blocks/0,
 * or /0 for a bare array.
 */
export function lintOf(doc, cap = MAX_PROBLEMS) {
  const all = lint(blocksOf(doc));
  const root = Array.isArray(doc) ? '' : '/blocks';
  const list = all.slice(0, cap).map((p) => ({ ...p, path: root + p.path.slice('/blocks'.length) }));
  return { list, more: all.length - list.length };
}

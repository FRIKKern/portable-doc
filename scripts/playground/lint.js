// The playground's Lint tab: what a doc does that the schema accepts but readers suffer from, each
// problem with its fix and the JSON pointer of its block, as `portable-doc lint` lists them (the
// same rules, from the CLI's browser-safe part).
import { lint } from '../../packages/cli/lint-core.js';
import { blocksOf } from './parse.js';

/**
 * The problems in `doc` (a blocks array or { blocks }): [{ rule, path, message }]. Paths point
 * into the doc as written: /blocks/0, or /0 for a bare array.
 */
export function lintOf(doc) {
  const root = Array.isArray(doc) ? '' : '/blocks';
  return lint(blocksOf(doc)).map((p) => ({ ...p, path: root + p.path.slice('/blocks'.length) }));
}

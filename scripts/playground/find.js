// The playground's Find pane: each block, nested ones too, whose plain text holds some words, as the
// MCP find tool lists them (the same find(), which walks blocks with the CLI's browser-safe part).
import { find } from '../../packages/mcp/find.js';
import { blocksOf } from './parse.js';

/**
 * The blocks in `doc` (a blocks array or { blocks }) holding `words`: { list: [{ id, type, path, snippet }], more },
 * at most find's MAX_MATCHES listed, more counting the rest. Blank words list nothing. Paths point into
 * the doc as written: /blocks/0, or /0 for a bare array.
 */
export function findIn(doc, words) {
  if (typeof words !== 'string' || words.trim() === '') return { list: [], more: 0 };
  const { matches, more = 0 } = find(blocksOf(doc), words);
  const root = Array.isArray(doc) ? '' : '/blocks';
  return { list: matches.map((m) => ({ ...m, path: root + m.path.slice('/blocks'.length) })), more };
}

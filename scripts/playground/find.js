// The playground's Find pane: each block, nested ones too, whose plain text holds some words,
// with a snippet and the JSON pointer of the block, as the MCP find tool lists them (the same find()).
import { find } from '../../packages/mcp/find.js';
import { blocksOf } from './parse.js';

/**
 * The blocks of `doc` (a blocks array or { blocks }) holding `words`: { list: [{ id, type, path, snippet }], more },
 * at most find's MAX_MATCHES, more the count past it. Blank words list nothing. Paths point into the doc
 * as written: /blocks/0, or /0 for a bare array.
 */
export function findIn(doc, words) {
  if (typeof words !== 'string' || words.trim() === '') return { list: [], more: 0 };
  let found;
  try {
    found = find(blocksOf(doc), words);
  } catch {
    return { list: [], more: 0 }; // a block plain text cannot read yet, while the JSON is being typed
  }
  const { matches, more = 0 } = found;
  const root = Array.isArray(doc) ? '' : '/blocks';
  const list = matches.map(({ id, type, path, snippet }) => ({ id, type, path: root + path.slice('/blocks'.length), snippet }));
  return { list, more };
}

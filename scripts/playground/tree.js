// The playground's Blocks tab: every block in a doc, nested ones too, with its type, id, block
// path and the start of its text, as `portable-doc tree` lists them (the same walk, eachBlock,
// from the CLI's browser-safe part).
import { toPlainText } from '@portable-doc/text';
import { eachBlock } from '../../packages/cli/block-walk.js';
import { blocksOf } from './parse.js';

/** How many blocks the tab lists; past it, like the Links pane, it only counts the rest. */
export const MAX_BLOCKS = 1000;
const TEXT = 40;

// `s` cut to TEXT UTF-16 units plus `…`, never splitting a surrogate pair, as the CLI's clip.
function clip(s) {
  const cut = s.slice(0, TEXT);
  if (cut === s) return s;
  const split = /[\ud800-\udbff]/.test(s[TEXT - 1]) && /[\udc00-\udfff]/.test(s[TEXT]);
  return `${split ? cut.slice(0, -1) : cut}…`;
}

/**
 * The blocks in `doc` (a blocks array or { blocks }): { rows: [{ type, id, path, depth, text }], more },
 * rows capped at `cap`, more the count past it; depth 1 for a top block. Paths point into the doc
 * as written: /blocks/0, or /0 for a bare array.
 */
export function treeOf(doc, cap = MAX_BLOCKS) {
  const root = Array.isArray(doc) ? '' : '/blocks';
  const all = [];
  eachBlock(blocksOf(doc), (b, path, depth) => all.push([b, path, depth]));
  const rows = all.slice(0, cap).map(([b, path, depth]) => {
    const text = toPlainText([b]).replace(/\s+/g, ' ').trim();
    return { type: b.type, id: typeof b.id === 'string' && b.id !== '' ? b.id : null, path: root + path.slice('/blocks'.length), depth: depth + 1, text: clip(text) };
  });
  return { rows, more: all.length - rows.length };
}

// The top-level heading each top-level block sits under, as find names it, so an agent goes from a hit to its section.
import { toPlainText } from '@portable-doc/text';
import { isHeading } from '../cli/block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// A heading's words on one line, or null when it has none or cannot be read.
function headingText(block) {
  try {
    return toPlainText([block]).replace(/\s+/g, ' ').trim() || null;
  } catch {
    return null;
  }
}

/**
 * For each top-level index of `blocks`, the nearest top-level heading at or before it as { id, path, text }:
 * id the heading's own id or null, path its /blocks/<n> (both take the section tool), text its words or null.
 * null before the first heading.
 */
export function headingsAbove(blocks) {
  let under = null;
  return blocks.map((b, i) => {
    if (isMap(b) && typeof b.type === 'string' && isHeading(b)) {
      under = { id: typeof b.id === 'string' && b.id !== '' ? b.id : null, path: `/blocks/${i}`, text: headingText(b) };
    }
    return under;
  });
}

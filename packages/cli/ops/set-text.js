// set-text { id, text }: the words of one heading, paragraph, blockquote (or its quote alias) or
// pullquote become one plain text node, as a patch-block of its content, so every other field
// (id, level, tone, attribution, ...) is kept and an agent rewording a block need not build inline nodes.
import { exactKeys, isString, refusal } from './terms.js';
import { blocksWithId } from './tree.js';

const TEXT_BLOCKS = ['heading', 'paragraph', 'blockquote', 'quote', 'pullquote'];
const fail = (code, target) => ({ ok: false, error: refusal(code, target, 'set-text') });
const invalid = (op) => ({ ok: false, error: { code: 'invalid_op', op } });

export function lowerSetText(blocks, op) {
  const { id, text } = op;
  if (!exactKeys(op, ['op', 'id', 'text']) || !isString(id) || id === '' || !isString(text)) return invalid(op);
  const found = blocksWithId(blocks, id);
  if (found.length === 0) return fail('block_not_found', id);
  if (found.length > 1) return fail('duplicate_id', id);
  if (!TEXT_BLOCKS.includes(found[0].type)) return fail('type_mismatch', id);
  return { ok: true, value: { op: 'patch-block', id, patch: { content: [{ type: 'text', value: text }] } } };
}

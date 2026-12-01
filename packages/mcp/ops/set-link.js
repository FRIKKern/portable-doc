// set-link { id, from, to }: every address equal to `from` in one block, its inline content and the
// blocks inside it, pointed at `to`, as one replace-block of the rewritten copy. It finds addresses
// as the links tool lists them (link marks, link nodes, an action's href, an image's src), so a dead
// address the links tool found is fixed with one op.
import { addresses } from '../../cli/link-list.js';
import { exactKeys, isString, refusal, same } from './terms.js';
import { blocksWithId } from './tree.js';

const fail = (code, target) => ({ ok: false, error: refusal(code, target, 'set-link') });
const invalid = (op) => ({ ok: false, error: { code: 'invalid_op', op } });

export function lowerSetLink(blocks, op) {
  const { id, from, to } = op;
  if (!exactKeys(op, ['op', 'id', 'from', 'to']) || !isString(id) || id === '' || !isString(from) || !isString(to)) return invalid(op);
  const found = blocksWithId(blocks, id);
  if (found.length === 0) return fail('block_not_found', id);
  if (found.length > 1) return fail('duplicate_id', id);
  const copy = structuredClone(found[0]);
  const hits = addresses([copy]).filter((a) => a.href === from);
  for (const hit of hits) for (const set of hit.sets) set(to);
  // A bare 'link' mark has no address to write: a block whose only hits are such marks is unchanged.
  if (hits.length === 0 || (from !== to && same(copy, found[0]))) return invalid(op);
  return { ok: true, value: { op: 'replace-block', id, block: copy } };
}

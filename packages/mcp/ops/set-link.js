// set-link { id, from, to }: every address equal to `from` in one block, its inline content and the
// blocks inside it, pointed at `to`, as one replace-block of the rewritten copy. It finds addresses
// as the links tool lists them (link marks, link nodes, an action's href, an image's src), so a dead
// address the links tool found is fixed with one op. A refusal says why in `reason`, and a `from`
// the block does not hold lists the `addresses` it does, so the caller can fix the op from the reply.
import { addresses } from '../../cli/link-list.js';
import { safeUrl } from '../../text/util.js';
import { exactKeys, isString, refusal, same } from './terms.js';
import { blocksWithId } from './tree.js';

const MAX_LISTED = 20;
const fail = (code, target) => ({ ok: false, error: refusal(code, target, 'set-link') });
const invalid = (op, reason, extra = {}) => ({ ok: false, error: { code: 'invalid_op', op, reason, ...extra } });

// The first field of the op that has the wrong shape, named, or null when every field is right.
function badField(op) {
  if (!exactKeys(op, ['op', 'id', 'from', 'to'])) return 'set-link takes exactly the fields op, id, from and to';
  if (!isString(op.id) || op.id === '') return 'id must be a non-empty string';
  if (!isString(op.from)) return 'from must be a string';
  return isString(op.to) ? null : 'to must be a string';
}

export function lowerSetLink(blocks, op) {
  const { id, from, to } = op;
  const bad = badField(op);
  if (bad !== null) return invalid(op, bad);
  // The renderer and the text writers drop an address safeUrl refuses and link to nothing.
  if (safeUrl(to) === null) return invalid(op, `to ${JSON.stringify(to)} is not an address the renderer writes: use http(s), mailto, tel, /path, #anchor, ?query, ./ or ../`);
  const found = blocksWithId(blocks, id);
  if (found.length === 0) return fail('block_not_found', id);
  if (found.length > 1) return fail('duplicate_id', id);
  const copy = structuredClone(found[0]);
  const held = addresses([copy]);
  const hits = held.filter((a) => a.href === from);
  if (hits.length === 0) {
    const listed = [...new Set(held.map((a) => a.href))].slice(0, MAX_LISTED);
    return invalid(op, `block ${JSON.stringify(id)} holds no address equal to from ${JSON.stringify(from)}`, { addresses: listed });
  }
  for (const hit of hits) for (const set of hit.sets) set(to);
  // A bare 'link' mark has no address to write: a block whose only hits are such marks is unchanged.
  if (from !== to && same(copy, found[0])) return invalid(op, `the links to ${JSON.stringify(from)} in block ${JSON.stringify(id)} have no address field to rewrite`);
  return { ok: true, value: { op: 'replace-block', id, block: copy } };
}

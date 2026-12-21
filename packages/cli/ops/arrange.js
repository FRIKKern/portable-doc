// The four arrangement verbs of seam 2, place, relate, unrelate and pin-frame, each acting on one
// section's layout. A port of Barkpark's Patch.Arrange (api/lib/barkpark/portable_doc/patch/arrange.ex),
// the source of their semantics until the flip (Z9), pinned by its op goldens.
//
// | op        | keys                                                                                     |
// | place     | section, frame, id, area (null takes the place out), optional z, focal (null takes them out), derived (the boxes of a derived frame) |
// | relate    | section, relation, optional at (default: the end)                                        |
// | unrelate  | section, index                                                                           |
// | pin-frame | section, frame, pin ({ by, reason }, or null to unpin), optional places                  |
//
// place on a derived frame writes derived as the frame's places first, so the frame is pinned and
// nothing jumps; pin-frame with pin: null takes the places out too, so the frame is derived again.
// section names the section at any depth. Refusals, in Patch's shapes: no section string, a place
// without a string id, or a pin that is neither an object nor null is invalid_op; no block section is
// block_not_found; every other refusal (no layout, no such frame, a derived frame without its boxes, an
// index outside the list, no relation list, or a result with a seam 1 finding the section did not have,
// seam1.js) is constraint with Barkpark's message.
import { ABSENT, fetch, isInteger, str, without } from './js.js';
import { isPinned, newFindings } from './seam1.js';
import { get, isMap, isString, refusal } from './terms.js';
import { transform } from './tree.js';

export const ARRANGE_VERBS = ['place', 'relate', 'unrelate', 'pin-frame'];

const ok = (value) => ({ ok: true, value });
const invalid = (op) => ({ ok: false, error: { code: 'invalid_op', op } });
const refuse = (verb, message) => ({ ok: false, error: refusal('constraint', message, verb) });

/** Apply one arrangement op to a block list. */
export function arrange(blocks, op) {
  const verb = op.op;
  const section = get(op, 'section');
  if (!isString(section)) return invalid(op);
  const r = transform(blocks, section, (target) => {
    const next = arrangeSection(target, verb, op);
    return next.ok ? { list: [next.value], flag: false } : { list: [target], flag: next };
  });
  if (!r) return { ok: false, error: refusal('block_not_found', section, verb) };
  return r.flag || ok(r.list);
}

function arrangeSection(section, verb, op) {
  const layout = get(section, 'layout');
  if (!isMap(layout)) return refuse(verb, 'the section has no layout to arrange');
  const r = VERBS[verb](layout, op);
  if (!r.ok) return r;
  const next = { ...section, layout: r.value };
  const [fault] = newFindings(section, next);
  return fault ? refuse(verb, `${verb} would break seam 1: ${fault.message}`) : ok(next);
}

const VERBS = {
  place(layout, op) {
    const found = frameOf(layout, op, 'place');
    if (!found.ok) return found;
    const id = get(op, 'id');
    if (!isString(id)) return invalid(op);
    const { name, frame } = found;
    const area = fetch(op, 'area');
    if (isPinned(frame)) {
      if (area !== null) return ok(putFrame(layout, name, { ...frame, places: write(frame.places, id, op) }));
      if (!isMap(get(frame.places, id))) return refuse('place', `${id} has no place in ${name} to take out`);
      return ok(putFrame(layout, name, { ...frame, places: without(frame.places, id) }));
    }
    const derived = get(op, 'derived');
    if (!isMap(derived)) return refuse('place', `${name} is derived: place needs its boxes`);
    if (area === null) return refuse('place', `${name} is derived: it has no place to take out`);
    return ok(putFrame(layout, name, { ...frame, places: write(derived, id, op) }));
  },

  relate(layout, op) {
    const list = get(layout, 'relations');
    if (!Array.isArray(list)) return refuse('relate', 'the section has no relation list');
    const given = fetch(op, 'at');
    const at = given === ABSENT || given === null ? list.length : given;
    if (!(isInteger(at) && at >= 0 && at <= list.length)) {
      return refuse('relate', `${str(at)} is not a place in the relation list (0..${list.length})`);
    }
    return ok({ ...layout, relations: list.toSpliced(at, 0, get(op, 'relation')) });
  },

  unrelate(layout, op) {
    const list = get(layout, 'relations');
    if (!Array.isArray(list)) return refuse('unrelate', 'the section has no relation list');
    const index = fetch(op, 'index');
    if (!(isInteger(index) && index >= 0 && index < list.length)) {
      return refuse('unrelate', `${str(index)} is not a relation of this section (0..${list.length - 1})`);
    }
    return ok({ ...layout, relations: list.toSpliced(index, 1) });
  },

  'pin-frame'(layout, op) {
    const found = frameOf(layout, op, 'pin-frame');
    if (!found.ok) return found;
    const pin = fetch(op, 'pin');
    if (pin !== null && !isMap(pin)) return invalid(op);
    const { name, frame } = found;
    const given = fetch(op, 'places');
    const places = given !== ABSENT ? given : pin === null ? null : fetch(frame, 'places');
    if (places === ABSENT) return refuse('pin-frame', `${name} is derived: pinning it needs its boxes`);
    const bare = without(without(frame, 'pin'), 'places');
    return ok(putFrame(layout, name, { ...bare, ...(pin !== null ? { pin } : {}), ...(places !== null ? { places } : {}) }));
  },
};

function frameOf(layout, op, verb) {
  const name = get(op, 'frame');
  const frames = get(layout, 'frames');
  const frame = isMap(frames) && isString(name) ? get(frames, name) : null;
  return isMap(frame) ? { ok: true, name, frame } : refuse(verb, `${str(fetch(op, 'frame'))} is not a frame of this section`);
}

const putFrame = (layout, name, frame) => ({ ...layout, frames: { ...layout.frames, [name]: frame } });

// One place, keeping the fields the op leaves out. An absent z keeps the old one, a null one drops
// it; focal: null drops the focal. An absent area is written absent, as JSON drops an undefined one.
function write(places, id, op) {
  const old = isMap(get(places, id)) ? places[id] : {};
  const givenZ = fetch(op, 'z');
  const z = givenZ !== ABSENT ? givenZ : fetch(old, 'z');
  const focal = fetch(op, 'focal');
  let rest = without(without(old, 'area'), 'z');
  if (focal === null) rest = without(rest, 'focal');
  else if (focal !== ABSENT) rest = { ...rest, focal };
  const area = fetch(op, 'area');
  const place = { ...rest, ...(area !== ABSENT ? { area } : {}), ...(z !== ABSENT && z !== null ? { z } : {}) };
  return { ...places, [id]: place };
}

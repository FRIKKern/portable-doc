// The findings seam 1 reports for one section's place layout, ported from Barkpark's Patch.Seam1
// (api/lib/barkpark/portable_doc/patch/seam1.ex), so the arrangement verbs (arrange.js) refuse what
// Barkpark refuses: an op that adds a finding the section did not already have. This is the verbs'
// gate, not the format's validator. A finding is { code, path, message }.
import { byBytes, fetch, isInteger, isWhole, str } from './js.js';
import { get, isMap, isString } from './terms.js';

const FRAMES = ['wide', 'compact'];
const RESERVED = ['page', 'mail', 'cell'];
const EDGES = ['top', 'bottom', 'left', 'right'];
const TOKEN = /^token:[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

const f = (code, path, message) => ({ code, path, message });

/** Whether a frame is pinned: it has a places object (seam 1 rule 3). */
export const isPinned = (frame) => isMap(get(frame, 'places'));

/** Every way the section's place layout breaks seam 1; [] means it holds. */
export function findings(section) {
  if (!isMap(section)) return [f('section', '', 'a section is an object')];
  const blocks = get(section, 'blocks');
  return [
    ...(get(section, 'type') === 'section' ? [] : [f('section-type', 'type', 'type is "section"')]),
    ...(Array.isArray(blocks) ? [] : [f('blocks', 'blocks', 'blocks is a list')]),
    ...layout(get(section, 'layout'), ids(blocks)),
  ];
}

/** The findings `next` has that `before` did not, by code and path. */
export function newFindings(before, next) {
  const key = (x) => JSON.stringify([x.code, x.path]);
  const seen = new Set(findings(before).map(key));
  return findings(next).filter((x) => !seen.has(key(x)));
}

function ids(blocks) {
  const out = new Set();
  if (Array.isArray(blocks)) for (const b of blocks) if (isMap(b) && Object.hasOwn(b, 'id')) out.add(b.id);
  return out;
}

const sortedKeys = (map) => Object.keys(map).sort(byBytes);

function layout(value, children) {
  if (!isMap(value)) return [f('layout', 'layout', 'layout is an object')];
  return [
    ...(get(value, 'mode') === 'place' ? [] : [f('mode', 'layout.mode', 'mode is "place"')]),
    ...grid(get(value, 'grid')),
    ...frames(get(value, 'frames'), children),
    ...relations(get(value, 'relations'), children),
  ];
}

function grid(value) {
  if (!isMap(value)) return [f('grid', 'layout.grid', 'grid has row and gap')];
  return ['row', 'gap']
    .filter((key) => !(isString(get(value, key)) && TOKEN.test(value[key])))
    .map((key) => f('grid-token', `layout.grid.${key}`, `${key} is a token name such as "token:${key}.m", never a value`));
}

function frames(all, children) {
  if (!isMap(all)) return [f('frames', 'layout.frames', 'frames is an object keyed by frame name')];
  const names = sortedKeys(all);
  const refs = names.filter((name) => isMap(all[name]) && all[name].ref === true).length;
  return [
    ...(refs === 1 ? [] : [f('ref', 'layout.frames', `exactly one frame has ref: true, found ${refs}`)]),
    ...names.flatMap((name) => frame(name, all[name], children)),
  ];
}

function frame(name, value, children) {
  const at = `layout.frames.${name}`;
  const named = RESERVED.includes(name)
    ? [f('frame-reserved', at, `${name} is a reserved frame name, not in use in v1`)]
    : FRAMES.includes(name)
      ? []
      : [f('frame-name', at, `${name} is not a frame name (wide, compact)`)];
  return [...named, ...frameBody(value, at, children)];
}

function frameBody(value, at, children) {
  if (!isMap(value)) return [f('frame', at, 'a frame is an object')];
  const cols = get(value, 'cols');
  const out = [
    ...(isWhole(cols) ? [] : [f('cols', `${at}.cols`, 'cols is an integer >= 1')]),
    ...(Object.hasOwn(value, 'ref') && typeof value.ref !== 'boolean' ? [f('ref', `${at}.ref`, 'ref is true or false')] : []),
    ...(Object.hasOwn(value, 'pin') && !isPin(value.pin) ? [f('pin', `${at}.pin`, 'pin is { by, reason }')] : []),
  ];
  const places = fetch(value, 'places');
  if (isMap(places)) return [...out, ...sortedKeys(places).flatMap((id) => place(places[id], id, cols, children, `${at}.places.${id}`))];
  return Object.hasOwn(value, 'places') ? [...out, f('places', `${at}.places`, 'places is keyed by block id')] : out;
}

const isPin = (pin) => isMap(pin) && isString(get(pin, 'by')) && isString(get(pin, 'reason'));

function place(value, id, cols, children, at) {
  const orphan = children.has(id) ? [] : [f('place-orphan', at, `${id} is not a child of this section`)];
  if (!isMap(value)) return [...orphan, f('place', at, 'a place is { area, z?, focal? }')];
  return [
    ...orphan,
    ...area(get(value, 'area'), cols, `${at}.area`),
    ...(Object.hasOwn(value, 'z') && !isInteger(value.z) ? [f('z', `${at}.z`, 'z is an integer')] : []),
    ...(Object.hasOwn(value, 'focal') && !isFocal(value.focal) ? [f('focal', `${at}.focal`, 'focal is [x, y], each in 0..1')] : []),
  ];
}

function area(value, cols, at) {
  if (!(Array.isArray(value) && value.length === 4 && value.every(isWhole))) {
    return [f('area', at, 'area is 4 integers >= 1: [rowStart, colStart, rowEnd, colEnd]')];
  }
  const [r0, c0, r1, c1] = value;
  return [
    ...(r0 >= r1 ? [f('area-rows', at, `rowStart ${str(r0)} is not before rowEnd ${str(r1)}`)] : []),
    ...(c0 >= c1 ? [f('area-cols', at, `colStart ${str(c0)} is not before colEnd ${str(c1)}`)] : []),
    ...(isWhole(cols) && c1 > cols + 1 ? [f('area-width', at, `colEnd ${str(c1)} is past the last line ${str(cols + 1)}`)] : []),
  ];
}

const isFocal = (v) => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && x >= 0 && x <= 1);

function relations(list, children) {
  if (!Array.isArray(list)) return [f('relations', 'layout.relations', 'relations is a list')];
  return list.flatMap((r, k) => relation(r, children, `layout.relations.${k}`));
}

function relation(r, children, at) {
  if (!isMap(r)) return [f('relation', at, 'a relation is an object')];
  const rel = get(r, 'rel');
  if (rel === 'lead') {
    const block = get(r, 'block');
    return isString(block) ? child(block, children, `${at}.block`) : [f('lead', at, 'lead names one block')];
  }
  if (rel === 'align') {
    const blocks = get(r, 'blocks');
    return [
      ...(Array.isArray(blocks) && blocks.length >= 2
        ? blocks.flatMap((id, j) => child(id, children, `${at}.blocks.${j}`))
        : [f('align-blocks', `${at}.blocks`, 'align names 2+ blocks')]),
      ...(EDGES.includes(get(r, 'edge')) ? [] : [f('align-edge', `${at}.edge`, 'align has an edge: top, bottom, left or right')]),
    ];
  }
  return [f('rel', `${at}.rel`, `${str(fetch(r, 'rel'))} is not in the v1 vocabulary (lead, align)`)];
}

const child = (id, children, at) => (isString(id) && children.has(id) ? [] : [f('relation-block', at, `${str(id)} is not a child of this section`)]);

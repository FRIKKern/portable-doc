// SPDX-License-Identifier: Apache-2.0
// The move_section MCP tool. tools.js lists this file as the tool move_section, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { anchors } from '../../cli/anchors.js';
import { eachBlock, isHeading, outline } from '../../cli/commands/outline.js';
import { fragment, isRelative, target } from '../../cli/commands/links.js';
import { addresses } from '../../cli/link-list.js';
import { closest } from '../../cli/shared.js';
import { pathHref } from '../../cli/wikilink-links.js';
import { isName, named } from '../graph.js';
import { clip, missed, place, pointerOf, section } from '../../cli/doc-section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_MOVE_DOCS = 1;
export const MAX_MOVE_DOCS = 200;

export const order = 247;
export const help = 'move one section to another of the docs sent and rewrite every #link to it';
export const flow = 'move_section.js: section.js cut ─► ids renamed as concat ─► #links rewritten on copies ─► { docs, renamed, relinked }';
export const readme = `| \`move_section\` | \`docs\` (${MIN_MOVE_DOCS} to ${MAX_MOVE_DOCS} entries \`{ name, doc }\`, \`name\` a relative \`.json\` path), \`from\` (one name), \`section\` (a heading's id, anchor or \`/blocks/<n>\`, as \`section\` takes it), \`to\` (a name; a new one adds a doc), optional \`after\` (an id, anchor or pointer in \`to\`) or \`at: "end"\` (the default) | \`{ docs: [{ name, doc }], renamed: [{ from, to, path }], relinked: [{ name, path, from, to }] }\`, on copies and never on disk: the heading and the blocks \`section\` gives cut from \`from\` and placed in \`to\` after the section or block \`after\` names, else at its end; each moved id \`to\` already uses becomes \`id-2\`, \`id-3\`, as \`concat\` renames it (\`path\` the pointer of the new id in \`to\`); every \`#anchor\` link in \`from\` and every \`from.json#anchor\` link in the other docs to a moved heading or block becomes \`to.json#anchor\` (relative to the linking doc, \`#anchor\` inside \`to\`), a heading anchor the move changes is followed, and the moved blocks' own links still name what they named; \`relinked\` lists each, \`path\` its block's pointer; an unknown \`from\`, \`section\` or \`after\` is \`InvalidParams\` naming the closest; a doc that would not validate after the move is a tool error with its \`errors\`, and nothing is moved |`;

const quoted = (s) => JSON.stringify(clip(s));
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const key = (doc, anchor) => `${doc}\u0000${anchor}`;

export const schema = {
  annotations: LOCAL,
  description:
    `Move one section of a PortableDoc to another, among ${MIN_MOVE_DOCS} to ${MAX_MOVE_DOCS} docs sent as { name, doc } (name a relative .json path such as guide/install.json), without touching disk. ` +
    'section names the heading as the section tool takes it (its id, its anchor such as #install, or /blocks/<n>); it and the blocks after it up to the next heading of its level or higher are cut from from and placed in to (a new name adds a doc), after the section or block after names, else at the end. ' +
    'A moved id that to already uses is renamed id-2, id-3 as concat does. Every #anchor link in from and every from.json#anchor link in the other docs to a moved heading or block becomes to.json#anchor, relative to the linking doc; the moved blocks\' own links still name what they named. ' +
    'Gives { docs: [{ name, doc }], renamed: [{ from, to, path }], relinked: [{ name, path, from, to }] }, path JSON pointers. An unknown from, section or after is InvalidParams naming the closest; a doc that would not validate after the move is a tool error with its errors.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_MOVE_DOCS,
        maxItems: MAX_MOVE_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: 'The doc\'s relative file name, such as guide/setup.json; links resolve against it' }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'The doc the section leaves, the one it joins if it exists, and every doc that may link to it, in order',
      },
      from: { type: 'string', minLength: 1, description: 'The name of the doc that holds the section' },
      section: { type: 'string', minLength: 1, description: "The section's heading: its id, its anchor such as #install, or its JSON pointer such as /blocks/3" },
      to: { type: 'string', minLength: 1, description: 'The name of the doc it moves to; a name no doc has adds a new doc' },
      after: { type: 'string', minLength: 1, description: 'A heading or block in to (id, anchor or pointer): the section is placed after its section, or after the block' },
      at: { type: 'string', enum: ['end'], description: 'end places the section after the last block of to, as when neither is given' },
    },
    required: ['docs', 'from', 'section', 'to'],
    additionalProperties: false,
  },
};

/** Each heading and each id under `blocks`: [{ obj, anchor }] for the headings in order, and the set of ids. */
function marks(blocks) {
  const heads = [];
  const ids = new Set();
  eachBlock(blocks, (b) => {
    if (isHeading(b)) heads.push(b);
    if (typeof b.id === 'string' && b.id !== '') ids.add(b.id);
  });
  const names = anchors(outline(blocks));
  return { heads: heads.map((obj, i) => ({ obj, anchor: names[i] })), ids };
}

/** InvalidParams for `wanted`, a name in `blocks` that names nothing there, with the closest anchor or id. */
function unknown(what, wanted, doc, blocks) {
  const { heads, ids } = marks(blocks);
  const near = closest(wanted.replace(/^#/, ''), [...heads.map((h) => h.anchor), ...ids]);
  return bad(`${what} ${quoted(wanted)} names nothing in ${quoted(doc)}${near === undefined ? '' : `; did you mean ${quoted(`#${near}`)}?`}`);
}

/** The address of `dest` from the doc named `from`: ./name in its folder, ../name above it. */
function hrefTo(from, dest) {
  const bare = pathHref(path.posix.relative(path.posix.dirname(from), dest).split('/'));
  return bare.startsWith('../') ? bare : `./${bare}`;
}

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_MOVE_DOCS || docs.length > MAX_MOVE_DOCS) throw bad(`docs must be an array of ${MIN_MOVE_DOCS} to ${MAX_MOVE_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const k of Object.keys(entry)) if (k !== 'name' && k !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(k)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const from = named(names, args.from, 'from');
  if (typeof args.to !== 'string' || !isName(args.to)) throw bad(`to ${typeof args.to === 'string' ? quoted(args.to) : 'must be a string and'} is not a relative .json path such as guide/install.json`);
  const to = args.to;
  if (to === from) throw bad(`to ${quoted(to)} is the doc the section is in; give another doc`);
  if (typeof args.section !== 'string' || args.section === '') throw bad('section must be a heading id, anchor or JSON pointer such as /blocks/3');
  const hasAfter = Object.hasOwn(args, 'after');
  const hasAt = Object.hasOwn(args, 'at');
  if (hasAt && args.at !== 'end') throw bad('at must be "end"');
  if (hasAfter && hasAt) throw bad('after and at cannot be used together');
  if (hasAfter && (typeof args.after !== 'string' || args.after === '')) throw bad('after must be an id, anchor or JSON pointer in to');

  const copies = new Map(docs.map(({ name, doc }) => [name, structuredClone(doc)]));
  const added = !copies.has(to);
  if (added) copies.set(to, { blocks: [] });
  const src = blocksOf(copies.get(from));
  const dst = blocksOf(copies.get(to));

  const got = section(src, args.section);
  if (!got.ok) throw got.type === undefined ? unknown('section', args.section, from, src) : bad(missed(args.section, got.type));
  let into = { list: dst, parent: '/blocks', at: dst.length };
  if (hasAfter) {
    const spot = place(dst, pointerOf(dst, args.after));
    if (!spot) throw unknown('after', args.after, to, dst);
    const own = isHeading(spot.list[spot.from]) ? section(dst, `${spot.parent}/${spot.from}`) : null;
    into = { list: spot.list, parent: spot.parent, at: own?.ok ? own.value.to : spot.from + 1 };
  }

  // Each heading's anchor and each id before the move, by block, to follow them after it.
  const before = [from, to].map((name) => ({ name, ...marks(blocksOf(copies.get(name))) }));
  const cut = place(src, `${got.value.parent}/${got.value.from}`).list.splice(got.value.from, got.value.to - got.value.from);
  // A loop, not a spread into splice: a long section would overflow the call's arguments.
  const rest = into.list.splice(into.at);
  for (const b of cut) into.list.push(b);
  for (const b of rest) into.list.push(b);
  const moved = new Set();
  eachBlock(cut, (b) => moved.add(b));

  // A moved id that a block of to already uses becomes id-2, id-3: the first not used anywhere in to.
  const taken = new Set();
  const seen = new Set();
  eachBlock(dst, (b) => {
    if (typeof b.id !== 'string' || b.id === '') return;
    taken.add(b.id);
    if (!moved.has(b)) seen.add(b.id);
  });
  const renamed = [];
  const oldId = new Map();
  eachBlock(dst, (b, at) => {
    if (!moved.has(b) || typeof b.id !== 'string' || b.id === '') return;
    oldId.set(b, b.id);
    if (!seen.has(b.id)) return void seen.add(b.id);
    let n = 2;
    while (taken.has(`${b.id}-${n}`)) n++;
    const next = `${b.id}-${n}`;
    renamed.push({ from: b.id, to: next, path: `${at}/id` });
    taken.add(next);
    seen.add(next);
    b.id = next;
  });

  // Where each old #anchor of from and to now is: a moved or shifted heading anchor (unless an id of that doc,
  // which the id rule decides), then each moved id.
  const now = new Map();
  for (const name of [from, to]) for (const h of marks(blocksOf(copies.get(name))).heads) now.set(h.obj, { doc: name, anchor: h.anchor });
  const goes = new Map();
  for (const { name, heads, ids } of before) {
    for (const h of heads) {
      const after = now.get(h.obj);
      if (after && !ids.has(h.anchor) && (after.doc !== name || after.anchor !== h.anchor)) goes.set(key(name, h.anchor), after);
    }
  }
  for (const [b, id] of oldId) goes.set(key(from, id), { doc: to, anchor: b.id });

  // Every link to a moved anchor, in every doc; the moved blocks' own links, read from from, rewritten for to.
  const relinked = [];
  const sameFolder = path.posix.dirname(from) === path.posix.dirname(to);
  for (const [name, doc] of copies) {
    const inside = new Set();
    if (name === to) eachBlock(blocksOf(doc), (b, at) => moved.has(b) && inside.add(at));
    for (const a of addresses(blocksOf(doc))) {
      const isMoved = inside.has(a.path);
      const origin = isMoved ? from : name;
      const local = a.href.startsWith('#');
      if (!local && !isRelative(a.href)) continue;
      const aim = local ? origin : path.posix.normalize(path.posix.join(path.posix.dirname(origin), target(a.href)));
      const hash = a.href.includes('#');
      const frag = fragment(a.href);
      const dest = hash ? goes.get(key(aim, frag)) ?? { doc: aim, anchor: frag } : { doc: aim, anchor: '' };
      const changed = dest.doc !== aim || dest.anchor !== frag;
      if (!changed && !(isMoved && (local || aim === to || !sameFolder))) continue;
      const query = local ? '' : (/\?[^#]*/.exec(a.href)?.[0] ?? '');
      const tail = hash ? `#${dest.anchor}` : '';
      const href = dest.doc === name && hash ? tail : `${hrefTo(name, dest.doc)}${query}${tail}`;
      if (href === a.href) continue;
      for (const set of a.sets) set(href);
      relinked.push({ name, path: a.path, from: a.href, to: href });
    }
  }

  for (const name of [from, to]) {
    const checked = validate(copies.get(name));
    if (!checked.ok) return result({ error: `${name} would not validate after the move, so nothing was moved; explain turns the errors into words`, name, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'move_section');
  }
  return result({ docs: [...copies].map(([name, doc]) => ({ name, doc })), renamed, relinked }, false, 'move_section');
}

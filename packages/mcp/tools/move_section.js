// SPDX-License-Identifier: Apache-2.0
// The move_section MCP tool. tools.js lists this file as the tool move_section, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { anchors } from '../../cli/anchors.js';
import { eachBlock } from '../../cli/block-walk.js';
import { fragment, isRelative, target } from '../../cli/commands/links.js';
import { outline } from '../../cli/commands/outline.js';
import { addresses } from '../../cli/link-list.js';
import { hash, headingAnchors } from '../../cli/merge-links.js';
import { closest } from '../../cli/shared.js';
import { clip, missed, place, pointerOf, section } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_MOVE_DOCS = 200;

export const order = 215;
export const help = 'move one section from a doc to another, ids kept unique and #links following it';
export const flow = 'section.js cuts it, ids renamed as concat does, every link to a moved or shifted block found again ─► { docs, renamed, relinked }';
export const readme = '| `move_section` | `docs` (1 to 200 entries `{ name, doc }`, `name` a relative `.json` path), `from` (a name), `section` (a heading\'s id, anchor or `/blocks/<n>`, as `section` takes it), `to` (a name; a new one adds an empty doc), optional `after` (an anchor or id in `to`: the moved blocks go after the section it heads, or after that block) or `at: "end"` (the default) | `{ docs: [{ name, doc }], renamed: [{ from, to, path }], relinked: [{ name, path, from, to }] }`: the heading and the blocks `section` gives for it cut from `from` and placed in `to`, on copies; each moved block id `to` already uses becomes `id-2`, `id-3`, as `concat` renames them, `path` the JSON pointer of the new id in `to`; every `#anchor` link in `from`, every link in the moved blocks, and every `from.json#anchor` (or `to.json#anchor`) link in the other docs whose block moved, was renamed or got another heading anchor now points at it: `#anchor` in its own doc, else the path relative to the linking doc and `#anchor`; `relinked` lists each, `path` the pointer of the link\'s block; `from` or `to` left invalid is a tool error `{ error, errors: [{ name, code, path, message }] }`; an unknown `section` or `after` is `InvalidParams` naming the closest anchor; nothing is read from or written to disk |';

const NAME = { type: 'string', minLength: 1, description: "A doc's relative file name, such as guide/setup.json; links resolve against it" };

export const schema = {
  annotations: LOCAL,
  description:
    `Move one section between the PortableDocs sent as { name, doc } (1 to ${MAX_MOVE_DOCS}, name a relative .json path such as guide/setup.json), on copies; nothing is read from or written to disk. ` +
    'section names a heading in from as the section tool takes it (its id, its anchor such as install or #install, or /blocks/<n>); that heading and the blocks under it, as section gives them, are cut from from and placed in to, at the end or after the section (or block) the anchor after names. A to that is no doc sent adds an empty doc of that name. ' +
    'Each moved block id to already uses is renamed with -2, -3, as concat renames them. Every link to a block that moved, was renamed or got another heading anchor follows it: #anchor in its own doc, else ./to.json#anchor relative to the linking doc; links in the moved blocks to from become ./from.json#anchor. ' +
    'Gives { docs: [{ name, doc }], renamed: [{ from, to, path }], relinked: [{ name, path, from, to }] }. A from or to that would not validate after the move is a tool error with the errors; an unknown section or after is InvalidParams naming the closest anchor.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_MOVE_DOCS,
        items: { type: 'object', properties: { name: NAME, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
        description: 'The docs, in order; links between them resolve by their names',
      },
      from: { type: 'string', minLength: 1, description: 'The name of the doc the section is cut from' },
      section: { type: 'string', minLength: 1, description: "The heading's id, its anchor (install or #install) or /blocks/<n>" },
      to: { type: 'string', minLength: 1, description: 'The name of the doc it moves to; a new name adds an empty doc' },
      after: { type: 'string', minLength: 1, description: 'An anchor or id in to: the section goes after the section that heading heads, or after that block' },
      at: { type: 'string', enum: ['end'], default: 'end', description: 'end places it after the last block of to' },
    },
    required: ['docs', 'from', 'section', 'to'],
    additionalProperties: false,
  },
};

const quoted = (s) => JSON.stringify(clip(s));
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const hasId = (b) => typeof b.id === 'string' && b.id !== '';
// A relative .json path in its plain form, as graph takes names: guide/setup.json, not ./a.json, ../a.json or a\b.json.
const isName = (name) => typeof name === 'string' && /\.json$/i.test(name) && isRelative(name) && !name.includes('\\') && !/[?#]/.test(name) && path.posix.normalize(name) === name && !name.startsWith('../');
// The address of `name` from the doc named `here`: ./b.json, ../b.json, sub/b.json.
const relative = (here, name) => {
  const rel = path.posix.relative(path.posix.dirname(here), name);
  return rel.startsWith('../') ? rel : `./${rel}`;
};

/** Each #name `blocks` can reach mapped to its block: heading anchors first, then block ids, as split and merge read them. */
function places(blocks) {
  const out = new Map();
  for (const [anchor, b] of headingAnchors(blocks)) if (!out.has(anchor)) out.set(anchor, b);
  eachBlock(blocks, (b) => void (hasId(b) && !out.has(b.id) && out.set(b.id, b)));
  return out;
}

/** InvalidParams for a heading `id` that `blocks` (the doc `name`) does not have, naming its closest anchor. */
function unknown(blocks, id, type, what) {
  if (type !== undefined) return bad(missed(id, type));
  const near = closest(id.replace(/^#/, ''), anchors(outline(blocks)));
  return bad(`${what} ${quoted(id)} names no heading or block${near === undefined ? '' : `; did you mean ${quoted(near)}?`}`);
}

export function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_MOVE_DOCS) throw bad(`docs must be an array of 1 to ${MAX_MOVE_DOCS} { name, doc } entries`);
  const names = [];
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (!isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.includes(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.push(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  for (const key of ['from', 'section', 'to']) if (typeof args[key] !== 'string' || args[key] === '') throw bad(`${key} must be a non-empty string`);
  if (!names.includes(args.from)) {
    const near = closest(args.from, names);
    throw bad(`from ${quoted(args.from)} names no doc sent${near === undefined ? '' : `; did you mean ${quoted(near)}?`}`);
  }
  if (!isName(args.to)) throw bad(`to ${quoted(args.to)} is not a relative .json path such as guide/setup.json`);
  if (args.to === args.from) throw bad('to names the doc from names; give another doc to move the section to');
  if (Object.hasOwn(args, 'at') && args.at !== 'end') throw bad(`at must be "end", not ${quoted(String(args.at))}`);
  if (Object.hasOwn(args, 'after') && (typeof args.after !== 'string' || args.after === '')) throw bad('after must be an anchor or id in to');
  if (Object.hasOwn(args, 'after') && Object.hasOwn(args, 'at')) throw bad('after and at cannot be used together');

  const out = docs.map(({ name, doc }) => ({ name, doc: structuredClone(doc) }));
  if (!names.includes(args.to)) {
    if (Object.hasOwn(args, 'after')) throw bad(`after names a place in to, and ${quoted(args.to)} is a new doc with no blocks`);
    out.push({ name: args.to, doc: { blocks: [] } });
  }
  const src = out.find((d) => d.name === args.from);
  const dst = out.find((d) => d.name === args.to);
  const srcBlocks = blocksOf(src.doc);
  const dstBlocks = blocksOf(dst.doc);

  // Where each #name pointed before the move, in the two docs that change; the other docs' blocks stay put.
  const before = new Map([[src.name, places(srcBlocks)], [dst.name, places(dstBlocks)]]);
  const home = new Map();
  for (const d of [src, dst]) eachBlock(blocksOf(d.doc), (b) => void home.set(b, d.name));

  const cut = section(srcBlocks, args.section);
  if (!cut.ok) throw unknown(srcBlocks, args.section, cut.type, 'section');
  const { list } = place(srcBlocks, pointerOf(srcBlocks, args.section));
  const moved = list.splice(cut.value.from, cut.value.to - cut.value.from);

  // Where it goes: after the section `after` heads (or after that block), in its own list, else at the end of to.
  let into = dstBlocks;
  let at = dstBlocks.length;
  let parent = '/blocks';
  if (Object.hasOwn(args, 'after')) {
    const there = section(dstBlocks, args.after);
    const spot = place(dstBlocks, pointerOf(dstBlocks, args.after));
    if (!spot) throw unknown(dstBlocks, args.after, undefined, 'after');
    [into, parent] = [spot.list, spot.parent];
    at = there.ok ? there.value.to : spot.from + 1;
  }

  // Each moved block id that to already uses, or an earlier moved block took, becomes id-2, id-3, ..., as concat renames them.
  const taken = new Set();
  eachBlock(dstBlocks, (b) => hasId(b) && taken.add(b.id));
  const seen = new Set(taken);
  eachBlock(moved, (b) => hasId(b) && taken.add(b.id));
  const renamedBlocks = new Map();
  eachBlock(moved, (b) => {
    if (!hasId(b)) return;
    if (!seen.has(b.id)) return void seen.add(b.id);
    let n = 2;
    while (taken.has(`${b.id}-${n}`)) n++;
    renamedBlocks.set(b, b.id);
    b.id = `${b.id}-${n}`;
    taken.add(b.id);
    seen.add(b.id);
  });
  // The moved blocks' links, read while they still sit apart, each with the pointer it will have in to.
  const movedLinks = addresses(moved).map((a) => ({ ...a, path: a.path.replace(/^\/blocks\/(\d+)/, (_, i) => `${parent}/${Number(i) + at}`) }));
  // One at a time, never spread into a call: a long section must not overflow the stack.
  moved.forEach((b, i) => into.splice(at + i, 0, b));
  eachBlock(moved, (b) => void home.set(b, dst.name));
  // A pointer at or under one of the moved blocks in to.
  const isMoved = (p) => {
    const m = p.startsWith(`${parent}/`) ? /^(\d+)(\/|$)/.exec(p.slice(parent.length + 1)) : null;
    return m !== null && Number(m[1]) >= at && Number(m[1]) < at + moved.length;
  };

  const renamed = [];
  eachBlock(dstBlocks, (b, p) => renamedBlocks.has(b) && renamed.push({ from: renamedBlocks.get(b), to: b.id, path: `${p}/id` }));
  // Each block's #name now, in its own doc.
  const now = new Map();
  for (const d of [src, dst]) for (const [name, b] of [...places(blocksOf(d.doc))].reverse()) now.set(b, name);

  const relinked = [];
  const relink = (d, owner, a) => {
    if (a.href === '' || a.href.startsWith('/') || !(a.href.startsWith('#') || isRelative(a.href))) return;
    const file = a.href.startsWith('#') ? owner : path.posix.normalize(path.posix.join(path.posix.dirname(owner), target(a.href)));
    const block = before.get(file)?.get(fragment(a.href));
    let href;
    if (block !== undefined && now.has(block)) {
      const there = home.get(block);
      // Its block is where it was, under the same name, and the link did not move: it still reads right.
      if (there === file && owner === d.name && now.get(block) === fragment(a.href)) return;
      href = `${there === d.name ? '' : relative(d.name, there)}${hash(now.get(block))}`;
    } else if (owner !== d.name && !a.href.startsWith('#') && path.posix.dirname(owner) !== path.posix.dirname(d.name)) {
      // A moved block's link to another file, now read from another folder: the same file from here.
      href = `${relative(d.name, file)}${a.href.slice(a.href.search(/[?#]|$/))}`;
    }
    if (href === undefined || href === a.href) return;
    for (const set of a.sets) set(href);
    relinked.push({ name: d.name, path: a.path, from: a.href, to: href });
  };
  for (const d of out) {
    for (const a of addresses(blocksOf(d.doc))) if (!(d === dst && isMoved(a.path))) relink(d, d.name, a);
    if (d === dst) for (const a of movedLinks) relink(d, src.name, a);
  }

  const errors = [src, dst].flatMap((d) => {
    const checked = validate(d.doc);
    return checked.ok ? [] : checked.errors.map(({ code, path: p, message }) => ({ name: d.name, code, path: p, message }));
  });
  if (errors.length) return result({ error: `the move would leave ${[...new Set(errors.map((e) => e.name))].join(' and ')} invalid; nothing was moved`, errors }, true, 'move_section');
  relinked.sort((a, b) => out.findIndex((d) => d.name === a.name) - out.findIndex((d) => d.name === b.name));
  return result({ docs: out, renamed, relinked }, false, 'move_section');
}

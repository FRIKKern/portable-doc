// SPDX-License-Identifier: Apache-2.0
// `portable-doc outline`: a doc's headings as an indented tree, each with its block path.

import { toPlainText } from '@portable-doc/text';
import { MAX_DEPTH, blockSchema } from '@portable-doc/validate';
import { anchors } from '../anchors.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 7;
export const synopsis = '[file]';
export const summary = "list a doc's headings with their block paths";
export const usage = `Usage: portable-doc outline [file] [--json | --markdown]

Each heading, nested ones too, indented by its level: level, text, block path and id when set.
  --json       print the headings as a JSON list
  --markdown   print a table of contents: a nested Markdown list linking each heading's
               anchor, as render --format html --heading-ids writes it
Exit: 0 listed (a doc without headings says so), 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--markdown': 'markdown' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const resolve = (ref) => ref.slice(1).split('/').filter(Boolean).reduce((n, k) => (isMap(n) ? n[k] : undefined), blockSchema);
// Each block type's schema, aliases included: where the schema says its blocks sit.
const DEFINITIONS = new Map();
for (const rule of blockSchema.allOf ?? []) {
  const type = rule?.if?.properties?.type?.const;
  if (typeof type === 'string' && typeof rule?.then?.$ref === 'string') DEFINITIONS.set(type, resolve(rule.then.$ref));
}
const BLOCK = Symbol('block');

/** The schema nodes `nodes` stand for, refs and anyOf/oneOf/allOf opened; BLOCK where a ref is a block. */
function open(nodes) {
  const out = [];
  const stack = [...nodes];
  while (stack.length) {
    const n = stack.pop();
    if (!isMap(n)) continue;
    if (n.$ref === '#') out.push(BLOCK);
    else if (typeof n.$ref === 'string') {
      if (n.$ref !== '#/definitions/inline') stack.push(resolve(n.$ref));
    } else {
      out.push(n);
      for (const k of ['anyOf', 'oneOf', 'allOf']) if (Array.isArray(n[k])) for (const c of n[k]) stack.push(c);
    }
  }
  return out;
}

// One JSON Pointer step: ~ and / escaped.
const at = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

const step = (nodes, key) =>
  open(
    nodes.flatMap((n) => {
      if (n === BLOCK) return [];
      if (typeof key === 'number') return isMap(n.items) ? [n.items] : [];
      if (isMap(n.properties) && Object.hasOwn(n.properties, key)) return [n.properties[key]];
      return isMap(n.additionalProperties) ? [n.additionalProperties] : [];
    }),
  );

/** A heading's level: h1–h6 by name, else a whole number or digit string 1 to 6, else 2, as the text renderer reads it. */
export function levelOf(b) {
  const named = /^h([1-6])$/.exec(b.type);
  if (named) return Number(named[1]);
  const n = typeof b.level === 'string' && /^[0-9]+$/.test(b.level) ? Number(b.level) : b.level;
  return Number.isSafeInteger(n) && n >= 1 && n <= 6 ? n : 2;
}

/** Each block under `blocks`, in document order, nested ones too (where the schema says blocks sit): visit(block, path, depth), depth 0 for a top block. */
export function eachBlock(blocks, visit) {
  const block = (b, path, depth) => {
    if (!isMap(b) || typeof b.type !== 'string' || depth >= MAX_DEPTH) return;
    visit(b, path, depth);
    const def = DEFINITIONS.get(b.type);
    if (def) for (const [k, v] of Object.entries(b)) value(v, step(open([def]), k), `${path}/${at(k)}`, depth);
  };
  const value = (v, nodes, path, depth) => {
    if (!nodes.length) return;
    if (nodes.includes(BLOCK)) return block(v, path, depth + 1);
    if (Array.isArray(v)) v.forEach((x, i) => value(x, step(nodes, i), `${path}/${i}`, depth));
    else if (isMap(v)) for (const [k, x] of Object.entries(v)) value(x, step(nodes, k), `${path}/${at(k)}`, depth);
  };
  if (Array.isArray(blocks)) blocks.forEach((b, i) => block(b, `/blocks/${i}`, 0));
}

/** Is `b` a heading: type heading, or h1 to h6. */
export const isHeading = (b) => b.type === 'heading' || /^h[1-6]$/.test(b.type);

/** Every heading under `blocks`, in document order, nested ones too: { level, text, path, id }. */
export function outline(blocks) {
  const out = [];
  eachBlock(blocks, (b, path) => {
    if (isHeading(b)) out.push({ level: levelOf(b), text: toPlainText([b]).trim(), path, id: typeof b.id === 'string' && b.id !== '' ? b.id : null });
  });
  return out;
}

// Link text for Markdown: one line, with the characters that would format or end it escaped.
const mdText = (text) => text.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>]/g, '\\$&');

/** The headings as Markdown list lines, two spaces per level below the top level present, each linking
 * the anchor the React renderer writes with headingIds. It gives ids to `heading` and `h1` to `h3` only,
 * so a heading typed `h4` to `h6` is listed unlinked and takes no anchor. */
export function markdownOutline(blocks) {
  const anchor = anchors();
  const items = [];
  eachBlock(blocks, (b) => {
    if (!isHeading(b)) return;
    const text = toPlainText([b]).trim();
    const id = b.type === 'heading' || /^h[1-3]$/.test(b.type) ? anchor(b.id, text) : null;
    items.push({ level: levelOf(b), label: text === '' ? '(no text)' : mdText(text), id });
  });
  const top = Math.min(...items.map((h) => h.level));
  return items.map((h) => `${'  '.repeat(h.level - top)}- ${h.id === null ? h.label : `[${h.label}](#${h.id})`}\n`);
}

const line = (h) => `${'  '.repeat(h.level - 1)}h${h.level} ${h.text === '' ? '(no text)' : shown(h.text)}  ${shown(h.path)}${h.id === null ? '' : `  id ${shown(h.id)}`}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('outline takes one file');
  if (opts.json && opts.markdown) throw new UsageError('give --json or --markdown, not both');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : [];
  const headings = outline(blocks);
  if (opts.markdown) return io.stdout(headings.length ? markdownOutline(blocks).join('') : `${input.name}: no headings\n`), 0;
  if (opts.json) return io.stdout(jsonText(headings)), 0;
  io.stdout(headings.length ? headings.map(line).join('') : `${input.name}: no headings\n`);
  return 0;
}

export const readme = `## Outline

\`\`\`console
$ npx portable-doc outline guide.json
h1 Guide  /blocks/0  id guide
  h2 Install  /blocks/3
    h3 On a Mac  /blocks/5/blocks/1
\`\`\`

Every heading, nested ones too (in a section, a callout's body, a tab), in
document order, indented by its level, with the block path to edit it at and
its id when set. \`h1\` to \`h6\` count as headings, and the text reads old
field names as \`render --format text\` does. \`--json\` prints the same as a
list of \`{ level, text, path, id }\`.

\`\`\`console
$ npx portable-doc outline guide.json --markdown
- [Guide](#guide)
  - [Install](#install)
    - [On a Mac](#on-a-mac)
\`\`\`

\`--markdown\` prints a table of contents to paste into a page: each heading
links the anchor \`render --format html --heading-ids\` gives it (its own id,
else a slug of its text, \`-2\`, \`-3\` for repeats), indented two spaces per
level below the top one. A doc without headings prints
\`<file>: no headings\` and exits 0; bad JSON exits 2.`;

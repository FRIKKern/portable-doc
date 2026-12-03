// SPDX-License-Identifier: Apache-2.0
// `portable-doc section`: print one heading's section as Markdown, text, JSON or any text format render writes, list the sections,
// or swap a section for an edited Markdown file.

import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { anchors } from '../anchors.js';
import { pointerOffsets } from '../check-sarif.js';
import { lineColumn, lossyAt } from '../json.js';
import { stats } from '../doc-stats.js';
import { UsageError, closest, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { convert, noticeLine } from './import.js';
import { fillIds } from './ids.js';
import { isHeading, levelOf } from './outline.js';
import { orList } from '../formats.js';
import { binaryRefusal, printAs, textFormats, wrappedList } from '../print-format.js';

export const order = 7.75;
export const synopsis = '<file> <section>';
export const summary = "print one heading's section as Markdown, text, JSON or any text format render writes, or swap it for a Markdown file";
// The formats section takes: its own four, then every other text format of the formats table.
const OTHERS = textFormats().filter((name) => !['markdown', 'text'].includes(name));
const FORMATS = ['markdown', 'text', 'json', 'round-trip', ...OTHERS];
export const usage = `Usage: portable-doc section <file> <#anchor | id | /blocks/n> [--format ${FORMATS.join('|')}] [--replace <file.md | ->] [--write | -o out]
       portable-doc section <file> --list [--format json]

Prints the top-level heading named by its id, its #anchor (as render --heading-ids writes it) or
its block path, and the blocks after it up to the next heading as high, cut as render --section cuts it.
  --format <f>          markdown (the default), text, json (the blocks), round-trip (Markdown that
                        import reads back as the same blocks), or the section as render --format
                        writes it with --section:
                        ${wrappedList(OTHERS, 24)}
  --list                one line per top-level heading: level, #anchor, text, its section's words
                        (as stats counts them) and the line of the doc it starts at; --format json for a list
  --replace <file.md>   import the Markdown ("-" for stdin) and put it in the section's place: a first
                        heading at the section's level takes the old heading's place (and its id, unless
                        it gives its own {#id}); else the old heading stays and the Markdown is its body.
                        New blocks get fresh ids; the import's notices go to stderr
  --write               with --replace: rewrite the doc file, laid out as format lays it out
  -o, --output <file>   with --replace: write the new doc there ("-" is stdout); stdout is the default
Exit: 0 printed or replaced, 1 the new doc does not validate (nothing written), 2 usage error,
unreadable file, bad JSON, not a doc, a section the doc has not (naming the closest), --format docx
(render writes it as a file), html or slides asked for before @portable-doc/react is built, or a file
that cannot be written, 3 printed with --format round-trip but some blocks not kept (listed on stderr).`;

export const flags = { '--format': 'format=', '--list': 'list', '--replace': 'replace=', '--write': 'write', '--output': 'output=', '-o': 'output=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTop = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
const textOf = (b) => toPlainText([b]).trim();

/** Each top-level heading: { at, id, anchor }, its anchor counted over the top-level headings as render --section counts it. */
function heads(blocks) {
  const list = blocks.flatMap((b, at) => (isTop(b) ? [{ at, id: typeof b.id === 'string' && b.id !== '' ? b.id : null, text: textOf(b) }] : []));
  return anchors(list).map((anchor, i) => ({ ...list[i], anchor }));
}

/** The section `key` names: { from, to } (blocks from..to-1), else { near }, the closest id or #anchor. */
export function locate(blocks, key) {
  const all = heads(blocks);
  const path = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(key);
  const hit = all.find((h) => h.id === key) ?? all.find((h) => h.anchor === key.replace(/^#/, '')) ?? (path ? all.find((h) => h.at === Number(path[1])) : undefined);
  if (!hit) return { near: closest(key, all.flatMap((h) => [...(h.id === null ? [] : [h.id]), `#${h.anchor}`])) };
  const level = levelOf(blocks[hit.at]);
  const to = blocks.findIndex((b, i) => i > hit.at && isTop(b) && levelOf(b) <= level);
  return { from: hit.at, to: to === -1 ? blocks.length : to };
}

/**
 * `blocks` with blocks from..to-1 swapped for `fresh` (imported blocks), the rest as they were. A first fresh heading at the
 * section's level stands in for the old one, taking its id unless it has its own; else the old heading stays. Each new
 * block without an id gets one, as ids gives them, never one the doc has: { blocks, added }.
 */
export function swap(blocks, from, to, fresh) {
  const old = blocks[from];
  const own = fresh.length > 0 && isTop(fresh[0]) && levelOf(fresh[0]) === levelOf(old);
  const news = own && !Object.hasOwn(fresh[0], 'id') && typeof old.id === 'string' ? [{ type: fresh[0].type, id: old.id, ...fresh[0] }, ...fresh.slice(1)] : fresh;
  const middle = own ? news : [old, ...news];
  const others = [...blocks.slice(0, from), ...(own ? [] : [old]), ...blocks.slice(to)];
  // fillIds fills the new blocks first, with every id the doc has taken; the copies after them only lend their ids.
  const added = fillIds({ blocks: [...news, ...structuredClone(others)] }).filter((a) => Number(/^\/blocks\/(\d+)/.exec(a.path)[1]) < news.length);
  return { blocks: [...blocks.slice(0, from), ...middle, ...blocks.slice(to)], added, count: middle.length };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [file, key, ...extra] = files;
  if (file === undefined) throw new UsageError('give a doc file and a section: an #anchor, id or /blocks/n');
  if (file === '-') throw new UsageError('section reads a doc file, not stdin ("-" goes to --replace)');
  if (extra.length) throw new UsageError('section takes one doc and one section');
  if (opts.list ? key !== undefined : key === undefined) throw new UsageError(opts.list ? '--list lists every section, so it takes no section' : 'give a section: an #anchor, id or /blocks/n (--list names them)');
  if (opts.list && opts.replace !== undefined) throw new UsageError('--list cannot go with --replace');
  const format = opts.format ?? 'markdown';
  const binary = binaryRefusal(format, 'section');
  if (binary) throw new UsageError(binary);
  if (!FORMATS.includes(format)) throw new UsageError(`--format must be ${orList(FORMATS)}, not "${shown(format)}"`);
  if (opts.list && !['markdown', 'json'].includes(format)) throw new UsageError('--list takes only --format json');
  if (opts.replace !== undefined && opts.format !== undefined) throw new UsageError('--replace writes a doc, so it takes no --format');
  if (opts.replace === undefined && (opts.write || opts.output !== undefined)) throw new UsageError(`${opts.write ? '--write' : '-o'} is for --replace`);
  if (opts.write && opts.output !== undefined) throw new UsageError('give --write or -o, not both');
  if (opts.replace === '-' && io.stdinIsTTY) throw new UsageError('--replace - reads the Markdown from stdin; pipe it in');
  const output = opts.output === '-' ? undefined : opts.output;
  if (output !== undefined && sameFile(file, output)) throw new UsageError('-o would overwrite the doc; use --write for that');

  const input = await read(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const parsed = parseDoc(input.name, input.text);
  if (parsed.failure) return io.stderr(`${input.name}: ${parsed.failure.message}\n`), 2;
  const doc = parsed.doc;
  if (!isRenderable(doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;

  if (opts.list) {
    const offsets = pointerOffsets(input.text);
    const rows = heads(blocks).map((h) => {
      const { to } = locate(blocks, `/blocks/${h.at}`);
      const offset = offsets.get(Array.isArray(doc) ? `/${h.at}` : `/blocks/${h.at}`);
      return { anchor: h.anchor, heading: h.text, level: levelOf(blocks[h.at]), path: `/blocks/${h.at}`, words: stats(blocks.slice(h.at, to)).words, line: offset === undefined ? null : lineColumn(input.text, offset).line };
    });
    if (format === 'json') return io.stdout(jsonText(rows)), 0;
    if (!rows.length) return io.stdout(`${input.name}: no headings\n`), 0;
    return io.stdout(rows.map((r) => `h${r.level} #${shown(r.anchor)}  ${shown(r.heading)}  ${r.words} word${r.words === 1 ? '' : 's'}  line ${r.line}\n`).join('')), 0;
  }

  const found = locate(blocks, key);
  if (found.from === undefined) {
    return io.stderr(`${input.name}: no section ${shown(key)}${found.near === undefined ? '' : `\nDid you mean ${shown(found.near)}?`}\n`), 2;
  }
  const { from, to } = found;

  if (opts.replace === undefined) {
    const cut = blocks.slice(from, to);
    if (format === 'json') return io.stdout(jsonText(cut)), 0;
    if (format === 'text') return io.stdout(toPlainText(cut)), 0;
    if (format === 'markdown') return io.stdout(toMarkdown(cut)), 0;
    if (format !== 'round-trip') {
      // Any other format: the cut as a doc of its own, title and meta kept, as render --section writes it.
      const r = await printAs(Array.isArray(doc) ? cut : { ...doc, blocks: cut }, format, { base: path.dirname(file) });
      if (r.missing) return io.stderr(`portable-doc section: ${r.missing}\n`), 2;
      return io.stdout(r.text), 0;
    }
    const { markdown, lost } = toMarkdown(cut, { mode: 'round-trip' });
    io.stdout(markdown);
    // A path in the cut, /blocks/k…, is /blocks/(from+k)… in the doc.
    for (const l of lost) io.stderr(`${input.name}: ${shown(l.path.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${from + Number(k)}`))}: not kept as a block, written readably\n`);
    return lost.length ? 3 : 0;
  }

  const note = await read(opts.replace, io);
  if (note.failure) return io.stderr(`${note.name}: ${note.failure.message}\n`), 2;
  const { doc: imported, notices } = convert(note.text);
  for (const n of notices) io.stderr(noticeLine(note.name, n));
  const { blocks: next, added, count } = swap(blocks, from, to, imported.blocks);
  const out = Array.isArray(doc) ? next : { ...doc, blocks: next };
  const result = validate(out);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    return io.stderr(`${input.name}: not replaced, the new doc does not validate\n`), 1;
  }
  for (const a of added) io.stderr(`${input.name}: new block id ${shown(a.id)}\n`);
  if (!opts.write && output === undefined) return io.stdout(jsonText(out)), 0;
  // A doc whose keys or numbers JSON.parse would not keep as written is left as it is, as format leaves it.
  const lossy = opts.write ? lossyAt(input.text) : null;
  if (lossy) return io.stderr(`${input.name}: left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${shown(lossy.message)}\n`), 2;
  const target = opts.write ? file : output;
  try {
    fs.writeFileSync(target, jsonText(out));
  } catch (error) {
    return io.stderr(`${shown(target)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(target)}: replaced ${shown(key)}, ${to - from} block${to - from === 1 ? '' : 's'} -> ${count}\n`);
  return 0;
}

export const readme = `## Section

\`\`\`console
$ npx portable-doc section guide.json --list
h1 #guide  Guide  162 words  line 3
h2 #install  Install  120 words  line 21
$ npx portable-doc section guide.json '#install' > install.md
$ npx portable-doc section guide.json '#install' --replace install.md --write
guide.json: replaced #install, 6 blocks -> 7
\`\`\`

Editing one part of a long doc in a text editor means hand-editing its JSON.
\`section\` prints one top-level heading and the blocks under it, up to the
next heading as high, as readable Markdown (\`--format text\`, \`json\` or
\`round-trip\` for the others). Any other format \`render --format\` prints
(\`latex\`, \`asciidoc\`, \`html\`, \`slack\` and the rest, the list read from the
same formats table) prints the section as \`render --section\` writes it, the
doc's title and meta kept (\`section guide.json '#install' --format asciidoc\`);
\`docx\` is a file, so it is a usage error naming \`render ... -o\`. The section is named by the heading's id, its
\`#anchor\` (as \`render --heading-ids\` writes it) or its block path, and it
is cut as \`render --section\` and the MCP section tool cut it. A name the doc
has not exits 2 and names the closest. \`--list\` prints each top-level
heading with its level, anchor, text, its section's words and the line of the
doc it starts at (\`--format json\` for a list).

\`--replace install.md\` imports the edited Markdown (\`-\` reads stdin) and
puts it in the section's place. When it starts with a heading at the
section's level, that heading takes the old one's place and keeps its id
unless it gives its own \`{#id}\`; otherwise the old heading stays and the
Markdown becomes its body. The rest of the doc is left as it was. New blocks
get fresh ids, never one the doc has, each named on stderr with the import's
notices. A result that does not validate is refused, exit 1, and nothing is
written. The new doc goes to stdout, to \`-o\`, or back to the file with
\`--write\`.`;

// SPDX-License-Identifier: Apache-2.0
// `portable-doc append`: add Markdown, HTML or text from stdin or a file to a doc, at its end or in a named
// heading's section, so a script, bot or editor adds notes to a doc without hand-editing its JSON.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { closest } from '../closest.js';
import { TEXT_READS, formatOf } from '../import-formats.js';
import { lossyAt } from '../json.js';
import { heads, locate, renameClashes } from '../move-section-core.js';
import { fileWord, shellWord, whyNotRead } from '../refused-files.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { importText, noticeLine } from './import.js';
import { fillIds } from './ids.js';
import { eachBlock } from './outline.js';

export const order = 7.77;
export const synopsis = '<doc> [--from <file>] [--under <heading>]';
export const summary = 'add Markdown, HTML or text from stdin or a file to a doc, at its end or under a named heading';
const FORMATS = ['markdown', 'html', 'text'];
export const usage = `Usage: portable-doc append <doc> [--from <file>] [--format markdown|html|text] [--under <heading>] [--position end|start] [--write | -o out] [--json]

Reads the input (stdin, or --from) as import reads that format, with its notices on stderr, and puts its
blocks at the end of the doc, or at the end of the section of the top-level heading --under names. The
doc's title and meta stay; the input's are left out. Nothing is fetched: image addresses are kept as written.
When the doc gives its blocks ids, each new block gets one, as ids gives them; a new id the doc already
has takes the first free -2, -3. Each new and renamed id is named on stderr.
  --from <file>         read the input from a file instead of stdin
  --format <f>          markdown (the default, or the --from file's ending: .html, .htm, .txt), html or text
  --under <heading>     the section to add to: the heading's id, its #anchor (as section names it), or its
                        words; a heading the doc has not is a usage error naming the closest
  --position end|start  end (the default) of the section or doc, or its start: just after the heading
  --write               rewrite the doc file, laid out as format lays it out
  -o, --output <file>   write the new doc there ("-" is stdout); stdout is the default
  --json                print { ok, doc, added, notices }: added is each new top-level block's path, type and id
Exit: 0 appended, 1 the new doc does not validate (nothing written), 2 usage error, unreadable file, bad JSON,
not a doc, a heading the doc has not (naming the closest), or a file that cannot be written.`;

export const flags = { '--from': 'from=', '--format': 'format=', '--under': 'under=', '--position': 'position=', '--write': 'write', '--output': 'output=', '-o': 'output=', '--json': 'json' };

const ROWS = TEXT_READS.filter((row) => FORMATS.includes(row.id));
const lower = (s) => s.trim().toLowerCase();

/** The section `key` names, by id, #anchor or /blocks/n as section finds it, else by its heading's words: { from, to } or { near }. */
export function under(blocks, key) {
  const found = locate(blocks, key);
  if (found.from !== undefined) return found;
  const all = heads(blocks);
  const hit = all.find((h) => lower(h.text) === lower(key));
  if (hit) return locate(blocks, `/blocks/${hit.at}`);
  return { near: closest(key, all.flatMap((h) => [...(h.id === null ? [] : [h.id]), `#${h.anchor}`, h.text])) };
}

/**
 * `blocks` with `fresh` put in at `at`. Ids in `fresh` the doc has get a free -2, -3; with `ids`, each new
 * block without one gets one, never one the doc has: { blocks, renamed, given }, paths in the new doc.
 */
export function insert(blocks, at, fresh, ids) {
  const used = new Set();
  eachBlock(blocks, (b) => void (typeof b.id === 'string' && b.id !== '' && used.add(b.id)));
  const move = (p) => p.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${at + Number(k)}`);
  const renamed = renameClashes(fresh, used).map((r) => ({ path: move(r.path), from: r.from, to: r.to }));
  // fillIds fills the new blocks first, with every id the doc has taken; the copies after them only lend their ids.
  const given = ids ? fillIds({ blocks: [...fresh, ...structuredClone(blocks)] }).filter((a) => Number(/^\/blocks\/(\d+)/.exec(a.path)[1]) < fresh.length).map((a) => ({ ...a, path: move(a.path) })) : [];
  return { blocks: [...blocks.slice(0, at), ...fresh, ...blocks.slice(at)], renamed, given };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [file, ...extra] = files;
  if (file === undefined) throw new UsageError('give the doc to append to');
  if (file === '-') throw new UsageError('append reads a doc file, not stdin (the input to add comes on stdin or --from)');
  if (extra.length) throw new UsageError('append takes one doc; give the input on stdin or with --from');
  if (opts.format !== undefined && !FORMATS.includes(opts.format)) throw new UsageError(`--format must be markdown, html or text, not "${shown(opts.format)}"`);
  const position = opts.position ?? 'end';
  if (!['end', 'start'].includes(position)) throw new UsageError(`--position must be end or start, not "${shown(position)}"`);
  if (opts.write && opts.output !== undefined) throw new UsageError('give --write or -o, not both');
  if ((opts.from ?? '-') === '-' && io.stdinIsTTY) throw new UsageError('pipe the input to add on stdin, or give --from <file>');
  const output = opts.output === '-' ? undefined : opts.output;
  if (output !== undefined && sameFile(file, output)) throw new UsageError('-o would overwrite the doc; use --write for that');

  const input = await read(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const parsed = parseDoc(input.name, input.text);
  if (parsed.failure) return io.stderr(`${input.name}: ${parsed.failure.message}\n`), 2;
  const doc = parsed.doc;
  if (!isRenderable(doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const blocks = Array.isArray(doc) ? doc : doc.blocks;

  let at = position === 'start' ? 0 : blocks.length;
  if (opts.under !== undefined) {
    const found = under(blocks, opts.under);
    if (found.from === undefined) throw new UsageError(`${input.name} has no heading ${shown(opts.under)}${found.near === undefined ? '' : `; did you mean ${shown(found.near)}?`}`);
    at = position === 'start' ? found.from + 1 : found.to;
  }

  const note = await read(opts.from ?? '-', io);
  if (note.failure) return io.stderr(`${note.name}: ${note.failure.message}\n`), 2;
  // The command in the sentence keeps the options given: without --write or --under it would do something else.
  const kept = () => [...['under', 'position', 'output'].filter((name) => opts[name] !== undefined).map((name) => ` --${name}=${shellWord(opts[name])}`), ...['write', 'json'].filter((name) => opts[name]).map((name) => ` --${name}`)].join('');
  const not = opts.format === undefined && opts.from && opts.from !== '-' ? whyNotRead(opts.from, note.text, ROWS) : undefined;
  if (not) return io.stderr(`${note.name}: not read: ${not.why}; ${not.todo ?? (not.from ? `this appends it as Markdown: portable-doc convert ${fileWord(opts.from)} - --from ${not.from} --to markdown | portable-doc append ${fileWord(file)} --format markdown${kept()}` : '--format markdown takes ordinary text as it is')}\n`), 2;
  const row = ROWS.find((r) => r.id === opts.format) ?? (opts.from ? formatOf(opts.from, note.text, ROWS) : undefined) ?? ROWS.find((r) => r.id === 'markdown');
  const imported = importText(opts.from, note.text, { row });
  if (imported.failure) return io.stderr(`${note.name}: ${imported.failure.message}\n`), 2;
  // A notice's path names a block of the input; in the new doc that block sits `at` further on.
  const notices = imported.notices.map((n) => (typeof n.path === 'string' ? { ...n, path: n.path.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${at + Number(k)}`) } : n));
  for (const n of notices) io.stderr(noticeLine(note.name, n));

  let ids = false;
  eachBlock(blocks, (b) => void (typeof b.id === 'string' && b.id !== '' && (ids = true)));
  const fresh = imported.doc.blocks;
  const { blocks: next, renamed, given } = insert(blocks, at, fresh, ids);
  const out = Array.isArray(doc) ? next : { ...doc, blocks: next };
  const result = validate(out);
  if (!result.ok) {
    if (opts.json) io.stdout(jsonText({ ok: false, errors: result.errors }));
    else io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    return io.stderr(`${input.name}: not appended, the new doc does not validate\n`), 1;
  }
  for (const r of renamed) io.stderr(`${input.name}: new block id ${shown(r.from)} renamed ${shown(r.to)}, as the doc has it\n`);
  for (const a of given) io.stderr(`${input.name}: new block id ${shown(a.id)}\n`);
  const added = fresh.map((b, k) => ({ path: `/blocks/${at + k}`, type: b.type, id: typeof b.id === 'string' ? b.id : null }));
  const text = jsonText(opts.json ? { ok: true, doc: out, added, notices } : out);
  if (!opts.write && output === undefined) return io.stdout(text), 0;
  // A doc whose keys or numbers JSON.parse would not keep as written is left as it is, as format leaves it.
  const lossy = opts.write ? lossyAt(input.text) : null;
  if (lossy) return io.stderr(`${input.name}: left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${shown(lossy.message)}\n`), 2;
  const target = opts.write ? file : output;
  try {
    fs.writeFileSync(target, jsonText(out));
  } catch (error) {
    return io.stderr(`${shown(target)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, doc: out, added, notices }));
  io.stderr(`${shown(target)}: appended ${fresh.length} block${fresh.length === 1 ? '' : 's'}${opts.under === undefined ? '' : ` under ${shown(opts.under)}`}\n`);
  return 0;
}

export const readme = `## Append

\`\`\`console
$ npx portable-doc append guide.json --from notes.md --under '#install' --write
guide.json: new block id high-water
guide.json: new block id paragraph-1
guide.json: appended 2 blocks under #install
$ cat notes.md | npx portable-doc append guide.json --position start --json
\`\`\`

Adding a meeting's action items, a changelog entry or a bot's report to a doc
should not mean importing it to a scratch doc and merging by hand. \`append\`
reads Markdown from stdin or \`--from\` (\`--format html\` or \`text\` for the
others; a \`.html\` or \`.txt\` file is read as its ending says) with the reader
and notices \`import\` uses, and adds its blocks at the end of the doc, or at
the end of the section \`--under\` names: a top-level heading's id, its
\`#anchor\` as \`section\` names it, or its words. \`--position start\` puts them
first instead, just after the heading. A heading the doc has not exits 2 and
names the closest. The doc's title and meta stay as they were; nothing is
fetched, and image addresses are kept as written.

When the doc gives its blocks ids, each new block gets one as \`ids\` gives
them, and a new id the doc already has takes the first free \`-2\`, each named
on stderr. The new doc is validated first: one that does not validate exits 1
and nothing is written. It goes to stdout, to \`-o\`, or back to the file with
\`--write\`; \`--json\` prints \`{ ok, doc, added, notices }\`.`;

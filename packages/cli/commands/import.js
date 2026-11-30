// SPDX-License-Identifier: Apache-2.0
// `portable-doc import`: turn a Markdown file into a doc.

import fs from 'node:fs';
import { readMarkdown } from '@portable-doc/text';
import { UsageError, jsonText, parseArgs, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 6;
export const synopsis = '[file]';
export const summary = 'turn a Markdown file into a doc';
export const usage = `Usage: portable-doc import [file] [-o out] [--json]

Reads GFM Markdown and prints it as a doc, { "blocks": [...] }, that passes validate.
Front matter at the top (between --- lines) is left out of the blocks: its title: is the doc's title
and its other keys go under meta, when each is key: plain text; else it imports as today, with a notice.
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --json                print { ok, file, doc, notices } (with -o, { ok, file, output, notices }), or { ok, file, error }
                        where error is { kind, message } and kind is "read" or "write"
Each notice (text cut by the work budget or a line limit, the cut runs past the cap counted as one,
a list item split after its nested list, a fence's old name dropped, a fence kept as code or text,
nesting kept as text, or the whole text kept as one code block when the import fell back) goes to
stderr as file:line: code at path: fix. They do not change the exit.
Exit: 0 imported, 2 usage error, unreadable file or a file that cannot be written.`;

// Front matter: a first line ---, key: value lines, then a line ---. `lines` counts all of them, so
// notices can point at the note's own lines. `keys` is set only when each value is a plain string;
// a number, true, null, a list, a quoted string with escapes, or a repeated key leaves it unset.
const PLAIN = /^(?:"([^"\\]*)"|'((?:[^']|'')*)'|([^\s"'[\]{}>|*&!%@`#,?:-](?:[^#]|(?<=\S)#)*?|[-?:][^\s#](?:[^#]|(?<=\S)#)*?))\s*(?:\s#.*)?$/;
const NOT_STRING = /^(?:~|null|true|false|yes|no|on|off|[-+]?(?:\d[\d_]*(?:\.\d*)?(?:e[-+]?\d+)?|\.\d+|\.inf|\.nan)|0x[\da-f]+|0o[0-7]+)$/i;
function frontMatter(text) {
  const lines = text.split('\n');
  if (!/^---[ \t]*\r?$/.test(lines[0])) return { lines: 0 };
  const end = lines.findIndex((l, i) => i > 0 && /^---[ \t]*\r?$/.test(l));
  if (end < 0) return { lines: 0 };
  const found = { lines: end + 1, body: lines.slice(end + 1).join('\n') };
  const keys = [];
  for (const raw of lines.slice(1, end)) {
    const line = raw.replace(/\r$/, '');
    if (!line.trim() || /^#/.test(line)) continue;
    const m = /^([A-Za-z_][\w-]*):[ \t]+(.*)$/.exec(line);
    const v = m && PLAIN.exec(m[2]);
    if (!v || keys.some(([k]) => k === m[1])) return found;
    const value = v[1] ?? v[2]?.replaceAll("''", "'") ?? v[3] ?? v[4];
    if (v[3] !== undefined || v[4] !== undefined ? NOT_STRING.test(value) || /:\s/.test(value) : false) return found;
    keys.push([m[1], value]);
  }
  return { ...found, keys: Object.fromEntries(keys) };
}

const flags = { '--output': 'output=', '-o': 'output=', '--json': 'json' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('import takes one file');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe Markdown to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  const input = await read(files[0] ?? '-', io);
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: input.name, ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  if (input.failure) return fail(input.name, input.failure);
  const front = frontMatter(input.text);
  const parsed = readMarkdown(front.keys ? front.body : input.text);
  const blocks = parsed.blocks;
  const notices = front.keys ? parsed.notices.map((n) => ({ ...n, line: n.line + front.lines })) : parsed.notices;
  if (front.lines && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
  const { title, ...meta } = front.keys ?? {};
  const doc = { ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks };
  const noticeLine = (n) => `${input.name}:${n.line}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`;
  if (output !== undefined) {
    try {
      fs.writeFileSync(output, jsonText(doc));
    } catch (error) {
      return fail(shown(output), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
    }
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: input.name, ...(output === undefined ? { doc } : { output: shown(output) }), notices }));
  else {
    if (notices.length) io.stderr(notices.map(noticeLine).join(''));
    if (output === undefined) io.stdout(jsonText(doc));
  }
  return 0;
}

export const readme = `## Import

\`\`\`console
$ npx portable-doc import notes.md -o notes.json
$ cat notes.md | npx portable-doc import > notes.json
\`\`\`

Reads GFM Markdown and writes a doc, \`{ "blocks": [...] }\`, as pretty JSON
that \`validate\` accepts. A note's front matter (\`---\` lines at the top) is
left out of the blocks: its \`title:\` becomes the doc's \`title\`, \`{ "title":
"...", "blocks": [...] }\`, and its other keys go under \`meta\`, when each is
\`key: plain text\`; else it imports as before, with a \`front_matter_kept\`
notice. Notice lines still count from the note's first line. The rules, and what each Markdown form becomes, are
\`fromMarkdown\`'s in [\`@portable-doc/text\`](../text/README.md#from-markdown).
Any Markdown imports; the exit is 2 only for a usage error, a file that cannot
be read, or an output that cannot be written. \`-o\` works as in render.
What the import keeps or changes is one notice each on stderr,
\`file:line: code at path: fix\`, and the exit stays 0: lines cut by the work
budget or a line limit (\`import_work_spent\`), the cut runs past the cap as one
(\`import_line_notices_capped\`), text after a nested list split into a new item
(\`list_item_split\`), a fence's old name dropped (\`old_name_dropped\`), a
\`portabledoc\` fence that is not blocks kept as code or text, levels nested past
the limits kept as text (\`nesting_kept_as_text\`), and the whole text kept as
one code block when the import fell back (\`import_fell_back\`).
\`--json\` prints \`{ ok, file, doc, notices }\`, or \`{ ok, file, output, notices }\`
with \`-o\`, and \`{ ok: false, file, error }\` when a file cannot be read or written
(with \`output\` too when the \`-o\` file cannot be written; \`file\` is always the input).
\`error\` is \`{ kind, message }\`: \`kind\` is \`"read"\` for an input that cannot be
read or \`"write"\` for an output that cannot be written.`;

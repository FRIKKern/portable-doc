// SPDX-License-Identifier: Apache-2.0
// `portable-doc relink`: rewrite one address to another across docs, for a page or image that moved.

import fs from 'node:fs';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { UsageError, jsonText, load, parseArgs, readUtf8, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { addresses } from './links.js';

export const order = 8.6;
export const synopsis = '<old> <new> [file...] [--write]';
export const summary = 'rewrite one address to another across docs, for a moved page or image';
export const usage = `Usage: portable-doc relink <old> <new> [file...] [--write] [--prefix] [--json]

Finds each address equal to <old>, or <old>#fragment (the fragment is kept), in the places
links reads: link marks and link nodes, and the href, src, poster and url of blocks, nested
ones too. Without --write it names each place, one line each: the file, the block path, old -> new.
A folder stands for every .json file under it.
  --write   rewrite each file that has one, laid out as format lays it out, and name it
  --prefix  move every address under <old> to <new>, keeping the rest (path, query, #fragment);
            each prefix ends with / or is a whole scheme and host, such as https://docs.example
  --json    print a JSON list of { file, path, from, to } for each place, with --write of
            { file, relinked } for each file rewritten, then { errors: [{ file, message }] }
            when a file could not be read or was left as it is
Exit: 0 nothing to relink (with --write: rewritten), 1 without --write: some address to relink,
2 usage error, unreadable file, bad JSON, or a file that cannot be written.`;

const flags = { '--write': 'write', '--prefix': 'prefix', '--json': 'json' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A prefix ends with / or is a whole scheme and host, so /docs never matches /docs-old. */
const SITE = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+$/i;
const isPrefix = (p) => p.endsWith('/') || SITE.test(p);

/** `href` with <old> swapped for <new>, its #fragment kept; null when it is not <old>.
 * With `prefix`, any `href` under <old> moves under <new>, the rest of it kept. */
export function moved(href, from, to, prefix = false) {
  if (prefix) {
    if (!href.startsWith(from)) return null;
    const rest = href.slice(from.length);
    if (!from.endsWith('/') && rest !== '' && !/^[/?#]/.test(rest)) return null;
    if (to.endsWith('/') && rest.startsWith('/')) return to + rest.slice(1);
    if (!to.endsWith('/') && rest !== '' && !/^[/?#]/.test(rest)) return `${to}/${rest}`;
    return to + rest;
  }
  if (href === from) return to;
  if (!from.includes('#') && href.startsWith(`${from}#`)) return to + href.slice(from.length);
  return null;
}

export async function run(args, io) {
  const { files: words, opts } = parseArgs(flags, args);
  if (words.length < 2) throw new UsageError('give the old address and the new one');
  const [from, to, ...files] = words;
  if (from === '' || to === '') throw new UsageError('an address cannot be empty');
  if (opts.prefix && !(isPrefix(from) && isPrefix(to))) throw new UsageError('with --prefix, each prefix ends with / or is a whole scheme and host, such as https://docs.example');
  if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  let code = 0;
  let found = 0;
  const rows = [];
  const errors = [];
  const fail = (file, message, text = message) => {
    if (opts.json) errors.push({ file, message });
    else io.stderr(`${file}: ${text}\n`);
    code = 2;
  };
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      fail(input.name, input.failure.message);
      continue;
    }
    const doc = input.doc;
    const places = addresses(Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : [])
      .map((a) => ({ ...a, to: moved(a.href, from, to, opts.prefix) }))
      .filter((a) => a.to !== null);
    if (!places.length) continue;
    found += places.length;
    if (!opts.write && opts.json) {
      for (const a of places) rows.push({ file: input.name, path: a.path, from: a.href, to: a.to });
      continue;
    }
    if (!opts.write) {
      io.stdout(places.map((a) => `${input.name}: ${shown(a.path)}: ${shown(a.href)} -> ${shown(a.to)}\n`).join(''));
      continue;
    }
    // A file whose keys or numbers JSON.parse would not keep as written is left as it is, as format leaves it.
    const lossy = lossyAt(readUtf8(file).replace(/^﻿/, ''));
    if (lossy) {
      const message = `left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`;
      fail(input.name, message, shown(message));
      continue;
    }
    for (const a of places) for (const set of a.sets) set(a.to);
    try {
      fs.writeFileSync(file, jsonText(doc));
      if (opts.json) rows.push({ file: input.name, relinked: places.length });
      else io.stdout(`${input.name}: relinked ${places.length}\n`);
    } catch (error) {
      fail(input.name, `cannot write: ${writeWords(error)}`);
    }
  }
  if (opts.json) {
    if (errors.length) rows.push({ errors });
    io.stdout(jsonText(rows));
  } else if (!found && code === 0) io.stdout(`no address ${opts.prefix ? 'starts with' : 'is'} ${shown(from)}\n`);
  return code || (found && !opts.write ? 1 : 0);
}

export const readme = `## Relink

\`\`\`console
$ npx portable-doc relink ./tides.json ./harbour/tides.json content/
content/notes.json: /blocks/1: ./tides.json -> ./harbour/tides.json
content/notes.json: /blocks/3/slots/body/0: ./tides.json#noon -> ./harbour/tides.json#noon
$ npx portable-doc relink ./tides.json ./harbour/tides.json content/ --write
content/notes.json: relinked 2
\`\`\`

When a page or an image moves, every doc that links it must change, and
editing JSON by hand misses the nested ones. \`relink\` finds each address
equal to the old one, or the old one with a \`#fragment\` (the fragment is
kept), in the places \`links\` reads: link marks and link nodes, and the
\`href\`, \`src\`, \`poster\` and \`url\` of blocks, nested blocks too. Other
addresses are left alone. Without \`--write\` it names each place (the file,
the block path, old -> new) and exits 1 when there is one, so a CI step can
catch a stale link. \`--write\` rewrites each file that has one, laid out as
\`format\` lays it out, and names it. A folder stands for every \`.json\` file
under it. Exit 2 for an unreadable file, bad JSON, or a file that cannot be
written.

When a whole site or folder moves, \`--prefix\` moves every address under
the old prefix to the new one, keeping the rest of it (path, query,
\`#fragment\`):

\`\`\`console
$ npx portable-doc relink --prefix https://old.example/docs/ https://docs.example/ content/
content/guide.json: /blocks/2: https://old.example/docs/a#x -> https://docs.example/a#x
content/guide.json: /blocks/4: https://old.example/docs/img/b.png -> https://docs.example/img/b.png
\`\`\`

Each prefix ends with \`/\` or is a whole scheme and host, such as
\`https://docs.example\`, so \`https://old.example/docs/\` never matches
\`https://old.example/docs-old/\`; any other prefix is a usage error (exit 2).

\`--json\` prints the places as a list of \`{ file, path, from, to }\` for
scripts, and with \`--write\` the files it rewrote as \`{ file, relinked }\`.
A file it could not read, or left as it is, adds one last entry
\`{ errors: [{ file, message }] }\`. It works with \`--prefix\`; the exit
codes are the same.`;

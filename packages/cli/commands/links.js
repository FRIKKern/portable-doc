// SPDX-License-Identifier: Apache-2.0
// `portable-doc links`: every address a doc holds, with its words and the block path it sits in.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { links } from '../link-list.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 8.5;
export const synopsis = '[file...]';
export const summary = 'list every link in a doc with its words and block path';
export const usage = `Usage: portable-doc links [file...] [--json | --check] [--by-address]

Each address in a doc, nested blocks too: inline links (link marks and link nodes),
and the href, src, poster and url of blocks such as image, video and a card's action.
One line each: the address, its words and the block path it sits in.
A folder stands for every .json file under it; each doc's links are listed under its name.
  --json   print the links as a JSON list of { href, text, path }; more than one doc as a list of { file, links }
  --check  look up each relative address (./guide.json, ../img/a.png, other.html#part) from the doc's folder
           and print '<file>: missing <address> at <block path>' for each that is not there; URLs, /paths,
           mailto:, tel:, data: and #fragments are skipped and counted on one summary line. Not for stdin.
  --by-address  each distinct address once, most used first: its count, the address and the files using it;
           with --json a list of { href, count, places: [{ file, path }] }. Not with --check.
Exit: 0 listed (a doc without links says so) or nothing missing, 1 a relative address is missing,
2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--check': 'check', '--by-address': 'byAddress' };

// addresses and links live in link-list.js, so the playground can bundle them.
export { addresses, links } from '../link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

const line = (indent) => (l) => `${indent}${l.href === '' ? '(no address)' : shown(l.href)}  ${l.text === '' ? '(no text)' : shown(l.text)}  ${shown(l.path)}\n`;
const listed = (d) => (d.links.length ? `${d.file}:\n${d.links.map(line('  ')).join('')}` : `${d.file}: no links\n`);

// A relative address: no scheme (https:, mailto:, data:), not from the root (/ or //), not only a #fragment.
export const isRelative = (href) => href !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('/') && !href.startsWith('#');

// The file a relative address names: its ?query and #fragment dropped, %-escapes decoded.
function target(href) {
  const file = href.replace(/[?#][\s\S]*$/, '');
  try {
    return decodeURIComponent(file);
  } catch {
    return file;
  }
}

/**
 * One doc's relative addresses looked up from the folder of `file`: { missing: [{ href, path }], checked, skipped }.
 * A doc read from stdin ('-') with a relative address is a usage error: it has no folder.
 */
export function missingLinks(file, doc) {
  const all = links(blocksOf(doc));
  const near = all.filter((l) => isRelative(l.href));
  if (near.length && file === '-') throw new UsageError('--check cannot look up relative links in a doc read from stdin: give its file');
  const missing = near.filter((l) => !fs.existsSync(path.resolve(path.dirname(file), target(l.href)))).map((l) => ({ href: l.href, path: l.path }));
  return { missing, checked: near.length, skipped: all.length - near.length };
}

/** --check: each relative address looked up from its doc's folder; exit 1 when one is missing. */
async function check(inputs, io) {
  let [checked, missing, skipped, failed] = [0, 0, 0, false];
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const found = missingLinks(file, input.doc);
    checked += found.checked;
    skipped += found.skipped;
    missing += found.missing.length;
    for (const l of found.missing) io.stdout(`${input.name}: missing ${shown(l.href)} at ${shown(l.path)}\n`);
  }
  const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  io.stdout(`${s(checked, 'relative link')} checked, ${missing} missing; ${s(skipped, 'other link')} skipped (URLs, /paths, mailto:, tel:, data:, #fragments)\n`);
  return failed ? 2 : missing ? 1 : 0;
}

/** --by-address: each distinct address once, with the places using it, most used first (ties: first seen). */
export function byAddress(docs) {
  const groups = new Map();
  for (const d of docs) {
    if (d.error) continue;
    for (const l of d.links) {
      if (!groups.has(l.href)) groups.set(l.href, { href: l.href, count: 0, places: [] });
      const g = groups.get(l.href);
      g.count++;
      g.places.push({ file: d.file, path: l.path });
    }
  }
  return Array.from(groups.values()).sort((a, b) => b.count - a.count);
}

const files = (g) => {
  const seen = [];
  for (const p of g.places) if (!seen.includes(p.file)) seen.push(p.file);
  return seen.join(', ');
};
const grouped = (g) => `${g.count}  ${g.href === '' ? '(no address)' : shown(g.href)}  ${files(g)}\n`;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.json && opts.check) throw new UsageError('--json and --check cannot be used together');
  if (opts.byAddress && opts.check) throw new UsageError('--by-address and --check cannot be used together');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  if (opts.check) return check(inputs, io);
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      docs.push({ file: input.name, error: input.failure });
      continue;
    }
    const doc = input.doc;
    docs.push({ file: input.name, links: links(blocksOf(doc)) });
  }
  if (opts.byAddress) {
    const groups = byAddress(docs);
    io.stdout(opts.json ? jsonText(groups) : groups.length ? groups.map(grouped).join('') : failed ? '' : 'no links\n');
    return failed ? 2 : 0;
  }
  if (one) {
    if (failed) return 2;
    const d = docs[0];
    io.stdout(opts.json ? jsonText(d.links) : d.links.length ? d.links.map(line('')).join('') : `${d.file}: no links\n`);
    return 0;
  }
  io.stdout(opts.json ? jsonText(docs) : docs.filter((d) => !d.error).map(listed).join(''));
  return failed ? 2 : 0;
}

export const readme = `## Links

\`\`\`console
$ npx portable-doc links notes.json
https://example.com/tides  tide tables  /blocks/1
/img/harbour.jpg  The harbour at dawn  /blocks/2
https://example.com/fuel  Fuel dock  /blocks/3/slots/body/0
\`\`\`

Every address a doc holds, nested blocks too (in a section, a callout's body,
a card), so you can check them before publishing: inline links, as a link
mark or a link node, and the \`href\`, \`src\`, \`poster\` and \`url\` of blocks
such as an image, a video or a card's action. Each line is the address, its
words (the link text, or an image's alt, an action's label) and the block path
it sits in. \`--json\` prints a list of \`{ href, text, path }\`. Give a folder,
or more than one file, and each doc's links are listed under its name (\`--json\`:
a list of \`{ file, links }\`). A doc without links prints \`<file>: no links\`
and exits 0; an unreadable file or bad JSON exits 2.

\`\`\`console
$ npx portable-doc links --by-address docs
2  https://example.com/tides  docs/harbour.json, docs/tides.json
1  ./guide.json  docs/harbour.json
\`\`\`

\`--by-address\` lists each distinct address once, most used first, with how
many places use it and the files they are in, so before moving a page or
retiring an image you see what points at it. Addresses that differ only in
their \`#fragment\` stay separate. \`--json\` prints a list of \`{ href, count,
places: [{ file, path }] }\`; \`--by-address\` with \`--check\` is a usage error.

\`\`\`console
$ npx portable-doc links --check docs
docs/guide.json: missing ./img/map.png at /blocks/4
3 relative links checked, 1 missing; 2 other links skipped (URLs, /paths, mailto:, tel:, data:, #fragments)
\`\`\`

\`--check\` looks up each relative address (\`./guide.json\`, \`../img/a.png\`,
\`other.html#part\`) from the doc's folder, so a renamed file does not break its
links silently. Each one that is not there prints \`<file>: missing <address> at
<block path>\` and the run exits 1. URLs, \`/\` paths, \`mailto:\`, \`tel:\`,
\`data:\` and \`#fragment\` links are skipped and counted on the summary line. A
doc on stdin has no folder, so relative links there are a usage error.`;

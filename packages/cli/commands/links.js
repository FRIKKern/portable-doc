// SPDX-License-Identifier: Apache-2.0
// `portable-doc links`: every address a doc holds, with its words and the block path it sits in.

import fs from 'node:fs';
import path from 'node:path';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { eachBlock } from './outline.js';
import { markHref } from './stats.js';

export const order = 8.5;
export const synopsis = '[file...]';
export const summary = 'list every link in a doc with its words and block path';
export const usage = `Usage: portable-doc links [file...] [--json | --check]

Each address in a doc, nested blocks too: inline links (link marks and link nodes),
and the href, src, poster and url of blocks such as image, video and a card's action.
One line each: the address, its words and the block path it sits in.
A folder stands for every .json file under it; each doc's links are listed under its name.
  --json   print the links as a JSON list of { href, text, path }; more than one doc as a list of { file, links }
  --check  look up each relative address (./guide.json, ../img/a.png, other.html#part) from the doc's folder
           and print '<file>: missing <address> at <block path>' for each file that is not there; URLs,
           mailto:, tel:, data:, '#part' and '/root' addresses are skipped and counted in one line
Exit: 0 listed (a doc without links says so), or --check found every file; 1 --check found a missing file;
2 usage error (--check of stdin with relative links: no folder), unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--check': 'check' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// The fields that hold an address, as @portable-doc/text names them (ADDRESS_KEYS).
const ADDRESS = ['href', 'src', 'poster', 'url'];
const LABEL = ['alt', 'label', 'caption', 'title', 'text', 'name'];
// One JSON Pointer step: ~ and / escaped, as eachBlock writes block paths.
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

/** The flat text of an inline tree: each leaf's value (or its old name text), children read through. */
function words(v, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map((x) => words(x, depth + 1)).join('');
  if (!isMap(v)) return '';
  if (typeof v.value === 'string') return v.value;
  return typeof v.text === 'string' ? v.text : words(v.children, depth + 1);
}

const hrefOf = (n) => {
  const href = (isMap(n.attrs) ? n.attrs.href : undefined) ?? n.href;
  return typeof href === 'string' ? href : '';
};
const labelOf = (n) => LABEL.map((k) => n[k]).find((v) => typeof v === 'string' && v !== '') ?? '';

/**
 * Every link under `blocks`, in document order, nested blocks too: { href, text, path }, path the
 * block's. A link node is one link; neighbouring text leaves under one link mark are one link.
 */
export function links(blocks) {
  const paths = new Set();
  eachBlock(blocks, (_, path) => paths.add(path));
  const out = [];
  eachBlock(blocks, (block, path) => {
    // A nested block is skipped here: eachBlock visits it with its own path.
    const walk = (v, at, depth) => {
      if (depth >= MAX_VALUE_DEPTH) return;
      if (Array.isArray(v)) {
        let run = null;
        v.forEach((x, i) => {
          if (paths.has(`${at}/${i}`)) return void (run = null);
          const href = isMap(x) && x.type !== 'link' ? markHref(x) : null;
          if (href === null) run = null;
          else if (run !== null && run.href === href) run.text += words(x);
          else out.push((run = { href, text: words(x), path }));
          walk(x, `${at}/${i}`, depth + 1);
        });
        return;
      }
      if (!isMap(v)) return;
      if (v.type === 'link' && v !== block) return void out.push({ href: hrefOf(v), text: words(v.children), path });
      for (const k of ADDRESS) if (typeof v[k] === 'string') out.push({ href: v[k], text: labelOf(v), path });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && !paths.has(`${at}/${step(k)}`)) walk(x, `${at}/${step(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return out.map((l) => ({ ...l, text: l.text.trim() }));
}

// A scheme (https:, mailto:, data:), '//host', '#part', '/root' or no address: not a file beside the doc.
const relative = (href) => href !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^[#/\\]/.test(href);
/** The file a relative address names, query and fragment cut, %-escapes read. */
function target(dir, href) {
  const bare = href.replace(/[?#].*$/s, '');
  let file = bare;
  try {
    file = decodeURIComponent(bare);
  } catch {
    // a stray % stays as written
  }
  return path.resolve(dir, file === '' ? '.' : file);
}

/** --check: each relative address whose file is missing, beside each doc file. */
function check(docs, io) {
  let missing = 0;
  let skipped = 0;
  for (const d of docs) {
    for (const l of d.links) {
      if (!relative(l.href)) skipped++;
      else if (!fs.existsSync(target(path.dirname(d.path), l.href))) {
        missing++;
        io.stdout(`${d.file}: missing ${shown(l.href)} at ${shown(l.path)}\n`);
      }
    }
  }
  if (skipped) io.stdout(`skipped ${skipped} ${skipped === 1 ? 'link' : 'links'} not to a file (URL, mailto:, tel:, data:, #part or /root)\n`);
  return missing ? 1 : 0;
}

const line = (indent) => (l) => `${indent}${l.href === '' ? '(no address)' : shown(l.href)}  ${l.text === '' ? '(no text)' : shown(l.text)}  ${shown(l.path)}\n`;
const listed = (d) => (d.links.length ? `${d.file}:\n${d.links.map(line('  ')).join('')}` : `${d.file}: no links\n`);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  if (opts.json && opts.check) throw new UsageError('--check prints lines; give --json or --check, not both');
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
    const found = links(Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
    if (opts.check && file === '-' && found.some((l) => relative(l.href))) {
      throw new UsageError('--check needs the doc as a file: its relative links are looked up from its folder');
    }
    docs.push({ file: input.name, path: file, links: found });
  }
  if (opts.check) {
    const status = check(docs.filter((d) => !d.error), io);
    return failed ? 2 : status;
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

\`--check\` looks up each relative address (\`./guide.json\`, \`../img/a.png\`,
\`other.html#part\`) from the doc's own folder and prints
\`<file>: missing <address> at <block path>\` for each file that is not there,
then exits 1; it exits 0 when every file is there. URLs, \`mailto:\`, \`tel:\`,
\`data:\`, \`#part\` and \`/root\` addresses are skipped and counted in one line.
A doc on stdin has no folder, so \`--check\` of one with relative links is a
usage error.`;

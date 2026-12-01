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
           and print '<file>: missing <address> at <block path>' for each that is not there; URLs, /paths,
           mailto:, tel:, data: and #fragments are skipped and counted on one summary line. Not for stdin.
Exit: 0 listed (a doc without links says so) or nothing missing, 1 a relative address is missing,
2 usage error, unreadable file or bad JSON.`;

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

// Write an address back where it was read: attrs.href when that holds it, else href.
const setHref = (n) => (href) => {
  if (isMap(n.attrs) && typeof n.attrs.href === 'string') n.attrs.href = href;
  else n.href = href;
};
// The mark markHref reads: the first link mark.
const markOf = (n) => n.marks.find((m) => m === 'link' || (isMap(m) && m.type === 'link'));

/**
 * Every address under `blocks`, in document order, nested blocks too: { href, text, path, sets },
 * path the block's, sets the writers that put a new address in each place it is held. A link node
 * is one; neighbouring text leaves under one link mark are one, with a writer for each leaf's mark.
 */
export function addresses(blocks) {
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
          const set = href === null ? null : isMap(markOf(x)) ? setHref(markOf(x)) : () => {};
          if (href === null) run = null;
          else if (run !== null && run.href === href) (run.text += words(x)), run.sets.push(set);
          else out.push((run = { href, text: words(x), path, sets: [set] }));
          walk(x, `${at}/${i}`, depth + 1);
        });
        return;
      }
      if (!isMap(v)) return;
      if (v.type === 'link' && v !== block) return void out.push({ href: hrefOf(v), text: words(v.children), path, sets: [setHref(v)] });
      for (const k of ADDRESS) if (typeof v[k] === 'string') out.push({ href: v[k], text: labelOf(v), path, sets: [(href) => void (v[k] = href)] });
      for (const [k, x] of Object.entries(v)) if (k !== 'marks' && !paths.has(`${at}/${step(k)}`)) walk(x, `${at}/${step(k)}`, depth + 1);
    };
    walk(block, path, 0);
  });
  return out;
}

/** Every link under `blocks`, as addresses finds them: { href, text, path }, text trimmed. */
export const links = (blocks) => addresses(blocks).map(({ href, text, path }) => ({ href, text: text.trim(), path }));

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
    const all = links(blocksOf(input.doc));
    const near = all.filter((l) => isRelative(l.href));
    if (near.length && file === '-') throw new UsageError('--check cannot look up relative links in a doc read from stdin: give its file');
    skipped += all.length - near.length;
    for (const l of near) {
      checked++;
      if (fs.existsSync(path.resolve(path.dirname(file), target(l.href)))) continue;
      missing++;
      io.stdout(`${input.name}: missing ${shown(l.href)} at ${shown(l.path)}\n`);
    }
  }
  const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  io.stdout(`${s(checked, 'relative link')} checked, ${missing} missing; ${s(skipped, 'other link')} skipped (URLs, /paths, mailto:, tel:, data:, #fragments)\n`);
  return failed ? 2 : missing ? 1 : 0;
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.json && opts.check) throw new UsageError('--json and --check cannot be used together');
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

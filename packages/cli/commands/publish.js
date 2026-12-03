// SPDX-License-Identifier: Apache-2.0
// `portable-doc publish --to antora`: a folder of docs as an Antora component: AsciiDoc pages, images, nav.adoc and antora.yml.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { toAsciiDoc } from '@portable-doc/text';
import { anchors } from '../anchors.js';
import { eachBlock, isHeading } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { readConfig } from '../config.js';
import { outline } from '../doc-anchors.js';
import { loadDoc } from '../load-doc.js';
import { titleOf } from '../outline-folder.js';
import { UsageError, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { images } from './images.js';
import { addresses, isRelative, target } from './links.js';
import { MAX_DOC_BYTES } from './rename.js';

export const MAX_DOCS = 10_000;
/** The first line of each page and nav.adoc publish writes: a file that starts with it is replaced with no --force. */
export const MARK = '// Written by portable-doc publish; the next run replaces this file.';

export const order = 3.25;
export const synopsis = '<folder> --to antora -o <folder>';
export const summary = 'write a folder of docs as an Antora component: AsciiDoc pages, images, nav.adoc and antora.yml';
export const usage = `Usage: portable-doc publish <folder> --to antora -o <out> [--name N] [--version V] [--force] [--dry-run]

Writes every .json doc and .md or .markdown note under the folder as an Antora component in <out>:
each doc as AsciiDoc (render's writer) at modules/ROOT/pages/<its path>.adoc, a relative link to
another doc as xref:<path>.adoc#anchor[words], each local image copied to modules/ROOT/images/ with
its image:: target set to match, modules/ROOT/nav.adoc as nested * xref: lines in outline order
(each doc by its title, each subfolder a line above its docs), and antora.yml with name, version
and nav; an antora.yml already there keeps its other keys. Nothing outside the folder is read: an
image out of it keeps its address, with a line on stderr, as does a link to no doc in it. At most
10,000 docs.
  --to antora      the kind of site to write (antora is the one there is)
  -o, --output <f> the component folder to write into, created if missing
  --name <n>       the component name (default: the folder's name, lowercased)
  --version <v>    the component version (default ~, a versionless component)
  --force          replace files publish did not write
  --dry-run        list the files it would write; write nothing
Exit: 0 written or listed, 2 usage error, unreadable file, bad JSON, not a doc, over 10,000 docs, a doc
over 32 MiB, two docs for one page, a file there that publish did not write (without --force or
--dry-run; nothing is written) or a file that cannot be written.`;

export const flags = { '--to': 'to=', '--output': 'output=', '-o': 'output=', '--name': 'name=', '--version': 'version=', '--force': 'force', '--dry-run': 'dryRun' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const posix = (rel) => rel.split(path.sep).join('/');
const pageOf = (rel) => posix(rel).replace(/\.(?:json|md|markdown)$/i, '.adoc');
const within = (root, file) => {
  const rel = path.relative(root, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const realOf = (file) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return null;
  }
};
// A macro target as AsciiDoc reads it (a space, bracket or brace encoded), and words in a macro's [].
const macroTarget = (s) => s.replace(/[\s[\]{}]/g, (c) => encodeURIComponent(c));
const navWords = (s) => s.replace(/\s+/g, ' ').trim().replace(/\]/g, '\\]');
const yamlWord = (s) => (/^[a-z][\w.-]*$/i.test(s) && !/^(?:true|false|null|yes|no|on|off|y|n)$/i.test(s) ? s : JSON.stringify(s));
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Each heading with no id of its own given its anchor, so an xref to page.adoc#anchor finds the [[anchor]] the writer puts there. */
function anchorHeadings(blocks) {
  const heads = [];
  eachBlock(blocks, (b) => void (isHeading(b) && heads.push(b)));
  const names = anchors(outline(blocks));
  heads.forEach((b, i) => {
    if (typeof b.id !== 'string' || b.id.trim() === '') b.id = names[i];
  });
}

/** nav.adoc for `docs` ([{ rel, doc }] in outline order): a line per subfolder, then its docs one * deeper. */
function navText(docs) {
  const lines = [MARK];
  let open = [];
  for (const { rel, doc } of docs) {
    const dir = path.posix.dirname(posix(rel));
    const dirs = dir === '.' ? [] : dir.split('/');
    let same = 0;
    while (same < open.length && same < dirs.length && open[same] === dirs[same]) same++;
    for (let i = same; i < dirs.length; i++) lines.push(`${'*'.repeat(i + 1)} ${navWords(dirs[i])}`);
    open = dirs;
    lines.push(`${'*'.repeat(dirs.length + 1)} xref:${macroTarget(pageOf(rel))}[${navWords(titleOf(doc, rel))}]`);
  }
  return `${lines.join('\n')}\n`;
}

const OWN = ['name', 'version', 'nav'];
/** antora.yml with name, version and nav set: `existing` (its text, or null) keeps every other top-level key and comment as written. */
function antoraYml(existing, name, version) {
  const own = { name: `name: ${yamlWord(name)}`, version: `version: ${version === '~' ? '~' : yamlWord(version)}`, nav: 'nav:\n- modules/ROOT/nav.adoc' };
  const out = [];
  const set = new Set();
  let skip = false;
  for (const line of existing === null ? [] : existing.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')) {
    // A key at column 0 starts a block; indented, list, comment and blank lines belong to the one above.
    const key = /^([\w-]+)\s*:(?:\s|$)/.exec(line)?.[1];
    if (key !== undefined) skip = OWN.includes(key);
    if (skip && key !== undefined && !set.has(key)) set.add(key), out.push(own[key]);
    if (!skip) out.push(line);
  }
  for (const key of OWN) if (!set.has(key)) out.push(own[key]);
  return `${out.join('\n')}\n`;
}

/** Whether `file` is there and publish did not write it: a page or nav.adoc without MARK, an image with other bytes than w's. */
function clashes(file, w) {
  let had;
  try {
    had = fs.readFileSync(file);
  } catch (error) {
    return error?.code !== 'ENOENT';
  }
  if (w.ours) return !had.toString('utf8').startsWith(`${MARK}\n`);
  try {
    return !had.equals(fs.readFileSync(w.from));
  } catch {
    return true;
  }
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.to === undefined) throw new UsageError('give --to antora, the kind of site to write');
  if (opts.to !== 'antora') throw new UsageError(`--to takes antora, not ${shown(opts.to)}`);
  if (files.length !== 1) throw new UsageError('give one folder of docs to publish');
  const [folder] = files;
  if (folder === '-' || !isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder; publish takes a folder of docs`);
  if (opts.output === undefined) throw new UsageError('give -o <folder>, the component folder to write');
  if (fs.existsSync(opts.output) && !isFolder(opts.output)) throw new UsageError(`-o ${shown(opts.output)} is a file, not a folder`);
  const name = opts.name ?? (path.basename(path.resolve(folder)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'docs');
  if (!/^\w[\w.-]*$/.test(name)) throw new UsageError(`--name takes letters, digits, ., _ and -, not ${shown(name)}`);
  const version = opts.version ?? '~';
  if (/[\n\r]/.test(version)) throw new UsageError('--version is one line');

  const root = fs.realpathSync(folder);
  const list = docsAndNotes(folder, readConfig(folder));
  if (list.length > MAX_DOCS) return io.stderr(`${list.length} docs under ${shown(folder)}, over the ${MAX_DOCS.toLocaleString('en')} publish takes; publish a smaller folder\n`), 2;
  const docs = [];
  let failed = false;
  for (const file of list) {
    const real = realOf(file);
    if (real !== null && !within(root, real)) {
      io.stderr(`${shown(file)}: a link out of the folder, not read\n`);
      continue;
    }
    if (real !== null && fs.statSync(real).size > MAX_DOC_BYTES) {
      failed = true;
      io.stderr(`${shown(file)}: over 32 MiB, not read\n`);
      continue;
    }
    const input = await loadDoc(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file: path.resolve(file), rel: path.relative(folder, file), doc: input.doc });
  }
  if (failed) return 2;
  const pages = new Map(docs.map((d) => [d.file, pageOf(d.rel)]));
  const taken = new Map();
  for (const d of docs) {
    const page = pages.get(d.file);
    if (taken.has(page)) return io.stderr(`${shown(taken.get(page))} and ${shown(d.rel)} would both be pages/${shown(page)}; rename one\n`), 2;
    taken.set(page, d.rel);
  }

  const writes = []; // { rel under <out>, data, ours: publish's own text, or from: an image file }
  // The writer keeps a relative link only when it starts ./, which Antora reads from the page's own
  // folder. Each link to a doc goes in under a ./ folder no doc can name, taken off once written, so
  // its xref path is the component's.
  const via = `./.publish-${crypto.randomBytes(8).toString('hex')}/`;
  const copied = new Map();
  for (const d of docs) {
    const blocks = blocksOf(d.doc);
    for (const a of addresses(blocks)) {
      if (!isRelative(a.href)) continue;
      const page = pages.get(path.resolve(path.dirname(d.file), target(a.href)));
      if (page === undefined) continue;
      a.sets.forEach((set) => set(`${via}${page}${/#[\s\S]*$/.exec(a.href)?.[0] ?? ''}`));
    }
    for (const { block } of images(blocks)) {
      if (typeof block.src !== 'string' || !isRelative(block.src)) continue;
      const real = realOf(path.resolve(path.dirname(d.file), target(block.src)));
      if (real === null || !within(root, real) || !fs.statSync(real).isFile()) {
        io.stderr(`${shown(d.rel)}: image ${shown(block.src)} is not a file in the folder, left as it is\n`);
        continue;
      }
      const rel = posix(path.relative(root, real));
      if (!copied.has(rel)) copied.set(rel, real), writes.push({ rel: `modules/ROOT/images/${rel}`, from: real });
      block.src = rel;
    }
    anchorHeadings(blocks);
    const text = toAsciiDoc(d.doc).split(`xref:${via}`).join('xref:');
    writes.push({ rel: `modules/ROOT/pages/${pages.get(d.file)}`, data: `${MARK}\n${text}`, ours: true });
  }
  writes.push({ rel: 'modules/ROOT/nav.adoc', data: navText(docs), ours: true });
  const yml = path.join(opts.output, 'antora.yml');
  let had = null;
  try {
    had = fs.readFileSync(yml, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') return io.stderr(`${shown(yml)}: cannot read: ${writeWords(error)}\n`), 2;
  }
  writes.push({ rel: 'antora.yml', data: antoraYml(had, name, version) });

  const at = (w) => path.join(opts.output, w.rel);
  const clash = (w) => w.rel !== 'antora.yml' && clashes(at(w), w);
  if (opts.dryRun) {
    io.stdout(writes.map((w) => `${shown(at(w))}${clash(w) ? '  there, not written by publish: --force replaces it' : ''}\n`).join(''));
    return 0;
  }
  const there = opts.force ? [] : writes.filter(clash);
  if (there.length) return io.stderr(there.map((w) => `${shown(at(w))}: already there, not written by publish (--force replaces it); nothing written\n`).join('')), 2;
  for (const w of writes) {
    try {
      fs.mkdirSync(path.dirname(at(w)), { recursive: true });
      if (w.from) fs.copyFileSync(w.from, at(w));
      else fs.writeFileSync(at(w), w.data);
    } catch (error) {
      return io.stderr(`${shown(at(w))}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  io.stdout(`${shown(opts.output)}: ${count(docs.length, 'page')}, ${count(copied.size, 'image')}, nav.adoc and antora.yml\n`);
  return 0;
}

export const readme = `## Publish

\`\`\`console
$ npx portable-doc publish docs --to antora -o site --name harbour
site: 2 pages, 0 images, nav.adoc and antora.yml
\`\`\`

A folder of docs as an [Antora](https://antora.org) component, for a team
whose site Antora builds. Each \`.json\` doc and \`.md\` or \`.markdown\` note
becomes \`modules/ROOT/pages/<its path>.adoc\`, written by render's AsciiDoc
writer. A relative link to another doc in the folder becomes
\`xref:<path>.adoc#anchor[words]\`, and each heading gets the anchor a link
to it uses. A local image is copied to \`modules/ROOT/images/\` under its path
in the folder, and its \`image::\` target set to match. \`modules/ROOT/nav.adoc\`
lists the docs in outline order as nested \`* xref:\` lines, each by its title,
each subfolder a line above its docs. \`antora.yml\` gets \`name\` (\`--name\`,
or the folder's name), \`version\` (\`--version\`, default \`~\`) and \`nav\`;
one already there keeps its other keys and comments.

Each page and \`nav.adoc\` starts with a comment saying publish wrote it, and
the next run replaces them; any other file already there stops the run before
anything is written, unless \`--force\`. \`--dry-run\` lists the files it would
write and writes nothing. Nothing outside the folder is read: an image that
leads out of it keeps its address, with a line on stderr, and so does a link to
a file that is not a doc in the folder. At most 10,000
docs, each under 32 MiB. Exit 0 when written or listed, 2 for a usage error, a
doc that cannot be read or a file it would not replace.`;

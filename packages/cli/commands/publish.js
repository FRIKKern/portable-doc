// SPDX-License-Identifier: Apache-2.0
// `portable-doc publish`: a folder of docs as a MkDocs or Docusaurus site source, pages, images and the nav file.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { UsageError, errorLine, moreLine, parseArgs, readWords, writeWords } from '../shared.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { addresses } from '../link-list.js';
import { titleOf } from '../outline-folder.js';
import { shown } from '../words.js';
import { images } from './images.js';
import { isRelative, target } from './links.js';

export const order = 3.25;
export const synopsis = '<folder> --to <mkdocs or docusaurus> -o <folder>';
export const summary = "write a folder of docs as a MkDocs or Docusaurus site source: pages, images and the nav from the folder's outline";
export const usage = `Usage: portable-doc publish <folder> --to mkdocs -o <folder> [--force] [--dry-run]
       portable-doc publish <folder> --to docusaurus -o <folder> [--force] [--dry-run]

Each .json doc under the folder, in file-name order, becomes docs/<name>.md at the same path in the site folder.
  --to <mkdocs|docusaurus>  mkdocs: MkDocs Material admonitions, and nav: in mkdocs.yml (its other keys kept);
                            docusaurus: :::note admonitions, and sidebars.js with one category per folder
  -o, --output <folder>     the site folder to write
  --force                   overwrite a file publish did not write, or one changed since it wrote it
  --dry-run                 list each file it would write; write nothing
A link to a doc of the folder points at its page (mkdocs: ./page.md#anchor; docusaurus: the doc id),
and each local image a doc shows is copied beside its page. At most 10,000 docs; nothing outside the folder is read.
Exit: 0 written (or listed), 1 a doc is invalid or a file publish did not write is in the way,
2 usage error, unreadable folder or doc, or an output that cannot be written.`;

export const flags = { '--to': 'to=', '--output': 'output=', '-o': 'output=', '--force': 'force', '--dry-run': 'dryRun' };
export const MAX_DOCS = 10000;
const SITES = ['mkdocs', 'docusaurus'];
// What publish wrote last time, each file's sha-256, so a hand edit is never overwritten.
const RECORD = '.portable-doc-publish';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const posix = (rel) => rel.split(path.sep).join('/');
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const inside = (rel) => rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
const realOf = (at) => {
  try {
    return fs.realpathSync(at);
  } catch {
    return null;
  }
};

/** The address a site page uses for `to` (a doc id: its path less .json) from page `from`: page.md for mkdocs, the doc id for docusaurus. */
export function pageHref(site, from, to) {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  // A bare a/b.md would read as no address at all to the Markdown writer, so a link down or across starts ./.
  const href = (rel.startsWith('../') ? rel : `./${rel}`) + (site === 'mkdocs' ? '.md' : '');
  return href.split('/').map(encodeURIComponent).join('/');
}

// The pages as a tree in outline order: [{ id, title }] for a page, [{ folder, items }] for a folder.
function navTree(pages) {
  const root = [];
  for (const p of pages) {
    let items = root;
    for (const folder of p.id.split('/').slice(0, -1)) {
      let node = items.find((n) => n.folder === folder);
      if (!node) items.push((node = { folder, items: [] }));
      items = node.items;
    }
    items.push(p);
  }
  return root;
}

const q = JSON.stringify; // a JSON string is a YAML double-quoted scalar too
const yamlNav = (items, pad) => items.map((n) => (n.folder === undefined ? `${pad}- ${q(n.title)}: ${q(`${n.id}.md`)}\n` : `${pad}- ${q(n.folder)}:\n${yamlNav(n.items, `${pad}    `)}`)).join('');
const sidebarItems = (items) => items.map((n) => (n.folder === undefined ? { type: 'doc', id: n.id, label: n.title } : { type: 'category', label: n.folder, items: sidebarItems(n.items) }));

/** mkdocs.yml with its top-level nav: replaced by `nav` (other keys kept as written); a new one names the site `name`. */
export function mkdocsYml(old, nav, name) {
  if (old === null) return `site_name: ${q(name)}\n${nav}`;
  const kept = [];
  let inNav = false;
  for (const line of old.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^nav\s*:/.test(line)) inNav = true;
    else if (inNav && /^[^\s#-]/.test(line)) inNav = false;
    if (!inNav) kept.push(line);
  }
  return `${kept.join('\n').replace(/\n*$/, '\n')}${nav}`;
}

// The output folder's record of what publish wrote: { relative path: sha-256 }.
function readRecord(out) {
  try {
    const files = JSON.parse(fs.readFileSync(path.join(out, RECORD), 'utf8')).files;
    return isMap(files) ? files : {};
  } catch {
    return {};
  }
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('publish takes one folder');
  if (files[0] === '-' || !isFolder(files[0])) throw new UsageError(`publish reads a folder of docs; ${shown(files[0])} is not one`);
  if (!SITES.includes(opts.to)) throw new UsageError(`--to must be mkdocs or docusaurus${opts.to === undefined ? '' : `, not ${shown(opts.to)}`}`);
  if (opts.output === undefined || opts.output === '-') throw new UsageError('give the site folder to write with -o <folder>');
  const folder = path.resolve(files[0]);
  const out = path.resolve(opts.output);
  if (out === folder) throw new UsageError('-o must not be the folder of docs itself');
  const list = jsonFiles(files[0]).filter((f) => !inside(path.relative(out, path.resolve(f))));
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} docs, more than ${MAX_DOCS} at once: publish a smaller folder`);
  const docs = [];
  let invalid = false;
  for (const file of list) {
    const input = await loadDoc(file, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    const result = validate(input.doc);
    if (!result.ok) {
      invalid = true;
      io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    }
    docs.push({ file: path.resolve(file), name: input.name, doc: input.doc, id: posix(path.relative(folder, path.resolve(file))).replace(/\.json$/i, '') });
  }
  if (invalid) return io.stderr('portable-doc publish: nothing written, a doc is invalid\n'), 1;
  const byFile = new Map(docs.map((d) => [d.file, d]));
  const realFolder = realOf(folder);
  const planned = new Map(); // site path -> { data, from } (from: an image file to copy)
  for (const d of docs) {
    const copy = structuredClone(d.doc);
    for (const a of addresses(blocksOf(copy))) {
      if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
      const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
      if (!to) {
        io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
        continue;
      }
      const hash = a.href.indexOf('#');
      for (const set of a.sets) set(pageHref(opts.to, d.id, to.id) + (hash === -1 ? '' : a.href.slice(hash)));
    }
    for (const img of images(blocksOf(copy))) {
      if (img.type === 'field-image' || !isRelative(img.src)) continue;
      const real = realOf(path.resolve(path.dirname(d.file), target(img.src)));
      const rel = real === null || realFolder === null ? '' : path.relative(realFolder, real);
      if (!inside(rel)) io.stderr(`${shown(d.name)}: image ${shown(img.src)} at ${shown(img.path)} is not a file in the folder; not copied\n`);
      else planned.set(`docs/${posix(rel)}`, { from: real });
    }
    planned.set(`docs/${d.id}.md`, { data: toMarkdown(copy, { callouts: opts.to, frontMatter: true }) });
  }
  const nav = navTree(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })));
  let yml = null;
  if (opts.to === 'mkdocs') {
    let old = null;
    try {
      old = fs.readFileSync(path.join(out, 'mkdocs.yml'), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') return io.stderr(`${shown(path.join(opts.output, 'mkdocs.yml'))}: cannot read: ${readWords(error)}\n`), 2;
    }
    yml = mkdocsYml(old, `nav:\n${yamlNav(nav, '  ')}`, path.basename(folder));
  } else planned.set('sidebars.js', { data: `// Written by portable-doc publish from the folder's outline.\nmodule.exports = ${JSON.stringify({ docs: sidebarItems(nav) }, null, 2)};\n` });
  // Each file's bytes; one already there that publish did not write, or that changed since, is in the way.
  const record = readRecord(out);
  const blocked = [];
  for (const [rel, entry] of planned) {
    try {
      entry.bytes = entry.from === undefined ? Buffer.from(entry.data) : fs.readFileSync(entry.from);
    } catch (error) {
      return io.stderr(`${shown(entry.from)}: cannot read: ${readWords(error)}\n`), 2;
    }
    let had = null;
    try {
      had = fs.readFileSync(path.join(out, rel));
    } catch {
      /* not there: nothing in the way */
    }
    if (had !== null && !had.equals(entry.bytes) && record[rel] !== sha(had) && !opts.force) blocked.push(rel);
  }
  for (const rel of blocked) io.stderr(`${shown(path.join(opts.output, rel))}: publish did not write it, or it changed since; not overwritten (--force overwrites it)\n`);
  if (opts.dryRun) {
    const names = [...planned.keys(), ...(yml === null ? [] : ['mkdocs.yml'])].filter((rel) => !blocked.includes(rel));
    io.stdout(names.map((rel) => `would write ${shown(path.join(opts.output, rel))}\n`).join(''));
    return blocked.length ? 1 : 0;
  }
  if (blocked.length) return io.stderr('portable-doc publish: nothing written\n'), 1;
  const written = { ...record };
  const put = (rel, data) => {
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), data);
  };
  for (const [rel, entry] of [...planned, ...(yml === null ? [] : [['mkdocs.yml', { bytes: Buffer.from(yml) }]])]) {
    try {
      put(rel, entry.bytes);
    } catch (error) {
      return io.stderr(`${shown(path.join(opts.output, rel))}: cannot write: ${writeWords(error)}\n`), 2;
    }
    written[rel] = sha(entry.bytes);
  }
  try {
    put(RECORD, `${JSON.stringify({ files: written }, null, 2)}\n`);
  } catch (error) {
    return io.stderr(`${shown(path.join(opts.output, RECORD))}: cannot write: ${writeWords(error)}\n`), 2;
  }
  const pics = [...planned.values()].filter((e) => e.from !== undefined).length;
  io.stderr(`${shown(opts.output)}: ${docs.length} page${docs.length === 1 ? '' : 's'}, ${pics} image${pics === 1 ? '' : 's'} and ${yml === null ? 'sidebars.js' : 'mkdocs.yml'} written for ${opts.to}\n`);
  return 0;
}

export const readme = `## Publish

\`\`\`console
$ npx portable-doc publish content --to mkdocs -o site
$ npx portable-doc publish content --to docusaurus -o website --dry-run
\`\`\`

- Writes a folder of docs as a site source: each \`.json\` doc becomes
  \`docs/<name>.md\` at the same path, written by \`render --format markdown
  --front-matter\` with the site's callouts (\`--callouts mkdocs\` or
  \`--callouts docusaurus\`).
- A link to a doc of the folder points at its page: \`./page.md#anchor\` for
  MkDocs, the doc id (\`./page#anchor\`) for Docusaurus. A link to a \`.json\`
  file that is no doc of the folder stays as written and is named on stderr.
- Each local image a doc shows is copied beside its page, so its \`src\` still
  holds; one outside the folder is named on stderr and not copied.
- The nav follows the folder's outline, file-name order, each page by its
  title: MkDocs gets \`nav:\` in \`mkdocs.yml\`, its other keys (\`theme\`,
  \`plugins\`) kept as written; Docusaurus gets \`sidebars.js\`, one category
  per folder.
- It never overwrites a file it did not write, or one edited since: it names
  each and writes nothing, exit 1; \`--force\` overwrites them. It keeps what it
  wrote in \`.portable-doc-publish\` in the site folder. \`--dry-run\` lists the
  files it would write.
- An invalid doc writes nothing (exit 1). At most 10,000 docs; nothing outside
  the folder is read, and docs under the site folder are not published.`;

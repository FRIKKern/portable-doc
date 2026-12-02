// SPDX-License-Identifier: Apache-2.0
// `portable-doc links`: every address a doc holds, with its words and the block path it sits in.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { slug } from '../anchors.js';
import { docsAndNotes, isFolder } from '../check.js';
import { anchorsOf } from '../doc-anchors.js';
import { addresses, links } from '../link-list.js';
import { checkJson, missingRows } from '../links-check-json.js';
import { externalLinks, isWeb } from '../links-external.js';
import { relinkFile } from '../relink-write.js';
import { csvByAddress, csvRows } from '../links-csv.js';
import { UsageError, closest, closestOnly, jsonText, load, parseArgs, parseDoc } from '../shared.js';
import { shown } from '../words.js';
import { allLinks, missingWikilinks, wikiPages } from '../wikilinks.js';

export const order = 8.5;
export const synopsis = '[file...]';
export const summary = 'list every link in a doc with its words and block path';
export const usage = `Usage: portable-doc links [file...] [--json | --csv | --check [--root <folder>] [--external [--timeout <s>] | --fix [--dry-run]]] [--by-address]

Each address in a doc, nested blocks too: inline links (link marks and link nodes),
and the href, src, poster and url of blocks such as image, video and a card's action.
A wikilink node is listed as [[target]]; in --json it also has kind 'wikilink' and its target.
One line each: the address, its words and the block path it sits in.
A folder stands for every .json doc and .md or .markdown note under it; each doc's links are listed under its name.
A note is read as import reads it, so block paths in the output are its imported doc's.
  --json   print the links as a JSON list of { href, text, path }; more than one doc as a list of { file, links }
  --csv    print a header row, then one RFC 4180 row per link: file, href, text, path; a cell starting with
           =, +, - or @ gets a leading ' so a spreadsheet does not run it. Not with --json or --check.
  --check  look up each relative address (./guide.json, ../img/a.png, other.html#part) from the doc's folder,
           and each #name against the doc's heading anchors and block ids (a .json file's #name against
           that file's), and print '<file>: missing <address> at <block path>' for each that is not there,
           ending in '; did you mean <address>?' when an anchor, id or file is within 2 edits;
           URLs, /paths, mailto:, tel: and data: are skipped and counted on one summary line.
           Each [[target]] must name a doc given (folder or files), else a .json doc in its own folder, by its title
           or file name without .json, and a [[target#heading]] a heading anchor or block id in it, case ignored;
           else it is missing, with the nearest title.
           Relative addresses are not for stdin. With --json: { missing: [{ file, href, path, near }], checked,
           skipped }, near null when nothing is close, and errors: [{ file, message }] when a file cannot be read.
  --root <folder>  with --check, look up each /path (/guide.json#install, /img/a.png) from that folder, as a
           site serves it, instead of skipping it; //host addresses stay skipped.
  --external  with --check, ask each distinct http(s) address once (HEAD, GET when HEAD is refused, 8 at a time,
           up to 5 redirects) and print '<file>: dead <address> at <block path> (<status>)' for each place using one
           that answers 4xx or 5xx, times out or does not resolve (status 404, timeout, dns); 403 and 429 print
           'warning' instead and do not fail. With --json the dead ones join missing with a status, the warnings
           are listed under warnings, and asked counts the addresses.
  --timeout <s>  with --external, seconds to wait for each address; default 10.
  --fix    with --check, rewrite in each .json doc each missing relative address, #name or [[target]] that has one
           nearest address and no other as near (a file in its folder, or the one .json doc there whose title is
           the missing file's name, its #name kept; a #name; a page or heading), as relink --write writes, and print
           '<file>: fixed <from> -> <to> at <block path>' for each; the rest are listed as --check lists them. A doc
           that would no longer validate is left as it is. With --json: { fixed: [{ file, path, from, to }], left }.
           Not for stdin, not with --external.
  --dry-run  with --fix, print '<file>: would fix <from> -> <to> at <block path>' and write nothing.
  --by-address  each distinct address once, most used first: its count, the address and the files using it;
           with --json a list of { href, count, places: [{ file, path }] }, with --csv rows of href, count, files. Not with --check.
Exit: 0 listed (a doc without links says so) or nothing missing (with --fix: nothing left missing, nothing to fix with --dry-run),
1 a relative address or #name is missing or a web address is dead,
2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--csv': 'csv', '--check': 'check', '--by-address': 'byAddress', '--root': 'root=', '--external': 'external', '--timeout': 'timeout=', '--fix': 'fix', '--dry-run': 'dryRun' };

// addresses and links live in link-list.js, so the playground can bundle them.
export { addresses, links } from '../link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

const line = (indent) => (l) => `${indent}${l.href === '' ? '(no address)' : shown(l.href)}  ${l.text === '' ? '(no text)' : shown(l.text)}  ${shown(l.path)}\n`;
const listed = (d) => (d.links.length ? `${d.file}:\n${d.links.map(line('  ')).join('')}` : `${d.file}: no links\n`);

// A relative address: no scheme (https:, mailto:, data:), not from the root (/ or //), not only a #fragment.
export const isRelative = (href) => href !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('/') && !href.startsWith('#');

const decoded = (text) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

// The file a relative address names: its ?query and #fragment dropped, %-escapes decoded.
export const target = (href) => decoded(href.replace(/[?#][\s\S]*$/, ''));

// Where an address points on disk: a /path from `root` (never above it), else from the folder of `file`.
const resolved = (file, href, root) => (href.startsWith('/') ? path.join(path.resolve(root), path.posix.normalize(target(href))) : path.resolve(path.dirname(file), target(href)));

// The #name an address ends in, %-escapes decoded; '' when it has none.
export const fragment = (href) => (href.includes('#') ? decoded(href.slice(href.indexOf('#') + 1)) : '');

// The anchors and ids of the doc at `file`, null when it is not a .json file that parses.
function fileAnchors(file, cache) {
  if (!cache.has(file)) {
    let names = null;
    if (/\.json$/i.test(file) && fs.statSync(file).isFile()) {
      const parsed = parseDoc(file, fs.readFileSync(file, 'utf8'));
      if (!parsed.failure) names = anchorsOf(parsed.doc);
    }
    cache.set(file, names);
  }
  return cache.get(file);
}

// Whether a relative address's file is there and, for a .json doc, its #name is one of that doc's anchors or ids.
function found(file, href, cache, root) {
  const at = resolved(file, href, root);
  if (!fs.existsSync(at)) return false;
  const name = fragment(href);
  const names = name === '' ? null : fileAnchors(at, cache);
  return names === null || names.has(name);
}

// The file name of the one .json doc in the folder of a missing `at` whose title, as an anchor, is the missing
// file's name (setup.json renamed install.json, its title Setup kept); undefined when none or more than one.
const PAGES = Symbol('pages');
function renamed(at, cache) {
  if (!/\.json$/i.test(at)) return undefined;
  if (!cache.has(PAGES)) cache.set(PAGES, new Map());
  const name = slug(path.basename(at).replace(/\.json$/i, ''));
  const hits = folderPages(at, cache.get(PAGES)).filter((p) => p.names.length === 2 && slug(p.names[0]) === name);
  return hits.length === 1 ? path.basename(hits[0].file) : undefined;
}

// The address a missing link most likely meant: the nearest #name in the doc or the named .json file,
// or the nearest file in the target's folder, else the doc there titled as the missing file; undefined
// when nothing is within 2 edits. With `sure` (links --fix), also undefined when another is as near.
const hashed = (part, n) => (n === undefined ? undefined : `${part}#${n}`);
function suggested(file, href, names, cache, root, sure) {
  const pick = sure ? closestOnly : closest;
  if (href.startsWith('#')) return hashed('', pick(fragment(href), names));
  const at = resolved(file, href, root);
  const part = href.replace(/[?#][\s\S]*$/, '');
  if (fs.existsSync(at)) return hashed(part, pick(fragment(href), fileAnchors(at, cache) ?? []));
  const there = isFolder(path.dirname(at)) ? fs.readdirSync(path.dirname(at)) : [];
  const near = closest(path.basename(at), there) === undefined ? renamed(at, cache) : pick(path.basename(at), there);
  return near === undefined ? undefined : part.slice(0, part.lastIndexOf('/') + 1) + near + href.slice(part.length);
}

/**
 * One doc's relative addresses looked up from the folder of `file`, and its #name links against its own anchors
 * and block ids: { missing: [{ href, path, near }], checked, skipped }, missing in document order;
 * near is the closest real address (#anchor or file) within 2 edits, else undefined; with `sure`, the only one
 * that near. Each row's sets (not enumerable) rewrites the link in `doc`, as addresses gives them.
 * With a `root` folder, a /path (not //host) is looked up from that folder as well; without one it is skipped.
 * A doc read from stdin ('-') with a relative address is a usage error: it has no folder.
 */
export function missingLinks(file, doc, cache = new Map(), root = undefined, sure = false) {
  const all = addresses(blocksOf(doc));
  const own = all.filter((l) => l.href.startsWith('#'));
  const fromRoot = (href) => root !== undefined && href.startsWith('/') && !href.startsWith('//');
  const near = all.filter((l) => isRelative(l.href) || fromRoot(l.href));
  if (file === '-' && near.some((l) => isRelative(l.href))) throw new UsageError('--check cannot look up relative links in a doc read from stdin: give its file');
  const names = own.length ? anchorsOf(doc) : new Set();
  const ok = (l) => (l.href.startsWith('#') ? fragment(l.href) === '' || names.has(fragment(l.href)) : found(file, l.href, cache, root));
  const missing = all.filter((l) => (l.href.startsWith('#') || near.includes(l)) && !ok(l)).map((l) => Object.defineProperty({ href: l.href, path: l.path, near: suggested(file, l.href, names, cache, root, sure) }, 'sets', { value: l.sets }));
  return { missing, checked: own.length + near.length, skipped: all.length - own.length - near.length };
}

// The wikiPages of the readable .json docs (not portable-doc.json) in the folder of `file`, not below it, read once per folder; none for stdin.
function folderPages(file, cache) {
  if (file === '-') return [];
  const dir = path.dirname(path.resolve(file));
  if (!cache.has(dir)) {
    const docs = [];
    for (const name of isFolder(dir) ? fs.readdirSync(dir).sort() : []) {
      const at = path.join(dir, name);
      if (!/\.json$/i.test(name) || name === 'portable-doc.json') continue;
      let text;
      try {
        if (!fs.statSync(at).isFile()) continue;
        text = fs.readFileSync(at, 'utf8');
      } catch {
        continue; // a dangling symlink (an editor's .# lock) or an unreadable file is no page
      }
      const parsed = parseDoc(at, text);
      if (!parsed.failure) docs.push({ file: at, doc: parsed.doc });
    }
    cache.set(dir, wikiPages(docs));
  }
  return cache.get(dir);
}

/** --check: each relative address looked up from its doc's folder, each #name in its doc; exit 1 when one is missing. */
async function check(inputs, io, json, root, external) {
  let [checked, missing, skipped, failed] = [0, 0, 0, false];
  const [cache, rows, errors, web, loaded, folders] = [new Map(), [], [], [], [], new Map()];
  for (const file of inputs) loaded.push({ file, input: await load(file, io, { markdown: true }) });
  const pages = wikiPages(loaded.filter((l) => !l.input.failure).map((l) => ({ file: l.file, doc: l.input.doc })));
  let wiki = 0;
  for (const { file, input } of loaded) {
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      errors.push({ file: input.name, message: input.failure.message });
      continue;
    }
    const own = missingLinks(file, input.doc, cache, root);
    const wl = missingWikilinks(file, input.doc, pages, () => folderPages(file, folders));
    const result = { ...own, checked: own.checked + wl.checked, missing: [...own.missing, ...wl.missing] };
    wiki += wl.checked;
    checked += result.checked;
    skipped += result.skipped;
    if (external) for (const l of links(blocksOf(input.doc)).filter((l) => isWeb(l.href))) web.push({ file: input.name, href: l.href, path: l.path });
    missing += result.missing.length;
    if (json) for (const row of missingRows(input.name, result.missing)) rows.push(row);
    else for (const l of result.missing) io.stdout(`${input.name}: missing ${shown(l.href)} at ${shown(l.path)}${l.near === undefined ? '' : `; did you mean ${shown(l.near)}?`}\n`);
  }
  const s = (n, word, plural = 's') => `${n} ${word}${n === 1 ? '' : plural}`;
  const out = external ? await externalLinks(web, { fetch: io.fetch ?? globalThis.fetch, timeout: external.timeout }) : undefined;
  if (out) skipped -= web.length;
  if (json) io.stdout(jsonText(out ? { ...checkJson([...rows, ...out.dead.map((r) => ({ ...r, near: null }))], checked, skipped, errors), warnings: out.warnings, asked: out.asked } : checkJson(rows, checked, skipped, errors)));
  else {
    if (out) for (const [word, list] of [['dead', out.dead], ['warning', out.warnings]]) for (const r of list) io.stdout(`${r.file}: ${word} ${shown(r.href)} at ${shown(r.path)} (${r.status})\n`);
    io.stdout(`${s(checked, wiki ? 'relative, #name or wikilink' : 'relative or #name link')} checked, ${missing} missing; ${s(skipped, 'other link')} skipped (URLs, ${root === undefined ? '/paths' : '//hosts'}, mailto:, tel:, data:)\n`);
    if (out) io.stdout(`${s(out.asked, 'web address', 'es')} asked for ${s(web.length, 'link')}, ${out.dead.length} dead, ${s(out.warnings.length, 'warning')}\n`);
  }
  return failed ? 2 : missing || out?.dead.length ? 1 : 0;
}

/**
 * links --check --fix over `inputs`: each missing link in a .json doc with one sure address (missingLinks and
 * missingWikilinks with `sure`) is rewritten through relinkFile, unless `dryRun`. { fixed: [{ file, path, from, to }],
 * left: missingRows, errors: [{ file, message }] for a file not read, kept: [{ file, text }] for a doc left as it is }.
 */
export async function fixLinks(inputs, io, { root, dryRun = false } = {}) {
  const [cache, folders, loaded, fixed, left, errors, kept] = [new Map(), new Map(), [], [], [], [], []];
  for (const file of inputs) loaded.push({ file, input: await load(file, io, { markdown: true }) });
  const pages = wikiPages(loaded.filter((l) => !l.input.failure).map((l) => ({ file: l.file, doc: l.input.doc })));
  for (const { file, input } of loaded) {
    if (input.failure) {
      errors.push({ file: input.name, message: input.failure.message });
      continue;
    }
    const [doc, nearby] = [input.doc, () => folderPages(file, folders)];
    const rows = [...missingLinks(file, doc, cache, root).missing, ...missingWikilinks(file, doc, pages, nearby).missing];
    const sure = [...missingLinks(file, doc, cache, root, true).missing, ...missingWikilinks(file, doc, pages, nearby, closestOnly).missing];
    // A note (.md) is read through import, so it cannot be written back.
    const places = /\.json$/i.test(file) ? rows.flatMap((r, i) => (sure[i].near === undefined ? [] : [{ row: r, path: r.path, from: r.href, to: sure[i].near, sets: sure[i].sets }])) : [];
    const valid = validate(doc).ok;
    const not = !places.length || dryRun ? null : relinkFile(file, doc, places, (d) => (valid && !validate(d).ok ? 'not fixed, left as it is, as the fixed doc would not validate' : null));
    if (not) kept.push({ file: input.name, text: not.text });
    for (const p of not ? [] : places) fixed.push({ file: input.name, path: p.path, from: p.from, to: p.to });
    left.push(...missingRows(input.name, not ? rows : rows.filter((r) => !places.some((p) => p.row === r))));
  }
  return { fixed, left, errors, kept };
}

/** One --fix line: `<file>: fixed <from> -> <to> at <block path>` (`would fix` for --dry-run). */
export const fixedLine = (f, dryRun = false) => `${f.file}: ${dryRun ? 'would fix' : 'fixed'} ${shown(f.from)} -> ${shown(f.to)} at ${shown(f.path)}\n`;
const missingLine = (l) => `${l.file}: missing ${shown(l.href)} at ${shown(l.path)}${l.near === null ? '' : `; did you mean ${shown(l.near)}?`}\n`;

/** --check --fix: the sure ones fixed, the rest listed; exit 0 when none is left, 1 when one is, 2 when a file is unreadable. */
async function fixRun(inputs, io, json, root, dryRun) {
  const r = await fixLinks(inputs, io, { root, dryRun });
  for (const e of r.errors) io.stderr(`${e.file}: ${e.message}\n`);
  for (const k of r.kept) io.stderr(`${k.file}: ${k.text}\n`);
  if (json) io.stdout(jsonText({ fixed: r.fixed, left: r.left, ...(r.errors.length ? { errors: r.errors } : {}) }));
  else io.stdout(`${r.fixed.map((f) => fixedLine(f, dryRun)).join('')}${r.left.map(missingLine).join('')}${r.fixed.length} ${dryRun ? 'to fix' : 'fixed'}, ${r.left.length} left missing\n`);
  return r.errors.length ? 2 : r.left.length || (dryRun && r.fixed.length) ? 1 : 0;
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
  if (opts.csv && (opts.json || opts.check)) throw new UsageError(`--csv and ${opts.json ? '--json' : '--check'} cannot be used together`);
  if (opts.byAddress && opts.check) throw new UsageError('--by-address and --check cannot be used together');
  if (opts.root !== undefined && !opts.check) throw new UsageError('--root works only with --check');
  if (opts.fix && !opts.check) throw new UsageError('--fix works only with --check');
  if (opts.dryRun && !opts.fix) throw new UsageError('--dry-run works only with --fix');
  if (opts.fix && opts.external) throw new UsageError('--fix and --external cannot be used together');
  if (opts.fix && (!files.length || files.includes('-'))) throw new UsageError('--fix rewrites files, so it needs files, not stdin');
  if (opts.external && !opts.check) throw new UsageError('--external works only with --check');
  if (opts.timeout !== undefined && !opts.external) throw new UsageError('--timeout works only with --external');
  const timeout = opts.timeout === undefined ? 10 : Number(opts.timeout);
  if (!(timeout > 0) || !Number.isFinite(timeout)) throw new UsageError(`--timeout ${shown(opts.timeout)} is not a number of seconds above 0`);
  if (opts.root !== undefined && !isFolder(opts.root)) throw new UsageError(`--root ${shown(opts.root)} is not a folder`);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? docsAndNotes(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  if (opts.fix) return fixRun(inputs, io, opts.json, opts.root, opts.dryRun);
  if (opts.check) return check(inputs, io, opts.json, opts.root, opts.external ? { timeout } : undefined);
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      docs.push({ file: input.name, error: input.failure });
      continue;
    }
    docs.push({ file: input.name, links: allLinks(blocksOf(input.doc)) });
  }
  if (opts.csv) {
    io.stdout(opts.byAddress ? csvByAddress(byAddress(docs)) : csvRows(docs));
    return failed ? 2 : 0;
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
such as an image, a video or a card's action, and each wikilink as \`[[target]]\`
(\`--json\` adds \`kind: "wikilink"\` and its \`target\`). Each line is the address, its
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

\`--csv\` prints a header row and one RFC 4180 row per link (\`file,href,text,path\`),
or per address with \`--by-address\` (\`href,count,files\`), for a link audit in a
sheet; a cell starting with \`=\`, \`+\`, \`-\`, \`@\`, a tab or a carriage return gets a
leading \`'\` so it is not run as a formula. \`--csv\` with \`--json\` or \`--check\` is
a usage error.

\`\`\`console
$ npx portable-doc links --check docs
docs/guide.json: missing ./img/map.png at /blocks/4
docs/guide.json: missing #instal at /blocks/6; did you mean #install?
4 relative or #name links checked, 2 missing; 2 other links skipped (URLs, /paths, mailto:, tel:, data:)
\`\`\`

\`--check\` looks up each relative address (\`./guide.json\`, \`../img/a.png\`,
\`other.html#part\`) from the doc's folder, so a renamed file does not break its
links silently. A \`#name\` link must be a heading anchor of the same doc (as
\`render --heading-ids\` writes it) or a block id in it, and \`./guide.json#install\`
must name one in \`guide.json\`, so a renamed heading does not break its links
either. A wikilink (\`[[Guide]]\`, \`[[Guide#install]]\`), as Barkdown writes it, must
name a doc given to the run, folder or files, by its title or its file name without
\`.json\`, and a \`#heading\` one of that doc's anchors or block ids, case ignored; a
\`[[Gide]]\` that names none is missing, with \`did you mean [[Guide]]?\`.
Each one that is not there prints \`<file>: missing <address> at <block
path>\` and the run exits 1; when a heading anchor, block id or file in the
target's folder is within two edits of it, the line ends in \`; did you mean
<address>?\`, as most dead links are a typo or a renamed heading. URLs, \`/\`
paths, \`mailto:\`, \`tel:\` and \`data:\` are skipped and counted on the summary
line. For a site that links from its root, \`--check --root docs\` looks up each
\`/\` path (\`/guide/setup.json#install\`, \`/img/map.png\`) from that folder with the
same rules; \`//\` host addresses stay skipped. A doc on stdin has no folder, so
relative links there are a usage error.
\`--check --external\` asks each distinct \`http\`/\`https\` address once (HEAD, GET when
HEAD is refused, 8 at a time, up to 5 redirects, \`--timeout\` seconds each, 10 by
default) and prints \`<file>: dead <address> at <block path> (<status>)\` for each place
using one that answers 4xx or 5xx (\`404\`), does not answer (\`timeout\`) or does not
resolve (\`dns\`), so a page that is gone fails the run too; \`403\` and \`429\` print
\`warning\` lines and do not fail.
\`--check --json\` prints \`{ missing: [{ file, href, path, near }], checked, skipped }\`
instead, \`near\` the did-you-mean address or \`null\`, so a script or a bot can post
each dead link where it is; a file that cannot be read adds \`errors: [{ file,
message }]\` and exits 2.

\`\`\`console
$ npx portable-doc links --check --fix docs
docs/guide.json: fixed ./setup.json#install -> ./install.json#install at /blocks/2
docs/guide.json: fixed #instal -> #install at /blocks/6
docs/notes.json: missing ./map.png at /blocks/1
2 fixed, 1 left missing
\`\`\`

After a page or heading is renamed, \`--check --fix\` rewrites each dead
relative address, \`#name\` or \`[[target]]\` in a \`.json\` doc that has one sure
address: the nearest file, heading anchor, block id or page within two edits
with no other as near, or else the one \`.json\` doc in that folder whose title
is the missing file's name (\`setup.json\` renamed \`install.json\`, its title
kept), the \`#name\` part kept. It writes as \`relink --write\` does, names each
change, lists the rest as \`--check\` does and exits 0 only when none is left;
a doc that would no longer validate is left as it is. \`--dry-run\` prints
\`would fix\` lines and writes nothing; \`--json\` prints \`{ fixed: [{ file, path,
from, to }], left }\`, \`left\` as \`--check --json\` lists \`missing\`.`;

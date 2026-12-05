// SPDX-License-Identifier: Apache-2.0
// `portable-doc links`: every address a doc holds, with its words and the block path it sits in.

import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes, isFolder } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { anchorsOf } from '../doc-anchors.js';
import { fragment, isRelative, links, target } from '../link-list.js';
import { checkJson, missingRows } from '../links-check-json.js';
import { externalLinks, isWeb } from '../links-external.js';
import { redirectRun } from '../links-redirects.js';
import { csvByAddress, csvRows } from '../links-csv.js';
import { byDomain, domainLine } from '../links-domains.js';
import { fixRun } from '../links-fix.js';
import { createMissing } from '../links-create-missing.js';
import { suggestRun } from '../links-suggest.js';
import { failureRow } from '../compact.js';
import { ndjsonWriter } from '../ndjson.js';
import { UsageError, closest, jsonText, load, number, parseArgs, parseDoc } from '../shared.js';
import { shown } from '../words.js';
import { allLinks, missingWikilinks, wikiPages } from '../wikilinks.js';

export const order = 8.5;
export const synopsis = '[file...]';
export const summary = 'list every link in a doc with its words and block path';
export const usage = `Usage: portable-doc links [file...] [--json | --csv | --check [--format ndjson] [--root <folder>] [--external [--timeout <s>] [--fix-redirects [--dry-run]]] [--fix [--dry-run]]] [--by-address | --by-domain [--fold-www] [--top N]] [--suggest [--apply]]
             [--create-missing [--template <name>] [--dry-run]]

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
  --format ndjson  with --check, print one JSON object per line as each doc is looked at, as check --format ndjson:
           { type: "problem", file, line, col, severity, check, rule, code, path, message } per missing (or, with
           --external, dead) address, then { type: "summary", docs, problems, errors, warnings, exit, checked, skipped }
  --root <folder>  with --check, look up each /path (/guide.json#install, /img/a.png) from that folder, as a
           site serves it, instead of skipping it; //host addresses stay skipped.
  --external  with --check, ask each distinct http(s) address once (HEAD, GET when HEAD is refused, 8 at a time,
           up to 5 redirects) and print '<file>: dead <address> at <block path> (<status>)' for each place using one
           that answers 4xx or 5xx, times out or does not resolve (status 404, timeout, dns); 403 and 429 print
           'warning' instead and do not fail. An address that is not public (localhost, a private, loopback or
           link-local address, or a host or redirect that leads to one) is never asked: it prints 'warning'
           with status refused. With --json the dead ones join missing with a status, the warnings
           are listed under warnings, and asked counts the addresses.
  --timeout <s>  with --external, seconds to wait for each address, 0.1 to 600; default 10.
  --fix-redirects  with --external, instead of the check: follow each address's redirects (at most 5, each one
           only when it is public) and, when all are permanent (301, 308) and the last answers 200, rewrite the
           link in place to that address, as relink writes it, its #fragment kept; print '<file>: fixed <from> ->
           <to> at <block path>' for each. A temporary redirect (302, 303, 307) is listed and left, a redirect to an
           address that is not public is refused and named, and more than 5 redirects stop with a message.
           A .md note, or a doc that would no longer validate, is not written. Only this CLI asks the web:
           no MCP tool or playground does. Not with --json or --fix.
  --fix    with --check, rewrite in place each missing relative .json address, #name or [[target]] that has one
           clear match (one nearest within 2 edits, none tied), as relink writes it, the #name kept when only the
           file moved; print '<file>: fixed <from> -> <to> at <block path>' for each, then list the rest as --check
           does. A .md note, or a doc that would no longer validate, is not written. With --json: { fixed:
           [{ file, path, from, to }], left: [{ file, href, path, near }] }. Exit 0 when nothing is left missing.
  --dry-run  with --fix or --fix-redirects, print '<file>: would fix ...' and write no file; each would-fix counts as missing.
  --by-address  each distinct address once, most used first: its count, the address and the files using it;
           with --json a list of { href, count, places: [{ file, path }] }, with --csv rows of href, count, files. Not with --check.
  --by-domain  each site the http(s) links point at, most links first (ties by name): its host, lower-cased, then
           how many links, distinct addresses (#fragment dropped) and docs, as '<domain>  5 links, 3 addresses, 2 docs';
           with --json a list of { domain, links, addresses, docs }. It asks nothing; with --check --external the
           check runs as above, then each domain line adds how many of its addresses were dead (--json: domains,
           each with dead). Not with --by-address, --csv, --fix or --fix-redirects, nor --check without --external.
  --fold-www  with --by-domain, count www.example.org as example.org.
  --top N  with --by-domain, only the N domains with the most links.
  --create-missing  write a stub doc (title, meta.stub true, a paragraph linking the docs linking to it) for each [[target]]
           naming no doc ([[Rate Limits]] is rate-limits.json beside the linking doc) and each missing relative .json
           address, at its path; once each, only inside the folder given (a file's own folder), never over a file.
           Prints 'created <file>' for each. Not with --check, --json, --csv, --by-address or --by-domain.
  --template <name>  with --create-missing, also give each stub a template's blocks, filled as new --template fills them.
  --dry-run  with --create-missing, print 'would create <file>' for each and write nothing.
  --suggest  across the .json docs given, find plain words naming another doc's title, an entry of its meta.aliases
           or one of its level 1 or 2 headings (two words or more, or one capitalised word of 4 letters or more;
           whole words, case ignored, the longest name first) in text runs outside headings, code and links,
           and print '<file>: <block path>: "<words>" -> <address>' for the first mention of each address in each doc,
           such as ./api.json#rate-limits. A name held by more than one other doc, or one of the doc's own
           headings, is left. With --json: [{ file, path, words, target }]. Not with --check, --csv or --by-*.
  --apply  with --suggest, link each of those mentions in place, its marks and ids kept, written as format writes;
           print '<file>: linked ...' for each. A doc that would no longer validate is not written.
${PICK_USAGE}
Exit: 0 listed (a doc without links says so) or nothing missing, 1 a relative address or #name is missing or a web address is dead,
2 usage error, unreadable file or bad JSON.`;

export const flags = { ...PICK_FLAGS, '--json': 'json', '--csv': 'csv', '--check': 'check', '--format': 'format=', '--fix': 'fix', '--dry-run': 'dryRun', '--by-address': 'byAddress', '--root': 'root=', '--external': 'external', '--timeout': 'timeout=', '--fix-redirects': 'fixRedirects', '--by-domain': 'byDomain', '--fold-www': 'foldWww', '--top': 'top=', '--suggest': 'suggest', '--apply': 'apply', '--create-missing': 'createMissing', '--template': 'template=' };

// addresses and links live in link-list.js, so the playground can bundle them.
export { addresses, links } from '../link-list.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

const line = (indent) => (l) => `${indent}${l.href === '' ? '(no address)' : shown(l.href)}  ${l.text === '' ? '(no text)' : shown(l.text)}  ${shown(l.path)}\n`;
const listed = (d) => (d.links.length ? `${d.file}:\n${d.links.map(line('  ')).join('')}` : `${d.file}: no links\n`);

// isRelative and target live in link-list.js, so the playground's folder Links pane bundles them.
export { isRelative, target };

// Where an address points on disk: a /path from `root` (never above it), else from the folder of `file`.
export const resolved = (file, href, root) => (href.startsWith('/') ? path.join(path.resolve(root), path.posix.normalize(target(href))) : path.resolve(path.dirname(file), target(href)));

// decoded and fragment (the #name an address ends in) live in link-list.js, so the playground bundles them.
export { fragment };

// Whether a #name link names one of a doc's anchors and ids (`names`, as anchorsOf reads them); a bare # names the doc.
export const ownFound = (names, href) => fragment(href) === '' || names.has(fragment(href));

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
export function found(file, href, cache, root) {
  const at = resolved(file, href, root);
  if (!fs.existsSync(at)) return false;
  const name = fragment(href);
  const names = name === '' ? null : fileAnchors(at, cache);
  return names === null || names.has(name);
}

// The address a missing link most likely meant: the nearest #name in the doc or the named .json file,
// or the nearest file in the target's folder; undefined when nothing is within 2 edits. The lsp's dead-link fixes use it too.
const hashed = (part, n) => (n === undefined ? undefined : `${part}#${n}`);
export function suggested(file, href, names, cache, root, pick) {
  if (href.startsWith('#')) return hashed('', pick(fragment(href), names));
  const at = resolved(file, href, root);
  const part = href.replace(/[?#][\s\S]*$/, '');
  if (fs.existsSync(at)) return hashed(part, pick(fragment(href), fileAnchors(at, cache) ?? []));
  const near = pick(path.basename(at), isFolder(path.dirname(at)) ? fs.readdirSync(path.dirname(at)) : []);
  return near === undefined ? undefined : part.slice(0, part.lastIndexOf('/') + 1) + near + href.slice(part.length);
}

/**
 * One doc's relative addresses looked up from the folder of `file`, and its #name links against its own anchors
 * and block ids: { missing: [{ href, path, near }], checked, skipped }, missing in document order;
 * near is the closest real address (#anchor or file) within 2 edits, as `pick` finds it, else undefined.
 * With a `root` folder, a /path (not //host) is looked up from that folder as well; without one it is skipped.
 * A doc read from stdin ('-') with a relative address is a usage error: it has no folder.
 */
export function missingLinks(file, doc, cache = new Map(), root = undefined, pick = closest) {
  const all = links(blocksOf(doc));
  const own = all.filter((l) => l.href.startsWith('#'));
  const fromRoot = (href) => root !== undefined && href.startsWith('/') && !href.startsWith('//');
  const near = all.filter((l) => isRelative(l.href) || fromRoot(l.href));
  if (file === '-' && near.some((l) => isRelative(l.href))) throw new UsageError('--check cannot look up relative links in a doc read from stdin: give its file');
  const names = own.length ? anchorsOf(doc) : new Set();
  const ok = (l) => (l.href.startsWith('#') ? ownFound(names, l.href) : found(file, l.href, cache, root));
  const missing = all.filter((l) => (l.href.startsWith('#') || near.includes(l)) && !ok(l)).map((l) => ({ href: l.href, path: l.path, near: suggested(file, l.href, names, cache, root, pick) }));
  return { missing, checked: own.length + near.length, skipped: all.length - own.length - near.length };
}

// The wikiPages of the readable .json docs (not portable-doc.json) in the folder of `file`, not below it, read once per folder; none for stdin.
export function folderPages(file, cache) {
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
async function check(inputs, io, json, root, external, domains, ndjson = false) {
  let [checked, missing, skipped, failed] = [0, 0, 0, false];
  const [cache, rows, errors, web, loaded, folders] = [new Map(), [], [], [], [], new Map()];
  for (const file of inputs) loaded.push({ file, input: await load(file, io, { markdown: true }) });
  // --format ndjson: each doc's missing links as problem lines as soon as it is looked at, placed in its file.
  const stream = ndjson ? ndjsonWriter(io, new Map(loaded.map((l) => [l.input.name, l.file === '-' ? null : l.file]))) : null;
  const pages = wikiPages(loaded.filter((l) => !l.input.failure).map((l) => ({ file: l.file, doc: l.input.doc })));
  let wiki = 0;
  for (const { file, input } of loaded) {
    if (input.failure) {
      failed = true;
      if (stream) stream.problems([failureRow(input.name, input.failure)]);
      else io.stderr(`${input.name}: ${input.failure.message}\n`);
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
    if (stream) stream.problems(result.missing.map((l) => ({ file: input.name, check: 'links', rule: 'missing', path: l.path, message: `${shown(l.href)} is not there${l.near === undefined ? '' : `; did you mean ${shown(l.near)}?`}` })));
    else if (json) for (const row of missingRows(input.name, result.missing)) rows.push(row);
    else for (const l of result.missing) io.stdout(`${input.name}: missing ${shown(l.href)} at ${shown(l.path)}${l.near === undefined ? '' : `; did you mean ${shown(l.near)}?`}\n`);
  }
  const s = (n, word, plural = 's') => `${n} ${word}${n === 1 ? '' : plural}`;
  const out = external ? await externalLinks(web, { ...(io.fetch ? { fetch: io.fetch } : {}), ...(io.addressRefusal ? { refusal: io.addressRefusal } : {}), timeout: external.timeout }) : undefined;
  if (out) skipped -= web.length;
  if (stream) {
    if (out) stream.problems(out.dead.map((r) => ({ file: r.file, check: 'links', rule: 'dead', path: r.path, message: `${shown(r.href)} is dead (${r.status})` })));
    return stream.summary(inputs.length, failed ? 2 : missing || out?.dead.length ? 1 : 0, { checked, skipped });
  }
  const sites = domains && byDomain(web, { ...domains, dead: out.dead.map((r) => r.href) });
  if (json) io.stdout(jsonText(out ? { ...checkJson([...rows, ...out.dead.map((r) => ({ ...r, near: null }))], checked, skipped, errors), warnings: out.warnings, asked: out.asked, ...(sites ? { domains: sites } : {}) } : checkJson(rows, checked, skipped, errors)));
  else {
    if (out) for (const [word, list] of [['dead', out.dead], ['warning', out.warnings]]) for (const r of list) io.stdout(`${r.file}: ${word} ${shown(r.href)} at ${shown(r.path)} (${r.status})\n`);
    io.stdout(`${s(checked, wiki ? 'relative, #name or wikilink' : 'relative or #name link')} checked, ${missing} missing; ${s(skipped, 'other link')} skipped (URLs, ${root === undefined ? '/paths' : '//hosts'}, mailto:, tel:, data:)\n`);
    if (out) io.stdout(`${s(out.asked, 'web address', 'es')} asked for ${s(web.length, 'link')}, ${out.dead.length} dead, ${s(out.warnings.length, 'warning')}\n`);
    if (sites) io.stdout(sites.map(domainLine).join(''));
  }
  return failed ? 2 : missing || out?.dead.length ? 1 : 0;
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
  if (opts.byDomain && (opts.byAddress || opts.csv)) throw new UsageError(`--by-domain and ${opts.byAddress ? '--by-address' : '--csv'} cannot be used together`);
  if (opts.byDomain && (opts.fix || opts.fixRedirects)) throw new UsageError(`--by-domain and ${opts.fix ? '--fix' : '--fix-redirects'} cannot be used together`);
  if (opts.byDomain && opts.check && !opts.external) throw new UsageError('--by-domain with --check needs --external');
  if ((opts.foldWww || opts.top !== undefined) && !opts.byDomain) throw new UsageError(`${opts.foldWww ? '--fold-www' : '--top'} works only with --by-domain`);
  const domains = opts.byDomain ? { foldWww: Boolean(opts.foldWww), top: number('--top', opts.top) } : undefined;
  if (opts.root !== undefined && !opts.check) throw new UsageError('--root works only with --check');
  if (opts.format !== undefined) {
    if (opts.format !== 'ndjson') throw new UsageError(`--format takes ndjson, not ${shown(opts.format)}`);
    if (!opts.check) throw new UsageError('--format ndjson works only with --check');
    const other = ['json', 'fix', 'fixRedirects', 'byDomain'].find((k) => opts[k]);
    if (other) throw new UsageError(`--format and --${other.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} cannot be used together`);
  }
  if (opts.external && !opts.check) throw new UsageError('--external works only with --check');
  if (opts.fix && !opts.check) throw new UsageError('--fix works only with --check');
  if (opts.fixRedirects && !opts.external) throw new UsageError('--fix-redirects works only with --check --external');
  if (opts.fixRedirects && opts.json) throw new UsageError('--fix-redirects and --json cannot be used together');
  const clash = ['json', 'csv', 'check', 'byAddress', 'byDomain', 'suggest'].find((o) => opts[o]);
  if (opts.createMissing && clash) throw new UsageError(`--create-missing writes stub docs, so it cannot go with --${clash.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  if (opts.template !== undefined && !opts.createMissing) throw new UsageError('--template works only with --create-missing');
  if (opts.dryRun && !opts.fix && !opts.fixRedirects && !opts.createMissing) throw new UsageError('--dry-run works only with --fix, --fix-redirects or --create-missing');
  if (opts.fix && opts.external) throw new UsageError('--fix and --external cannot be used together');
  if (opts.timeout !== undefined && !opts.external) throw new UsageError('--timeout works only with --external');
  const timeout = number('--timeout', opts.timeout, { min: 0.1, max: 600, integer: false, fallback: 10 });
  if (opts.apply && !opts.suggest) throw new UsageError('--apply works only with --suggest');
  const other = opts.suggest && ['check', 'csv', 'byAddress', 'byDomain'].find((k) => opts[k]);
  if (other) throw new UsageError(`--suggest and --${other.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} cannot be used together`);
  if (opts.root !== undefined && !isFolder(opts.root)) throw new UsageError(`--root ${shown(opts.root)} is not a folder`);
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? docsAndNotes(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  if (opts.fix && (!files.length || inputs.includes('-'))) throw new UsageError('--fix rewrites files, so it needs files, not stdin');
  if (opts.fixRedirects && (!files.length || inputs.includes('-'))) throw new UsageError('--fix-redirects rewrites files, so it needs files, not stdin');
  if (opts.createMissing) {
    if (!files.length || inputs.includes('-')) throw new UsageError('--create-missing writes stub docs beside the docs, so it needs a folder or files, not stdin');
    const roots = files.flatMap((f) => (isFolder(f) ? docsAndNotes(f).map((file) => ({ file, root: f })) : [{ file: f, root: path.dirname(f) }]));
    const folders = new Map();
    return createMissing(roots, io, { dryRun: opts.dryRun, template: opts.template, nearby: (file) => folderPages(file, folders) });
  }
  if (opts.suggest && (!files.length || inputs.includes('-'))) throw new UsageError('--suggest compares docs with each other, so it needs files, not stdin');
  if (opts.suggest) return suggestRun(inputs, io, { json: opts.json, apply: opts.apply });
  if (opts.fixRedirects) return redirectRun(inputs, io, { dryRun: opts.dryRun, timeout });
  if (opts.fix) return fixRun(inputs, io, { json: opts.json, root: opts.root, dryRun: opts.dryRun });
  if (opts.check) return check(inputs, io, opts.json, opts.root, opts.external ? { timeout } : undefined, domains, opts.format === 'ndjson');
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
  if (domains) {
    const sites = byDomain(docs.flatMap((d) => (d.error ? [] : d.links.map((l) => ({ file: d.file, href: l.href })))), domains);
    io.stdout(opts.json ? jsonText(sites) : sites.length ? sites.map(domainLine).join('') : failed ? '' : 'no web links\n');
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

\`\`\`console
$ npx portable-doc links --by-domain --fold-www docs
docs.example.com  5 links, 3 addresses, 2 docs
example.org  2 links, 1 address, 2 docs
\`\`\`

\`--by-domain\` groups every \`http\` and \`https\` link by its host, lower-cased,
most links first, with how many distinct addresses (the \`#fragment\` dropped) and
docs use it, so before a vendor changes domain or a site shuts down you see how
much depends on it. \`--fold-www\` counts \`www.example.org\` as \`example.org\`,
\`--top N\` keeps the N biggest, and \`--json\` prints a list of \`{ domain, links,
addresses, docs }\`. It asks no site; with \`--check --external\` the check runs as
below and each domain line then ends in how many of its addresses were dead
(\`--json\` adds \`domains\`, each with \`dead\`).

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
\`warning\` lines and do not fail. Only public addresses are asked: a link to localhost, a
private, loopback or link-local address (cloud metadata at \`169.254.169.254\`), or a
host or redirect that leads to one, is never requested and prints a \`warning\` line
with status \`refused\`, so a run in CI on a pull request's docs cannot reach the
runner's own network. Each address is asked straight from this machine, after its host is
looked up and checked; \`HTTP_PROXY\`/\`HTTPS_PROXY\` are not used, as a proxy would look
the host up again where it cannot be checked.
\`--check --json\` prints \`{ missing: [{ file, href, path, near }], checked, skipped }\`
instead, \`near\` the did-you-mean address or \`null\`, so a script or a bot can post
each dead link where it is; a file that cannot be read adds \`errors: [{ file,
message }]\` and exits 2.

\`\`\`console
$ npx portable-doc links --check --fix docs
docs/guide.json: fixed ./setup.json#ports -> ./set-up.json#ports at /blocks/2
docs/guide.json: fixed #instal -> #install at /blocks/5
docs/guide.json: missing ./img/map.png at /blocks/4
2 fixed, 1 left missing
\`\`\`

\`--check --fix\` rewrites each missing relative \`.json\` address, \`#name\` or
\`[[target]]\` that has one clear match (one nearest file, heading anchor, block
id or title within two edits, none tied) in place, in every place \`relink\`
writes, keeping the \`#name\` when only the file moved, and lists the rest as
\`--check\` does; it exits 0 only when nothing is left missing. A \`.md\` note, or a
doc the rewrite would make invalid, is not written. \`--dry-run\` prints \`would
fix\` lines and writes nothing. \`--json\` prints \`{ fixed: [{ file, path, from,
to }], left: [{ file, href, path, near }] }\`. \`check --fix\` runs it too, after
\`lint --fix\`.

\`\`\`console
$ npx portable-doc links --suggest docs
docs/guide.json: /blocks/3: "Rate limits" -> ./api.json#rate-limits
\`\`\`

\`--suggest\` finds where a doc names another doc in plain words ("see the Rate
limits section") without linking it, so readers can follow and backlinks see it.
It indexes each doc's title, \`meta.aliases\` and level 1 and 2 headings (with
their anchors), then reads every other doc's text once: whole words, case
ignored, the longest name first, a name being two words or more or one
capitalised word of four letters or more. Headings, code and existing links are
skipped, and so is a name held by more than one doc or one of the doc's own
headings. Each line is the first mention of an address in a doc; \`--json\`
prints \`[{ file, path, words, target }]\`. \`--suggest --apply\` links those
mentions in place, keeping their marks and ids, and writes each doc as
\`format\` does.

\`\`\`console
$ npx portable-doc links --create-missing docs
created docs/rate-limits.json
created docs/guides/setup.json
created 2 stub docs
\`\`\`

\`--create-missing\` lets a team link first and write later, as a wiki does: a stub
doc (title, \`meta.stub: true\`, a paragraph linking the docs that point at it) for each
\`[[Rate Limits]]\` naming no doc, as \`rate-limits.json\` beside the linking doc, and each
missing \`./guides/setup.json\`, once each, only inside the folder and never over a file.
\`--template runbook\` adds that template's blocks; \`--dry-run\` writes nothing. \`check\`
ends with a \`stubs\` note naming them and \`report\` lists them, so stubs do not hide.`;

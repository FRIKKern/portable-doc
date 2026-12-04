// SPDX-License-Identifier: Apache-2.0
// `portable-doc versions`: docs kept per product version (v1/, v2/ folders, portable-doc.json's versions):
// links from one version into another, and pages an older version has that the newest lacks.

import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { addresses } from '../link-list.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { isRelative, target } from './links.js';

export const order = 7.665;
export const synopsis = '[folder] [--json] [--check]';
export const summary = 'check docs kept per product version: links that cross versions and pages the newest version lacks';
export const usage = `Usage: portable-doc versions [folder] [--json] [--check]

Reads the versions key of the portable-doc.json above the folder (default the working one), the version
folders oldest first, such as { "folders": ["v1", "v2"], "latest": "latest" }, and reports per version:
each link from a doc in one version to a doc in another (a link into the latest folder is fine), and each
doc an older version has that the newest lacks, by its path in the version or a newest doc's meta.aliases.
An older doc with meta.removed true is counted as removed, not missing. Nothing is fetched or written.
  --json    print { latest, problems, versions: [{ version, docs, links, missing, removed }] }
  --check   exit 1 when a link crosses versions or a page is missing
With no versions in portable-doc.json it says so and checks nothing.
Exit: 0 listed (or --check found nothing), 1 --check found a problem, 2 usage error, a version folder
that is missing, an unreadable doc, bad JSON or not a doc.`;

export const flags = { '--json': 'json', '--check': 'check' };

const posix = (rel) => rel.split(path.sep).join('/');
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const metaOf = (doc) => (Array.isArray(doc) ? {} : (doc.meta ?? {}));
// A page's key in its version: its path there, less ./ and .json.
const pageKey = (rel) => posix(rel).replace(/^(?:\.\/)+/, '').replace(/\.json$/i, '');
const within = (dir, file) => {
  const rel = path.relative(dir, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** The newest version's docs by page key: their own paths and each meta.aliases entry. */
export function newestPages(docs) {
  const pages = new Map();
  for (const d of docs) pages.set(pageKey(d.rel), d);
  for (const d of docs) for (const alias of [].concat(metaOf(d.doc).aliases ?? [])) if (typeof alias === 'string' && !pages.has(pageKey(alias))) pages.set(pageKey(alias), d);
  return pages;
}

/** Each version's docs read: [{ name, dir, docs: [{ file, rel, doc }] }], or an exit code with why on stderr. */
export async function readVersions(config, io) {
  const out = [];
  for (const name of config.versions.folders) {
    const dir = path.resolve(config.dir, name);
    const docs = [];
    for (const file of jsonFiles(dir, config)) {
      const input = await loadDoc(file, io);
      if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
      docs.push({ file: path.resolve(file), rel: posix(path.relative(dir, file)), doc: input.doc });
    }
    out.push({ name, dir, docs });
  }
  return out;
}

/** Per version: { version, docs, links: [{ doc, href, path, to }], missing: [doc], removed: [doc] }, docs named from the config's folder. */
export function versionReport(versions) {
  const newest = versions.at(-1);
  const pages = newestPages(newest.docs);
  return versions.map((v) => {
    const row = { version: v.name, docs: v.docs.length, links: [], missing: [], removed: [] };
    for (const d of v.docs) {
      const doc = `${v.name}/${d.rel}`;
      for (const a of addresses(blocksOf(d.doc))) {
        if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
        const to = versions.find((w) => w !== v && within(w.dir, path.resolve(path.dirname(d.file), target(a.href))));
        if (to) row.links.push({ doc, href: a.href, path: a.path, to: to.name });
      }
      if (v !== newest && !pages.has(pageKey(d.rel))) (metaOf(d.doc).removed === true ? row.removed : row.missing).push(doc);
    }
    return row;
  });
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('versions takes one folder');
  const folder = files[0] ?? '.';
  if (!isFolder(folder)) throw new UsageError(`versions reads a folder; ${shown(folder)} is not one`);
  const config = readConfig(folder);
  if (!config?.versions) {
    if (opts.json) io.stdout(jsonText({ latest: null, problems: 0, versions: [] }));
    else io.stdout(`no portable-doc.json above ${shown(folder)} sets versions, such as { "versions": { "folders": ["v1", "v2"] } }; nothing to check\n`);
    return 0;
  }
  const versions = await readVersions(config, io);
  if (typeof versions === 'number') return versions;
  const rows = versionReport(versions);
  const problems = rows.reduce((n, r) => n + r.links.length + r.missing.length, 0);
  const newest = versions.at(-1).name;
  if (opts.json) io.stdout(jsonText({ latest: config.versions.latest, problems, versions: rows }));
  else {
    const lines = [];
    for (const r of rows) {
      const counts = [`${r.docs} doc${r.docs === 1 ? '' : 's'}`];
      if (r.links.length) counts.push(`${r.links.length} link${r.links.length === 1 ? '' : 's'} to another version`);
      if (r.missing.length) counts.push(`${r.missing.length} missing from ${newest}`);
      if (r.removed.length) counts.push(`${r.removed.length} removed`);
      lines.push(`${r.version}: ${counts.join(', ')}`);
      for (const l of r.links) lines.push(`  ${shown(l.doc)}: link ${shown(l.href)} at ${shown(l.path)} goes to ${shown(l.to)}`);
      for (const doc of r.missing) lines.push(`  ${shown(doc)}: not in ${shown(newest)}`);
    }
    io.stdout(`${lines.join('\n')}\n`);
  }
  return opts.check && problems ? 1 : 0;
}

export const readme = `## Versions

\`\`\`console
$ npx portable-doc versions --check
\`\`\`

- Checks docs kept per product version: \`portable-doc.json\`'s
  \`"versions": { "folders": ["v1", "v2"], "latest": "latest" }\` lists the
  version folders oldest first (each must be a folder), and \`latest\` names the
  folder \`publish --latest\` writes the newest version's pages under.
- Names each link from a doc in one version to a doc in another (a link into
  the latest folder is fine), and each doc an older version has that the newest
  lacks, by its path in the version or a newest doc's \`meta.aliases\`. An
  older doc with \`meta.removed\` set to true is counted as removed, not missing.
- \`--json\` prints each version's links, missing and removed docs;
  \`--check\` exits 1 on a crossing link or a missing page. Nothing is
  fetched: versions are folders, not git refs.`;

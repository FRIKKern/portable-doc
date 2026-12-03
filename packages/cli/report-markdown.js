// SPDX-License-Identifier: Apache-2.0
// `portable-doc report --markdown`: report's data as Markdown to paste into a pull request or a wiki page:
// the totals, a table of counts by check, the docs with the most problems, the dead links and the orphans.

import path from 'node:path';
import { md } from './check-markdown.js';

/** The most docs the worst-docs table lists. */
export const WORST = 20;
/** The most dead links, or orphans, listed before an "and N more" line. */
export const LISTED = 50;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// A table cell: escaped, | included, and never empty so the row keeps its columns.
const cell = (text) => md(text).trim() || ' ';
// A link target from `base` to `file`: forward slashes, each part percent-encoded, ( and ) too.
const target = (file, base) =>
  path
    .relative(base, path.resolve(file))
    .split(path.sep)
    .map((part) => encodeURIComponent(part).replace(/[()!*']/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');
/** --new-since's lead line from report's summary, the ref passed through `quote`: "2 new problems in 2 docs since HEAD; ...". */
export const newLine = (s, quote = String) =>
  `${plural(s.new.problems, 'new problem')} in ${plural(s.new.docs, 'doc')} since ${quote(s.since)}; the folder had ${plural(s.totals.then, 'problem')} then and has ${s.totals.now} now.`;
const capped = (items, none) => {
  if (!items.length) return `${none}\n`;
  const more = items.length - LISTED;
  return `${items.slice(0, LISTED).map((i) => `- ${i}\n`).join('')}${more > 0 ? `\nand ${more} more\n` : ''}`;
};

/**
 * `data` (reportData's, or newSinceData's: then only its new problems) as Markdown. `files` maps each row's name to its path, linked relative to `base`;
 * with `only` (a Set of names, from --since), only those docs are listed: the totals still count the folder.
 */
export function reportMarkdown(data, { files = new Map(), base = process.cwd(), only = null } = {}) {
  const { summary: s } = data;
  const listed = (name) => !only || only.has(name);
  const counts = Object.entries(s.problems);
  const total = counts.reduce((n, [, c]) => n + c, 0);
  const held = s.baselined === undefined ? '' : `, ${plural(s.baselined, 'baselined problem')}`;
  const counted = `${plural(s.docs, 'doc')}, ${plural(total, s.baselined === undefined ? 'problem' : 'new problem')}${held}, ${plural(s.orphans, 'orphan')}, ${plural(s.deadLinks, 'dead link')}.`;
  // --new-since leads with what the change added; the tables below list only that.
  const head = `# Docs report\n\n${s.new ? newLine(s, md) : counted}\n`;
  const since = only ? `\nListed below: only the ${plural(data.docs.filter((r) => listed(r.file)).length, 'doc')} changed since the given ref.\n` : '';
  const table = `\n## Problems by check\n\n| Check | Problems |\n|---|---:|\n${counts.map(([check, n]) => `| ${cell(check)} | ${n} |\n`).join('')}`;
  const bad = data.docs
    .filter((r) => r.problems.length && listed(r.file))
    .sort((a, b) => b.problems.length - a.problems.length)
    .slice(0, WORST);
  const link = (name) => `[${md(name)}](${target(files.get(name) ?? name, base)})`;
  const rows = bad.map((r) => `| ${link(r.file)} | ${cell(r.title)} | ${r.words} | ${r.problems.length} |\n`).join('');
  const worst = `\n## Docs with the most ${s.new ? 'new ' : ''}problems\n\n${bad.length ? `| File | Title | Words | Problems |\n|---|---|---:|---:|\n${rows}` : 'No doc has a problem.\n'}`;
  const dead = data.deadLinks.filter((d) => listed(d.file)).map((d) => `${link(d.file)} at ${md(d.path || '(root)')}: ${md(d.message)}`);
  const orphans = data.orphans.filter(listed).map(link);
  return `${head}${since}${table}${worst}\n## Dead links\n\n${capped(dead, 'No dead links.')}\n## Orphans\n\n${capped(orphans, 'No orphans: every doc has a link to it.')}`;
}

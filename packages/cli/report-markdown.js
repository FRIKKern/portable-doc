// SPDX-License-Identifier: Apache-2.0
// `portable-doc report --markdown`: the folder health summary as Markdown to paste into a pull request or wiki,
// built from reportData's { summary, docs, deadLinks, orphans }, every string escaped as explain --markdown escapes it.

import path from 'node:path';
import { md } from './check-markdown.js';

/** The most docs the worst-docs table lists. */
export const WORST = 20;
/** The most dead links, and orphans, each list holds before an "and N more" line. */
export const LISTED = 50;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Only the docs `keep(file)` picks, with the summary counted over them again. */
export function keepDocs(data, keep) {
  const docs = data.docs.filter((r) => keep(r.file));
  const deadLinks = data.deadLinks.filter((d) => keep(d.file));
  const orphans = data.orphans.filter(keep);
  const problems = Object.fromEntries(Object.keys(data.summary.problems).map((c) => [c, docs.reduce((n, r) => n + r.problems.filter((p) => p.check === c).length, 0)]));
  return { summary: { docs: docs.length, problems, orphans: orphans.length, deadLinks: deadLinks.length }, docs, deadLinks, orphans };
}

// A doc's file as a link relative to `from` (the folder the Markdown is read in), / separated and URL-encoded;
// `pathOf` turns the name report shows into the path on disk.
const linkTo = (file, from, pathOf) => {
  const rel = path.relative(from, path.resolve(pathOf(file))).split(path.sep).join('/');
  return `[${md(file)}](${encodeURI(rel).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)})`;
};

const capped = (items, none) => {
  if (!items.length) return `${none}\n`;
  const more = items.length > LISTED ? `- and ${items.length - LISTED} more\n` : '';
  return `${items.slice(0, LISTED).map((i) => `- ${i}\n`).join('')}${more}`;
};

/**
 * The report as Markdown: a heading and the totals line, a table of problems by check, a table of the
 * WORST docs with the most problems, then the dead links and orphans, each list capped at LISTED.
 * File links are relative to `from`, each name's path on disk given by `pathOf`;
 * `since` names the ref the docs changed since, when they were picked so.
 */
export function reportMarkdown(data, { from = process.cwd(), since, pathOf = (f) => f } = {}) {
  const { summary: s, docs, deadLinks, orphans } = data;
  const counts = Object.entries(s.problems);
  const docsLine = since === undefined ? plural(s.docs, 'doc') : `${plural(s.docs, 'doc')} changed since ${md(since)}`;
  const total = counts.reduce((n, [, c]) => n + c, 0);
  const worst = docs
    .map((r, i) => [r, i])
    .filter(([r]) => r.problems.length)
    .sort(([a, i], [b, j]) => b.problems.length - a.problems.length || i - j)
    .slice(0, WORST)
    .map(([r]) => `| ${linkTo(r.file, from, pathOf)} | ${md(r.title)} | ${r.words} | ${r.problems.length} |\n`);
  const table = worst.length ? `| File | Title | Words | Problems |\n| --- | --- | ---: | ---: |\n${worst.join('')}` : 'No doc has a problem.\n';
  return `# Docs report

${docsLine}; ${plural(total, 'problem')}; ${plural(s.orphans, 'orphan')}; ${plural(s.deadLinks, 'dead link')}

## Problems by check

| Check | Problems |
| --- | ---: |
${counts.map(([check, n]) => `| ${md(check)} | ${n} |\n`).join('')}
## Docs with the most problems

${table}
## Dead links

${capped(deadLinks.map((d) => `${linkTo(d.file, from, pathOf)} at ${md(d.path || '(root)')}: ${md(d.message)}`), 'No dead links.')}
## Orphans

${capped(orphans.map((f) => linkTo(f, from, pathOf)), 'No orphans: every doc has a link to it.')}`;
}

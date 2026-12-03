// SPDX-License-Identifier: Apache-2.0
// The Markdown output of `portable-doc report --markdown`: a folder's health to paste into a pull request or wiki.

import { md } from './check-markdown.js';

/** The most docs the worst-docs table lists. */
export const WORST = 20;
/** The most items the dead links and orphans lists hold before an "and N more" line. */
export const LISTED = 50;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** `data` (reportData's) cut to the docs whose file `keep` takes, its summary counted again over them. */
export function onlyDocs(data, keep) {
  const docs = data.docs.filter((r) => keep(r.file));
  const all = docs.flatMap((r) => r.problems);
  const problems = Object.fromEntries(Object.keys(data.summary.problems).map((c) => [c, all.filter((p) => p.check === c).length]));
  const deadLinks = data.deadLinks.filter((d) => keep(d.file));
  const orphans = data.orphans.filter(keep);
  return { summary: { docs: docs.length, problems, orphans: orphans.length, deadLinks: deadLinks.length }, docs, deadLinks, orphans };
}

/**
 * The report as Markdown: a heading, the totals line, a table of problems per check, a table of the
 * docs with the most problems, then the dead links and orphans. `href(file)` gives a doc's link target;
 * `since`, when given, names the ref the docs were picked by. Every text is escaped as explain --markdown escapes it.
 */
export function reportMarkdown(data, { href = (f) => f, since } = {}) {
  const { summary: s, docs, deadLinks, orphans } = data;
  const file = (f) => `[${md(f)}](${href(f)})`;
  const counts = Object.entries(s.problems);
  const capped = (items, none) => {
    if (!items.length) return `${none}\n`;
    const more = items.length > LISTED ? `- and ${items.length - LISTED} more\n` : '';
    return items.slice(0, LISTED).map((i) => `- ${i}\n`).join('') + more;
  };
  const worst = docs
    .map((r, i) => [r, i])
    .filter(([r]) => r.problems.length)
    .sort(([a, i], [b, j]) => b.problems.length - a.problems.length || i - j)
    .slice(0, WORST)
    .map(([r]) => `| ${file(r.file)} | ${md(r.title)} | ${r.words} | ${r.problems.length} |\n`);
  return `# Docs report
${since === undefined ? '' : `\nDocs changed since ${md(since)}.\n`}
${md(`${plural(s.docs, 'doc')}; problems: ${counts.map(([c, n]) => `${c} ${n}`).join(', ')}; ${plural(s.orphans, 'orphan')}; ${plural(s.deadLinks, 'dead link')}`)}

| Check | Problems |
|---|---:|
${counts.map(([c, n]) => `| ${md(c)} | ${n} |\n`).join('')}
## Docs with the most problems

${worst.length ? `| File | Title | Words | Problems |\n|---|---|---:|---:|\n${worst.join('')}` : 'No doc has a problem.\n'}
## Dead links

${capped(deadLinks.map((d) => `${file(d.file)} at ${md(d.path || '(root)')}: ${md(d.message)}`), 'No dead links.')}
## Orphans

${capped(orphans.map(file), 'No orphans: every doc has a link to it.')}`;
}

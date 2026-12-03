// SPDX-License-Identifier: Apache-2.0
// The Markdown output of `portable-doc report --markdown`: a docs folder's health to paste into a pull request or wiki,
// built from reportData's data; every text is escaped as explain --markdown escapes it.

import { md } from './check-markdown.js';

/** The most docs the worst-docs table lists. */
export const WORST = 20;
/** The most dead links, and the most orphans, each list holds. */
export const LISTED = 50;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// A doc's name as a relative link: each path part percent-encoded, so spaces and brackets cannot break it.
const href = (name) => name.split(/[\\/]/).map((part) => (part === '' || part === '.' || part === '..' ? part : encodeURIComponent(part))).join('/');
const linked = (name) => `[${md(name)}](${href(name)})`;
const more = (n) => (n > 0 ? `\nand ${n} more\n` : '');

/**
 * `data` (reportData's { summary, docs, deadLinks, orphans }) as Markdown: a heading, the totals line, a table of
 * problems by check, the docs with the most problems, the dead links and the orphans.
 * With `since` ({ ref, names }), only the docs named in `names` (changed since `ref`) are counted and listed;
 * orphans are still found over the whole folder.
 */
export function reportMarkdown(data, since = null) {
  const keep = since ? (name) => since.names.has(name) : () => true;
  const docs = data.docs.filter((r) => keep(r.file));
  const deadLinks = data.deadLinks.filter((d) => keep(d.file));
  const orphans = data.orphans.filter(keep);
  const counts = Object.fromEntries(Object.keys(data.summary.problems).map((c) => [c, docs.reduce((n, r) => n + r.problems.filter((p) => p.check === c).length, 0)]));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const scope = since ? `${plural(docs.length, 'doc')} changed since ${md(since.ref)} of ${data.summary.docs}` : plural(docs.length, 'doc');
  const baselined = data.summary.baselined === undefined ? '' : `; ${plural(docs.reduce((n, r) => n + r.baselined, 0), 'baselined problem')} not listed`;
  const out = [`# Docs report\n\n${scope}; ${plural(total, 'problem')}${baselined}; ${plural(orphans.length, 'orphan')}; ${plural(deadLinks.length, 'dead link')}\n`];

  out.push(`## Problems by check\n\n| Check | Problems |\n| --- | ---: |\n${Object.entries(counts).map(([c, n]) => `| ${md(c)} | ${n} |\n`).join('')}`);

  const worst = docs
    .filter((r) => r.problems.length)
    .sort((a, b) => b.problems.length - a.problems.length || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const rows = worst.slice(0, WORST).map((r) => `| ${linked(r.file)} | ${md(r.title)} | ${r.words} | ${r.problems.length} |\n`);
  out.push(`## Docs with the most problems\n\n${rows.length ? `| File | Title | Words | Problems |\n| --- | --- | ---: | ---: |\n${rows.join('')}${more(worst.length - WORST)}` : 'No doc has a problem.\n'}`);

  const dead = deadLinks.slice(0, LISTED).map((d) => `- ${linked(d.file)} at ${md(d.path || '(root)')}: ${md(d.message)}\n`);
  out.push(`## Dead links\n\n${dead.length ? dead.join('') + more(deadLinks.length - LISTED) : 'No dead links.\n'}`);

  const lone = orphans.slice(0, LISTED).map((f) => `- ${linked(f)}\n`);
  out.push(`## Orphans\n\n${lone.length ? lone.join('') + more(orphans.length - LISTED) : 'No orphans: every doc has a link to it.\n'}`);
  return out.join('\n');
}

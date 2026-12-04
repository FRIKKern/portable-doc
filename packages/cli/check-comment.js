// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --format markdown`: the problems as a pull request comment to post as is. A heading
// with the totals, then a table per doc (the docs with the most errors first); with --new-since or a
// baseline, the new problems first and the old ones collapsed. Long lists collapse under a count, and
// the whole comment stays under GitHub's comment size limit. It writes text only; it never posts.

import { md } from './check-markdown.js';
import { placer, relativePath, spotOf } from './check-sarif.js';
import { severity } from './compact.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** GitHub's largest comment, in characters; the comment is cut below it. */
export const COMMENT_LIMIT = 65536;
const PER_DOC = 50; // the most problems a doc lists in the open; the rest are collapsed
const IN_ALL = 300; // the most the whole comment lists in the open
const ROOM = 400; // kept free below the limit for the closing tags and the left-out line

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** --docs-url's or --blob-url's value as a base address ending in /; anything but an http or https address is a usage error. */
export function baseUrl(value, flag) {
  let url;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw new UsageError(`${flag} takes an http or https address, not ${shown(value)}`);
  // A bracket or pipe would end the Markdown link or the table cell it sits in.
  const href = url.href.replace(/[()|[\]]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return href.endsWith('/') ? href : `${href}/`;
}

/** The docs site page that explains a problem's rule: a reason code's or lint rule's section, else check's. */
const docsPage = (p) =>
  p.check === 'validate' ? `codes.html#${encodeURIComponent(p.rule)}` : p.check === 'lint' ? `lint-rules.html#${encodeURIComponent(p.rule)}` : 'cli.html#check';

/**
 * check's problems as the comment. `problems` are the ones the run reports; `old` the ones --new-since or a
 * baseline held back (null when neither was used). `sources` maps each shown name to its file (null for stdin).
 * `docsUrl` and `blobUrl` are baseUrl's values, or undefined.
 */
export function commentMarkdown(problems, old, sources, { docsUrl, blobUrl } = {}) {
  const place = placer();
  const none = () => null;
  const pathOf = (name) => (sources.has(name) ? (sources.get(name) === null ? null : relativePath(sources.get(name))) : name);
  const blob = (name, line) => {
    const file = blobUrl === undefined ? null : pathOf(name);
    return file === null ? null : `${blobUrl}${file.split('/').map(encodeURIComponent).join('/')}${line ? `#L${line}` : ''}`;
  };
  const rowOf = (p, n) => ({ p, n, sev: severity(p), line: spotOf(p, sources.get(p.file), sources.has(p.file) ? place : none)?.line ?? 0 });
  const tally = (rows) => {
    const errors = rows.filter((r) => r.sev === 'error').length;
    return { errors, warnings: rows.length - errors };
  };
  const totals = (rows) => {
    const t = tally(rows);
    return `${count(t.errors, 'error', 'errors')}, ${count(t.warnings, 'warning', 'warnings')}`;
  };

  // The comment as segments, each with how many problems it lists and whether it opens or closes a <details>.
  const segments = [];
  const put = (text, rows = 0, open = 0) => segments.push({ text, rows, open });
  const cell = (r) => {
    const at = r.line ? String(r.line) : ' ';
    const link = r.line ? blob(r.p.file, r.line) : null;
    const rule = md(`${r.p.check}/${r.p.rule}`);
    return `| ${link ? `[${at}](${link})` : at} | ${r.sev} | ${docsUrl ? `[${rule}](${docsUrl}${docsPage(r.p)})` : rule} | ${md(r.p.message) || ' '} |\n`;
  };
  const table = (rows) => {
    put('| Line | Severity | Check | Message |\n| ---: | --- | --- | --- |\n');
    for (const r of rows) put(cell(r), 1);
  };
  let listed = 0;
  const section = (rows) => {
    const docs = new Map();
    for (const r of rows) {
      if (!docs.has(r.p.file)) docs.set(r.p.file, []);
      docs.get(r.p.file).push(r);
    }
    const order = [...docs].map(([file, list]) => ({ file, list, ...tally(list) }));
    order.sort((a, b) => b.errors - a.errors || b.list.length - a.list.length || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
    for (const { file, list } of order) {
      list.sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'error' ? -1 : 1) || a.line - b.line || a.n - b.n);
      const link = blob(file, 0);
      put(`#### ${link ? `[${md(shown(file))}](${link})` : md(shown(file))}: ${totals(list)}\n\n`);
      const open = Math.max(0, Math.min(PER_DOC, IN_ALL - listed, list.length));
      listed += open;
      if (open) table(list.slice(0, open));
      const rest = list.slice(open);
      if (rest.length) {
        put(`${open ? '\n' : ''}<details><summary>${count(rest.length, 'more problem', 'more problems')} in this doc</summary>\n\n`, 0, 1);
        table(rest);
        put('\n</details>\n', 0, -1);
      }
      put('\n');
    }
  };

  const now = problems.map(rowOf);
  const docs = new Set(problems.map((p) => p.file)).size;
  const held = old ? `; ${count(old.length, 'problem', 'problems')} already there` : '';
  put(`## portable-doc check: ${now.length ? `${totals(now)} in ${count(docs, 'doc', 'docs')}` : 'no problems'}${held}\n\n`);
  if (old) put(`### New: ${count(now.length, 'problem', 'problems')}\n\n`);
  section(now);
  if (old?.length) {
    put(`<details><summary>Already there: ${count(old.length, 'problem', 'problems')}</summary>\n\n`, 0, 1);
    section(old.map((p, i) => rowOf(p, now.length + i)));
    put('</details>\n', 0, -1);
  }

  // Cut at a segment past the limit, close what is open and say how many problems were left out.
  let out = '';
  let open = 0;
  let shownRows = 0;
  const all = segments.reduce((n, s) => n + s.rows, 0);
  for (const s of segments) {
    if (out.length + s.text.length > COMMENT_LIMIT - ROOM) {
      const left = all - shownRows;
      return `${out}${'\n</details>\n'.repeat(open)}\n${count(left, 'problem', 'problems')} left out to keep this comment under GitHub's ${COMMENT_LIMIT.toLocaleString('en')} characters; run portable-doc check to see them all.\n`;
    }
    out += s.text;
    open += s.open;
    shownRows += s.rows;
  }
  return out;
}

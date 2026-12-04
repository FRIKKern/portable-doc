// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --format markdown`: the problems as one pull request comment to post as is. A heading
// with the totals, then a section per doc with a table of its problems; with --new-since or a baseline, the
// new ones first and the old ones collapsed; past a size, the rest collapsed, and the whole cut to fit
// GitHub's comment limit. It only writes text; posting it is the CI step's.

import { md } from './check-markdown.js';
import { placer, relativePath, spotOf } from './check-sarif.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

/** GitHub's most characters in a comment. */
export const COMMENT_LIMIT = 65536;
/** The most problems a doc's table shows open, and the most in all; the rest are collapsed under a count. */
export const DOC_ROWS = 50;
export const ALL_ROWS = 300;
// Room kept at the end for closing what is open and the left-out line.
const RESERVE = 400;

const severity = (p) => p.severity ?? (p.check === 'lint' ? 'warning' : 'error');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** --blob-url's or --docs-url's value: an http or https address; anything else a usage error. */
export function baseUrl(flag, value) {
  if (value === undefined) return undefined;
  let url;
  try {
    url = new URL(value);
  } catch {
    url = null;
  }
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw new UsageError(`${flag} takes an http or https address, not ${shown(value)}`);
  return url.href;
}

// A link's address, kept from closing the link early: spaces and parentheses are percent-encoded.
const href = (url) => url.replace(/[ ()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const link = (words, url) => (url ? `[${words}](${href(url)})` : words);
const joined = (base, rest) => `${base.endsWith('/') ? base : `${base}/`}${rest}`;

/** The docs site page for a problem's rule: a lint rule's anchor on lint-rules.html, a reason code's on codes.html. */
function rulePage(p, docsUrl) {
  if (!docsUrl) return undefined;
  if (p.check === 'lint') return joined(docsUrl, `lint-rules.html#${encodeURIComponent(p.rule)}`);
  if (p.check === 'validate') return joined(docsUrl, `codes.html#${encodeURIComponent(p.rule)}`);
  return undefined;
}

/**
 * check's problems ({ file, check, rule, path, message, severity?, line?, column? }, `file` the name shown) as a
 * Markdown pull request comment. `old` are the problems a baseline or --new-since held back, shown collapsed
 * under Already there when `compared`; `sources` maps each shown name to its file (null for stdin);
 * `docsUrl` and `blobUrl`, when given, link each rule to its docs page and each line to the forge.
 */
export function prComment(problems, { old = [], compared = false, sources = new Map(), docsUrl, blobUrl } = {}) {
  const place = placer();
  const fileOf = (name) => (sources.has(name) ? sources.get(name) : name);
  const errors = problems.filter((p) => severity(p) === 'error').length;
  const docs = new Set(problems.map((p) => p.file)).size;
  const head = [`## portable-doc check: ${plural(errors, 'error')}, ${plural(problems.length - errors, 'warning')} in ${plural(docs, 'doc')}\n\n`];
  if (compared) head.push(`${plural(problems.length, 'new problem')}, ${old.length} already there.\n\n`);
  else if (!problems.length) head.push('Every check passed.\n');

  // Each part is a piece of text and how many problems it shows; a cut drops whole parts from the end.
  const parts = head.map((text) => ({ text, rows: 0 }));
  const add = (text, rows = 0) => parts.push({ text, rows });
  let open = 0; // problems shown open so far, against ALL_ROWS
  const table = (rows) => {
    add('| Line | Severity | Check | Message |\n| ---: | --- | --- | --- |\n');
    for (const { p, line } of rows) {
      const file = fileOf(p.file);
      const at = line && blobUrl && file ? joined(blobUrl, `${relativePath(file).split('/').map(encodeURIComponent).join('/')}#L${line}`) : undefined;
      const message = md(p.path ? `${p.path}: ${p.message}` : p.message) || ' ';
      add(`| ${line ? link(String(line), at) : ' '} | ${severity(p)} | ${link(md(`${p.check}/${p.rule}`), rulePage(p, docsUrl))} | ${message} |\n`, 1);
    }
  };
  const sections = (list, level, capped) => {
    const byDoc = new Map();
    for (const [n, p] of list.entries()) {
      const spot = spotOf(p, fileOf(p.file), place);
      if (!byDoc.has(p.file)) byDoc.set(p.file, []);
      byDoc.get(p.file).push({ p, n, line: spot?.line, error: severity(p) === 'error' });
    }
    const errs = (rows) => rows.filter((r) => r.error).length;
    const order = [...byDoc].sort(([a, x], [b, y]) => errs(y) - errs(x) || y.length - x.length || (a < b ? -1 : a > b ? 1 : 0));
    for (const [name, rows] of order) {
      rows.sort((a, b) => b.error - a.error || (a.line ?? 0) - (b.line ?? 0) || a.n - b.n);
      const e = errs(rows);
      add(`${'#'.repeat(level)} ${md(shown(name))}\n\n${plural(e, 'error')}, ${plural(rows.length - e, 'warning')}\n\n`);
      const shownOpen = capped ? Math.max(0, Math.min(rows.length, DOC_ROWS, ALL_ROWS - open)) : rows.length;
      open += shownOpen;
      if (shownOpen) table(rows.slice(0, shownOpen));
      if (shownOpen < rows.length) {
        add(`${shownOpen ? '\n' : ''}<details><summary>${plural(rows.length - shownOpen, 'more problem')}</summary>\n\n`);
        table(rows.slice(shownOpen));
        add('\n</details>\n');
      }
      add('\n');
    }
  };
  if (compared) {
    if (problems.length) add('### New\n\n'), sections(problems, 4, true);
    if (old.length) {
      add(`<details><summary>Already there (${old.length})</summary>\n\n`);
      sections(old, 4, false);
      add('</details>\n');
    }
  } else sections(problems, 3, true);

  // Cut at the limit: whole rows only, every <details> left open closed, and a line saying how many were left out.
  const total = parts.reduce((n, part) => n + part.rows, 0);
  let out = '';
  let rows = 0;
  let depth = 0;
  for (const part of parts) {
    if (out.length + part.text.length > COMMENT_LIMIT - RESERVE) {
      const left = total - rows;
      return `${out}${'\n</details>\n'.repeat(depth)}\n${plural(left, 'more problem')} left out: the comment would pass GitHub's ${COMMENT_LIMIT} character limit.\n`;
    }
    out += part.text;
    rows += part.rows;
    depth += (part.text.match(/<details>/g)?.length ?? 0) - (part.text.match(/<\/details>/g)?.length ?? 0);
  }
  return out;
}

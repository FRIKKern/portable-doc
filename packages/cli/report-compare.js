// SPDX-License-Identifier: Apache-2.0
// `portable-doc report --save <file>` and `--compare <file>`: report's data kept as JSON, and what changed in the
// folder since then: docs added and removed, problems new and fixed, dead links gained and fixed, words per doc.

import { md } from './check-markdown.js';
import { esc } from './diff-html.js';

/** The kind a saved report carries, so --compare can tell one from any other JSON. */
export const SAVED = 'portable-doc report';

/** The text --save writes for report's `data`: its JSON with kind and version first. */
export const savedReport = (data) => {
  const { changes, ...rest } = data;
  return { kind: SAVED, version: 1, ...rest };
};

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** A saved report read leniently: { docs, deadLinks } from what it holds, unknown fields left; null when `value` is not one. */
export function readSaved(value) {
  if (!isMap(value) || value.kind !== SAVED || !Array.isArray(value.docs)) return null;
  const docs = value.docs.filter((d) => isMap(d) && typeof d.file === 'string').map((d) => ({
    file: d.file,
    words: num(d.words),
    problems: (Array.isArray(d.problems) ? d.problems : []).filter(isMap).map((p) => ({ check: str(p.check), rule: str(p.rule), path: str(p.path), message: str(p.message) })),
  }));
  const deadLinks = (Array.isArray(value.deadLinks) ? value.deadLinks : []).filter(isMap).map((d) => ({ file: str(d.file), path: str(d.path), message: str(d.message) }));
  return { docs, deadLinks };
}

// Items in `a` that `b` lacks, matched by `key` as a multiset: two alike in `a` and one in `b` leaves one.
function minus(a, b, key) {
  const left = new Map();
  for (const x of b) left.set(key(x), (left.get(key(x)) ?? 0) + 1);
  return a.filter((x) => {
    const n = left.get(key(x)) ?? 0;
    if (n) left.set(key(x), n - 1);
    return !n;
  });
}

/** What changed from saved report `old` (readSaved's) to report data `now`: report's JSON `changes`. */
export function compareReports(old, now) {
  const flat = (docs) => docs.flatMap((r) => r.problems.map((p) => ({ file: r.file, check: p.check, rule: p.rule, path: p.path, message: p.message })));
  // Matched by doc, check, rule and message, as a baseline matches them: a problem that only moved is not new.
  const problem = (p) => JSON.stringify([p.file, p.check, p.rule, p.message]);
  const link = (d) => JSON.stringify([d.file, d.message]);
  const before = new Map(old.docs.map((d) => [d.file, d.words]));
  const after = new Map(now.docs.map((d) => [d.file, d.words]));
  const words = [...new Set([...before.keys(), ...after.keys()])]
    .map((file) => ({ file, before: before.get(file) ?? 0, after: after.get(file) ?? 0 }))
    .filter((w) => w.before !== w.after)
    .sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before) || (a.file < b.file ? -1 : 1));
  const total = (m) => [...m.values()].reduce((n, w) => n + w, 0);
  return {
    docs: { added: [...after.keys()].filter((f) => !before.has(f)), removed: [...before.keys()].filter((f) => !after.has(f)) },
    problems: { new: minus(flat(now.docs), flat(old.docs), problem), fixed: minus(flat(old.docs), flat(now.docs), problem) },
    deadLinks: { new: minus(now.deadLinks, old.deadLinks, link), fixed: minus(old.deadLinks, now.deadLinks, link) },
    words: { before: total(before), after: total(after), docs: words },
  };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const counts = (c) =>
  `${plural(c.docs.added.length, 'doc')} added, ${c.docs.removed.length} removed; ${plural(c.problems.new.length, 'new problem')}, ${c.problems.fixed.length} fixed; ` +
  `${plural(c.deadLinks.new.length, 'new dead link')}, ${c.deadLinks.fixed.length} fixed; words ${c.words.before} then, ${c.words.after} now.`;
const signed = (n) => (n > 0 ? `+${n}` : String(n));
// Each list of the section: [head, items, as text(item, quote)], quote being esc or md.
const lists = (c) => [
  ['Docs added', c.docs.added, (f, q) => q(f)],
  ['Docs removed', c.docs.removed, (f, q) => q(f)],
  ['New problems', c.problems.new, (p, q) => `${q(p.file)}: ${q(p.check)} ${q(p.rule)} at ${q(p.path || '(root)')}: ${q(p.message)}`],
  ['Fixed problems', c.problems.fixed, (p, q) => `${q(p.file)}: ${q(p.check)} ${q(p.rule)} at ${q(p.path || '(root)')}: ${q(p.message)}`],
  ['New dead links', c.deadLinks.new, (d, q) => `${q(d.file)} at ${q(d.path || '(root)')}: ${q(d.message)}`],
  ['Fixed dead links', c.deadLinks.fixed, (d, q) => `${q(d.file)} at ${q(d.path || '(root)')}: ${q(d.message)}`],
  ['Words', c.words.docs, (w, q) => `${q(w.file)}: ${w.before} to ${w.after} (${signed(w.after - w.before)})`],
];

/** The page's Changes section. */
export const changesHtml = (c) =>
  `<h2>Changes</h2>\n<p class="changes">${esc(counts(c))}</p>\n${lists(c)
    .filter(([, items]) => items.length)
    .map(([head, items, text]) => `<h3>${head}</h3>\n<ul>\n${items.map((i) => `<li>${text(i, esc)}</li>`).join('\n')}\n</ul>\n`)
    .join('')}`;

/** The Markdown Changes section. */
export const changesMarkdown = (c) =>
  `\n## Changes\n\n${md(counts(c))}\n${lists(c)
    .filter(([, items]) => items.length)
    .map(([head, items, text]) => `\n### ${head}\n\n${items.map((i) => `- ${text(i, md)}\n`).join('')}`)
    .join('')}`;

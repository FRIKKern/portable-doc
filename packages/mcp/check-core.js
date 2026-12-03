// SPDX-License-Identifier: Apache-2.0
// The check tool's rows for one doc: validate, lint and the doc's own links, in that order, lint and links
// skipped when the doc does not validate. Nothing Node-only, so the playground's Check tab bundles this same code.

import { validate } from '@portable-doc/validate';
import { lint } from '../cli/lint-core.js';
import { fragment, links } from '../cli/link-list.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { eachBlock } from '../cli/block-walk.js';
import { shown } from '../cli/shown.js';
import { missingWikilinks, wikiPages } from '../cli/wikilinks.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** Why lint, links and budget did not run on a doc that does not validate. */
export const NOT_VALID = 'the doc does not validate; fix the validate rows first';

/** validate's errors as rows: { rule (the error code), path, message }. */
export function validateRows(doc) {
  const result = validate(doc);
  return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
}

/** lint's problems with its default limits, as portable-doc lint and the lint tool give them. */
export const lintRows = (doc) => lint(blocksOf(doc), shown);

/** The doc's own links that point nowhere in it: each #anchor link and each [[target]] naming no heading anchor or block id here, in block order. */
export function ownLinks(doc) {
  const blocks = blocksOf(doc);
  const names = anchorsOf(doc);
  const anchorsMissing = links(blocks).filter((l) => l.href.startsWith('#') && fragment(l.href) !== '' && !names.has(fragment(l.href)));
  // [[Title]] and [[#anchor]] resolve against this doc alone; a [[target]] that is itself one of its anchors or ids counts too.
  const lower = new Set([...names].map((n) => n.toLowerCase()));
  const wikiMissing = missingWikilinks('-', doc, wikiPages([{ file: '-', doc }])).missing.filter((w) => !lower.has(w.href.slice(2, -2).trim().replace(/^#/, '').toLowerCase()));
  const rank = new Map();
  eachBlock(blocks, (_, at) => rank.set(at, rank.size));
  return [...anchorsMissing, ...wikiMissing]
    .sort((a, b) => (rank.get(a.path) ?? 0) - (rank.get(b.path) ?? 0))
    .map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` }));
}

/** The checks the check tool runs by default, each `doc => rows`, in their order. */
export const CHECK_ROWS = { validate: validateRows, lint: lintRows, links: ownLinks };

/**
 * Each check in `checks` (name => doc => rows, validate first when given) run on `doc`:
 * { valid, counts, problems: [{ check, rule, path, message }], skipped }, skipped naming each check
 * a doc that does not validate leaves out, with why.
 */
export function checkRows(doc, checks = CHECK_ROWS) {
  const problems = [];
  const counts = {};
  const skipped = {};
  const add = (check, rows) => {
    counts[check] = rows.length;
    for (const p of rows) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
  };
  let valid = true;
  if (checks.validate) {
    const rows = checks.validate(doc);
    valid = rows.length === 0;
    add('validate', rows);
  } else valid = validate(doc).ok;
  for (const [check, rows] of Object.entries(checks)) {
    if (check === 'validate') continue;
    if (valid) add(check, rows(doc));
    else skipped[check] = NOT_VALID;
  }
  return { valid, counts, problems, skipped };
}

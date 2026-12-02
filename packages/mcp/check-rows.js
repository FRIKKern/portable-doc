// SPDX-License-Identifier: Apache-2.0
// The check tool's rows for one doc: validate errors, lint problems and the doc's own links that point
// nowhere, as tools/check.js gives them. No file or process access, so the playground's Check tab
// bundles this same function.

import { validate } from '@portable-doc/validate';
import { eachBlock } from '../cli/block-walk.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { fragment, links } from '../cli/link-list.js';
import { lint } from '../cli/lint-core.js';
import { shown } from '../cli/shown.js';
import { missingWikilinks, wikiPages } from '../cli/wikilinks.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** validate's errors as rows, the rule its code. */
export function validateRows(doc) {
  const result = validate(doc);
  return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
}

/** lint's problems in a valid doc but the rules in `skip`, with lint's { maxWords, maxSentenceWords, terms, headingCase }. */
export function lintRows(doc, { skip = new Set(), maxWords, maxSentenceWords, terms, headingCase } = {}) {
  return lint(blocksOf(doc), shown, { maxWords, maxSentenceWords, terms, headingCase }).filter((p) => !skip.has(p.rule));
}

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

/**
 * The checks in `run` (in their order) over `doc`: { valid, problems: [{ check, rule, path, message }], counts, skipped }.
 * A doc that does not validate skips every check after validate, named in skipped with why. `lint` holds
 * lintRows' options; `rows` adds or replaces a check's rows, as (doc) => [{ rule, path, message }].
 */
export function checkRows(doc, { run = ['validate', 'lint', 'links'], lint: options = {}, rows = {} } = {}) {
  const find = { validate: validateRows, lint: (d) => lintRows(d, options), links: ownLinks, ...rows };
  const problems = [];
  const counts = {};
  const skipped = {};
  const add = (check, found) => {
    counts[check] = found.length;
    for (const p of found) problems.push({ check, rule: p.rule, path: p.path, message: p.message });
  };
  let valid = true;
  if (run.includes('validate')) {
    const found = find.validate(doc);
    valid = found.length === 0;
    add('validate', found);
  } else valid = validate(doc).ok;
  for (const check of run) {
    if (check === 'validate') continue;
    if (valid) add(check, find[check](doc));
    else skipped[check] = 'the doc does not validate; fix the validate rows first';
  }
  return { valid, problems, counts, skipped };
}

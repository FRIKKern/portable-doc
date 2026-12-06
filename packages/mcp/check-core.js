// SPDX-License-Identifier: Apache-2.0
// The check tool's rows for one doc: validate, lint and the doc's own links. Nothing Node-only, so
// the playground's Check tab bundles this same function MCP check runs (tools/check.js adds skip,
// fix, config and budget around it).

import { validate } from '@portable-doc/validate';
import { anchorsOf } from '../cli/doc-anchors.js';
import { eachBlock } from '../cli/block-walk.js';
import { fragment, links } from '../cli/link-list.js';
import { withSeverity } from '../cli/config-parse.js';
import { lint } from '../cli/lint-core.js';
import { titleOf } from '../cli/lint-heading-title.js';
import { shown } from '../cli/shown.js';
import { missingWikilinks, wikiPages } from '../cli/wikilinks.js';

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** validate's errors as check rows: { rule (the code), path, message }. */
export function validateRows(doc) {
  const result = validate(doc);
  return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
}

/** lint's problems, as the lint tool gives them: every rule but those in `skip`, with lint's limits, terms, heading case, dictionary, allowed tags, allowed domains, allowed local hosts, date form, id style, quotes and dash, whether section-empty, code-long, callout-overuse, chart-caption, list-sequence, footnote-overuse, heading-repeats-title, future-tense, latin-abbreviations, list-lead-in, video-captions, alt-redundant, link-target-mismatch, image-format and equation-description run (heading-repeats-title against the doc's title, link-target-mismatch's ./doc.json#name links against `targetDoc(href)`, the blocks of a doc sent with it), heading-form's form, the contraction style, the abbreviations lint.latinKeep allows, alt-redundant's phrases, code-long's line limit, callout-overuse's and footnote-overuse's limits, table-wide's and image-heavy's limits (image-heavy weighing data: images) and the links that reach each #name, and `severity` on each rule lint.severity (`severity`) sets. */
export const lintRows = (doc, { skip = new Set(), maxWords, maxSentenceWords, terms, headingCase, dictionary, linkedAnchors, severity, tags, domains, headingMaxWords, allowHosts, dateFormat, fileName, maxColumns, maxCellWords, maxKB, maxShare, idStyle, quotes, dash, sectionEmpty, codeLong, maxLines, calloutOveruse, maxCalloutsPerSection, maxCalloutShare, chartCaption, listSequence, footnoteOveruse, maxNotesPerHundredWords, maxNoteWords, headingRepeatsTitle, futureTense, latinAbbreviations, latinKeep, listLeadIn, videoCaptions, contractions, altRedundant, altRedundantAdd, altRedundantRemove, linkTargetMismatch, targetDoc, imageFormat, maxGifKB, bannedWords, headingForm, equationDescription, timeRelative, timeRelativeAdd, timeRelativeRemove } = {}) =>
  withSeverity(lint(blocksOf(doc), shown, { maxWords, maxSentenceWords, terms, headingCase, dictionary, linkedAnchors, tags, meta: Array.isArray(doc) ? undefined : doc.meta, title: titleOf(doc), domains, headingMaxWords, allowHosts, dateFormat, fileName, maxColumns, maxCellWords, maxKB, maxShare, idStyle, quotes, dash, sectionEmpty, codeLong, maxLines, calloutOveruse, maxCalloutsPerSection, maxCalloutShare, chartCaption, listSequence, footnoteOveruse, maxNotesPerHundredWords, maxNoteWords, headingRepeatsTitle, futureTense, latinAbbreviations, latinKeep, listLeadIn, videoCaptions, contractions, altRedundant, altRedundantAdd, altRedundantRemove, linkTargetMismatch, targetDoc, imageFormat, maxGifKB, bannedWords, headingForm, equationDescription, timeRelative, timeRelativeAdd, timeRelativeRemove }).filter((p) => !skip.has(p.rule)), severity);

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
 * The checks in `run` (in check's order) on `doc`: { valid, counts, problems: [{ check, rule, path, message, severity? }], skipped }.
 * `rows` gives a check's rows past validate's: lint at its defaults and the doc's own links unless given. A doc
 * that does not validate skips the rest, each named in skipped with why.
 */
export function checkRows(doc, run = ['validate', 'lint', 'links'], rows = {}) {
  const rowsOf = { lint: (d) => lintRows(d), links: ownLinks, ...rows };
  const problems = [];
  const counts = {};
  const skipped = {};
  const add = (check, found) => {
    counts[check] = found.length;
    for (const p of found) problems.push({ check, rule: p.rule, path: p.path, message: p.message, ...(p.severity ? { severity: p.severity } : {}) });
  };
  let valid;
  if (run.includes('validate')) {
    const found = validateRows(doc);
    valid = found.length === 0;
    add('validate', found);
  } else valid = validate(doc).ok;
  for (const check of run) {
    if (check === 'validate') continue;
    if (valid) add(check, rowsOf[check](doc));
    else skipped[check] = 'the doc does not validate; fix the validate rows first';
  }
  return { valid, counts, problems, skipped };
}

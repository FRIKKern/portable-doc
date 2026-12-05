// SPDX-License-Identifier: Apache-2.0
// heading-form: sibling headings that mix forms, "Install the CLI", "Configuring", "Usage of tokens", which look
// careless in a contents list. Each heading's first word reads as imperative (a base-form verb from a list of
// common docs verbs), gerund (-ing, not a known noun) or other; other is never named. Off until lint.headingForm
// is set; English docs only. No file or process access, as lint-core.js has none.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';

/** The forms lint.headingForm takes: imperative or gerund, or consistent for each group's majority. */
export const HEADING_FORMS = ['imperative', 'gerund', 'consistent'];

// Base-form verbs docs headings open with, lower case.
const VERBS = new Set(`accept access activate add adjust allow analyze analyse annotate append apply approve archive arrange ask assign attach
audit authenticate authorize automate avoid back backup ban batch begin bind block book boot branch break bring browse build bundle cache
calculate call cancel capture change check choose clean clear click clone close collect combine comment commit compare compile complete
compose compress configure confirm connect consider contact contribute control convert copy count create crop customize customise cut debug
decide declare decode decrypt define delete deploy describe design detect determine develop diagnose disable discover dismiss display
distribute do document download drag draw drop duplicate edit embed emit empty enable encode encrypt end enforce enter estimate evaluate
examine exclude execute exit expand explain explore export extend extract fetch fill filter find finish fix flag follow force fork format
forward freeze gather generate get give go grant group guard handle hide highlight hold host identify ignore implement import improve include
increase index initialize initialise inspect install integrate invite invoke join keep kill know label launch learn leave let limit link list
load locate lock log look maintain make manage map mark measure merge migrate mirror model modify monitor mount move name navigate note notify
observe obtain open optimize optimise order organize organise override own package pair parse pass paste patch pause pay pick pin ping place
plan play plug point poll populate post prepare preview print process profile protect provide provision publish pull purge push put query
queue read rebase rebuild receive record recover redirect reduce refactor refer refresh register reinstall reject release reload remove rename
render reorder repair repeat replace reply report request require reset resize resolve respond restart restore restrict resume retry return
reuse review revert revoke rotate route run save scale scan schedule scroll search secure see seed select send separate serve set setup share
shift show shut sign simplify skip slice sort specify split stage start stash stay stop store stream style submit subscribe suspend swap
switch sync synchronize tag take talk target test think toggle trace track train transfer transform translate trigger trim troubleshoot try
tune turn type undo uninstall unlock unpack unsubscribe update upgrade upload use validate verify view visit wait walk watch work wrap write`.split(/\s+/));

// Verbs that are as often nouns opening a heading ("Release notes", "Index", "Profile"): imperative only when a word
// such as the, a, your, it or up follows them ("Release a version").
const NOUN_TOO = new Set(`backup batch block book branch comment commit control count design display document flag format group guard host
index label limit list log map mark model name note order package pair patch plan point post process profile query queue record release
report request review schedule search seed setup stage store stream style tag target test trace transfer type update upgrade view work`.split(/\s+/));
const OBJECT = /^(?:a|an|the|your|my|our|their|its|it|them|this|that|these|those|each|every|all|one|some|any|more|new|up|out|in|on|off|over|down|to|with|from|for)$/;

// Words ending in -ing that are nouns or base verbs, not gerunds.
const NOT_GERUNDS = new Set('anything bring ceiling during evening everything king morning nothing ping ring sibling something spring string thing wing'.split(' '));

/** The form `text`'s first word gives: imperative, gerund or other. */
export function headingFormOf(text) {
  const [word = '', next = ''] = (text.trim().toLowerCase().match(/[\p{L}][\p{L}'\u2019-]*/gu) ?? []);
  if (!text.trim().toLowerCase().startsWith(word)) return 'other';
  if (VERBS.has(word) && (!NOUN_TOO.has(word) || OBJECT.test(next))) return 'imperative';
  if (/^[a-z]{2,}ing$/.test(word) && !NOT_GERUNDS.has(word)) return 'gerund';
  return 'other';
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * heading-form, when `form` is one of HEADING_FORMS: among headings of one level under one parent (the same list
 * of blocks and the same nearest higher heading in it), each imperative or gerund one other than `form`, or with
 * consistent other than the group's majority (a tie goes to the first). A group needs two headings or more; other
 * headings ("Overview") are never named. A doc whose `meta`.kind is reference or glossary, or whose `meta`.lang is
 * not English, gives none. `byPath` maps each block's pointer to the block, in document order.
 */
export function headingFormProblems(byPath, form, meta, show = String) {
  if (!HEADING_FORMS.includes(form) || (isMap(meta) && (meta.kind === 'reference' || meta.kind === 'glossary'))) return [];
  if (isMap(meta) && typeof meta.lang === 'string' && !/^en\b/i.test(meta.lang)) return [];
  const order = new Map([...byPath.keys()].map((path, i) => [path, i]));
  const groups = new Map();
  const open = new Map(); // a list's pointer to its open headings, as { level, path }
  for (const [path, b] of byPath) {
    if (!isHeading(b)) continue;
    const list = path.slice(0, path.lastIndexOf('/'));
    const level = levelOf(b);
    const stack = open.get(list) ?? [];
    while (stack.length && stack.at(-1).level >= level) stack.pop();
    const key = `${list}\n${stack.at(-1)?.path ?? ''}\n${level}`;
    const text = toPlainText([b]).trim();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ path, level, text, form: headingFormOf(text) });
    stack.push({ level, path });
    open.set(list, stack);
  }
  const out = [];
  for (const group of groups.values()) {
    const formed = group.filter((h) => h.form !== 'other');
    if (group.length < 2 || !formed.length) continue;
    let want = form;
    if (form === 'consistent') {
      const n = formed.filter((h) => h.form === 'imperative').length;
      want = n * 2 > formed.length ? 'imperative' : n * 2 < formed.length ? 'gerund' : formed[0].form;
    }
    const model = formed.find((h) => h.form === want);
    for (const h of formed) {
      if (h.form === want) continue;
      const why = form === 'consistent' ? `its sibling headings mostly open with ${want === 'imperative' ? 'an imperative' : 'a gerund'}` : `the team's headings open with ${want === 'imperative' ? 'an imperative' : 'a gerund'} (lint.headingForm)`;
      const like = model ? `, as "${show(model.text)}" does` : '';
      out.push({ rule: 'heading-form', path: h.path, message: `the h${h.level} heading "${show(h.text)}" opens with ${h.form === 'imperative' ? 'an imperative' : 'a gerund'}, but ${why}; write it in that form${like}` });
    }
  }
  return out.sort((x, y) => order.get(x.path) - order.get(y.path));
}

// SPDX-License-Identifier: Apache-2.0
// lint's heading-form rule (portable-doc.json lint.headingForm): sibling headings that open in different forms,
// "Install the CLI", "Configuring", "Run a check", which look careless in a contents list. Each heading is read by
// its first word: an imperative verb, a gerund or other ("Overview", "Usage of tokens"); other is never named.
// English docs only; reference and glossary docs are left alone. Not fixable. No file or process access.

import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from './block-walk.js';

/** The forms lint.headingForm takes: the team's form, or the form most of each run of siblings uses. */
export const HEADING_FORMS = ['imperative', 'gerund', 'consistent'];

// About 300 base-form verbs docs open task headings with.
const VERBS = new Set(`access activate add adjust align allow analyze annotate append apply approve archive assign attach audit
authenticate authorize automate avoid back bind block boot bootstrap branch bring browse build bundle cache calculate call
cancel capture change check choose clean clear click clone close collapse collect combine commit compare compile complete
compose compress compute configure confirm connect contact contribute control convert copy create customize debug declare
decide decrypt define delete deploy deprecate describe design detect determine develop disable disconnect discover display
distribute do document download drag drop duplicate edit embed emit enable encode encrypt enforce ensure enter escape
estimate evaluate examine exclude execute expand explore export expose extend extract fetch fill filter find finish fix flag
follow force fork format generate get give go grant group handle help hide highlight host identify ignore implement import
improve include increase index inherit initialize inject insert inspect install integrate invite invoke isolate join keep
label launch learn let limit link list load locate lock log look maintain make manage map mark measure merge migrate mirror
mock modify monitor mount move mute name navigate nest normalize notify observe obtain open opt optimize order organize
override own package pair parse pass paste patch pause pick pin ping plan play plug point populate prepare preview print
process profile protect provide provision prune publish pull purge push put query read rebase rebuild receive reconnect
record recover redact redirect reduce refactor refer refresh register reindex reinstall release reload remove rename render
reorder repair repeat replace replicate reply report request require reset resize resolve restart restore restrict resume
retrieve retry return reuse review revoke rotate route run sanitize save scaffold scale scan schedule scroll search secure
see seed select send separate serve set share show shut sign simplify skip slice sort specify split squash stage start stay
step stop store stream structure stub style submit subscribe suggest summarize supply support swap switch sync synchronize
tag take tap test tidy toggle track train transfer transform translate trigger trim troubleshoot try tune turn type undo
uninstall unlink unlock unpack unset unzip update upgrade upload use validate verify view visit wait walk watch wire work
wrap write zip`.split(/\s+/));
// Words ending in -ing that are nouns or not verbs, so not gerunds.
const ING_NOUNS = new Set(['anything', 'something', 'nothing', 'everything', 'thing', 'string', 'ring', 'king', 'spring', 'wing', 'sing', 'sting', 'swing', 'cling', 'fling', 'morning', 'evening', 'ceiling', 'during', 'sibling', 'pudding', 'viking', 'darling', 'herring', 'awning', 'bring', 'ping']);
const EXEMPT_KINDS = new Set(['reference', 'glossary']);
const LABEL = { imperative: 'an imperative verb', gerund: 'a gerund', other: 'neither' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const langOf = (lang) => (typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : '');

/** The form `words` (a heading's text) opens with: imperative, gerund or other. A leading "1." or "2)" is skipped. */
export function headingForm(words) {
  const m = /^[^A-Za-z\d]*(?:\d+[.)]?\s+)?([A-Za-z]+)(?![-'\u2019\w])/.exec(words);
  if (!m) return 'other';
  const word = m[1].toLowerCase();
  if (VERBS.has(word)) return 'imperative';
  if (word.length > 4 && word.endsWith('ing') && !ING_NOUNS.has(word)) return 'gerund';
  return 'other';
}

/**
 * heading-form, when `form` is one of HEADING_FORMS (portable-doc.json lint.headingForm): among the headings of one
 * level under one parent (the nearest heading above of a lower level, in the same list), each opening in a form other
 * than `form`, or than the form most of them use when `form` is consistent (a tie goes to the first). Headings of the
 * other form are never named. `byPath` maps each block's pointer to the block, nested ones too, in document order; a
 * doc whose `meta`.lang is not English or whose meta.kind is reference or glossary gives none.
 */
export function headingFormProblems(byPath, form, meta, show = String) {
  if (!HEADING_FORMS.includes(form)) return [];
  if (isMap(meta) && (EXEMPT_KINDS.has(meta.kind) || !['', 'en'].includes(langOf(meta.lang)))) return [];
  const groups = new Map(); // `${parent pointer} ${level}` -> [{ path, words, form, level }]
  const open = new Map(); // a list's pointer -> the headings whose sections the scan is in, as { level, path }
  for (const [path, b] of byPath) {
    if (!isHeading(b)) continue;
    const list = path.slice(0, path.lastIndexOf('/'));
    const stack = open.get(list) ?? [];
    open.set(list, stack);
    const level = levelOf(b);
    while (stack.length && stack.at(-1).level >= level) stack.pop();
    const key = `${stack.length ? stack.at(-1).path : list} ${level}`;
    const words = toPlainText([b]).trim();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ path, words, form: headingForm(words), level });
    stack.push({ level, path });
  }
  const found = [];
  for (const group of groups.values()) {
    const formed = group.filter((h) => h.form !== 'other');
    let want = form;
    if (form === 'consistent') {
      const imperative = formed.filter((h) => h.form === 'imperative').length;
      const gerund = formed.length - imperative;
      if (imperative === 0 || gerund === 0) continue;
      want = imperative === gerund ? formed[0].form : imperative > gerund ? 'imperative' : 'gerund';
    }
    const like = formed.find((h) => h.form === want);
    for (const h of formed) {
      if (h.form === want) continue;
      const why = form === 'consistent'
        ? `most of its sibling headings open with ${LABEL[want]}${like ? ` ("${show(like.words)}")` : ''}`
        : `the team's headings open with ${LABEL[want]} (lint.headingForm ${form})`;
      found.push({ rule: 'heading-form', path: h.path, message: `the h${h.level} heading "${show(h.words)}" opens with ${LABEL[h.form]}, but ${why}; start it the same way` });
    }
  }
  const seq = new Map([...byPath.keys()].map((p, i) => [p, i]));
  return found.sort((x, y) => seq.get(x.path) - seq.get(y.path));
}

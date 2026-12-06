// lint's options: ignore, only, max_words, max_sentence_words, terms, heading_case and fix, as portable-doc lint --ignore,
// --only, --max-words, --max-sentence-words, portable-doc.json's lint.terms and lint.headingCase and --fix take them. A wrong one is InvalidParams naming it.
import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, RULES } from '../cli/lint-core.js';
import { fixDoc } from '../cli/lint-fix.js';
import { fixTitleHeading, titleOf } from '../cli/lint-heading-title.js';
import { altRedundantOptions } from '../cli/lint-alt-redundant.js';
import { fixIdStyle } from '../cli/lint-id-style.js';
import { fixTags } from '../cli/lint-tags.js';
import { HEADING_CASES } from '../cli/lint-case.js';
import { termsWrong } from '../cli/lint-terms.js';
import { offRules } from '../cli/config-parse.js';
import { closest } from '../cli/shared.js';
import { lintRows } from './check-core.js';
import { ALLOW_HOSTS, DATE_FORMAT, DICTIONARY, DOMAINS, HEADING_MAX_WORDS, LIMITS, SEVERITY, TAGS } from './lint-config.js';

export { HEADING_CASES, MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, RULES };
export const MIN_WORDS = 20;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
// An echoed name stops at 100 characters, never half an emoji.
const echo = (name) => JSON.stringify([...name].slice(0, 100).join(''));

/** The rules `args[key]` names; anything but an array of known rule names is InvalidParams naming the rules. */
function named(args, key) {
  const names = args[key];
  if (!Array.isArray(names)) throw bad(`${key} must be an array of rule names: ${RULES.join(', ')}`);
  for (const name of names) {
    if (typeof name !== 'string') throw bad(`${key} must hold rule names (strings): ${RULES.join(', ')}`);
    if (RULES.includes(name)) continue;
    const near = closest(name, RULES);
    throw bad(`unknown rule ${echo(name)} in ${key}; the rules: ${RULES.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}`);
  }
  return names;
}

/** The rules to leave out, as a Set: those `ignore` names, or every rule `only` does not name. */
function skipped(args) {
  const ignore = Object.hasOwn(args, 'ignore');
  if (!Object.hasOwn(args, 'only')) return new Set(ignore ? named(args, 'ignore') : []);
  if (ignore) throw bad('give only or ignore, not both');
  const only = named(args, 'only');
  return new Set(RULES.filter((r) => !only.includes(r)));
}

// The rules to leave out, the long-paragraph and long-sentence limits, the team's terms and heading case `args` asks for.
function options(args) {
  const severity = args[SEVERITY];
  const skip = offRules(skipped(args), severity);
  const maxWords = Object.hasOwn(args, 'max_words') ? args.max_words : MAX_WORDS;
  if (!Number.isInteger(maxWords) || maxWords < MIN_WORDS) throw bad(`max_words must be a whole number from ${MIN_WORDS}`);
  const maxSentenceWords = Object.hasOwn(args, 'max_sentence_words') ? args.max_sentence_words : MAX_SENTENCE_WORDS;
  if (!Number.isInteger(maxSentenceWords) || maxSentenceWords < MIN_SENTENCE_WORDS) throw bad(`max_sentence_words must be a whole number from ${MIN_SENTENCE_WORDS}`);
  const terms = Object.hasOwn(args, 'terms') ? args.terms : undefined;
  const wrong = terms === undefined ? null : termsWrong(terms);
  if (wrong) throw bad(`terms ${[...wrong].slice(0, 200).join('')}`);
  const headingCase = Object.hasOwn(args, 'heading_case') ? args.heading_case : undefined;
  if (headingCase !== undefined && !HEADING_CASES.includes(headingCase)) throw bad('heading_case must be "sentence" or "title"');
  // config's lint.dictionaries and lint.words, made one Set by withConfig under a symbol; never a JSON argument.
  const dictionary = args[DICTIONARY] instanceof Set ? args[DICTIONARY] : undefined;
  // config's lint.tags, checked by the CLI's reader; never a JSON argument of its own.
  const tags = Array.isArray(args[TAGS]) ? args[TAGS] : undefined;
  // config's lint.domains, the same.
  const domains = Array.isArray(args[DOMAINS]) ? args[DOMAINS] : undefined;
  // config's lint.headingMaxWords, the same.
  const headingMaxWords = Number.isInteger(args[HEADING_MAX_WORDS]) ? args[HEADING_MAX_WORDS] : undefined;
  // config's lint.allowHosts, the same.
  const allowHosts = Array.isArray(args[ALLOW_HOSTS]) ? args[ALLOW_HOSTS] : undefined;
  // config's lint.maxColumns, lint.maxCellWords, lint.maxKB, lint.maxShare, lint.idStyle, lint.sectionEmpty, lint.codeLong, lint.maxLines, lint.calloutOveruse, lint.maxCalloutsPerSection, lint.maxCalloutShare, lint.chartCaption, lint.listSequence, lint.footnoteOveruse, lint.maxNotesPerHundredWords, lint.maxNoteWords, lint.headingRepeatsTitle, lint.futureTense, lint.latinAbbreviations, lint.latinKeep, lint.listLeadIn, lint.videoCaptions, lint.contractions, lint.altRedundant, lint.altRedundantAdd, lint.altRedundantRemove, lint.linkTargetMismatch, lint.imageFormat, lint.maxGifKB and lint.headingForm, lint.bannedWords, lint.equationDescription, lint.timeRelative, lint.timeRelativeAdd, lint.timeRelativeRemove, and lint.dateFormat, the same.
  const dateFormat = typeof args[DATE_FORMAT] === 'string' ? args[DATE_FORMAT] : undefined;
  return { skip, maxWords, maxSentenceWords, terms, headingCase, dictionary, severity, tags, domains, headingMaxWords, allowHosts, dateFormat, ...args[LIMITS] };
}

/** lint's options `args` asks for, each checked: a wrong one is InvalidParams naming it, whether or not lint then runs. */
export const lintOptions = options;

// The rows come from check-core.js, so the lint and check tools and the playground's Check tab list the same problems.
const problems = lintRows;

/**
 * The lint tool's problems for `args.doc`: every rule but those left out, long-paragraph at `max_words`, long-sentence at
 * `max_sentence_words`; `linkedAnchors` the links of the docs sent with it that reach each #name (its own when unset);
 * `fileName` the doc's name among them, its own ./name links read as links to itself (link-self); `targetDoc(href)` the blocks
 * of the doc sent with it a relative link goes to (link-target-mismatch).
 */
export function lintProblems(args, linkedAnchors, fileName, targetDoc) {
  return problems(args.doc, { ...options(args), linkedAnchors, fileName, targetDoc });
}

/** Whether `args` asks for fix; anything but true or false is InvalidParams. */
export function fixing(args) {
  if (Object.hasOwn(args, 'fix') && typeof args.fix !== 'boolean') throw bad('fix must be true or false');
  return args.fix === true;
}

/** Whether the lint tool's `args` ask fix to take out unused footnotes; anything but true or false is InvalidParams. Only lint takes it, not check. */
export function fixingFootnotes(args) {
  if (Object.hasOwn(args, 'fix_footnotes') && typeof args.fix_footnotes !== 'boolean') throw bad('fix_footnotes must be true or false');
  return args.fix_footnotes === true;
}

// A fix row from lint --fix's message: note 2 -> removed or [3] -> [2] for a footnote, h4 -> h3 for a heading, e-mail -> email for a term, Install The Tool -> Install the tool for a heading's case, the the -> the for a repeated word, removed for an empty paragraph.
function row({ rule, path, message }) {
  if (rule === 'empty-paragraph') return { rule, path, before: 'empty paragraph', after: null };
  if (rule === 'heading-repeats-title') return { rule, path, before: 'heading repeating the title', after: null };
  const cut = message.indexOf(' -> ');
  return { rule, path, before: message.slice(0, cut), after: message.slice(cut + 4) };
}

/**
 * lint with fix: true. A copy of the doc gets lint --fix's fixes (the rules left out unfixed):
 * { doc, fixed: [{ rule, path, before, after }], problems, valid }, problems being what is left.
 * A fixed doc the validator refuses is not given: the doc comes back as sent, with the reason.
 * `linkedAnchors`, `fileName` and `targetDoc` as lintProblems takes them.
 */
export function lintFix(args, linkedAnchors, fileName, targetDoc) {
  const opts = { ...options(args), linkedAnchors, fileName, targetDoc };
  const copy = structuredClone(args.doc);
  // Tags first, as lint --fix renames them: a rename moves no block.
  const fixes = fixTags(copy, opts.tags, opts.skip);
  for (const f of fixIdStyle(Array.isArray(copy) ? copy : copy.blocks, opts.idStyle, opts.skip).fixes) fixes.push(f);
  for (const f of fixDoc(Array.isArray(copy) ? copy : copy.blocks, opts.skip, opts.terms, opts.headingCase, args.fix_footnotes === true, linkedAnchors, { format: opts.dateFormat, quotes: opts.quotes, dash: opts.dash, futureTense: opts.futureTense, latinAbbreviations: opts.latinAbbreviations, latinKeep: opts.latinKeep, lang: Array.isArray(copy) ? undefined : copy.meta?.lang, listSequence: opts.listSequence, contractions: opts.contractions, kind: Array.isArray(copy) ? undefined : copy.meta?.kind, ...altRedundantOptions(opts) }).fixes) fixes.push(f);
  // After fixDoc, so its path is the doc's as given: the heading it removes is the first block.
  for (const f of fixTitleHeading(Array.isArray(copy) ? copy : copy.blocks, { on: opts.headingRepeatsTitle, title: titleOf(copy), linked: linkedAnchors }, opts.skip).fixes) fixes.push(f);
  const checked = validate(copy);
  if (checked.ok) return { doc: copy, fixed: fixes.map(row), problems: problems(copy, opts), valid: true };
  const reason = validate(args.doc).ok
    ? 'the fixed doc would not validate, so the doc is returned as sent'
    : 'the doc sent does not validate, so nothing is fixed; validate and explain say why';
  return { doc: args.doc, fixed: [], problems: problems(args.doc, opts), valid: false, reason, errors: checked.errors };
}

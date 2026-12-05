// SPDX-License-Identifier: Apache-2.0
// The lint and check tools' config: an object shaped like portable-doc.json, checked by the CLI's
// own reader (a wrong key or value is InvalidParams with its message), turned into the separate
// arguments those tools take. A separate argument given beside it wins, as a CLI flag wins over the file.

import { BUDGET_KEYS } from '../cli/budget.js';
import { withExtends } from '../cli/config-extends.js';
import { parseConfig } from '../cli/config.js';
import { spellingSet } from '../cli/lint-spelling.js';
import { limitsOf } from '../cli/lint-table-image.js';
import { UsageError } from '../cli/shared.js';
import { bad } from './tool-kit.js';

/** Where withConfig puts the Set of config's lint.dictionaries and lint.words: a symbol, as no JSON argument can be one. */
export const DICTIONARY = Symbol('dictionary');
/** Where withConfig puts config's lint.severity: a symbol, as only the config argument gives it. */
export const SEVERITY = Symbol('severity');
/** Where withConfig puts config's lint.tags, the allowed tags tag-unknown holds tags to: a symbol, as only the config argument gives them. */
export const TAGS = Symbol('tags');
/** Where withConfig puts config's lint.domains, the hosts link-domain holds http and https addresses to: a symbol, as only the config argument gives them. */
export const DOMAINS = Symbol('domains');
/** Where withConfig puts config's lint.headingMaxWords, the most words heading-long lets a heading hold: a symbol, as only the config argument gives it. */
export const HEADING_MAX_WORDS = Symbol('headingMaxWords');
/** Where withConfig puts config's lint.allowHosts, the hosts link-local leaves alone: a symbol, as only the config argument gives them. */
export const ALLOW_HOSTS = Symbol('allowHosts');
/** Where withConfig puts config's lint.maxColumns, lint.maxCellWords and lint.maxKB (table-wide's and image-heavy's limits) and lint.quotes and lint.dash (typography's) lint.maxShare (emphasis-overuse's) lint.sectionEmpty (section-empty's) lint.codeLong and lint.maxLines (code-long's) and lint.calloutOveruse, lint.maxCalloutsPerSection and lint.maxCalloutShare (callout-overuse's) and lint.chartCaption (chart-caption's) lint.listSequence (list-sequence's) and lint.listLeadIn (list-lead-in's) and lint.imageFormat and lint.maxGifKB (image-format's) and lint.footnoteOveruse, lint.maxNotesPerHundredWords and lint.maxNoteWords (footnote-overuse's) lint.headingRepeatsTitle (heading-repeats-title's) lint.futureTense (future-tense's) and lint.latinAbbreviations and lint.latinKeep (latin-abbreviations') and lint.videoCaptions (video-captions') and lint.contractions (contractions') and lint.altRedundant, lint.altRedundantAdd and lint.altRedundantRemove (alt-redundant's) lint.linkTargetMismatch (link-target-mismatch's) and lint.bannedWords (banned-words') and lint.headingForm (heading-form's) and lint.equationDescription (equation-description's) and lint.timeRelative, lint.timeRelativeAdd and lint.timeRelativeRemove (time-relative's): a symbol, as only the config argument gives them. */
export const LIMITS = Symbol('limits');
/** Where withConfig puts config's lint.dateFormat, the form date-format holds dates to: a symbol, the same. */
export const DATE_FORMAT = Symbol('dateFormat');
/** Where withConfig puts config's vars, the names check holds each {{name}} to: a symbol, the same. */
export const VARS = Symbol('vars');

// portable-doc.json's lint keys, each as the argument the lint tool takes.
const ARGUMENTS = { maxWords: 'max_words', maxSentenceWords: 'max_sentence_words', terms: 'terms', headingCase: 'heading_case' };

/** The config argument's schema; `budget` when the tool applies the budget too. */
export function configSchema(budget) {
  return {
    type: 'object',
    description:
      'a portable-doc.json as an object, such as { "lint": { "ignore": ["long-paragraph"], "terms": { "e-mail": "email" } } }, applied as the CLI applies the file: ' +
      `lint.ignore, lint.only, lint.maxWords, lint.maxSentenceWords, lint.terms (the words, not a file), lint.headingCase, lint.dictionaries (lists of words, not files) with lint.words, lint.severity (each row of a rule it sets gets that severity; off leaves the rule out), lint.tags (the allowed tags: tag-unknown names each other tag with the closest, and fix renames a clear one), lint.domains (the hosts links may go to: link-domain names each other http or https host with the closest), lint.headingMaxWords (the most words heading-long lets a heading hold, 3 to 50, default 12), lint.allowHosts (the team's own hosts link-local leaves alone), lint.dateFormat (iso, long, us-long, dmy, dmy-dot or mdy: date-format names each date in another form, and fix rewrites one that reads one way only), lint.maxColumns, lint.maxCellWords and lint.maxKB (table-wide's and image-heavy's limits; image-heavy weighs data: images, as there are no files), lint.quotes (any, curly or straight: typography names spacing, -- for a dash and other quotes, and fix sets them in meta.lang's way) with lint.dash (en or em), lint.maxShare (the most of a paragraph's words emphasis-overuse lets be bold, 0.1 to 0.9; off when unset), lint.sectionEmpty (true names each heading with nothing under it before the next heading, section-empty; off when unset), lint.codeLong (true names each code or terminal block of more than lint.maxLines lines, 10 to 2000, default 60, code-long; off when unset), lint.calloutOveruse (true names each section of more than lint.maxCalloutsPerSection callouts, 1 to 50, default 2, and a doc whose callouts hold more than lint.maxCalloutShare of its words, 0.05 to 0.9, default 0.2, callout-overuse; off when unset), lint.chartCaption (true names each chart or diagram with no caption, unnamed series or axis labels, chart-caption; off when unset), lint.listSequence (true names each bullet list that reads as steps in order, list-sequence, and fix makes it numbered; off when unset), lint.listLeadIn (true names each list, checklist or table straight after its heading or another list or table, list-lead-in; off when unset), lint.imageFormat (true names each BMP, TIFF, HEIC or HEIF image and each data: GIF over lint.maxGifKB kilobytes, 100 to 50000, default 1024, image-format; off when unset), lint.footnoteOveruse (true names each section of more than lint.maxNotesPerHundredWords footnotes per 100 words, 0.1 to 20, default 1, and each note of more than lint.maxNoteWords words, 10 to 1000, default 80, or longer than the block citing it, footnote-overuse; off when unset), lint.headingRepeatsTitle (true names a first heading that only repeats the doc's title, heading-repeats-title, and fix removes it; off when unset), lint.futureTense (true names "will" before a verb in English text where the present reads clearer, future-tense; off when unset), lint.latinAbbreviations (true names each e.g., i.e., etc., et al., cf., viz., vs. and via in English words, latin-abbreviations, and fix writes e.g., i.e., etc., vs. and cf. as plain words; off when unset) with lint.latinKeep (the abbreviations the team allows), lint.videoCaptions (true names each video with no captions track, none with meta.silent true, video-captions; no captions file is read here; off when unset), lint.contractions (use, avoid or consistent: names each contraction or written-out form other than the team's or the doc's majority, contractions, and fix writes the other form; off when unset), lint.altRedundant (true names alt text opening on Image of, Screenshot of or the like, alt-redundant, and fix takes the phrase off; off when unset) with lint.altRedundantAdd and lint.altRedundantRemove (phrases added to or left out of its list), lint.linkTargetMismatch (true names an internal link whose words name another heading than the one it reaches, link-target-mismatch, a ./doc.json#name link read against that doc when docs holds it; off when unset), lint.bannedWords (each entry's word named as an error with its reason, banned-words; allowIn globs read against a doc's name in docs; off when unset), lint.headingForm (imperative, gerund or consistent: heading-form names each sibling heading opening in another form; off when unset), lint.equationDescription (true names each display equation with no alt, caption or paragraph beside it saying what it is, equation-description; off when unset), lint.timeRelative (true names each word that goes stale, such as currently, new or next month, in a sentence with no ISO date or version number, time-relative; off when unset) with lint.timeRelativeAdd and lint.timeRelativeRemove (lists of words changing it)${budget ? ', and budget' : ''}; ` +
      `exclude and format are checked and left alone${budget ? ', and so is budget.paths, as one doc has no folder' : ', and so is budget'}. ` +
      'An unknown key or a wrong value is InvalidParams with the reader\'s own message. A separate argument given beside it wins: ignore or only replaces both of its rule lists',
  };
}

/**
 * `args` with `args.config` turned into the separate arguments, those already given winning; `budget`
 * says whether config.budget's limits become the budget argument. Without config, `args` as it is.
 */
export function withConfig(args, budget = false) {
  if (!Object.hasOwn(args, 'config')) return args;
  let config;
  try {
    config = parseConfig(withExtends(args.config, 'config', 'config'), 'config');
  } catch (error) {
    if (error instanceof UsageError) throw bad(error.message);
    throw error;
  }
  const out = { ...args };
  delete out.config;
  const { lint } = config;
  if (!Object.hasOwn(args, 'ignore') && !Object.hasOwn(args, 'only')) {
    if (lint.ignore !== undefined) out.ignore = lint.ignore;
    if (lint.only !== undefined) out.only = lint.only;
  }
  if (lint.severity !== undefined) out[SEVERITY] = lint.severity;
  if (lint.tags !== undefined) out[TAGS] = lint.tags;
  if (lint.domains !== undefined) out[DOMAINS] = lint.domains;
  if (lint.headingMaxWords !== undefined) out[HEADING_MAX_WORDS] = lint.headingMaxWords;
  if (lint.allowHosts !== undefined) out[ALLOW_HOSTS] = lint.allowHosts;
  out[LIMITS] = limitsOf(lint);
  if (lint.dateFormat !== undefined) out[DATE_FORMAT] = lint.dateFormat;
  if (config.vars) out[VARS] = config.vars;
  for (const [key, argument] of Object.entries(ARGUMENTS)) if (lint[key] !== undefined && !Object.hasOwn(args, argument)) out[argument] = lint[key];
  if (lint.dictionaries) out[DICTIONARY] = spellingSet(lint.dictionaries, lint.words);
  if (budget && config.budget && !Object.hasOwn(args, 'budget')) out.budget = Object.fromEntries(BUDGET_KEYS.filter((k) => config.budget[k] !== undefined).map((k) => [k, config.budget[k]]));
  return out;
}

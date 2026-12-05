// SPDX-License-Identifier: Apache-2.0
// `portable-doc lint`: what the schema accepts but readers suffer from: heading jumps,
// images without alt text, links without words, empty paragraphs, headings sharing an anchor, a
// heading with no id that links reach by its anchor,
// links whose words are their address, long paragraphs, alt text that is a file name,
// links whose words say nothing (click here), tables with no head row, long sentences, a word
// twice in a row, a heading not in the team's case (lint.headingCase), an http:// address, alt text that
// runs long, words the team's terms list (portable-doc.json lint.terms) replaces, words in none of
// the team's dictionaries (lint.dictionaries), a footnote no marker uses and a marker with no footnote.

import { docsAndNotes, isFolder, jsonFiles } from '../check.js';
import { PICK_FLAGS, PICK_USAGE } from '../pick.js';
import { compactLines, failureRow, formatOf } from '../compact.js';
import { ndjsonWriter } from '../ndjson.js';
import { CONFIG_FLAGS, CONFIG_HELP, configOf, withLint } from '../config.js';
import { offRules, withSeverity } from '../config-parse.js';
import { MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, RULES, lint as rules } from '../lint-core.js';
import { explainText, rulesText } from '../lint-explain.js';
import { titleOf } from '../lint-heading-title.js';
import { localCaptionsText, localImageBytes } from '../lint-image-file.js';
import { limitsOf } from '../lint-table-image.js';
import path from 'node:path';
import { blocksByFile, fixTarget, idMoves, linkedByFile, loadFixed, targetDocOf } from '../lint-fix.js';
import { bareDiff, diffMode, fixDiff, printFixDiffs } from '../lint-fix-diff.js';
import { UsageError, configFrom, isNote, isRenderable, jsonText, load, number, parseArgs, withStdinFilename, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { problemSummary, summaryText } from '../lint-summary.js';
import { exceededLine, maxWarningsOf, warningsAgainst } from '../max-warnings.js';
import { styleGuideRun } from '../lint-style-guide.js';
import { configTarget, maxOf, suggestFlags, suggestion, suggestionText, writeSuggestion } from '../lint-suggest-config.js';

export { RULES };

export const order = 8.7;
export const synopsis = '[file...]';
export const summary = 'list what a valid doc does that readers suffer from';
export const usage = `Usage: portable-doc lint [file...] [--json | --format compact | --format ndjson] [--ignore rule[,rule] | --only rule[,rule]] [--max-words n] [--max-sentence-words n] [--summary | --summary-only] [--fix [--fix-footnotes] [-o file | --write | --dry-run] [--diff[=json]]] [--no-config] [--config <file>] [--config-profile <profile>] [--stdin-filename <path>]
       portable-doc lint --rules [--json]
       portable-doc lint --explain <rule> [--json]
       portable-doc lint --suggest-config [file...] [--max <n>] [--write]
       portable-doc lint --style-guide [-o file] [--check]

Each authoring problem the schema accepts, nested blocks too: a heading level that
skips (h2 then h4), an image with no alt text, a link with no words, an empty paragraph,
two headings with the same anchor, a heading with no id that #anchor links reach
(linked-heading-id; over a folder, the links of every doc in it count), a link whose
words are its address, a paragraph
of more than --max-words words, alt text that is a file name (IMG_1234.jpg, ./img/hero.png),
a link whose words say nothing of where it goes (click here, read more, les mer), a table
of more than one row with no head row, a sentence of prose of more than
--max-sentence-words words, a word twice in a row (the the), two links with the
same words to different places, a heading with no words, a heading not in the case
portable-doc.json's lint.headingCase sets (sentence or title), an http:// address
(insecure-link; not localhost), alt text of more than
150 characters, a word portable-doc.json's lint.terms replaces (e-mail for email),
a word in none of lint.dictionaries' files nor lint.words (spelling, with up to three
words within two edits), outside code and maths, a note of the footnote block no [n] marker
uses (footnote-unused), a marker [n] with no note n (footnote-missing), a tag in
meta.tags or a #tag node outside lint.tags (tag-unknown, named with the closest allowed tag),
an http or https address on a host outside lint.domains (link-domain; nothing fetched),
a code block or code tab with no language (code-language; text names plain text), a
heading ending in . : ; or , (heading-punctuation; not an ellipsis, etc., e.g., i.e. or Inc.),
one alt text on images of different sources (alt-repeated), a link to the doc itself, its
first heading or the heading of the section it sits in (link-self; toc links left alone; the
doc's file, or the --stdin-filename one, names its own ./doc.json links), a heading of more
than portable-doc.json's lint.headingMaxWords words (heading-long; 12 by default, 3 to 50),
a link or image to localhost, a loopback, private or link-local address, a .local, .internal, .lan or
.home.arpa name or a file: path (link-local; read from the address alone, so
2130706433 and 0x7f.1 count as 127.0.0.1; nothing looked up or fetched; lint.allowHosts
exempts the team's own hosts), a callout or expandable whose body has no words
(callout-empty; a title alone does not count), a bullet or numbered list of one item
with nothing under it (list-single-item; not a checklist, nor a list in a table, a step
or a list item), a table of more than lint.maxColumns columns (default 7) or with a cell of
more than lint.maxCellWords words (default 60) (table-wide) and a local image file in the doc's
folder over lint.maxKB kilobytes (image-heavy, default 500; web and data: images not weighed,
nothing fetched). With lint.dateFormat
(iso, long, us-long, dmy, dmy-dot or mdy), a date in the doc's words in another form (date-format;
04/12/2026, whose day and month are both 12 or less, is named as read two ways; code and links left alone).
A paragraph that shows Markdown as typed, **bold**, __bold__, [words](https://...) or lines
starting # , - , * or 1. (two of them, or one # heading), is literal-markdown (code left alone).
With lint.maxShare (0.1 to 0.9; 0.34 to start), a paragraph of 12 words or more with more than
that share in bold, or more than three paragraphs in a row opening in bold ("Note:" labels aside),
is emphasis-overuse (italic, headings, table cells and callout titles left alone). With lint.idStyle
(kebab, snake or a regular expression from ^ to $), a block id in another form is id-style
(Setup_Steps or setupSteps where ids are kebab-case).
With lint.quotes (any, curly or straight), two spaces between words, a space before , . ; : ! ?
(a narrow one before ; : ! ? when meta.lang is fr), -- or --- between words (lint.dash en or em)
and quotes other than the team's are typography (code, maths and addresses left alone).
With lint.sectionEmpty true (the strict profile sets it), a heading with nothing under it before
the next heading of its level or higher is section-empty, the topmost of empty subsections only
(a meta.kind index doc left alone); --fix leaves it, so write the section or remove the heading.
With lint.codeLong true, a code or terminal block of more than lint.maxLines lines (default 60,
10 to 2000) is code-long, named with its count and language; one in an expandable or with
meta.full true is left alone, and --fix leaves it: show an excerpt and link to the full file.
With lint.calloutOveruse true, a section (heading to next heading) of more than
lint.maxCalloutsPerSection callouts (default 2) and a doc whose callouts hold more than
lint.maxCalloutShare of its words (default 0.2) are callout-overuse; --fix leaves it: keep the
warning and danger callouts and turn info or note callouts into plain paragraphs.
With lint.chartCaption true (the strict profile sets it), a chart, bar-chart or diagram with no
caption (its own or its figure's), a chart of two series or more with an unlabelled series, and a line
or bars chart with no axis labels are chart-caption; --fix leaves it, as the words need a person.
With lint.listSequence true, a bullet list of three or more items that reads as steps in order
(two open on First, Then, Next or Finally, or in a meta.kind tutorial or how-to every item on a
step verb) is list-sequence, a checklist left alone; --fix makes it a numbered list.
With lint.footnoteOveruse true, a section citing more than lint.maxNotesPerHundredWords footnotes per 100
words (default 1; under 100 words counts as 100) and a note of more than lint.maxNoteWords words
(default 80) or longer than the block citing it are footnote-overuse; --fix leaves it: move the
content into the text or an expandable.
With lint.headingRepeatsTitle true (the strict profile sets it), a first block that is a heading
only repeating the doc's title (case and punctuation aside) is heading-repeats-title; --fix removes
it, but keeps one a link in its folder reaches or with another heading at its level, saying why.
With lint.futureTense true, "will" before a verb in English text ("the command will print", "you will
see") is future-tense; quotes and a sentence about a real future event (a date, a version, "next
release", "in the future", "later") are left alone. --fix writes the present after you, we, they or
a singular subject ("the command prints", "you see") and leaves the rest, such as "it will be created".
With lint.latinAbbreviations true, e.g., eg., i.e., ie., etc., et al., cf., viz., vs. and via in
English words are latin-abbreviations (code, quotes, footnotes, addresses, citations and
lint.latinKeep's list left alone); --fix writes for example, that is, and so on (one full stop
at a sentence end), versus and compare, and leaves et al., viz. and via to you.
With lint.listLeadIn true, a list, checklist or table straight after its heading, or straight after
another list or table, is list-lead-in (steps, contents, callouts and meta.kind reference or glossary
docs aside); --fix leaves it: write a sentence before it, such as "You need the following:".
With lint.imageFormat true, an image whose address ends in .bmp, .tif, .tiff, .heic or .heif (or a
data: image of that type), or a GIF over lint.maxGifKB kilobytes (default 1024; a local file in the
doc's folder, never fetched), is image-format; --fix leaves it: save a screenshot as PNG, a photo as
WebP or JPEG, and make a large GIF a short video or a smaller image.
An api-endpoint block whose path has a {placeholder} no path param documents, a param marked in
path the path does not hold, a param with no description or type, or a method other than GET,
POST, PUT, PATCH, DELETE, HEAD or OPTIONS in capitals is api-endpoint-params; --fix makes get GET and
adds a path param stub (type string, its description to write) for each placeholder no param names.
With lint.videoCaptions true (the strict profile sets it), a video with no captions track, and a
local .vtt or .srt captions file in the doc's folder that is missing, empty or does not parse, are
video-captions; meta.silent true exempts a video with no speech; --fix leaves it.
A link to no address, "#", "#!" or javascript:void(0), or with only zero-width characters for
words, is link-empty (a link around an image with alt text has words); --fix unwraps one with a
placeholder address, its words kept as plain text, and leaves one with no words to keep.
With lint.contractions use, avoid or consistent, a contraction (don't) or written-out form (do not)
other than the team's, or under consistent the doc's less used one, is contractions; quotes, code and
headings are left alone, and --fix writes the other form, but not an it's or I'd that may mean has or had.
With lint.altRedundant true (the strict profile sets it), alt text opening on "Image of", "Picture of",
"Screenshot of" or the like, or only "image", is alt-redundant, as screen readers already say "image";
lint.altRedundantAdd and lint.altRedundantRemove change the phrases; captions are left alone.
With lint.linkTargetMismatch true, a #name link whose words name another heading than the one it
reaches ("see Installation" linking #configuration) is link-target-mismatch; see, the, section,
chapter and quotes aside. A ./doc.json#name link is read against that doc when it is linted too.
A zero-width character (U+200B to U+200D, U+2060, U+FEFF), a soft hyphen or a bidi control in text
or an id, a bidi control in code, and a Cyrillic or Greek lookalike in a Latin word are
hidden-characters, each by code point and character; a bidi control in right-to-left words or a
meta.lang right-to-left doc, and a joiner in an emoji or another script, are left alone. --fix takes
the invisible ones out of text and leaves lookalikes, ids and code to you.
With lint.headingForm imperative, gerund or consistent, a heading opening in another form than its
siblings (the headings of its level under one parent; with consistent, the form most of them use) is
heading-form, as "Configuring" among "Install the CLI" and "Run a check"; one opening with neither,
such as "Overview", is left alone, and so are docs not in English and meta.kind reference or glossary.
--fix leaves it: reword the heading.
Each word or phrase of lint.bannedWords ([{ "word": "Project Falcon", "reason": "unreleased" }]) in
text, headings, alt text, captions, link words, a link's address path, meta.title or meta.description
is banned-words, an error with its reason, case aside; code only with inCode true, and a doc an
allowIn glob (internal/**) takes is left alone. --fix leaves it.
With lint.equationDescription true, a display equation with no alt or caption, no paragraph straight
before it ending in a colon or saying equation, formula or where, and none straight after it saying
so, is equation-description; inline maths is left alone. --fix leaves it: write the words.
An action block with no label, a vague one ("Click here"), or an empty, placeholder or unsafe address
(javascript:, data:, a bare path), which writers show as words alone, is action-label; --fix leaves it.
With lint.timeRelative true, a word that goes stale (currently, recently, new, soon, latest, today,
next month, this year and the like) in a sentence with no ISO date or version number is time-relative;
lint.timeRelativeAdd and lint.timeRelativeRemove change the list, a doc whose meta.lang is not English
gets the add list only, and code, quotes, headings and link words are left alone. --fix leaves it.
One line each: file: rule at /block/path: fix, with the severity first (file: error rule ...) for a rule
portable-doc.json's lint.severity sets to error or warning; one it sets to off is left out, as --ignore.
A folder stands for every .json doc and .md or .markdown note under it (with --fix, .json only).
A note is read as import reads it, so block paths in the output are its imported doc's.
  --json     print the problems as a JSON list of { rule, path, message, severity? }; more than one doc as a list of { file, problems }
  --format compact   print one line per problem, file:line:col: severity lint/rule: message, at the
             block's line and column (1:1 for a note or stdin), sorted by file and line, as check --format compact
  --format ndjson    print one JSON object per line as each doc is linted, as check --format ndjson: a
             { type: "problem", ... } line per problem, then { type: "summary", docs, problems, errors, warnings, exit }
  --ignore   leave these rules out, comma-separated: heading-jump, image-alt, link-words,
             empty-paragraph, duplicate-anchor, linked-heading-id, bare-url, long-paragraph,
             alt-filename, link-vague, table-head, long-sentence, repeated-word, link-ambiguous,
             heading-empty, heading-case, insecure-link, spelling, footnote-unused,
             footnote-missing, tag-unknown, link-domain, code-language,
             heading-punctuation, alt-repeated, link-self, heading-long, link-local,
             callout-empty, list-single-item, table-wide, image-heavy, image-format,
             date-format, literal-markdown, typography, emphasis-overuse, id-style, section-empty,
             code-long, callout-overuse, chart-caption, list-sequence, list-lead-in,
             footnote-overuse, heading-repeats-title, future-tense, latin-abbreviations,
             api-endpoint-params, video-captions, link-empty, contractions, alt-redundant,
             link-target-mismatch, hidden-characters, banned-words, heading-form,
             equation-description, action-label, time-relative, alt-long, terms
  --only     run just these rules, comma-separated; with --fix, fix just these
  --max-words <n>   the most words a paragraph may hold, a whole number from 20 (default 150)
  --max-sentence-words <n>   the most words a sentence may hold, a whole number from 10 (default 35)
  --max-warnings <n>  let warnings (problems of a rule lint.severity does not set to error) pass up to n, a
             whole number from 0, exiting 0, and exit 1 with "N warnings, more than the allowed M" past it;
             an error fails as before; portable-doc.json's lint.maxWarnings sets it for every run; with --json,
             print { problems, maxWarnings, warnings, exceeded } (--format ndjson: on its summary line)
  --summary  after the problems, print a table of each rule with its severity, problems and the docs it is
             in, most problems first, then the 10 docs with the most problems, then the totals, in 80
             columns; with --json, print { problems, summary }, summary as { rules: [{ rule, severity,
             problems, docs }], top: [{ doc, problems }], totals: { problems, rules, docs, checked } }
  --summary-only   print the summary alone, without the problems (with --json, { summary })
  --fix      first fix heading jumps (the heading and those under it move up), remove empty
             paragraphs, put in the team's terms, take out a word twice in a row,
             recase headings to lint.headingCase, take a heading's trailing . : ; or , off,
             make a list of one item a paragraph (its marks and id kept),
             make a bullet list read as steps (lint.listSequence) numbered, a leading "First, " off,
             write don't or do not as lint.contractions asks, capitals and apostrophe kept,
             give a linked heading its anchor as its id and
             rename a tag outside lint.tags when one allowed tag is within two edits,
             write a date that reads one way only in lint.dateFormat's form,
             rename an id to lint.idStyle's kebab or snake form (-2 on a clash) and move
             the links to it, in the other docs too when fixing a folder or more than one doc,
             set spacing, dashes and lint.quotes' quotes (in meta.lang's way),
             read a paragraph of Markdown typed as text as Markdown when every word stays
             (its id on the first block), give an image with no alt its caption or its figure's
             (a "Figure 3:" label off), take a leading "Image of" off alt (lint.altRedundant),
             give a code block of two lines or more with no language
             the one its code clearly reads as (json, yaml, bash, html, css, sql, python or
             javascript; never in a terminal), give a "click here" link to a heading or doc
             in the folder that heading's words or the doc's title (an external one is left),
             naming each one left and why, unwrap a link to no address, "#", "#!" or
             javascript:void(0), keeping its words as plain text, take zero-width characters,
             soft hyphens and bidi controls out of text (hidden-characters),
             naming each fix on stderr; print the
             fixed doc (problems go to stderr)
  --fix-footnotes   with --fix, also remove each footnote no marker uses and renumber the notes
             after it and their markers; off by default, as a note may be wanted
  -o, --output <file>   with --fix, write the fixed doc to this file; never the input; with --style-guide, write the guide there
  --write    with --fix, rewrite each file that had a fix; files only, not stdin; with --suggest-config,
             merge the proposed lint.severity into portable-doc.json, the rules it already sets kept
  --dry-run  with --fix, write nothing and lint nothing: print what each fix would change as
             diff prints it, block by block with changed words marked; exit 1 when a doc would change
  --diff[=json]   with --dry-run; or with -o or --write, after writing, print the same; =json (with
             --dry-run) prints diff --json's object, a list of them for more than one doc
  --no-config  leave portable-doc.json out: its lint choices and exclude globs (a flag given wins over it anyway)
${PICK_USAGE}
${CONFIG_HELP}
  --stdin-filename <path>  read the doc from stdin and name it by path, with the portable-doc.json found from
             its folder; the file there is never read or written
  --rules    list every rule instead: its name, --fix when lint --fix repairs it, and what it flags
  --explain <rule>   print what a rule flags, its fix, a doc that fails it with what lint prints, and the doc fixed
  --suggest-config   run every rule, lint.severity's off ones too, and print a lint section for portable-doc.json:
             a rule with no problems an error, one with up to --max a warning (its problems listed to
             fix now), one with more off (a # line with its count), then a table of rules and counts;
             a rule needing a lint setting the config lacks (lint.terms, lint.tags, ...) is left out. Exit 0,
             2 for a doc that cannot be read (then --write writes nothing)
  --style-guide   print the team's writing rules as a doc (meta.generated true), built from portable-doc.json:
             a section per category (headings, links, images, wording, structure, accessibility) with each
             rule on, its meaning, fix, severity, options as set, lint.terms as a table and a failing and a
             passing example, then the rules off and why
  --check    with --style-guide and -o, write nothing: exit 1 when the file is missing or not the guide
             portable-doc.json makes now (the config changed since), 0 when it is current
  --max <n>  with --suggest-config, the most problems a rule may have to be proposed a warning, a whole
             number from 0 to 1000 (default 5)
Then the fixed doc is linted, so the exit says what is left.
Exit: 0 no problems, 1 problems listed, 2 usage error, unreadable file, bad JSON or a file
that is not a doc; with --fix also a doc whose repeated key or inexact number a rewrite
would change (left as it is), or an output that cannot be written.`;

export const flags = { ...PICK_FLAGS, '--json': 'json', '--format': 'format=', '--ignore': 'ignore=', '--only': 'only=', '--max-words': 'maxWords=', '--max-sentence-words': 'maxSentenceWords=', '--max-warnings': 'maxWarnings=', '--summary': 'summary', '--summary-only': 'summaryOnly', '--fix': 'fix', '--fix-footnotes': 'fixFootnotes', '--write': 'write', '--dry-run': 'dryRun', '--diff': 'diff=', '--output': 'output=', '-o': 'output=', ...CONFIG_FLAGS, '--rules': 'rules', '--explain': 'explain=', '--stdin-filename': 'stdinFilename=', '--suggest-config': 'suggestConfig', '--max': 'max=', '--style-guide': 'styleGuide', '--check': 'check' };

/** A doc's problems, in rule order, each in document order: { rule, path, message }. `options.maxWords` as --max-words, `options.maxSentenceWords` as --max-sentence-words, `options.terms` as lint.terms, `options.headingCase` as lint.headingCase, `options.tags` as lint.tags with `options.meta` the doc's meta, `options.domains` as lint.domains, `options.allowHosts` as lint.allowHosts, `options.dateFormat` as lint.dateFormat. */
export const lint = (blocks, options) => rules(blocks, shown, options);

/** --max-words as a number: a whole number from 20; anything else is a usage error. */
export function maxWords(value) {
  return number('--max-words', value, { min: 20, fallback: MAX_WORDS });
}

/** --max-sentence-words as a number: a whole number from 10; anything else is a usage error. */
export function maxSentenceWords(value) {
  return number('--max-sentence-words', value, { min: MIN_SENTENCE_WORDS, fallback: MAX_SENTENCE_WORDS });
}

/** The rule names in --ignore's value; an unknown one is a usage error that lists the rules. */
export function ignored(value) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!RULES.includes(n)) throw new UsageError(`unknown rule ${shown(n)} in --ignore; the rules: ${RULES.join(', ')}`);
  return new Set(names);
}

/** --only's value as the rules to leave out: every rule it does not name; an unknown name is a usage error that lists the rules. */
export function only(value) {
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!RULES.includes(n)) throw new UsageError(`unknown rule ${shown(n)} in --only; the rules: ${RULES.join(', ')}`);
  const skip = new Set();
  for (const r of RULES) if (!names.includes(r)) skip.add(r);
  return skip;
}

const line = (file) => (p) => `${file}: ${p.severity ? `${p.severity} ` : ''}${p.rule} at ${shown(p.path)}: ${p.message}\n`;

export async function run(args, given) {
  const parsed = parseArgs(flags, bareDiff(args));
  const { opts } = parsed;
  const { files, io } = withStdinFilename(parsed.files, opts, given, { rules: '--rules', explain: '--explain', styleGuide: '--style-guide' });
  if (opts.rules || opts.explain !== undefined) {
    const asked = opts.rules ? '--rules' : '--explain';
    if (opts.rules && opts.explain !== undefined) throw new UsageError('give --rules or --explain, not both');
    if (files.length || Object.keys(opts).some((k) => !['rules', 'explain', 'json'].includes(k))) throw new UsageError(`${asked} takes no file and no flag but --json`);
    return io.stdout(opts.rules ? rulesText(opts.json) : explainText(opts.explain, opts.json)), 0;
  }
  if (opts.styleGuide) return styleGuideRun(opts, files, configOf(opts, configFrom(io)), io);
  if (opts.check) throw new UsageError('--check says whether the guide -o names is current, so it goes with --style-guide');
  const suggest = opts.suggestConfig === true;
  if (suggest) suggestFlags(opts);
  else if (opts.max !== undefined) throw new UsageError('--max says how many problems --suggest-config allows a warning, so it goes with --suggest-config');
  const most = suggest ? maxOf(opts.max) : undefined;
  if (opts.only !== undefined && opts.ignore !== undefined) throw new UsageError('give --only or --ignore, not both');
  const compact = formatOf(opts.format, ['ndjson']);
  if (compact && opts.json) throw new UsageError('--format cannot be used with --json');
  const diff = diffMode(opts);
  if ((diff !== undefined || opts.dryRun) && (opts.json || compact)) throw new UsageError(`--dry-run and --diff print the changes, so they cannot go with ${opts.json ? '--json; use --diff=json' : '--format'}`);
  const summed = opts.summary || opts.summaryOnly ? (opts.summaryOnly ? '--summary-only' : '--summary') : null;
  if (opts.summary && opts.summaryOnly) throw new UsageError('give --summary or --summary-only, not both');
  if (summed && (compact || opts.dryRun)) throw new UsageError(`${summed} cannot go with ${compact ? '--format' : '--dry-run, which lints nothing'}`);
  const config = configOf(opts, configFrom(io));
  const o = withLint(opts, config);
  // --max-warnings (or lint.maxWarnings): warnings pass up to a count; not under --suggest-config, which lints for advice.
  const maxWarnings = suggest ? undefined : maxWarningsOf(opts.maxWarnings, config);
  // --suggest-config runs every rule: the config's ignore, only and off ones too.
  const ignore = suggest ? new Set() : offRules(o.only !== undefined ? only(o.only) : ignored(o.ignore), o.severity);
  const max = maxWords(o.maxWords);
  const sentence = maxSentenceWords(o.maxSentenceWords);
  const note = opts.fix && files.find(isNote);
  if (note) throw new UsageError(`lint --fix cannot rewrite the Markdown note ${shown(note)}; run portable-doc import on it first, then fix the doc`);
  // --fix rewrites docs, so its folder walk leaves the notes out.
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? (opts.fix ? jsonFiles : docsAndNotes)(f, config) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const one = inputs.length === 1 && !files.some((f) => f !== '-' && isFolder(f));
  const target = suggest ? null : fixTarget(opts, files, one);
  // With the fixed doc on stdout, the problems left go to stderr.
  const say = target && !target.write && target.output === null ? io.stderr : io.stdout;
  // A folder or more than one doc: linked-heading-id counts the links of every doc; one doc counts its own.
  const linkedBy = one ? null : await linkedByFile(inputs, io);
  const linkedAnchors = (file) => (file === '-' ? undefined : linkedBy?.get(path.resolve(file)));
  // A folder or more than one doc with link-target-mismatch on: a ./doc.json#name link is read against that doc when it is among them.
  const byFile = !one && o.linkTargetMismatch === true && !ignore.has('link-target-mismatch') ? await blocksByFile(inputs, io) : null;
  // heading-repeats-title's fix keeps a heading any doc in the folder links to, so one doc fixed with it on reads its folder's links.
  const titleBy = target && one && inputs[0] !== '-' && o.headingRepeatsTitle === true && !ignore.has('heading-repeats-title') ? await linkedByFile([...new Set([inputs[0], ...docsAndNotes(path.dirname(inputs[0]), config)].map((f) => path.resolve(f)))], io) : null;
  const titleLinked = (file) => titleBy?.get(path.resolve(file)) ?? linkedAnchors(file);
  // Blocks are found in the file as read; a note, stdin or a fixed doc not written back is placed at 1:1.
  const placed = new Map(inputs.filter((f) => f !== '-' && !isNote(f) && (!target || target.write)).map((f) => [shown(f), f]));
  // --format ndjson writes each doc's problems as soon as it is linted.
  const stream = compact === 'ndjson' ? ndjsonWriter({ stdout: say }, placed) : null;
  // --fix over more than one doc: the ids id-style renames in each, so the links to them in the others move too.
  const moves = target && !one && o.idStyle !== undefined && !ignore.has('id-style') ? await idMoves(inputs, io, o.idStyle) : null;
  const docs = [];
  const diffs = []; // under --dry-run or --diff, each doc read against its fixed doc
  let failed = false;
  for (const file of inputs) {
    const loaded = target ? await loadFixed(file, io, target, ignore, o.terms, o.headingCase, opts.fixFootnotes === true, linkedAnchors(file), o.tags, o.dateFormat, { ...o, titleLinked: titleLinked(file) }, { style: o.idStyle, moves }) : await load(file, io, { markdown: true });
    const input = loaded.failure || isRenderable(loaded.doc) ? loaded : { name: loaded.name, failure: { kind: 'doc', message: 'not a doc: a blocks array or { "blocks": [...] }' } };
    if (input.failure) {
      failed = true;
      // Under --format compact it is a line among the problems instead.
      if (!compact) io.stderr(`${input.name}: ${input.failure.message}\n`);
      docs.push({ file: input.name, error: input.failure });
      stream?.problems([failureRow(input.name, input.failure)]);
      continue;
    }
    if (target?.diff) diffs.push(fixDiff(input.before, input.doc, input.name));
    if (target?.dryRun) continue;
    const doc = input.doc;
    docs.push({ file: input.name, problems: withSeverity(lint(Array.isArray(doc) ? doc : doc.blocks, { maxWords: max, maxSentenceWords: sentence, terms: o.terms, headingCase: o.headingCase, dictionary: o.dictionary, linkedAnchors: linkedAnchors(file), tags: o.tags, meta: doc.meta, title: titleOf(doc), domains: o.domains, headingMaxWords: o.headingMaxWords, allowHosts: o.allowHosts, dateFormat: o.dateFormat, fileName: file === '-' ? io.stdinFilename : file, ...limitsOf(o), targetDoc: targetDocOf(byFile, file), imageBytes: localImageBytes(file === '-' ? io.stdinFilename : file), captionsText: localCaptionsText(file === '-' ? io.stdinFilename : file) }).filter((p) => !ignore.has(p.rule)), o.severity) });
    stream?.problems(docs.at(-1).problems.map((p) => ({ file: input.name, check: 'lint', ...p })));
  }
  if (target?.dryRun) return await printFixDiffs(diffs, diff ?? 'text', !one, io), failed ? 2 : diffs.some((d) => !d.equal) ? 1 : 0;
  if (target?.diff) await printFixDiffs(diffs, 'text', !one, io);
  if (suggest) {
    const problems = docs.flatMap((d) => (d.problems ?? []).map((p) => ({ file: d.file, rule: p.rule, path: p.path, message: p.message })));
    const rows = suggestion(problems, config?.lint, most);
    say(suggestionText(rows, problems, (p) => line(p.file)(p)));
    if (opts.write && failed) io.stderr('portable-doc lint: portable-doc.json left as it was, as a doc could not be read\n');
    else if (opts.write) {
      const file = configTarget(opts, configFrom(io));
      let wrote;
      try {
        wrote = writeSuggestion(file, rows, configFrom(io));
      } catch (error) {
        if (error instanceof UsageError) throw error;
        io.stderr(`portable-doc lint: ${shown(path.relative('.', file) || file)}: ${writeWords(error)}\n`);
        return 2;
      }
      const { added, kept } = wrote;
      say(`added ${added} ${added === 1 ? 'rule' : 'rules'} to lint.severity in ${shown(path.relative('.', file) || file)}${kept ? `, ${kept} it set kept` : ''}\n`);
    }
    return failed ? 2 : 0;
  }
  const reported = docs.flatMap((d) => d.problems ?? []);
  const over = maxWarnings === undefined ? null : warningsAgainst(reported, maxWarnings, (p) => p.severity !== 'error');
  // With a maximum, only errors fail by themselves; warnings fail past the count.
  const found = over ? over.exceeded || reported.some((p) => p.severity === 'error') : reported.length > 0;
  if (over?.exceeded) io.stderr(exceededLine(over));
  if (stream) return stream.summary(inputs.length, failed ? 2 : found ? 1 : 0, over ? { maxWarnings, exceeded: over.exceeded } : {});
  if (compact) {
    const rows = docs.flatMap((d) => (d.error ? [failureRow(d.file, d.error)] : d.problems.map((p) => ({ file: d.file, check: 'lint', ...p }))));
    say(compactLines(rows, placed));
  } else {
    // One doc: its problems; one that failed: its error row under --json, so stdout is always JSON, else stderr said it.
    const listed = one && !failed ? docs[0].problems : docs;
    const text = docs.filter((d) => !d.error).flatMap((d) => d.problems.map(line(d.file))).join('');
    if (!summed) say(opts.json ? jsonText(over ? { problems: listed, ...over } : listed) : text);
    else {
      // --summary counts the problems as reported: lint.severity's severities, off rules and --ignore left out.
      const s = problemSummary(docs.flatMap((d) => (d.problems ?? []).map((p) => ({ file: d.file, ...p }))), docs.length);
      if (opts.json) say(jsonText({ ...(opts.summaryOnly ? {} : { problems: listed }), summary: s, ...(over ?? {}) }));
      else say((opts.summaryOnly || !text ? '' : `${text}\n`) + summaryText(s));
    }
  }
  return failed ? 2 : found ? 1 : 0;
}

export const readme = `## Lint

\`\`\`console
$ npx portable-doc lint notes.json
notes.json: heading-jump at /blocks/3: h2 is followed by h4; make it h3
notes.json: image-alt at /blocks/5: the image has no alt text; say what it shows in alt
notes.json: link-words at /blocks/6: the link to https://example.com/fuel has no words; give it text that says where it goes
notes.json: empty-paragraph at /blocks/7: the paragraph has no words; write some or remove it
notes.json: duplicate-anchor at /blocks/9: the anchor #install is also the heading's at /blocks/2, so links reach that one only; give one other words or its own id
notes.json: linked-heading-id at /blocks/4: the heading has no id and 2 links reach its anchor #setup, so editing its words breaks them; give it the id setup
notes.json: bare-url at /blocks/10: the link to https://example.com shows the address as its words; give it words that say where it goes
notes.json: long-paragraph at /blocks/11: the paragraph has 212 words, more than 150; split it
notes.json: alt-filename at /blocks/12: the alt text IMG_1234.jpg is a file name; say what the image shows
notes.json: link-vague at /blocks/13: the link to https://example.com/tides says only "click here"; give it words that say where it goes
notes.json: table-head at /blocks/14: the table has 4 rows and no head row, so screen readers name no columns; give it a head
notes.json: long-sentence at /blocks/17: the sentence "The boats leave the harbour at…" has 41 words, more than 35; split it
notes.json: repeated-word at /blocks/18: "the the" has the word twice in a row; remove one
notes.json: link-ambiguous at /blocks/20: the link to tides.json reads "the guide", as does the link to fuel.json at /blocks/19; give each words that say where it goes
notes.json: heading-empty at /blocks/21: the h2 heading has no words; write some or remove it
notes.json: heading-case at /blocks/22: the heading "Install The Tool" is not in sentence case; write "Install the tool"
notes.json: insecure-link at /blocks/23: the address http://example.com/fuel is not encrypted; use https://example.com/fuel if the site serves it
notes.json: spelling at /blocks/24: "recieve" is in no dictionary, used 2 times; did you mean "receive"?
notes.json: footnote-unused at /blocks/26: note 2 ("Tide tables are printed yearly.") has no [2] marker in the doc; refer to it or remove it
notes.json: footnote-missing at /blocks/25: the marker [4] has no note 4: the footnote block holds 3 notes; write the note or remove the marker
notes.json: alt-long at /blocks/15: the alt text has 212 characters, more than 150; keep what the image shows and put the rest in a caption
notes.json: terms at /blocks/16: "e-mail" is not the word the team uses; write "email"
\`\`\`

What a doc can do that the schema accepts but readers suffer from, nested
blocks too (in a section, a callout's body, a tab): a heading level that skips
one (h2, then h4), an image with no \`alt\`, a link with no words, a
paragraph with no words, two headings with the same anchor (so \`#install\`
reaches the first only, in the HTML render with \`--heading-ids\` and in
\`outline --markdown\`), a heading with no id that links reach by its anchor
(\`linked-heading-id\`, below), a link whose words are its own address, a paragraph
of more than 150 words (\`--max-words 250\` sets the most, a whole number
from 20), alt text that is a file name or path, such as \`IMG_1234.jpg\`
or \`./img/hero.png\` (it ends in an image extension, or has no space and a
slash or an underscore before digits), a link whose words say nothing of
where it goes (\`click here\`, \`here\`, \`read more\`, \`more\`, \`this link\`,
\`link\`, and the Norwegian \`her\`, \`les mer\`, \`trykk her\`: the whole
words, any case), a table of more than one row with no head row (screen
readers then name no columns), a sentence of more than 35 words in prose
(\`--max-sentence-words 45\` sets the most, a whole number from 10; headings,
code, tables and terminals are left out), the same word twice in a row
(\`the the\`, any case, across bold or italic too; numbers and pairs often
meant, such as \`that that\` and \`had had\`, are left alone), two links
whose words are the same, any case and spacing, but whose addresses differ
once an \`#anchor\` and a trailing slash are left off (a screen reader says
the words, not the address; named once, at the second, with both addresses),
a heading with no words (empty, or only whitespace), a heading not in the
case \`lint.headingCase\` in \`portable-doc.json\` sets, \`"sentence"\` or \`"title"\`
(off when unset: sentence case flags a word after the first that starts
with a capital, unless after a colon; title case flags a short word, such as
\`the\`, \`of\` or \`and\`, left capitalised and a longer one left lower, the first
and last words and the word after a colon always capitalised; a word in all
caps such as \`API\`, with a capital past its first letter such as \`GitHub\`,
or one the terms list puts in is left as it is; code is left out), an
\`http://\` address in a link, an image's \`src\` or a card's action, with the
\`https://\` form named (\`localhost\` and \`127.0.0.1\` left alone; nothing is
fetched), a word in none of the team's dictionaries (spelling, below), and
alt text of more than 150 characters
(read in one breath; put the rest in a caption), a note of the doc's
footnote block that no \`[n]\` marker refers to (footnote-unused) and a
marker \`[n]\` with no note n (footnote-missing), markers read as import
numbers them from \`[^name]\`, outside code and the notes themselves (a doc
with no footnote block has none), and a word the team's
terms list replaces. The list is \`lint.terms\` in \`portable-doc.json\`, such as
\`{ "e-mail": "email", "Github": "GitHub" }\`, or the path of a JSON file
holding it; each key is matched as a whole word, case and all, in a block's
words and alt text, never in code, terminal, diff and equation blocks, inline
code or maths, or a link's address.

\`spelling\` is off until \`lint.dictionaries\` in \`portable-doc.json\` names one or
more files under the repo, from its folder, such as
\`{ "dictionaries": ["words/en.txt"], "words": ["portable-doc"] }\`: a plain list, one
word per line (\`#\` lines skipped), or a Hunspell \`.dic\` read as its stems, with
no affix expansion, so give every form; up to 50 MB in all, read once a run.
\`lint.words\` are the team's own. A word outside code, maths and addresses
(\`https://…\` typed as words too) in none of them, any case, is named once
a doc at its first place, with how often it is used and up to three words
within two edits: \`"recieve" is in no dictionary, used 2 times; did you mean
"receive"?\` (for the first 200 such words a doc). Words with a digit, of one
letter or all in capitals (\`API\`) are left alone, and so is a hyphenated
word whose parts are known.

\`tag-unknown\` is off until \`lint.tags\` in \`portable-doc.json\` lists the team's
tags, such as \`{ "tags": ["ops", "billing"] }\`, so a free-typed tag (\`Ops\` beside
\`ops\`, \`billling\`) does not split a topic. Each tag in \`meta.tags\` or a \`#tag\`
node outside the list is named with the closest allowed tag: one that differs only
by case, a hyphen or a plural s, as \`tags --similar\` groups them, else the nearest
by edits. A nested tag counts when its parent is listed (\`ops/oncall\` under
\`ops\`). \`--fix\` renames a tag when exactly one allowed tag is that near (within
two edits), everywhere in the doc, as \`tags --rename\` does.

\`link-domain\` is off until \`lint.domains\` in \`portable-doc.json\` lists the sites
docs may link to, such as \`{ "domains": ["example.com", "*.example.org"] }\`: each
matches its own host, and one with a leading \`*.\` its subdomains too. Every
\`http\` and \`https\` address on another host, in a link, an image, an embed, a
card or an action, is named with its host and the closest allowed one.
Relative links, \`#anchors\` and \`mailto:\` are never flagged, nothing is
fetched, and \`--fix\` leaves it to you.

\`table-wide\` names a table of more than \`lint.maxColumns\` columns (default 7,
from 3 to 30) and a table with a cell of more than \`lint.maxCellWords\` words
(default 60): in email, chat and on a phone they scroll sideways or read as a
wall of text, so split the table or make it a list. \`image-heavy\` names an
image whose \`src\` is a local file inside the doc's folder, resolved as \`images\`
resolves it, that weighs more than \`lint.maxKB\` kilobytes (default 500, from 50
to 20,000). A path out of the folder is never read, web and \`data:\` images are
not weighed and nothing is fetched; MCP lint and the playground, which have no
files, weigh \`data:\` images by their decoded size instead. \`check --cache\`
lints a doc with a local image again each run, as its file may have changed.

\`linked-heading-id\` names a heading with no \`id\` whose anchor links reach, with
how many: its anchor comes from its words, so those links break the day someone
edits them. Links are found and resolved as \`links --check\` does: a \`#install\`
link in the same doc, and over a folder or more than one file a
\`./setup.json#install\` link in any of them too; one doc counts its own links
only, as \`check\` and \`lsp\` count each doc's. A heading whose anchor is already a block's id is left alone. \`--fix\` gives
the heading the anchor the links use as its id, so nothing changes for readers and
the words can change. One line
each: \`file: rule at /path: fix\`. A doc's first heading may be any level.
\`--ignore bare-url,duplicate-anchor\` leaves those rules out; an unknown rule
name is a usage error that lists the rules. \`--only image-alt,alt-filename\`
runs just those rules, so a team can turn on one rule at a time; it takes
the same names, and cannot go with \`--ignore\`. \`--json\` prints a list of
\`{ rule, path, message }\`; give a folder, or more than one file, and
\`--json\` prints a list of \`{ file, problems }\`. Exit 1 when any doc has a
problem, 0 when none; an unreadable file, bad JSON or a file that is not a
doc (no blocks array, such as a \`package.json\` in the folder) exits 2, and
with \`--json\` a file that failed is a row \`{ file, error: { kind, message } }\`,
one file too.

\`\`\`json
{ "lint": { "severity": { "heading-jump": "error", "long-sentence": "warning", "bare-url": "off" } } }
\`\`\`

\`lint.severity\` in \`portable-doc.json\` gives a rule its severity: \`error\`,
\`warning\` (every rule's default) or \`off\`, which leaves the rule out as
\`--ignore\` does, unfixed by \`--fix\` too. Each problem of a rule it lists shows
that severity first on its line (\`notes.json: error heading-jump at
/blocks/3: ...\`), as \`severity\` in its \`--json\` row and in \`--format compact\`;
a rule it does not list prints as before. An unknown rule, or a value other
than those three, is a config error, exit 2. lint still exits 1 for any
problem; \`check --fail-on error\` fails CI on errors alone.

\`--fix\` first repairs what needs no words from a person: a heading that
jumps becomes the level after the one before it (h2 then h4 gives h3), and
the headings under it move up as much, until one at or above its old level;
an empty paragraph is removed, nested ones too; a word the terms list
replaces gets the team's word, and the marks on it (bold, a link) stay; of a
word twice in a row one is taken out, and the one with more marks (a bold
\`the\`) stays; a heading not in \`lint.headingCase\`'s case is recased, word
by word, and its marks stay; a heading links reach by its anchor gets that anchor
as its \`id\`. With \`--fix-footnotes\` too, each note no
marker uses is removed and the notes after it move up, their markers
renumbered with them (\`[3] -> [2]\`); a note may be wanted, so plain
\`--fix\` leaves notes alone. Each fix is named on stderr,
\`notes.json: fixed heading-jump at /blocks/3: h4 -> h3\`. The fixed doc is
printed (the problems left then go to stderr), written with \`-o file\`, or
with \`--write\` each file that had a fix is rewritten. Then the fixed doc is
linted, so the exit says what is left: alt text, link words and splitting a
long paragraph or sentence need a person. \`--ignore\` leaves a rule unfixed too, and \`--only\` fixes just the rules it names. A doc whose repeated key or
inexact number a rewrite would change is left as it is and exits 2.

\`--fix --dry-run\` writes nothing and lints nothing: for each doc a fix would
change it prints what changes as \`diff\` prints it, the doc as read against
the doc fixed, a heading's level and a replaced word marked
\`[-e-mail-]{+email+}\`; a doc no fix changes prints nothing. It exits 1 when
any doc would change, so a CI step can say "run lint --fix". \`--diff=json\`
prints \`diff --json\`'s object instead,
\`{ equal, from, to, summary, changes }\`, a list of them for a folder or more than one file. \`--diff\` with
\`--write\` or \`-o\` prints the same listing after writing, before the problems left.`;

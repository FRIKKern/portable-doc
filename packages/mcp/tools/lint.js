// SPDX-License-Identifier: Apache-2.0
// The lint MCP tool. tools.js lists this file as the tool lint, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { HEADING_CASES, MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, MIN_WORDS, RULES, fixing, fixingFootnotes, lintFix, lintProblems } from '../lint-options.js';
import { lintRated } from '../check-severity.js';
import { configSchema, withConfig } from '../lint-config.js';
import { MAX_LINT_DOCS, lintSets } from '../lint-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 20;
export const help = 'list what readers suffer from: heading jumps, missing alt text, wordless links, ...';
export const flow = 'lint-config.js (config, as portable-doc.json) + lint-options.js (ignore, only, max_words, max_sentence_words, terms, heading_case, fix) ─► packages/cli/commands/lint.js, fix: packages/cli/lint-fix.js on a copy ─► { problems } or { doc, fixed, problems, valid }; docs: lint-sets.js ─► { docs: [{ name, problems }], summary }';
export const readme = '| `lint` | `doc`, or `docs` (1 to 200 `{ name, doc }`, names relative file names such as `guide/setup.json`), optional `ignore` or `only` (rule names), optional `max_words` (a whole number from 20, default 150), optional `max_sentence_words` (a whole number from 10, default 35), optional `terms` (the team\'s words, `{ "e-mail": "email" }`), optional `heading_case` (`sentence` or `title`, as `portable-doc.json`\'s `lint.headingCase`), optional `fix` (`true` or `false`, default `false`), optional `fix_footnotes` (`true` or `false`, default `false`, with `fix`), optional `config` (a `portable-doc.json` as an object, its `lint` keys applied as the CLI applies the file, a separate argument given beside it winning; an unknown key or wrong value is `InvalidParams` with the CLI reader\'s message) | `{ problems: [{ rule, path, message, severity }] }`, the list `portable-doc lint --json` prints for one doc, each row with its `severity`, `error` or `warning`, as `config`\'s `lint.severity` sets it (`warning` for a rule it does not set; a rule set to `off` is left out): what the schema accepts but readers suffer from, nested blocks too, `heading-jump` (h2 then h4), `image-alt` (an image with no alt text), `link-words` (a link with no words), `empty-paragraph`, `duplicate-anchor` (two headings with the same anchor), `bare-url` (a link whose words are its address), `long-paragraph` (a paragraph of more than `max_words` words), `alt-filename` (alt text that is a file name, such as `IMG_1234.jpg`), `link-vague` (a link whose words say nothing of where it goes, such as `click here` or `les mer`), `table-head` (a table of more than one row with no head row), `long-sentence` (a sentence of prose of more than `max_sentence_words` words; headings, code and tables left out), `repeated-word` (a word twice in a row, such as `the the`, across bold too; numbers and pairs such as `that that` left alone), `link-ambiguous` (two links with the same words, any case, to different places once an `#anchor` and a trailing slash are left off, named once at the second with both addresses), `heading-empty` (a heading with no words), `heading-case` (with `heading_case`, a heading not in that case: sentence case flags a later word starting with a capital, title case a short word such as `the` capitalised or a longer one lower; all caps, mixed case and words `terms` puts in left alone), `insecure-link` (an `http://` address, not `localhost` or `127.0.0.1`, with its `https://` form named; nothing fetched), `footnote-unused` (a note of the footnote block no `[n]` marker refers to), `footnote-missing` (a marker `[n]` with no note n, when the doc has a footnote block), `alt-long` (alt text of more than 150 characters) and `terms` (a key of `terms` used as a whole word, case and all, outside code, maths and addresses, as `portable-doc.json`\'s `lint.terms` sets for the CLI); `ignore` leaves the rules it names out and `max_words` sets the long-paragraph limit, as `portable-doc lint --ignore` and `--max-words` do; an unknown rule in `ignore` is `InvalidParams` naming the rules and the closest one, and so is a `max_words` that is not a whole number from 20; `path` is the JSON pointer of the block, so each is fixed with one `apply_ops` edit there; a clean doc gives `{ problems: [] }`; `only` keeps just the rules it names, as `portable-doc lint --only` does, and `only` with `ignore` is `InvalidParams`. `fix: true` fixes what needs no new words on a copy, as `portable-doc lint --fix` does: a heading that jumps a level is lowered with the headings under it an empty paragraph is removed a key of `terms` gets its word, the marks on it kept, and of a word twice in a row one is taken out, the one with more marks kept, and with `heading_case` a heading is recased, marks kept, except for the rules left out; it gives `{ doc, fixed: [{ rule, path, before, after }], problems, valid: true }`, `doc` the fixed doc, one `fixed` row per fix (`heading-jump` with `before` `h4` and `after` `h3`; `terms` with `before` `e-mail` and `after` `email`; `repeated-word` with `before` `the the` and `after` `the`; `heading-case` with `before` `Install The Tool` and `after` `Install the tool`; `empty-paragraph` with `before` `empty paragraph` and `after` `null`; with `fix_footnotes`, `footnote-unused` with `before` `note 2` and `after` `removed`, then `before` `[3]` and `after` `[2]` for each note moved up, its markers too), `path` in the doc as sent, and `problems` what is left in the fixed doc, so an agent fixes heading jumps and empty paragraphs in one call; a fixed doc the validator would refuse is not given: the doc comes back as sent with `fixed: []`, `valid: false`, a `reason` and the validator\'s `errors`; `docs` instead of `doc` lints each doc with the same arguments and gives `{ docs: [{ name, problems }], summary: { by_rule, docs_with_problems } }`, sorted by name, each row\'s `problems` what `portable-doc lint --json` lists for that doc in a folder holding those docs under those names, `by_rule` each rule with problems to its count and `docs_with_problems` how many docs have any; with `fix: true` each row is `{ name, doc, fixed, problems, valid }` as for one doc, the summary counting the problems left; `doc` and `docs` together, or neither, is `InvalidParams`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    `List what a valid PortableDoc does that readers suffer from, nested blocks too, as portable-doc lint --json does for one doc: a heading level that skips (h2 then h4), an image with no alt text, a link with no words, an empty paragraph, two headings with the same anchor, a link whose words are its address, a paragraph of more than max_words words (default ${MAX_WORDS}), alt text that is a file name (IMG_1234.jpg), a link whose words say nothing of where it goes (click here, read more, les mer), a table of more than one row with no head row, a sentence of prose of more than max_sentence_words words (long-sentence, default ${MAX_SENTENCE_WORDS}; headings, code and tables left out), a word twice in a row such as "the the" (repeated-word), two links with the same words to different places (link-ambiguous), a heading with no words (heading-empty), with heading_case (sentence or title, as portable-doc.json lint.headingCase) a heading in another case (heading-case; all caps, mixed case and words terms puts in left alone), an http:// address other than localhost, with its https:// form (insecure-link; nothing fetched), a note of the footnote block no [n] marker refers to (footnote-unused), a marker [n] with no note n when the doc has a footnote block (footnote-missing), alt text of more than 150 characters, and with terms (the team's words, { "e-mail": "email" }, as portable-doc.json lint.terms) each whole-word, case-sensitive use of a key outside code, maths and addresses (terms). ` +
    `Gives { problems: [{ rule, path, message, severity }] }: rule one of ${RULES.join(', ')}, path the JSON pointer of the block, message the fix, severity error or warning as config's lint.severity sets it (warning for a rule it does not set; off leaves the rule out). ` +
    'ignore leaves the rules it names out and only keeps just the rules it names, as portable-doc lint --ignore and --only do; give one, not both. A clean doc gives { problems: [] }. Fix each with one apply_ops edit to the block at its path. ' +
    'fix: true fixes what needs no new words, as portable-doc lint --fix does, on a copy: a heading that jumps a level is lowered with the headings under it, an empty paragraph is removed, each key of terms gets its word, marks kept, and of a word twice in a row one is taken out, marks kept, and with heading_case each heading is recased, marks kept, except for the rules left out. ' +
    "It gives { doc, fixed: [{ rule, path, before, after }], problems, valid }: doc the fixed doc, one fixed row per fix (heading-jump: before h4, after h3; terms: before e-mail, after email; repeated-word: before 'the the', after 'the'; heading-case: before 'Install The Tool', after 'Install the tool'; empty-paragraph: before 'empty paragraph', after null; with fix_footnotes true, each note no marker uses is removed and the notes after it renumbered with their markers, footnote-unused: before 'note 2', after 'removed', then before '[3]', after '[2]'), path in the doc as sent, problems those left in the fixed doc, valid true. " +
    'A fixed doc the validator would refuse is not given: the doc comes back as sent with fixed [], valid false, a reason and the errors. ' +
    'config takes a repo\'s portable-doc.json as an object and applies its lint section as the CLI applies the file, so one argument sets ignore, only, max_words, max_sentence_words, terms and heading_case; any of those given beside it wins. ' +
    `Send docs, 1 to ${MAX_LINT_DOCS} { name, doc } entries named by relative file names such as guide/setup.json, instead of doc to lint a set of notes in one call, as portable-doc lint --json does for a folder holding those docs under those names: it gives { docs: [{ name, problems }], summary: { by_rule, docs_with_problems } }, sorted by name, by_rule each rule with problems to its count and docs_with_problems how many docs have any. ` +
    'config, ignore, only, max_words, max_sentence_words, terms and heading_case apply to every doc; with fix: true each row is { name, doc, fixed, problems, valid } as for one doc, and the summary counts the problems left. doc and docs together is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_LINT_DOCS,
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as guide/setup.json; its row is named by it" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
        description: 'Instead of doc: the docs to lint together, as lint --json does for a folder',
      },
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'rules to leave out, as portable-doc lint --ignore' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these rules, as portable-doc lint --only; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: `the most words a paragraph may hold before long-paragraph flags it, a whole number from ${MIN_WORDS}, as portable-doc lint --max-words` },
      max_sentence_words: { type: 'integer', minimum: MIN_SENTENCE_WORDS, default: MAX_SENTENCE_WORDS, description: `the most words a sentence of prose may hold before long-sentence flags it, a whole number from ${MIN_SENTENCE_WORDS}, as portable-doc lint --max-sentence-words` },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: 'the team\'s words, each word to flag to the word to use instead, such as { "e-mail": "email", "Github": "GitHub" }, as portable-doc.json lint.terms' },
      heading_case: { type: 'string', enum: HEADING_CASES, description: 'the case headings keep, sentence or title, as portable-doc.json lint.headingCase; heading-case runs only with it' },
      fix: { type: 'boolean', default: false, description: 'true gives the doc with heading jumps, empty paragraphs, terms, repeated words and, with heading_case, heading case fixed, as portable-doc lint --fix, with each fix' },
      fix_footnotes: { type: 'boolean', default: false, description: 'with fix, true also removes each footnote no [n] marker uses and renumbers the notes after it and their markers, as portable-doc lint --fix --fix-footnotes; off by default, as a note may be wanted' },
      config: configSchema(false),
    },
    required: [],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('lint needs doc, or docs');
  fixingFootnotes(args); // a fix_footnotes that is not true or false is InvalidParams, with doc or docs
  if (many) {
    const out = lintSets(args.docs, size, withConfig(args));
    return result({ ...out, docs: out.docs.map((row) => ({ ...row, problems: lintRated(row.problems) })) }, false, 'lint');
  }
  checkDoc(args.doc, size);
  const given = withConfig(args);
  const out = fixing(given) ? lintFix(given) : { problems: lintProblems(given) };
  return result({ ...out, problems: lintRated(out.problems) }, false, 'lint');
}

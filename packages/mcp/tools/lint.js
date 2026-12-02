// SPDX-License-Identifier: Apache-2.0
// The lint MCP tool. tools.js lists this file as the tool lint, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintProblems } from '../lint-options.js';
import { DOC, LOCAL, checkDoc, result } from '../tool-kit.js';

export const order = 20;
export const help = 'list what readers suffer from: heading jumps, missing alt text, wordless links, ...';
export const flow = 'lint-options.js (ignore, only, max_words, max_sentence_words, terms, fix) ─► packages/cli/commands/lint.js, fix: packages/cli/lint-fix.js on a copy ─► { problems } or { doc, fixed, problems, valid }';
export const readme = '| `lint` | `doc`, optional `ignore` or `only` (rule names), optional `max_words` (a whole number from 20, default 150), optional `max_sentence_words` (a whole number from 10, default 35), optional `terms` (the team\'s words, `{ "e-mail": "email" }`), optional `fix` (`true` or `false`, default `false`) | `{ problems: [{ rule, path, message }] }`, the list `portable-doc lint --json` prints for one doc: what the schema accepts but readers suffer from, nested blocks too, `heading-jump` (h2 then h4), `image-alt` (an image with no alt text), `link-words` (a link with no words), `empty-paragraph`, `duplicate-anchor` (two headings with the same anchor), `bare-url` (a link whose words are its address), `long-paragraph` (a paragraph of more than `max_words` words), `alt-filename` (alt text that is a file name, such as `IMG_1234.jpg`), `link-vague` (a link whose words say nothing of where it goes, such as `click here` or `les mer`), `table-head` (a table of more than one row with no head row), `long-sentence` (a sentence of prose of more than `max_sentence_words` words; headings, code and tables left out), `repeated-word` (a word twice in a row, such as `the the`, across bold too; numbers and pairs such as `that that` left alone), `link-ambiguous` (two links with the same words, any case, to different places once an `#anchor` and a trailing slash are left off, named once at the second with both addresses), `heading-empty` (a heading with no words), `alt-long` (alt text of more than 150 characters) and `terms` (a key of `terms` used as a whole word, case and all, outside code, maths and addresses, as `portable-doc.json`\'s `lint.terms` sets for the CLI); `ignore` leaves the rules it names out and `max_words` sets the long-paragraph limit, as `portable-doc lint --ignore` and `--max-words` do; an unknown rule in `ignore` is `InvalidParams` naming the rules and the closest one, and so is a `max_words` that is not a whole number from 20; `path` is the JSON pointer of the block, so each is fixed with one `apply_ops` edit there; a clean doc gives `{ problems: [] }`; `only` keeps just the rules it names, as `portable-doc lint --only` does, and `only` with `ignore` is `InvalidParams`. `fix: true` fixes what needs no new words on a copy, as `portable-doc lint --fix` does: a heading that jumps a level is lowered with the headings under it an empty paragraph is removed a key of `terms` gets its word, the marks on it kept, and of a word twice in a row one is taken out, the one with more marks kept, except for the rules left out; it gives `{ doc, fixed: [{ rule, path, before, after }], problems, valid: true }`, `doc` the fixed doc, one `fixed` row per fix (`heading-jump` with `before` `h4` and `after` `h3`; `terms` with `before` `e-mail` and `after` `email`; `repeated-word` with `before` `the the` and `after` `the`; `empty-paragraph` with `before` `empty paragraph` and `after` `null`), `path` in the doc as sent, and `problems` what is left in the fixed doc, so an agent fixes heading jumps and empty paragraphs in one call; a fixed doc the validator would refuse is not given: the doc comes back as sent with `fixed: []`, `valid: false`, a `reason` and the validator\'s `errors`; a `doc` that is not a doc is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    `List what a valid PortableDoc does that readers suffer from, nested blocks too, as portable-doc lint --json does for one doc: a heading level that skips (h2 then h4), an image with no alt text, a link with no words, an empty paragraph, two headings with the same anchor, a link whose words are its address, a paragraph of more than max_words words (default ${MAX_WORDS}), alt text that is a file name (IMG_1234.jpg), a link whose words say nothing of where it goes (click here, read more, les mer), a table of more than one row with no head row, a sentence of prose of more than max_sentence_words words (long-sentence, default ${MAX_SENTENCE_WORDS}; headings, code and tables left out), a word twice in a row such as "the the" (repeated-word), two links with the same words to different places (link-ambiguous), a heading with no words (heading-empty), alt text of more than 150 characters, and with terms (the team's words, { "e-mail": "email" }, as portable-doc.json lint.terms) each whole-word, case-sensitive use of a key outside code, maths and addresses (terms). ` +
    `Gives { problems: [{ rule, path, message }] }: rule one of ${RULES.join(', ')}, path the JSON pointer of the block, message the fix. ` +
    'ignore leaves the rules it names out and only keeps just the rules it names, as portable-doc lint --ignore and --only do; give one, not both. A clean doc gives { problems: [] }. Fix each with one apply_ops edit to the block at its path. ' +
    'fix: true fixes what needs no new words, as portable-doc lint --fix does, on a copy: a heading that jumps a level is lowered with the headings under it, an empty paragraph is removed, each key of terms gets its word, marks kept, and of a word twice in a row one is taken out, marks kept, except for the rules left out. ' +
    "It gives { doc, fixed: [{ rule, path, before, after }], problems, valid }: doc the fixed doc, one fixed row per fix (heading-jump: before h4, after h3; terms: before e-mail, after email; repeated-word: before 'the the', after 'the'; empty-paragraph: before 'empty paragraph', after null), path in the doc as sent, problems those left in the fixed doc, valid true. " +
    'A fixed doc the validator would refuse is not given: the doc comes back as sent with fixed [], valid false, a reason and the errors.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'rules to leave out, as portable-doc lint --ignore' },
      only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these rules, as portable-doc lint --only; not with ignore' },
      max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: `the most words a paragraph may hold before long-paragraph flags it, a whole number from ${MIN_WORDS}, as portable-doc lint --max-words` },
      max_sentence_words: { type: 'integer', minimum: MIN_SENTENCE_WORDS, default: MAX_SENTENCE_WORDS, description: `the most words a sentence of prose may hold before long-sentence flags it, a whole number from ${MIN_SENTENCE_WORDS}, as portable-doc lint --max-sentence-words` },
      terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: 'the team\'s words, each word to flag to the word to use instead, such as { "e-mail": "email", "Github": "GitHub" }, as portable-doc.json lint.terms' },
      fix: { type: 'boolean', default: false, description: 'true gives the doc with heading jumps, empty paragraphs, terms and repeated words fixed, as portable-doc lint --fix, with each fix' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  checkDoc(args.doc, size);
  return result(fixing(args) ? lintFix(args) : { problems: lintProblems(args) }, false, 'lint');
}

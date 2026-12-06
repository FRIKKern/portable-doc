// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's JSON Schema, for an editor to complete and check the file as it is typed. Built from
// the key tables config.js reads the file with, so every key the reader takes is in it and no other.

import { BUDGET_KEYS } from './budget.js';
import { APPROVALS_KEYS, DEBOUNCE_MAX, FORMAT_KEYS, KEYS, LINT_KEYS, LSP_KEYS, ON_SAVE, OVERDUE_SETTINGS, PREFLIGHT_KEYS, REDACT_KEYS, SEVERITIES, SITE_KEYS, FEEDBACK_KEYS, TRANSLATION_KEYS, TRANSLATION_LAYOUTS, VERSIONS_KEYS } from './config.js';
import { KIND_KEYS, SECTION_KEYS } from './kinds.js';
import { CALLOUT_SHARE_RANGE } from './lint-callout-overuse.js';
import { PER_100_WORDS_RANGE } from './lint-footnote-overuse.js';
import { HEADING_CASES } from './lint-case.js';
import { HEADING_WORDS_RANGE, RULES } from './lint-core.js';
import { LATIN_NAMES } from './lint-latin.js';
import { DATE_FORMATS } from './lint-dates.js';
import { SHARE_RANGE } from './lint-emphasis.js';
import { MAX_ID_PATTERN } from './lint-id-style.js';
import { DASHES, QUOTES } from './lint-typography.js';
import { CONTRACTION_STYLES } from './lint-contractions.js';
import { HEADING_FORMS } from './lint-heading-form.js';

/** An object schema taking exactly `keys`, each with its shape from `shapes`; a key without a shape, or a shape without a key, throws. */
function object(keys, shapes, description) {
  for (const key of Object.keys(shapes)) if (!keys.includes(key)) throw new Error(`config-schema.js: "${key}" is not a key the config reader takes`);
  const properties = {};
  for (const key of keys) {
    if (!Object.hasOwn(shapes, key)) throw new Error(`config-schema.js: no shape for the key "${key}"`);
    properties[key] = shapes[key];
  }
  return { type: 'object', description, properties, additionalProperties: false };
}

const whole = (minimum, description) => ({ type: 'integer', minimum, description });
const range = (minimum, maximum, description) => ({ type: 'integer', minimum, maximum, description });
const limitShapes = Object.fromEntries(BUDGET_KEYS.map((key) => [key, whole(1, `The most ${/Words$/.test(key) ? 'words' : 'reading minutes'} ${key.startsWith('doc') ? 'a doc' : 'one top-level section'} may take.`)]));

/** portable-doc.json's draft-07 JSON Schema, as a plain JSON value. */
export function configSchema() {
  const rules = { $ref: '#/definitions/rules' };
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'portable-doc.json',
    ...object(KEYS, {
      lint: {
        ...object(LINT_KEYS, {
          ignore: { ...rules, description: 'Lint rules to leave out.' },
          only: { ...rules, description: 'The only lint rules to run.' },
          maxWords: whole(20, 'The most words a paragraph may have before long-paragraph warns.'),
          maxSentenceWords: whole(10, 'The most words a sentence may have before long-sentence warns.'),
          maxWarnings: whole(0, 'The most warnings check and lint let pass; one more fails the run, as --max-warnings does. Errors fail as before.'),
          terms: {
            description: 'The team\'s words, { "e-mail": "email" }, or the path of a JSON file holding them, from this file\'s folder.',
            anyOf: [{ type: 'string', minLength: 1 }, { type: 'object', additionalProperties: { type: 'string', minLength: 1 } }],
          },
          headingCase: { enum: HEADING_CASES, description: 'The case heading-case holds headings to.' },
          dictionaries: {
            type: 'array',
            minItems: 1,
            items: { anyOf: [{ type: 'string', minLength: 1 }, { type: 'array', items: { type: 'string', minLength: 1 } }] },
            description: 'Word lists (one word per line) or Hunspell .dic files, from this file\'s folder and under the git root, or lists of words: spelling names each word in none of them; off without them.',
          },
          words: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'The team\'s own words spelling takes as known, such as "portable-doc".' },
          severity: {
            type: 'object',
            propertyNames: { enum: RULES },
            additionalProperties: { enum: SEVERITIES },
            description: 'A lint rule to "error", "warning" (the default) or "off"; check --fail-on error fails only on errors.',
          },
          tags: {
            type: 'array',
            minItems: 1,
            items: { type: 'string', minLength: 1 },
            description: 'The team\'s allowed tags, such as ["ops", "billing"]: tag-unknown names each other tag in meta.tags or a #tag node with the closest one (ops/oncall counts under ops); off without them.',
          },
          domains: {
            type: 'array',
            minItems: 1,
            items: { type: 'string', minLength: 1 },
            description: 'The hosts docs may link to, such as ["example.com", "*.example.org"] (*. adds its subdomains): link-domain names each other http or https host with the closest one; off without them.',
          },
          headingMaxWords: { ...whole(HEADING_WORDS_RANGE[0], 'The most words a heading may have before heading-long warns; 12 by default.'), maximum: HEADING_WORDS_RANGE[1] },
          allowHosts: {
            type: 'array',
            minItems: 1,
            items: { type: 'string', minLength: 1 },
            description: 'The team\'s own hosts links may go to though only its network reaches them, such as ["build.internal", "*.corp.example", "10.0.0.5"]: link-local leaves them alone.',
          },
          maxColumns: range(3, 30, 'The most columns a table may have before table-wide warns (default 7).'),
          maxCellWords: range(10, 1000, 'The most words a table cell may hold before table-wide warns (default 60).'),
          maxKB: range(50, 20000, 'The most kilobytes an image may weigh before image-heavy warns (default 500): a local file in the doc\'s folder, or a data: image in MCP and the playground.'),
          maxShare: { type: 'number', minimum: SHARE_RANGE[0], maximum: SHARE_RANGE[1], description: 'The most of a paragraph\'s words (from 12 words) that may be bold before emphasis-overuse warns, such as 0.34; it also names more than three paragraphs in a row opening in bold. Off when unset.' },
          idStyle: { type: 'string', minLength: 1, maxLength: MAX_ID_PATTERN, description: 'The form id-style holds block ids to: kebab (setup-steps), snake (setup_steps) or a regular expression starting ^ and ending $, with no repeated group that repeats; lint --fix renames ids to kebab or snake and moves the links to them.' },
          sectionEmpty: { type: 'boolean', description: 'true to have section-empty warn on a heading with nothing under it before the next heading of its level or higher, such as "## Troubleshooting" then "## FAQ"; the strict profile sets it. Off when unset.' },
          codeLong: { type: 'boolean', description: 'true to have code-long warn on a code or terminal block of more than lint.maxLines lines, a whole file pasted in that readers scroll past; one in an expandable or with meta.full true is left alone. Off when unset.' },
          maxLines: range(10, 2000, 'The most lines a code or terminal block may hold before code-long warns (default 60).'),
          calloutOveruse: { type: 'boolean', description: 'true to have callout-overuse warn on a section with more than lint.maxCalloutsPerSection callouts and on a doc whose callouts hold more than lint.maxCalloutShare of its words, so readers learn to skip them. Off when unset.' },
          headingRepeatsTitle: { type: 'boolean', description: 'true to have heading-repeats-title warn on a doc whose first block is a heading that only repeats its title, so pages show the same words twice; lint --fix removes it. The strict profile sets it. Off when unset.' },
          altRedundant: { type: 'boolean', description: 'true to have alt-redundant warn on alt text that opens on "Image of", "Screenshot of" or the like, or is only "image", which screen readers already announce; lint --fix takes the phrase off. The strict profile sets it. Off when unset.' },
          altRedundantAdd: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'More phrases alt-redundant names at the start of alt text, such as "diagram of".' },
          altRedundantRemove: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Phrases alt-redundant leaves alone, from its list or lint.altRedundantAdd, such as "icon of".' },
          maxCalloutsPerSection: range(1, 50, 'The most callouts a section may hold before callout-overuse warns (default 2).'),
          maxCalloutShare: { type: 'number', minimum: CALLOUT_SHARE_RANGE[0], maximum: CALLOUT_SHARE_RANGE[1], description: 'The most of a doc\'s words its callouts may hold before callout-overuse warns (default 0.2).' },
          chartCaption: { type: 'boolean', description: 'true to have chart-caption warn on a chart, bar-chart or diagram with no caption, a chart of two series or more with an unnamed series, or a line or bars chart with no axis labels; the strict profile sets it. Off when unset.' },
          listSequence: { type: 'boolean', description: 'true to have list-sequence warn on a bullet list whose items read as steps in order (First, Then, Finally, or in a tutorial or how-to every item a step verb); lint --fix makes it a numbered list. Off when unset.' },
          footnoteOveruse: { type: 'boolean', description: 'true to have footnote-overuse warn on a section with more than lint.maxNotesPerHundredWords footnotes per 100 words of its text and on a note of more than lint.maxNoteWords words or longer than the block citing it, content most readers skip. Off when unset.' },
          maxNotesPerHundredWords: { type: 'number', minimum: PER_100_WORDS_RANGE[0], maximum: PER_100_WORDS_RANGE[1], description: 'The most footnotes a section may cite per 100 words of its text before footnote-overuse warns (default 1); a section under 100 words counts as 100.' },
          maxNoteWords: range(10, 1000, 'The most words a footnote may hold before footnote-overuse warns (default 80).'),
          futureTense: { type: 'boolean', description: 'true to have future-tense warn on "will" before a verb in English text, such as "the command will print", where the present reads clearer; lint --fix writes the present in the simple cases. Off when unset.' },
          latinAbbreviations: { type: 'boolean', description: 'true to have latin-abbreviations warn on e.g., i.e., etc., et al., cf., viz., vs. and via in English words, which many readers and translation tools stumble on; lint --fix writes the first five as plain words. Off when unset.' },
          latinKeep: { type: 'array', items: { enum: LATIN_NAMES }, description: 'The abbreviations latin-abbreviations leaves alone, such as ["vs."].' },
          imageFormat: { type: 'boolean', description: 'true to have image-format warn on a BMP, TIFF, HEIC or HEIF image, which many browsers and most mail apps do not show, and on a GIF over lint.maxGifKB kilobytes. Off when unset.' },
          maxGifKB: range(100, 50000, 'The most kilobytes a GIF may weigh before image-format warns (default 1024): a local file in the doc\'s folder, or a data: GIF in MCP and the playground.'),
          listLeadIn: { type: 'boolean', description: 'true to have list-lead-in warn on a list, checklist or table straight after its heading, or straight after another list or table, with no sentence to say what it is. Off when unset.' },
          videoCaptions: { type: 'boolean', description: 'true to have video-captions warn on a video with no captions track and on a local .vtt or .srt captions file in the doc\'s folder that is missing, empty or does not parse; meta.silent true exempts a video; the strict profile sets it. Off when unset.' },
          contractions: { enum: CONTRACTION_STYLES, description: 'The contraction style contractions holds a doc to: use (don\'t), avoid (do not) or consistent (the doc\'s own majority); lint --fix writes it. Off when unset.' },
          linkTargetMismatch: { type: 'boolean', description: 'true to have link-target-mismatch warn on an internal link whose words name another heading of the doc it goes to than the one it reaches, such as "see Installation" linking #configuration, a sign of a section moved or renamed. Off when unset.' },
          equationDescription: { type: 'boolean', description: 'true to have equation-description warn on a display equation with no alt or caption and no paragraph straight before it ending in a colon or saying equation, formula or where in the sentence touching it, nor one straight after it, so text, email and screen-reader readers get its meaning. Off when unset.' },
          timeRelative: { type: 'boolean', description: 'true to have time-relative warn on a word that goes stale as time passes, such as currently, recently, new, soon or next month, in a sentence with no ISO date or version number; code, quotes, headings and link words are left alone. Off when unset.' },
          timeRelativeAdd: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'More words time-relative names, such as "as yet"; a doc whose meta.lang is not English gets only these.' },
          timeRelativeRemove: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Words time-relative leaves alone, from its list or lint.timeRelativeAdd, such as "new".' },
          headingForm: { enum: HEADING_FORMS, description: 'The form heading-form holds sibling headings (one level under one parent) to: imperative (Install the CLI), gerund (Installing the CLI) or consistent (the form most of them use); a heading opening with neither, such as Overview, is left alone, and so are docs not in English and reference or glossary docs. Off when unset.' },
          bannedWords: {
            type: 'array',
            items: {
              type: 'object',
              required: ['word'],
              additionalProperties: false,
              properties: {
                word: { type: 'string', minLength: 1, description: 'The word or phrase, matched as whole words, case aside.' },
                reason: { type: 'string', description: 'Why it is banned, given with each problem.' },
                allowIn: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Globs of the docs it may stand in, such as "internal/**".' },
                inCode: { type: 'boolean', description: 'true to name it in code blocks and inline code too.' },
              },
            },
            description: 'The words and phrases banned-words names as an error wherever a reader meets them: text, headings, alt text, captions, link words and address paths, meta.title and meta.description. Off when unset.',
          },
          dateFormat: { enum: Object.keys(DATE_FORMATS), description: 'The form date-format holds dates in a doc\'s words to: iso 2026-12-04, long 4 December 2026, us-long December 4, 2026, dmy 04/12/2026, dmy-dot 04.12.2026 or mdy 12/04/2026; off when unset.' },
          quotes: { enum: QUOTES, description: 'The quotes typography holds a doc to: curly (\u201c \u201d, \u00ab \u00bb or \u201e \u201c by meta.lang), straight, or any (its spacing and dash checks only); the rule is off when unset.' },
          dash: { enum: Object.keys(DASHES), description: 'The dash typography writes for -- or --- between words: en (\u2013, the default) or em (\u2014).' },
        }, 'The lint choices lint, check and lsp use.'),
        not: { required: ['ignore', 'only'] },
      },
      exclude: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Globs, from this file\'s folder, of files and folders to skip, such as "drafts/**".' },
      format: object(FORMAT_KEYS, { canonical: { type: 'boolean', description: 'Format with --canonical.' } }, 'How format and the lsp lay a doc out.'),
      budget: object([...BUDGET_KEYS, 'paths'], {
        ...limitShapes,
        paths: { type: 'object', additionalProperties: { $ref: '#/definitions/limits' }, description: 'A folder, such as "reference/", to its own limits, which win for the docs under it.' },
      }, 'Size limits check holds docs to.'),
      lsp: object(LSP_KEYS, {
        onSave: { type: 'array', items: { enum: ON_SAVE }, uniqueItems: true, description: 'What portable-doc lsp does to a doc as it is saved.' },
        overdue: { enum: OVERDUE_SETTINGS, description: 'Whether portable-doc lsp warns on unchecked checklist items past their due: date; "off" turns it off.' },
        debounceMs: { type: 'integer', minimum: 0, maximum: DEBOUNCE_MAX, description: 'How many milliseconds after the last change portable-doc lsp checks a typed doc; 0 checks at once. 300 by default.' },
        maxProblems: whole(1, 'The most diagnostics portable-doc lsp publishes for one doc: past it, the most severe, after one giving the total. 500 by default.'),
      }, 'What portable-doc lsp does.'),
      baseline: { type: 'string', minLength: 1, description: 'The path, from this file\'s folder, of the baseline check reads as --baseline: the problems it accepts.' },
      templates: { type: 'string', minLength: 1, description: 'A folder, from this file\'s folder, of the team\'s own templates: new --template runbook uses runbook.json there.' },
      index: { type: 'string', minLength: 1, description: 'The path, from this file\'s folder, of the index file search reads as --index: one portable-doc index wrote.' },
      references: { type: 'string', minLength: 1, description: 'The path, from this file\'s folder, of the doc check resolves [@key] citations against: a block with that id, as import refs.bib writes them.' },
      journal: { type: 'string', minLength: 1, description: 'A folder, from this file\'s folder, new --daily writes the day\'s note into, as YYYY-MM-DD.json.' },
      translations: object(TRANSLATION_KEYS, {
        layout: { enum: TRANSLATION_LAYOUTS, description: 'How the docs are kept in several languages: "suffix", guide.nb.json beside guide.json, or "folders", top-level en/ and nb/ folders; guessed when unset.' },
      }, 'How translations reads a docs folder kept in several languages.'),
      extends: { type: 'string', minLength: 1, description: 'A profile, "strict" or "relaxed", or the path, from this file\'s folder and under the git root, of a shared portable-doc.json: its keys are merged under this file\'s own (objects key by key, lists replaced).' },
      kinds: {
        type: 'object',
        additionalProperties: {
          ...object(KIND_KEYS, {
            match: { anyOf: [{ type: 'string', minLength: 1 }, { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } }], description: 'Globs, from this file\'s folder, of the docs of this kind, such as "rfcs/**"; a doc whose meta.kind names it is one too.' },
            sections: {
              type: 'array',
              minItems: 1,
              items: object(SECTION_KEYS, {
                heading: { type: 'string', minLength: 1, description: 'The heading, matched case-insensitively.' },
                level: range(1, 6, 'The level the heading must be at; any without it.'),
                aliases: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Other headings that count as this section.' },
                optional: { type: 'boolean', description: 'Not reported when missing; still held to its order and minWords.' },
                minWords: whole(1, 'The fewest words the section may hold, up to the next heading as deep or shallower.'),
              }, 'A section the doc has, in the order listed.'),
              description: 'The sections a doc of this kind has, in order.',
            },
          }, 'A kind of doc and its sections.'),
          required: ['sections'],
        },
        description: 'Doc kinds, such as "rfc", to the sections their docs need: check\'s structure check names each doc missing one, misordering them or under a minWords.',
      },
      redact: object(REDACT_KEYS, {
        allow: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Strings portable-doc redact never takes out, such as a published "press@example.com".' },
      }, 'What portable-doc redact keeps.'),
      versions: object(VERSIONS_KEYS, {
        folders: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', minLength: 1 }, description: 'The product\'s version folders, from this file\'s folder, oldest first, such as ["v1", "v2"]: portable-doc versions checks links across them and pages the newest lacks.' },
        latest: { type: 'string', minLength: 1, description: 'The folder name publish --latest writes the newest version\'s pages under (default "latest").' },
      }, 'Docs kept per product version.'),
      approvals: object(APPROVALS_KEYS, {
        required: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'Globs, from this file\'s folder, of the docs that need an approval, such as ["policies/**"]: check\'s approval check names each one unapproved, or changed since it was approved.' },
        approvers: { type: 'array', items: { type: 'string', minLength: 1 }, description: 'The names portable-doc approve --by takes; another name is refused. Unset: any name.' },
      }, 'Who approved a doc\'s exact text, recorded in its meta.approval by portable-doc approve. A record, not a signature.'),
      preflight: object(PREFLIGHT_KEYS, {
        minA11y: range(0, 100, 'The accessibility score, 0 to 100, under which portable-doc preflight fails a doc. 80 by default.'),
      }, 'What portable-doc preflight holds a docs release to.'),
      vars: {
        type: 'object',
        propertyNames: { pattern: '^[A-Za-z0-9-]+$' },
        additionalProperties: { type: 'string' },
        description: 'Names, of letters, digits and dashes, to the text each {{name}} in a doc becomes when it is rendered, published or converted: a product name, version or support address written once. Never filled in code; \\{{name}} is a literal {{name}}.',
      },
      root: { type: 'boolean', description: 'true: this file layers no portable-doc.json above it under itself. A nearer file in a subfolder layers over the ones above it, up to the git root.' },
      editUrl: { type: 'string', pattern: '^[Hh][Tt][Tt][Pp][Ss]?://.*\\{path\\}', description: 'An http or https address of a page\'s Edit this page link, {path} the doc\'s path from the repo\'s root, URL-encoded, such as "https://forge.example.com/edit/main/{path}": render --standalone and --template show it with the date the doc last changed.' },
      issueUrl: { type: 'string', pattern: '^[Hh][Tt][Tt][Pp][Ss]?://', description: 'An http or https address of a page\'s Report a problem with this page link, {title} the doc\'s title, {path} its path from the repo\'s root and {url} the page\'s --base-url address, each URL-encoded, such as "https://forge.example.com/issues/new?title={title}&body={url}": render --standalone shows it beside Edit this page.' },
      site: object(SITE_KEYS, {
        feedback: {
          ...object(FEEDBACK_KEYS, {
            email: { type: 'string', pattern: '^[^\\s@?#&,;:<>"]+@[^\\s@?#&,;:<>"/]+$', description: 'The address Yes and No write to: a mailto: link whose subject is the page\'s title and the answer.' },
            issueUrl: { type: 'string', pattern: '^([Hh][Tt][Tt][Pp][Ss]?://|[Mm][Aa][Ii][Ll][Tt][Oo]:)', description: 'An http, https or mailto address Yes and No open, {title} the doc\'s title, {path} its path from the repo\'s root, {url} the page\'s --base-url address and {answer} the answer, each URL-encoded, such as "https://forge.example.com/issues/new?title={title}%20{answer}".' },
          }, 'A "Was this page helpful?" prompt at the end of each render --standalone page, its Yes and No plain links from one of these; the page sends nothing. meta.feedback false leaves it off a doc.'),
          minProperties: 1,
          maxProperties: 1,
        },
      }, 'Settings for the pages render --standalone writes.'),
    }, 'PortableDoc\'s settings for this folder and the folders under it, up to the git root.'),
    definitions: {
      rules: { type: 'array', items: { enum: RULES } },
      limits: object(BUDGET_KEYS, limitShapes, 'Size limits for the docs under one folder.'),
    },
  };
}

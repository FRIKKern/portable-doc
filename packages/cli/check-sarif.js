// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --sarif`: check's problems as one SARIF 2.1.0 log, which GitHub code scanning
// and other review tools read: a rule per validate reason code, lint rule and links check, and a
// result per problem on its file, at its block's JSON pointer and the line the block starts on.

import fs from 'node:fs';
import path from 'node:path';
import { CODES } from '@portable-doc/validate';
import { lineColumn } from './json.js';
import { LINT_RULES } from './lint-meaning.js';
import { RULES } from './lint-core.js';
import { readUtf8 } from './shared.js';
import { refusedWhen } from './words.js';
import { codeDetail } from './commands/codes.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8')).version;
const SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';

/** Each lint rule: what it flags, and the fix (lint-meaning.js, which the playground reads too). */
export { LINT_RULES };

/**
 * Each lint rule's own portable-doc.json keys under "lint", as { key, type, default, meaning, example }; `example` is
 * the value the docs site's Lint rules page sets in its snippet. LINT_ALL_OPTIONS are the keys that apply to every rule.
 * The page checks each snippet with the config reader, and fails when a key the reader takes under "lint" is in neither list.
 */
export const LINT_OPTIONS = {
  'long-paragraph': [{ key: 'maxWords', type: 'whole number from 20', default: '150', meaning: 'The most words a paragraph may hold; --max-words sets it for one run.', example: 120 }],
  'long-sentence': [{ key: 'maxSentenceWords', type: 'whole number from 10', default: '35', meaning: 'The most words a sentence of prose may hold; --max-sentence-words sets it for one run.', example: 25 }],
  'heading-case': [{ key: 'headingCase', type: '"sentence" or "title"', default: 'unset: the rule is off', meaning: 'The case every heading is written in.', example: 'sentence' }],
  spelling: [
    { key: 'dictionaries', type: 'list of word-list or .dic files, from the config\'s folder', default: 'unset: the rule is off', meaning: 'The dictionaries a word must be in.', example: ['words/en.dic'] },
    { key: 'words', type: 'list of words', default: 'none', meaning: 'More words spelling takes as right, such as product names.', example: ['portable-doc'] },
  ],
  'tag-unknown': [{ key: 'tags', type: 'list of tags', default: 'unset: the rule is off', meaning: 'The tags a doc may use.', example: ['ops', 'billing'] }],
  'link-domain': [{ key: 'domains', type: 'list of hosts, *. for a host and its subdomains', default: 'unset: the rule is off', meaning: 'The sites a web address may go to.', example: ['example.com', '*.example.org'] }],
  'heading-long': [{ key: 'headingMaxWords', type: 'whole number from 3 to 50', default: '12', meaning: 'The most words a heading may hold.', example: 8 }],
  'link-local': [{ key: 'allowHosts', type: 'list of hosts, *. for a host and its subdomains', default: 'none', meaning: 'The team\'s own hosts a link may go to even though they are local or private.', example: ['build.internal'] }],
  'table-wide': [
    { key: 'maxColumns', type: 'whole number from 3 to 30', default: '7', meaning: 'The most columns a table may have.', example: 6 },
    { key: 'maxCellWords', type: 'whole number from 10 to 1000', default: '60', meaning: 'The most words a table cell may hold.', example: 40 },
  ],
  'image-heavy': [{ key: 'maxKB', type: 'whole number from 50 to 20000', default: '500', meaning: 'The most kilobytes an image may weigh: a local file in the doc\'s folder for lint and check, a data: image for MCP and the playground.', example: 300 }],
  'image-format': [
    { key: 'imageFormat', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a BMP, TIFF, HEIC or HEIF image (by its address\'s ending, or a data: image\'s type) and a GIF over lint.maxGifKB are named.', example: true },
    { key: 'maxGifKB', type: 'whole number from 100 to 50000', default: '1024', meaning: 'The most kilobytes a GIF may weigh: a local file in the doc\'s folder for lint and check, a data: GIF for MCP and the playground.', example: 2048 },
  ],
  'date-format': [{ key: 'dateFormat', type: '"iso", "long", "us-long", "dmy", "dmy-dot" or "mdy"', default: 'unset: the rule is off', meaning: 'The form dates are written in: 2026-12-04, 4 December 2026, December 4, 2026, 04/12/2026, 04.12.2026 or 12/04/2026.', example: 'iso' }],
  'id-style': [{ key: 'idStyle', type: '"kebab", "snake" or a regular expression from ^ to $', default: 'unset: the rule is off', meaning: 'The form block ids take: kebab setup-steps, snake setup_steps, or a pattern such as ^[a-z][a-z0-9-]*$ (at most 200 characters, no repeated group that repeats); lint --fix renames to kebab or snake only.', example: 'kebab' }],
  'emphasis-overuse': [{ key: 'maxShare', type: 'number from 0.1 to 0.9', default: 'unset: the rule is off', meaning: 'The most of a paragraph\'s words (from 12 words) that may be bold or strong; 0.34, a third and a little, is the share to start with.', example: 0.34 }],
  typography: [
    { key: 'quotes', type: '"any", "curly" or "straight"', default: 'unset: the rule is off', meaning: 'The quotes the team writes: curly in the doc\'s meta.lang (\u201c \u201d for en, \u00ab \u00bb for nb and fr, \u201e \u201c for de), straight, or any to run the spacing and dash checks only.', example: 'curly' },
    { key: 'dash', type: '"en" or "em"', default: 'en', meaning: 'The dash written for -- or --- between words.', example: 'en' },
  ],
  'section-empty': [{ key: 'sectionEmpty', type: 'true or false', default: 'unset: the rule is off; the strict profile sets true', meaning: 'Whether a heading with nothing under it before the next heading of its level or higher is named.', example: true }],
  'code-long': [
    { key: 'codeLong', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a code or terminal block of more than lint.maxLines lines is named; one in an expandable or with meta.full true is left alone.', example: true },
    { key: 'maxLines', type: 'whole number from 10 to 2000', default: '60', meaning: 'The most lines a code or terminal block may hold.', example: 100 },
  ],
  'callout-overuse': [
    { key: 'calloutOveruse', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a section of more than lint.maxCalloutsPerSection callouts and a doc whose callouts hold more than lint.maxCalloutShare of its words are named.', example: true },
    { key: 'maxCalloutsPerSection', type: 'whole number from 1 to 50', default: '2', meaning: 'The most callouts a section, from a heading to the next heading, may hold.', example: 3 },
    { key: 'maxCalloutShare', type: 'number from 0.05 to 0.9', default: '0.2', meaning: 'The most of a doc\'s words its callouts may hold.', example: 0.25 },
  ],
  'chart-caption': [{ key: 'chartCaption', type: 'true or false', default: 'unset: the rule is off; the strict profile sets true', meaning: 'Whether a chart or diagram with no caption, a chart whose series are not all named, or a chart with no axis labels is named.', example: true }],
  'list-sequence': [{ key: 'listSequence', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a bullet list whose items read as steps in order is named, and lint --fix makes it a numbered list.', example: true }],
  'footnote-overuse': [
    { key: 'footnoteOveruse', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a section with more than lint.maxNotesPerHundredWords footnotes per 100 words and a note of more than lint.maxNoteWords words or longer than the block citing it are named.', example: true },
    { key: 'maxNotesPerHundredWords', type: 'number from 0.1 to 20', default: '1', meaning: 'The most footnotes a section, from a heading to the next heading, may cite per 100 words of its text; a section under 100 words counts as 100.', example: 2 },
    { key: 'maxNoteWords', type: 'whole number from 10 to 1000', default: '80', meaning: 'The most words a footnote may hold.', example: 120 },
  ],
  'heading-repeats-title': [{ key: 'headingRepeatsTitle', type: 'true or false', default: 'unset: the rule is off; the strict profile sets true', meaning: 'Whether a doc whose first block is a heading that only repeats its title is named.', example: true }],
  'future-tense': [{ key: 'futureTense', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether "will" before a verb in English text, such as "the command will print", is named.', example: true }],
  'latin-abbreviations': [
    { key: 'latinAbbreviations', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether e.g., i.e., etc., et al., cf., viz., vs. and via in English words are named, and lint --fix writes the first five as plain words.', example: true },
    { key: 'latinKeep', type: 'list of e.g., eg., i.e., ie., etc., et al., cf., viz., vs. and via', default: 'unset: none kept', meaning: 'The abbreviations the team allows, left alone.', example: ['vs.'] },
  ],
  'list-lead-in': [{ key: 'listLeadIn', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a list, checklist or table straight after a heading, or straight after another list or table, is named.', example: true }],
  'video-captions': [{ key: 'videoCaptions', type: 'true or false', default: 'unset: the rule is off; the strict profile sets true', meaning: 'Whether a video with no captions track, or whose local .vtt or .srt captions file is missing, empty or does not parse, is named.', example: true }],
  contractions: [{ key: 'contractions', type: 'use, avoid or consistent', default: 'unset: the rule is off', meaning: 'Whether the team writes contractions (use: don\'t), writes them out (avoid: do not), or holds each doc to its own majority (consistent).', example: 'avoid' }],
  'alt-redundant': [
    { key: 'altRedundant', type: 'true or false', default: 'unset: the rule is off; the strict profile sets true', meaning: 'Whether alt text that opens on "Image of", "Screenshot of" or the like, or is only "image", is named, and lint --fix takes the phrase off.', example: true },
    { key: 'altRedundantAdd', type: 'list of phrases', default: 'none', meaning: 'More phrases named at the start of alt text, for docs in other languages or the team\'s own.', example: ['diagram of'] },
    { key: 'altRedundantRemove', type: 'list of phrases', default: 'none', meaning: 'Phrases of the list, or of lint.altRedundantAdd, left alone.', example: ['icon of'] },
  ],
  'link-target-mismatch': [{ key: 'linkTargetMismatch', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether an internal link whose words name another heading of its target doc than the one it goes to is named.', example: true }],
  'heading-form': [{ key: 'headingForm', type: '"imperative", "gerund" or "consistent"', default: 'unset: the rule is off', meaning: 'The form sibling headings open with: an imperative verb (Install the CLI), a gerund (Installing the CLI), or consistent, the form most siblings under one parent use; English docs only, reference and glossary docs left alone.', example: 'consistent' }],
  'equation-description': [{ key: 'equationDescription', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a display equation with no alt, caption or paragraph beside it saying what it is is named.', example: true }],
  'time-relative': [
    { key: 'timeRelative', type: 'true or false', default: 'unset: the rule is off', meaning: 'Whether a word that goes stale, such as currently, recently, new, soon or next month, is named in a sentence with no ISO date or version number.', example: true },
    { key: 'timeRelativeAdd', type: 'list of words or phrases', default: 'none', meaning: 'More words named, for docs in other languages (the only list they get) or the team\'s own.', example: ['as yet'] },
    { key: 'timeRelativeRemove', type: 'list of words or phrases', default: 'none', meaning: 'Words of the list, or of lint.timeRelativeAdd, left alone.', example: ['new'] },
  ],
  'banned-words': [{ key: 'bannedWords', type: 'list of { word, reason?, allowIn?, inCode? }', default: 'unset: the rule is off', meaning: 'The words and phrases the team must never publish, each named as an error with its reason, case aside; allowIn the globs of docs it may stand in, inCode true to name it in code too.', example: [{ word: 'Project Falcon', reason: 'unreleased', allowIn: ['internal/**'] }] }],
  terms: [{ key: 'terms', type: 'object of word to the team\'s word, or the path of a JSON file of one', default: 'unset: the rule is off', meaning: 'The words the team writes another way.', example: { 'e-mail': 'email' } }],
};

/** The portable-doc.json keys under "lint" that apply to every rule, as LINT_OPTIONS lists a rule's own. */
export const LINT_ALL_OPTIONS = [
  { key: 'ignore', type: 'list of rule names', default: 'none', meaning: 'The rules lint leaves out.' },
  { key: 'only', type: 'list of rule names', default: 'every rule', meaning: 'The only rules lint runs; not with lint.ignore.' },
  { key: 'severity', type: 'object of rule name to "error", "warning" or "off"', default: '"warning" for every rule', meaning: 'Each rule\'s severity; check --fail-on error fails on "error" rules only, and "off" leaves the rule out.' },
  { key: 'maxWarnings', type: 'whole number from 0', default: 'unset: any warning fails', meaning: 'The most warnings check and lint let pass; one more fails the run, and errors fail as before; --max-warnings sets it for one run.' },
];

/**
 * The rules lint --fix repairs problem by problem, each with its own fix in lint-fix-core.js or lint-tags.js
 * (a tag-unknown only when one allowed tag is clear): lint --rules marks them --fix, and portable-doc lsp
 * offers a "Fix: <rule>" quick fix on each of their problems that the fix changes, with no LSP code per rule.
 */
export const LINT_FIXABLE = new Set(['heading-jump', 'image-alt', 'empty-paragraph', 'linked-heading-id', 'repeated-word', 'heading-case', 'tag-unknown', 'heading-punctuation', 'list-single-item', 'date-format', 'literal-markdown', 'code-language', 'typography', 'terms', 'link-vague', 'id-style', 'list-sequence', 'heading-repeats-title', 'future-tense', 'latin-abbreviations', 'api-endpoint-params', 'link-empty', 'contractions', 'alt-redundant', 'hidden-characters']);

const text = (value) => ({ type: 'text', value });
const heading = (level, words) => ({ type: 'heading', level, content: [text(words)] });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const link = (href, words) => ({ type: 'link', href, children: words === '' ? [] : [text(words)] });
const tides = 'https://example.com/tides';
const longAlt = 'Six fishing boats moored side by side in the harbour at dawn, their nets drying on the rails, gulls on the posts, the ferry leaving behind them and the hills under low cloud';

/**
 * Each rule's example: `fails` and `fixed` are blocks; `options` are lint's (maxWords as --max-words,
 * maxSentenceWords as --max-sentence-words, terms, headingCase, tags and domains as portable-doc.json lint.terms,
 * lint.headingCase, lint.tags and lint.domains, dictionary the Set lint.dictionaries' files make); `flags` and
 * `config` say how to give those options on the command line. The docs site's Lint rules page and
 * lint --explain print them; a test holds each to failing with exactly its rule and its fix to passing.
 */
export const LINT_EXAMPLES = {
  'heading-jump': { fails: [heading(2, 'Tides'), heading(4, 'Spring tides')], fixed: [heading(2, 'Tides'), heading(3, 'Spring tides')] },
  'image-alt': {
    fails: [{ type: 'figure', caption: 'Figure 1: Fishing boats moored in the harbour at dawn', child: { type: 'image', src: 'harbour.jpg' } }],
    fixed: [{ type: 'figure', caption: 'Figure 1: Fishing boats moored in the harbour at dawn', child: { type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn' } }],
  },
  'link-words': { fails: [para(link(tides, ''))], fixed: [para(link(tides, 'Tide tables'))] },
  'empty-paragraph': { fails: [para('Tides turn twice a day.'), para()], fixed: [para('Tides turn twice a day.')] },
  'duplicate-anchor': { fails: [heading(2, 'Install'), heading(2, 'Install')], fixed: [heading(2, 'Install'), heading(2, 'Install on Windows')] },
  'linked-heading-id': {
    fails: [heading(2, 'Tides'), para('Read ', link('#install', 'the install steps'), ' first.'), heading(2, 'Install')],
    fixed: [heading(2, 'Tides'), para('Read ', link('#install', 'the install steps'), ' first.'), { ...heading(2, 'Install'), id: 'install' }],
  },
  'bare-url': { fails: [para(link(tides, tides))], fixed: [para(link(tides, 'Tide tables'))] },
  'long-paragraph': {
    options: { maxWords: 20 },
    flags: '--max-words 20',
    fails: [para('The harbour opens at six. Boats leave on the morning tide. Fuel is sold at the north dock. Keep the slipway clear for the lifeboat at all times.')],
    fixed: [para('The harbour opens at six. Boats leave on the morning tide.'), para('Fuel is sold at the north dock. Keep the slipway clear for the lifeboat at all times.')],
  },
  'alt-filename': { fails: [{ type: 'image', src: 'harbour.jpg', alt: 'IMG_1234.jpg' }], fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn' }] },
  'link-vague': {
    fails: [heading(2, 'Harbour'), para('For high water, ', link('#tides', 'click here'), '.'), { ...heading(2, 'Tide tables'), id: 'tides' }],
    fixed: [heading(2, 'Harbour'), para('For high water, see ', link('#tides', 'Tide tables'), '.'), { ...heading(2, 'Tide tables'), id: 'tides' }],
  },
  'table-head': {
    fails: [{ type: 'table', rows: [['Tide', 'Time'], ['High', '06:12'], ['Low', '12:30']] }],
    fixed: [{ type: 'table', head: ['Tide', 'Time'], rows: [['High', '06:12'], ['Low', '12:30']] }],
  },
  'long-sentence': {
    options: { maxSentenceWords: 10 },
    flags: '--max-sentence-words 10',
    fails: [para('Boats leave the harbour on the morning tide and come back in before dark.')],
    fixed: [para('Boats leave the harbour on the morning tide. They come back in before dark.')],
  },
  'repeated-word': { fails: [para('Check the the tide table before you sail.')], fixed: [para('Check the tide table before you sail.')] },
  'link-ambiguous': {
    fails: [para('Read ', link('guide.json', 'the guide'), ' first.'), para('Then ', link('tides.json', 'the guide'), '.')],
    fixed: [para('Read ', link('guide.json', 'the harbour guide'), ' first.'), para('Then ', link('tides.json', 'the tide guide'), '.')],
  },
  'heading-empty': { fails: [heading(2, 'Tides'), { type: 'heading', level: 2, content: [] }], fixed: [heading(2, 'Tides'), heading(2, 'Spring tides')] },
  'heading-case': {
    options: { headingCase: 'sentence' },
    config: { lint: { headingCase: 'sentence' } },
    fails: [heading(2, 'Check The Tide Tables')],
    fixed: [heading(2, 'Check the tide tables')],
  },
  'insecure-link': { fails: [para('See the ', link('http://example.com/tides', 'tide tables'), '.')], fixed: [para('See the ', link(tides, 'tide tables'), '.')] },
  spelling: {
    options: { dictionary: new Set(['boats', 'receive', 'fuel', 'at', 'the', 'north', 'dock']) },
    config: { lint: { dictionaries: ['words.txt'] } },
    fails: [para('Boats recieve fuel at the north dock.')],
    fixed: [para('Boats receive fuel at the north dock.')],
  },
  'footnote-unused': {
    fails: [para('High water is at six.[1]'), { type: 'footnote', notes: [{ text: 'Spring tides run higher.' }, { text: 'Tide tables are printed yearly.' }] }],
    fixed: [para('High water is at six.[1]'), { type: 'footnote', notes: [{ text: 'Spring tides run higher.' }] }],
  },
  'footnote-missing': {
    fails: [para('High water is at six.[1] Low water is at noon.[2]'), { type: 'footnote', notes: [{ text: 'Spring tides run higher.' }] }],
    fixed: [para('High water is at six.[1] Low water is at noon.[2]'), { type: 'footnote', notes: [{ text: 'Spring tides run higher.' }, { text: 'Neap tides run lower.' }] }],
  },
  'tag-unknown': {
    options: { tags: ['tides', 'harbour'] },
    config: { lint: { tags: ['tides', 'harbour'] } },
    fails: [para('High water is at six. ', { type: 'tag', name: 'Tides' })],
    fixed: [para('High water is at six. ', { type: 'tag', name: 'tides' })],
  },
  'link-domain': {
    options: { domains: ['example.com', '*.example.org'] },
    config: { lint: { domains: ['example.com', '*.example.org'] } },
    fails: [para('See the ', link('https://tides.example.net/today', 'tide tables'), '.')],
    fixed: [para('See the ', link(tides, 'tide tables'), '.')],
  },
  'code-language': {
    fails: [{ type: 'code', value: 'npm install portable-doc\nnpx portable-doc check docs' }],
    fixed: [{ type: 'code', lang: 'bash', value: 'npm install portable-doc\nnpx portable-doc check docs' }],
  },
  'heading-punctuation': { fails: [heading(2, 'Tide tables:')], fixed: [heading(2, 'Tide tables')] },
  'alt-repeated': {
    fails: [{ type: 'image', src: 'harbour.jpg', alt: 'Boats in the harbour' }, { type: 'image', src: 'ferry.jpg', alt: 'Boats in the harbour' }],
    fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Boats in the harbour' }, { type: 'image', src: 'ferry.jpg', alt: 'The ferry leaving the quay' }],
  },
  'link-self': {
    fails: [{ ...heading(2, 'Tides'), id: 'tides' }, para('See ', link('#tides', 'the tide tables'), '.')],
    fixed: [{ ...heading(2, 'Tides'), id: 'tides' }, para('See ', link(tides, 'the tide tables'), '.')],
  },
  'heading-long': {
    fails: [heading(2, 'How to check the tide tables before you take the boat out of the harbour')],
    fixed: [heading(2, 'Check the tide tables'), para('Do it before you take the boat out of the harbour.')],
  },
  'link-local': {
    fails: [para('Follow the ', link('http://localhost:3000/setup', 'setup guide'), '.')],
    fixed: [para('Follow the ', link(tides, 'setup guide'), '.')],
  },
  'callout-empty': {
    fails: [{ type: 'callout', tone: 'warning', title: 'Before you sail' }],
    fixed: [{ type: 'callout', tone: 'warning', title: 'Before you sail', text: 'Check the tide tables.' }],
  },
  'list-single-item': {
    fails: [{ type: 'list', items: [[text('Check the tide tables.')]] }],
    fixed: [para('Check the tide tables.')],
  },
  'table-wide': {
    fails: [{ type: 'table', head: ['Port', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], rows: [['Bergen', '06:12', '06:58', '07:41', '08:20', '08:57', '09:33', '10:09']] }],
    fixed: [
      { type: 'table', head: ['Port', 'Mon', 'Tue', 'Wed', 'Thu'], rows: [['Bergen', '06:12', '06:58', '07:41', '08:20']] },
      { type: 'table', head: ['Port', 'Fri', 'Sat', 'Sun'], rows: [['Bergen', '08:57', '09:33', '10:09']] },
    ],
  },
  'image-heavy': {
    // As lint weighs harbour.png beside the doc: 2,400 KB, and the one saved as WebP 180 KB.
    options: { imageBytes: (src) => (src === 'harbour.png' ? 2400 * 1024 : 180 * 1024) },
    fails: [{ type: 'image', src: 'harbour.png', alt: 'Fishing boats moored in the harbour at dawn' }],
    fixed: [{ type: 'image', src: 'harbour.webp', alt: 'Fishing boats moored in the harbour at dawn' }],
  },
  'image-format': {
    options: { imageFormat: true },
    config: { lint: { imageFormat: true } },
    fails: [{ type: 'image', src: 'harbour.heic', alt: 'Fishing boats moored in the harbour at dawn' }],
    fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn' }],
  },
  'date-format': {
    options: { dateFormat: 'iso' },
    config: { lint: { dateFormat: 'iso' } },
    fails: [para('High water on 25/12/2026 is at six.')],
    fixed: [para('High water on 2026-12-25 is at six.')],
  },
  'literal-markdown': {
    fails: [para('**Note** check the [tide tables](https://example.com/tides) before you sail.')],
    fixed: [para({ type: 'strong', children: [text('Note')] }, ' check the ', link(tides, 'tide tables'), ' before you sail.')],
  },
  'emphasis-overuse': {
    options: { maxShare: 0.34 },
    config: { lint: { maxShare: 0.34 } },
    fails: [para({ type: 'strong', children: [text('Check the tide tables and the weather before you sail')] }, ' out of the harbour at dawn.')],
    fixed: [para('Check the ', { type: 'strong', children: [text('tide tables')] }, ' and the weather before you sail out of the harbour at dawn.')],
  },
  'id-style': {
    options: { idStyle: 'kebab' },
    config: { lint: { idStyle: 'kebab' } },
    fails: [{ ...para('Check the tide tables before you sail.'), id: 'Tide_Tables' }],
    fixed: [{ ...para('Check the tide tables before you sail.'), id: 'tide-tables' }],
  },
  typography: {
    options: { quotes: 'curly' },
    config: { lint: { quotes: 'curly' } },
    fails: [para('Check the "tide tables" before you sail.')],
    fixed: [para('Check the \u201ctide tables\u201d before you sail.')],
  },
  'section-empty': {
    options: { sectionEmpty: true },
    config: { lint: { sectionEmpty: true } },
    fails: [heading(2, 'Tides'), heading(2, 'Spring tides'), para('Spring tides come with the new and the full moon.')],
    fixed: [heading(2, 'Tides'), para('The tide tables list high and low water for each day.'), heading(2, 'Spring tides'), para('Spring tides come with the new and the full moon.')],
  },
  'code-long': {
    options: { codeLong: true, maxLines: 10 },
    config: { lint: { codeLong: true, maxLines: 10 } },
    fails: [{ type: 'code', lang: 'yaml', value: ['tides:', '  port: Bergen', '  units: metres', '  days: 7', '  source: harbour office', 'boats:', '  - Kari', '  - Ola', '  - Sigrid', '  - Tor', '  - Ingrid', '  - Per'].join('\n') }],
    fixed: [
      { type: 'code', lang: 'yaml', value: ['tides:', '  port: Bergen', '  units: metres', '  days: 7'].join('\n') },
      para('The rest is in ', link('https://example.com/harbour/tides.yaml', 'the full tides.yaml'), '.'),
    ],
  },
  'callout-overuse': {
    options: { calloutOveruse: true },
    config: { lint: { calloutOveruse: true } },
    fails: [
      heading(2, 'Tides'),
      { type: 'callout', tone: 'note', text: 'The tide tables list high and low water for each day at the harbour office.' },
      { type: 'callout', tone: 'note', text: 'Spring tides come with the new and the full moon, and neap tides between them.' },
      { type: 'callout', tone: 'warning', text: 'Never anchor in the channel.' },
    ],
    fixed: [
      heading(2, 'Tides'),
      para('The tide tables list high and low water for each day at the harbour office.'),
      para('Spring tides come with the new and the full moon, and neap tides between them.'),
      { type: 'callout', tone: 'warning', text: 'Never anchor in the channel.' },
    ],
  },
  'chart-caption': {
    options: { chartCaption: true },
    config: { lint: { chartCaption: true } },
    fails: [{ type: 'chart', kind: 'line', series: [{ label: 'High water', points: [5.1, 5.4, 5.2] }, { points: [0.6, 0.4, 0.5] }] }],
    fixed: [{ type: 'chart', kind: 'line', caption: 'High and low water at the harbour, in metres', axes: { xLabels: ['Mon', 'Tue', 'Wed'] }, series: [{ label: 'High water', points: [5.1, 5.4, 5.2] }, { label: 'Low water', points: [0.6, 0.4, 0.5] }] }],
  },
  'list-sequence': {
    options: { listSequence: true },
    config: { lint: { listSequence: true } },
    fails: [{ type: 'list', items: [[text('First, check the tide table.')], [text('Then, untie the boat.')], [text('Finally, leave the harbour.')]] }],
    fixed: [{ type: 'list', ordered: true, items: [[text('Check the tide table.')], [text('Untie the boat.')], [text('Leave the harbour.')]] }],
  },
  'footnote-overuse': {
    options: { footnoteOveruse: true },
    config: { lint: { footnoteOveruse: true } },
    fails: [para('The harbour closes at dusk.[1]'), { type: 'footnote', notes: [{ text: 'In winter the harbour office shuts the gate an hour before dusk, and boats still out moor at the outer pier until morning.' }] }],
    fixed: [para('The harbour closes at dusk. In winter the harbour office shuts the gate an hour before dusk, and boats still out moor at the outer pier until morning.')],
  },
  // The doc's title is not a block: lint takes it as an option, and the lsp and docs examples write it as the doc's title.
  'heading-repeats-title': {
    title: 'Tide tables',
    options: { headingRepeatsTitle: true, title: 'Tide tables' },
    config: { lint: { headingRepeatsTitle: true } },
    fails: [heading(1, 'Tide Tables'), para('The tide tables list high and low water for each day.')],
    fixed: [para('The tide tables list high and low water for each day.')],
  },
  'future-tense': {
    options: { futureTense: true },
    config: { lint: { futureTense: true } },
    fails: [para('The command will print the tide tables.')],
    fixed: [para('The command prints the tide tables.')],
  },
  'latin-abbreviations': {
    options: { latinAbbreviations: true },
    config: { lint: { latinAbbreviations: true } },
    fails: [para('Check the tide tables, e.g. the harbour office board, before you sail.')],
    fixed: [para('Check the tide tables, for example the harbour office board, before you sail.')],
  },
  'list-lead-in': {
    options: { listLeadIn: true },
    config: { lint: { listLeadIn: true } },
    fails: [heading(2, 'What to bring'), { type: 'list', items: [[text('A tide table')], [text('A life jacket')]] }],
    fixed: [heading(2, 'What to bring'), para('Bring these on every trip:'), { type: 'list', items: [[text('A tide table')], [text('A life jacket')]] }],
  },
  'api-endpoint-params': {
    fails: [{ type: 'api-endpoint', method: 'get', path: '/harbours/{harbourId}/tides', params: [{ name: 'harbourId', in: 'path', type: 'string', description: 'The harbour whose tide table to read' }] }],
    fixed: [{ type: 'api-endpoint', method: 'GET', path: '/harbours/{harbourId}/tides', params: [{ name: 'harbourId', in: 'path', type: 'string', description: 'The harbour whose tide table to read' }] }],
  },
  'video-captions': {
    options: { videoCaptions: true },
    config: { lint: { videoCaptions: true } },
    fails: [{ type: 'video', src: 'https://example.com/harbour-tour.mp4' }],
    fixed: [{ type: 'video', src: 'https://example.com/harbour-tour.mp4', captions: [{ lang: 'en', label: 'English', src: 'https://example.com/harbour-tour.vtt' }] }],
  },
  'link-empty': { fails: [para('Check the ', link('', 'tide tables'), ' before you sail.')], fixed: [para('Check the ', 'tide tables', ' before you sail.')] },
  contractions: {
    options: { contractions: 'avoid' },
    config: { lint: { contractions: 'avoid' } },
    fails: [{ type: 'paragraph', content: [text('Don\'t run the import twice.')] }],
    fixed: [{ type: 'paragraph', content: [text('Do not run the import twice.')] }],
  },
  'alt-redundant': {
    options: { altRedundant: true },
    config: { lint: { altRedundant: true } },
    fails: [{ type: 'image', src: 'harbour.jpg', alt: 'Image of fishing boats moored in the harbour' }],
    fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour' }],
  },
  'link-target-mismatch': {
    options: { linkTargetMismatch: true },
    config: { lint: { linkTargetMismatch: true } },
    fails: [heading(2, 'Installation'), para('Set the port first: see ', link('#configuration', 'Installation'), '.'), { ...heading(2, 'Configuration'), id: 'configuration' }],
    fixed: [heading(2, 'Installation'), para('Set the port first: see ', link('#configuration', 'Configuration'), '.'), { ...heading(2, 'Configuration'), id: 'configuration' }],
  },
  'hidden-characters': { fails: [para('Check the tide tab\u200bles before you sail.')], fixed: [para('Check the tide tables before you sail.')] },
  'heading-form': {
    options: { headingForm: 'consistent' },
    config: { lint: { headingForm: 'consistent' } },
    fails: [heading(2, 'Check the tide table'), para('High water is at noon.'), heading(2, 'Untie the boat'), para('Start with the stern line.'), heading(2, 'Leaving the harbour'), para('Keep to the marked channel.')],
    fixed: [heading(2, 'Check the tide table'), para('High water is at noon.'), heading(2, 'Untie the boat'), para('Start with the stern line.'), heading(2, 'Leave the harbour'), para('Keep to the marked channel.')],
  },
  'banned-words': {
    options: { bannedWords: [{ word: 'Project Falcon', reason: 'unreleased' }] },
    config: { lint: { bannedWords: [{ word: 'Project Falcon', reason: 'unreleased' }] } },
    fails: [para('Project Falcon ships to the harbour office in May.')],
    fixed: [para('The new tide planner ships to the harbour office in May.')],
  },
  'equation-description': {
    options: { equationDescription: true },
    config: { lint: { equationDescription: true } },
    fails: [para('The tide tables are on the harbour office wall.'), { type: 'equation', tex: 'h(t) = A \\cos(\\omega t)', display: true }, para('Boats leave at high water.')],
    fixed: [para('The height of the tide is given by:'), { type: 'equation', tex: 'h(t) = A \\cos(\\omega t)', display: true }, para('Boats leave at high water.')],
  },
  'action-label': {
    fails: [{ type: 'action', label: 'Book a harbour tour', href: 'javascript:book()' }],
    fixed: [{ type: 'action', label: 'Book a harbour tour', href: 'https://example.com/harbour-tour' }],
  },
  'time-relative': {
    options: { timeRelative: true },
    config: { lint: { timeRelative: true } },
    fails: [para('The harbour office currently opens at six.')],
    fixed: [para('Since 2026-03-01 the harbour office opens at six.')],
  },
  'alt-long': {
    fails: [{ type: 'image', src: 'harbour.jpg', alt: longAlt }],
    fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn', caption: longAlt }],
  },
  terms: {
    options: { terms: { 'e-mail': 'email' } },
    config: { lint: { terms: { 'e-mail': 'email' } } },
    fails: [para('Send an e-mail to the harbour office.')],
    fixed: [para('Send an email to the harbour office.')],
  },
};

/** Each budget rule: what it flags. */
export const BUDGET_SHORT = {
  'doc-words': 'A doc has more words than portable-doc.json budget.docWords',
  'doc-minutes': 'A doc takes more minutes to read than portable-doc.json budget.docMinutes',
  'section-words': 'A top-level section has more words than portable-doc.json budget.sectionWords',
  'section-minutes': 'A top-level section takes more minutes to read than portable-doc.json budget.sectionMinutes',
};

/** Each structure rule: what it flags. */
export const STRUCTURE_SHORT = {
  'missing-section': 'A doc lacks a section its kind in portable-doc.json requires',
  'section-order': 'A doc has its kind\'s sections out of order',
  'short-section': 'A section has fewer words than its kind\'s minWords',
  'unknown-kind': 'A doc\'s meta.kind names no kind portable-doc.json defines',
};

/** The fix check --sarif gives each budget rule. */
export const BUDGET_HELP = 'Cut it, or split it into more docs or sections.';

/** Every rule of `checks` (and of a file check cannot read), as { id, check, rule, short, help }. */
function rulesOf(checks) {
  const out = [];
  if (checks.includes('validate')) for (const code of CODES) {
    const short = refusedWhen(code) || code;
    out.push({ check: 'validate', rule: code, short, help: codeDetail(code)?.fix ?? short });
  }
  if (checks.includes('lint')) for (const rule of RULES) out.push({ check: 'lint', rule, short: LINT_RULES[rule]?.[0] ?? rule, help: LINT_RULES[rule]?.[1] ?? rule });
  if (checks.includes('links')) out.push({ check: 'links', rule: 'missing', short: 'A relative link goes to a file that is not there', help: 'Point the link at a file that is there, or add the file.' });
  if (checks.includes('budget')) for (const [rule, short] of Object.entries(BUDGET_SHORT)) out.push({ check: 'budget', rule, short, help: BUDGET_HELP });
  if (checks.includes('structure')) for (const [rule, short] of Object.entries(STRUCTURE_SHORT)) out.push({ check: 'structure', rule, short, help: 'Add or move the section as portable-doc.json\'s kinds list it, or fix meta.kind.' });
  if (checks.includes('image-size')) {
    out.push({ check: 'image-size', rule: 'image-ratio', short: 'An image\'s declared width and height have another shape than its file', help: 'Run portable-doc images --fix, or set the height to keep the file\'s ratio.' });
    out.push({ check: 'image-size', rule: 'image-upscaled', short: 'An image is declared more than twice as wide as its file', help: 'Use a larger file, or declare a smaller width.' });
  }
  if (checks.includes('vars')) {
    out.push({ check: 'vars', rule: 'unknown-var', short: 'A {{name}} names no var portable-doc.json defines', help: 'Fix the name, or add the var to portable-doc.json\'s vars.' });
    out.push({ check: 'vars', rule: 'unsafe-var', short: 'A var makes a link address no output keeps', help: 'Give the var a web, mail or relative address, not javascript: or data:.' });
  }
  if (checks.includes('master')) {
    out.push({ check: 'master', rule: 'master-missing', short: 'A master-ref names a master doc that is not there', help: 'Point master at the master doc\'s relative address, or add the doc.' });
    out.push({ check: 'master', rule: 'master-outdated', short: 'A doc is derived from an older version of its master', help: 'Bring the doc up to the master\'s meta.version, then set the master-ref\'s version to it.' });
    out.push({ check: 'master', rule: 'master-outside', short: 'A master-ref names a master outside the doc\'s folder', help: 'Name a master inside the doc\'s folder, as a relative address such as ./templates/policy.json.' });
  }
  if (checks.includes('approval')) {
    out.push({ check: 'approval', rule: 'unapproved', short: 'A doc portable-doc.json\'s approvals.required takes has no approval', help: 'Have it read, then run portable-doc approve <file> --by <name>.' });
    out.push({ check: 'approval', rule: 'approval-stale', short: 'A doc\'s content changed since it was approved', help: 'Have the new text read, then run portable-doc approve <file> --by <name> again.' });
  }
  out.push({ check: 'read', rule: 'read', short: 'The file cannot be read', help: 'Check the path and that the file is UTF-8 text.' });
  out.push({ check: 'read', rule: 'json', short: 'The file is not JSON', help: 'Fix the JSON at the line and column given.' });
  return out.map((r) => ({ ...r, id: `${r.check}/${r.rule}` }));
}

const escapeKey = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/** The offset each value in JSON `text` starts at, by JSON pointer ('' the root); the text has parsed already. */
export function pointerOffsets(text) {
  const at = new Map();
  let i = 0;
  const ws = () => {
    while (/\s/.test(text[i] ?? '')) i++;
  };
  const string = () => {
    const start = i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const value = (pointer) => {
    ws();
    if (!at.has(pointer)) at.set(pointer, i);
    const open = text[i];
    if (open === '"') return void string();
    if (open !== '{' && open !== '[') {
      while (i < text.length && !/[\s,\]}]/.test(text[i])) i++;
      return;
    }
    i++;
    ws();
    for (let n = 0; i < text.length && text[i] !== (open === '{' ? '}' : ']'); n++) {
      if (open === '{') {
        const key = string();
        ws();
        i++; // the colon
        value(`${pointer}/${escapeKey(key)}`);
      } else value(`${pointer}/${n}`);
      ws();
      if (text[i] === ',') i++, ws();
    }
    i++;
  };
  value('');
  return at;
}

/** The line and column `pointer` (or the nearest value above it) starts at in `file`; null when the file cannot be read again or is null (stdin). */
export function placer() {
  const files = new Map();
  return (file, pointer) => {
    if (file === null) return null;
    if (!files.has(file)) {
      try {
        const text = readUtf8(file).replace(/^\uFEFF/, '');
        files.set(file, { text, at: pointerOffsets(text) });
      } catch {
        files.set(file, null);
      }
    }
    const f = files.get(file);
    if (!f) return null;
    let p = pointer;
    while (p !== '' && !f.at.has(p)) p = p.slice(0, p.lastIndexOf('/'));
    return f.at.has(p) ? lineColumn(f.text, f.at.get(p)) : null;
  };
}

/** A file's path from the working folder, with forward slashes. */
export const relativePath = (file) => path.relative(process.cwd(), path.resolve(file)).split(path.sep).join('/');
/** A file as a relative URI: forward slashes, each segment percent-encoded. */
const uriOf = (file) => relativePath(file).split('/').map(encodeURIComponent).join('/');

/** Where a problem is, as { line, column }: a bad JSON file's own spot, else its block's; null when unknown. */
export const spotOf = (p, file, place) => (p.line ? { line: p.line, column: p.column } : p.check === 'read' ? null : place(file, p.path));

/**
 * check's problems ({ file, check, rule, path, message, line?, column? }, `file` the name shown) as a SARIF 2.1.0 log.
 * `checks` are the checks that ran; `sources` maps each shown name to the file it was read from.
 */
export function sarifLog(problems, checks, sources) {
  const rules = rulesOf(checks);
  const index = new Map(rules.map((r, n) => [r.id, n]));
  const place = placer();
  const results = problems.map((p) => {
    const id = `${p.check}/${p.rule}`;
    const file = sources.get(p.file) ?? p.file;
    const spot = spotOf(p, file, place);
    const physicalLocation = { artifactLocation: { uri: uriOf(file) }, ...(spot ? { region: { startLine: spot.line, startColumn: spot.column } } : {}) };
    const logical = p.check === 'read' ? {} : { logicalLocations: [{ fullyQualifiedName: p.path || '(root)', kind: 'element' }] };
    return {
      ruleId: id,
      ...(index.has(id) ? { ruleIndex: index.get(id) } : {}),
      level: p.severity ?? (p.check === 'lint' ? 'warning' : 'error'),
      message: { text: p.message },
      locations: [{ physicalLocation, ...logical }],
    };
  });
  const driver = {
    name: 'portable-doc',
    version: VERSION,
    rules: rules.map((r) => ({
      id: r.id,
      name: r.rule,
      shortDescription: { text: r.short },
      help: { text: r.help },
      defaultConfiguration: { level: r.check === 'lint' ? 'warning' : 'error' },
    })),
  };
  return { $schema: SCHEMA, version: '2.1.0', runs: [{ tool: { driver }, columnKind: 'unicodeCodePoints', results }] };
}

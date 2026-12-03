// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --sarif`: check's problems as one SARIF 2.1.0 log, which GitHub code scanning
// and other review tools read: a rule per validate reason code, lint rule and links check, and a
// result per problem on its file, at its block's JSON pointer and the line the block starts on.

import fs from 'node:fs';
import path from 'node:path';
import { CODES } from '@portable-doc/validate';
import { lineColumn } from './json.js';
import { RULES } from './lint-core.js';
import { readUtf8 } from './shared.js';
import { refusedWhen } from './words.js';
import { codeDetail } from './commands/codes.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8')).version;
const SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';

/** Each lint rule: what it flags, and the fix; the docs site's Lint rules page reads them too. */
export const LINT_RULES = {
  'heading-jump': ['A heading level skips one, as h2 then h4', 'Make the heading one level below the one before it; lint --fix does.'],
  'image-alt': ['An image has no alt text', 'Say in alt what the image shows.'],
  'link-words': ['A link has no words', 'Give the link text that says where it goes.'],
  'empty-paragraph': ['A paragraph has no words', 'Write some or remove it; lint --fix removes it.'],
  'duplicate-anchor': ['Two headings have the same anchor, so links reach the first only', 'Give one heading other words or its own id.'],
  'linked-heading-id': ['Links reach a heading by the anchor its words make, so editing the words breaks them', 'Give the heading the anchor the links use as its id; lint --fix does.'],
  'bare-url': ['A link shows its address as its words', 'Give the link words that say where it goes.'],
  'long-paragraph': ['A paragraph holds more words than --max-words', 'Split the paragraph.'],
  'alt-filename': ['Alt text is a file name', 'Say in alt what the image shows.'],
  'link-vague': ['A link says only "click here", "read more" or the like', 'Give the link words that say where it goes.'],
  'table-head': ['A table of more than one row has no head row, so screen readers name no columns', 'Give the table a head row.'],
  'long-sentence': ['A sentence of prose holds more words than --max-sentence-words (35 by default)', 'Split the sentence.'],
  'repeated-word': ['A word is twice in a row, as "the the"', 'Take one out; lint --fix does.'],
  'link-ambiguous': ['Two links read the same but go to different places', 'Give each link words that say where it goes.'],
  'heading-empty': ['A heading has no words', 'Write the heading or remove it.'],
  'heading-case': ['A heading is not in the case portable-doc.json lint.headingCase sets, sentence or title', 'Recase the heading; lint --fix does.'],
  'insecure-link': ['An address starts http://, so readers go over an unencrypted connection', 'Use the https:// address if the site serves it.'],
  spelling: ['A word in none of the team\'s dictionaries (portable-doc.json lint.dictionaries) or lint.words', 'Fix the spelling, or add the word to lint.words.'],
  'footnote-unused': ['A note of the footnote block has no [n] marker in the doc', 'Refer to the note or remove it; --fix-footnotes with --fix removes it and renumbers the rest.'],
  'footnote-missing': ['A marker [n] has no note n in the footnote block', 'Write the note or remove the marker.'],
  'tag-unknown': ['A tag is not in the team\'s allowed tags (portable-doc.json lint.tags)', 'Rename it to the allowed tag named, or add it to lint.tags; lint --fix renames it when exactly one allowed tag is within two edits.'],
  'link-domain': ['A web address goes to a site not in the team\'s allowed domains (portable-doc.json lint.domains)', 'Link to an allowed site instead, or add the host to lint.domains.'],
  'alt-long': ['Alt text has more than 150 characters', 'Keep what the image shows in alt and put the rest in a caption.'],
  terms: ['A word the team\'s terms list (portable-doc.json lint.terms) replaces', 'Write the team\'s word; lint --fix does.'],
};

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
  terms: [{ key: 'terms', type: 'object of word to the team\'s word, or the path of a JSON file of one', default: 'unset: the rule is off', meaning: 'The words the team writes another way.', example: { 'e-mail': 'email' } }],
};

/** The portable-doc.json keys under "lint" that apply to every rule, as LINT_OPTIONS lists a rule's own. */
export const LINT_ALL_OPTIONS = [
  { key: 'ignore', type: 'list of rule names', default: 'none', meaning: 'The rules lint leaves out.' },
  { key: 'only', type: 'list of rule names', default: 'every rule', meaning: 'The only rules lint runs; not with lint.ignore.' },
  { key: 'severity', type: 'object of rule name to "error", "warning" or "off"', default: '"warning" for every rule', meaning: 'Each rule\'s severity; check --fail-on error fails on "error" rules only, and "off" leaves the rule out.' },
];

/**
 * The rules lint --fix repairs problem by problem, each with its own fix in lint-fix-core.js or lint-tags.js
 * (a tag-unknown only when one allowed tag is clear): lint --rules marks them --fix, and portable-doc lsp
 * offers a "Fix: <rule>" quick fix on each of their problems that the fix changes, with no LSP code per rule.
 */
export const LINT_FIXABLE = new Set(['heading-jump', 'empty-paragraph', 'linked-heading-id', 'repeated-word', 'heading-case', 'tag-unknown', 'terms']);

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
  'image-alt': { fails: [{ type: 'image', src: 'harbour.jpg' }], fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn' }] },
  'link-words': { fails: [para(link(tides, ''))], fixed: [para(link(tides, 'Tide tables'))] },
  'empty-paragraph': { fails: [para('Tides turn twice a day.'), para()], fixed: [para('Tides turn twice a day.')] },
  'duplicate-anchor': { fails: [heading(2, 'Install'), heading(2, 'Install')], fixed: [heading(2, 'Install'), heading(2, 'Install on Windows')] },
  'linked-heading-id': {
    fails: [heading(2, 'Install'), para('Read ', link('#install', 'the install steps'), ' first.')],
    fixed: [{ ...heading(2, 'Install'), id: 'install' }, para('Read ', link('#install', 'the install steps'), ' first.')],
  },
  'bare-url': { fails: [para(link(tides, tides))], fixed: [para(link(tides, 'Tide tables'))] },
  'long-paragraph': {
    options: { maxWords: 20 },
    flags: '--max-words 20',
    fails: [para('The harbour opens at six. Boats leave on the morning tide. Fuel is sold at the north dock. Keep the slipway clear for the lifeboat at all times.')],
    fixed: [para('The harbour opens at six. Boats leave on the morning tide.'), para('Fuel is sold at the north dock. Keep the slipway clear for the lifeboat at all times.')],
  },
  'alt-filename': { fails: [{ type: 'image', src: 'harbour.jpg', alt: 'IMG_1234.jpg' }], fixed: [{ type: 'image', src: 'harbour.jpg', alt: 'Fishing boats moored in the harbour at dawn' }] },
  'link-vague': { fails: [para('For high water, ', link(tides, 'click here'), '.')], fixed: [para('For high water, see the ', link(tides, 'tide tables'), '.')] },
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

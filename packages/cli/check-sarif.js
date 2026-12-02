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
  'alt-long': ['Alt text has more than 150 characters', 'Keep what the image shows in alt and put the rest in a caption.'],
  terms: ['A word the team\'s terms list (portable-doc.json lint.terms) replaces', 'Write the team\'s word; lint --fix does.'],
};

/** Each budget rule: what it flags. */
const BUDGET_SHORT = {
  'doc-words': 'A doc has more words than portable-doc.json budget.docWords',
  'doc-minutes': 'A doc takes more minutes to read than portable-doc.json budget.docMinutes',
  'section-words': 'A top-level section has more words than portable-doc.json budget.sectionWords',
  'section-minutes': 'A top-level section takes more minutes to read than portable-doc.json budget.sectionMinutes',
};

/** Every rule of `checks` (and of a file check cannot read), as { id, check, rule, short, help }. */
function rulesOf(checks) {
  const out = [];
  if (checks.includes('validate')) for (const code of CODES) {
    const short = refusedWhen(code) || code;
    out.push({ check: 'validate', rule: code, short, help: codeDetail(code)?.fix ?? short });
  }
  if (checks.includes('lint')) for (const rule of RULES) out.push({ check: 'lint', rule, short: LINT_RULES[rule]?.[0] ?? rule, help: LINT_RULES[rule]?.[1] ?? rule });
  if (checks.includes('links')) out.push({ check: 'links', rule: 'missing', short: 'A relative link goes to a file that is not there', help: 'Point the link at a file that is there, or add the file.' });
  if (checks.includes('budget')) for (const [rule, short] of Object.entries(BUDGET_SHORT)) out.push({ check: 'budget', rule, short, help: 'Cut it, or split it into more docs or sections.' });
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

/** The line and column `pointer` (or the nearest value above it) starts at in `file`; null when the file cannot be read again. */
export function placer() {
  const files = new Map();
  return (file, pointer) => {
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
      level: p.check === 'lint' ? 'warning' : 'error',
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

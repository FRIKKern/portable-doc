// Writes the alias rule into each README that states it (the text package's and the shared
// alias cases'), from its one source, the _comment of packages/text/alias-table.js, byte for byte
// between the README's two alias-rule markers. `node scripts/write-readme.mjs` writes them;
// write-readme.test.mjs checks each README is what it writes, and that every other copy of the
// sentence in the repo is byte-equal to the table's.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TABLE } from '../packages/text/alias-table.js';

export const READMES = ['packages/text/README.md', 'fixtures/aliases/README.md'];
const root = fileURLToPath(new URL('..', import.meta.url));
export const START = '<!-- alias-rule:start -->';
export const END = '<!-- alias-rule:end -->';

// The sentence runs from its first words to the end of its last clause, both found once in the _comment.
const FIRST = 'For each field, read the names in order';
const LAST = 'a non-empty object holds a non-whitespace character.';

/** The rule sentence, cut from the table's _comment. */
export function ruleSentence(comment = TABLE._comment) {
  const from = comment.indexOf(FIRST);
  const to = comment.indexOf(LAST);
  if (from < 0 || to < from || comment.indexOf(FIRST, from + 1) >= 0 || comment.indexOf(LAST, to + 1) >= 0) {
    throw new Error(`alias-table.js _comment: the rule must run once from "${FIRST}" to "${LAST}"`);
  }
  return comment.slice(from, to + LAST.length);
}

/** `text` with the sentence written between the markers, on its own line at the markers' indent. */
export function withRule(text, sentence = ruleSentence()) {
  const count = (marker) => text.split(marker).length - 1;
  const from = text.indexOf(START);
  const to = text.indexOf(END);
  if (count(START) !== 1 || count(END) !== 1 || from > to) throw new Error(`README: needs exactly one ${START} and one ${END}, start first`);
  const indent = text.slice(text.lastIndexOf('\n', from) + 1, from);
  return `${text.slice(0, from + START.length)}\n${indent}${sentence}\n${indent}${text.slice(to)}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  for (const readme of READMES) fs.writeFileSync(path.join(root, readme), withRule(fs.readFileSync(path.join(root, readme), 'utf8')));
  console.log(`wrote the alias rule into ${READMES.join(' and ')}`);
}

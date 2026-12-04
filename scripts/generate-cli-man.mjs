// SPDX-License-Identifier: Apache-2.0
// Writes packages/cli/man/: portable-doc.1 and one portable-doc-<command>.1 per command file, each
// built from the command's usage text as a small doc and written with the man writer (toMan), and
// packages/cli/package.json's man field, so npm installs them. `node scripts/generate-cli-man.mjs`
// writes them; packages/cli/man-pages.test.mjs fails when one is stale.
//
// A usage text reads: "Usage:" lines up to the first blank line (SYNOPSIS); then lines of text
// (DESCRIPTION) and entries, a line indented two spaces with its deeper-indented lines after it.
// An entry opening with "-" is an option (OPTIONS); any other (a step, a check, a shell) stays in
// the description as a list. The "Exit:" line and the lines after it are EXIT STATUS.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toMan } from '../packages/text/index.js';
import { mainUsage } from '../packages/cli/index.js';
import { loadCommands } from '../packages/cli/registry.js';

const CLI = fileURLToPath(new URL('../packages/cli/', import.meta.url));
export const MAN_DIR = path.join(CLI, 'man');
const PACKAGE = path.join(CLI, 'package.json');
const MAN_FIELD = /"man": \[[^\]]*\]/;
const HELP = '--help, -h';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const heading = (level, s) => ({ type: 'heading', level, content: [t(s)] });
const paragraph = (s) => ({ type: 'paragraph', content: [t(s)] });
const item = ({ term, text }) => ({ content: text.length ? [t(term, ['code']), t(` ${text.join(' ')}`)] : [t(term, ['code'])] });

/** The lines with their shared leading spaces taken off. */
function dedent(lines) {
  const indent = lines.filter((l) => l.trim() !== '').reduce((m, l) => Math.min(m, l.length - l.trimStart().length), Infinity);
  return lines.map((l) => l.slice(Number.isFinite(indent) ? indent : 0).trimEnd());
}

/** A usage text split into { synopsis, description (blocks), options (entries), exit }. */
export function readUsage(usage) {
  const lines = usage.split('\n');
  const blank = lines.indexOf('');
  const head = blank === -1 ? lines : lines.slice(0, blank);
  const synopsis = dedent(head.map((l) => l.replace(/^Usage: /, '       '))).join('\n');
  const description = [];
  const options = [];
  let words = [];
  let list = null;
  let entry = null;
  let exit = null;
  const endWords = () => {
    if (words.length) description.push(paragraph(words.join('\n')));
    words = [];
  };
  for (const line of blank === -1 ? [] : lines.slice(blank + 1)) {
    if (exit !== null) exit.push(line.trim());
    else if (line.startsWith('Exit:')) exit = [line.slice('Exit:'.length).trim()];
    else if (/^ {2}\S/.test(line)) {
      const s = line.trim();
      const cut = s.search(/ {2,}/);
      entry = { term: cut === -1 ? s : s.slice(0, cut), text: cut === -1 ? [] : [s.slice(cut).trim()] };
      if (entry.term.startsWith('-')) options.push(entry);
      else {
        endWords();
        if (list === null) description.push((list = { type: 'list', items: [] }));
        list.items.push(entry);
      }
    } else if (/^ {3,}\S/.test(line) && entry !== null) entry.text.push(line.trim());
    else {
      entry = null;
      if (line.trim() === '') endWords();
      else {
        list = null;
        words.push(line.trim());
      }
    }
  }
  endWords();
  for (const b of description) if (b.type === 'list') b.items = b.items.map(item);
  return { synopsis, description, options, exit: exit === null ? '' : exit.filter(Boolean).join(' ') };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

/** The other commands a usage names as "<name> --flag", "<name> <arg>" or "portable-doc <name>". */
export const relatedTo = (name, usage, names) =>
  names.filter((n) => n !== name && new RegExp(`(?:^|[^\\w-])${escape(n)} (?:-|<)|portable-doc ${escape(n)}\\b`, 'm').test(usage));

const seeAlso = (pages) => ({ type: 'paragraph', content: pages.flatMap((p, i) => [i ? t(', ') : null, t(p, ['bold']), t('(1)')].filter(Boolean)) });

const doc = (name, summary, { synopsis, description, options, exit }, related) => [
  heading(1, name),
  paragraph(summary),
  heading(2, 'SYNOPSIS'),
  { type: 'code', value: synopsis },
  heading(2, 'DESCRIPTION'),
  ...(description.length ? description : [paragraph(summary)]),
  heading(2, 'OPTIONS'),
  { type: 'list', items: [...options, { term: HELP, text: ['print this page\'s usage text and exit 0'] }].map(item) },
  heading(2, 'EXIT STATUS'),
  paragraph(exit),
  heading(2, 'SEE ALSO'),
  seeAlso(related),
];

/** The page as written: toMan's page, with a comment under any preprocessor line saying where it came from. */
function page(blocks, name, from) {
  const man = toMan({ meta: { version: 'portable-doc' }, blocks }, { name, section: '1' });
  const note = `.\\" Generated from ${from} by node scripts/generate-cli-man.mjs; do not edit.\n`;
  return man.startsWith("'\\\"") ? man.replace('\n', `\n${note}`) : note + man;
}

/** Every man page as a Map from file name to text: portable-doc.1, then one per command in usage order. */
export async function manPages(commands) {
  const list = [...(commands ?? (await loadCommands())).values()];
  const names = list.map((c) => c.name);
  const pages = new Map();
  const top = readUsage(mainUsage(new Map(list.map((c) => [c.name, c]))));
  top.options = [{ term: '--version, -v', text: ['print the version and exit 0'] }];
  top.exit = '0 for --help and --version; 2 with no command, an unknown command, or options before the command; else the exit status of the command, given on its own page.';
  const topBlocks = doc('portable-doc', 'work with PortableDoc files in a terminal, a git hook or CI', top, names.map((n) => `portable-doc-${n}`));
  pages.set('portable-doc.1', page(topBlocks, 'portable-doc', 'packages/cli/index.js'));
  for (const c of list) {
    const related = ['portable-doc', ...relatedTo(c.name, c.usage, names).sort().map((n) => `portable-doc-${n}`)];
    pages.set(`portable-doc-${c.name}.1`, page(doc(`portable-doc-${c.name}`, c.summary, readUsage(c.usage), related), `portable-doc-${c.name}`, `packages/cli/commands/${c.name}.js`));
  }
  return pages;
}

/** package.json's man field as the generator writes it: each page under ./man/, sorted. */
export const manField = (pages) => [...pages.keys()].sort().map((f) => `./man/${f}`);

/** The file names in `dir` that differ from `pages`: missing, changed, or a .1 file no command writes. */
export function stalePages(pages, dir = MAN_DIR) {
  const there = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.1')) : [];
  const read = (f) => (there.includes(f) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
  return [...[...pages].filter(([f, text]) => read(f) !== text).map(([f]) => f), ...there.filter((f) => !pages.has(f))].sort();
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const pages = await manPages();
  fs.mkdirSync(MAN_DIR, { recursive: true });
  for (const f of fs.readdirSync(MAN_DIR)) if (f.endsWith('.1') && !pages.has(f)) fs.unlinkSync(path.join(MAN_DIR, f));
  for (const [f, text] of pages) fs.writeFileSync(path.join(MAN_DIR, f), text);
  const json = fs.readFileSync(PACKAGE, 'utf8');
  const field = `"man": [\n${manField(pages).map((f) => `    ${JSON.stringify(f)}`).join(',\n')}\n  ]`;
  fs.writeFileSync(PACKAGE, MAN_FIELD.test(json) ? json.replace(MAN_FIELD, field) : json.replace(/\n {2}"bin": /, `\n  ${field},\n  "bin": `));
  console.log(`wrote ${pages.size} man pages to packages/cli/man and the man field of packages/cli/package.json`);
}

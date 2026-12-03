// SPDX-License-Identifier: Apache-2.0
// Writes packages/cli/man/: portable-doc.1 from the top-level usage and portable-doc-<command>.1
// from each command's usage text, each built as a small doc and written by toMan, and lists them
// in packages/cli/package.json's man field so npm installs them. A command page: NAME from its name
// and summary, SYNOPSIS from its Usage: lines, DESCRIPTION and OPTIONS from the rest split at its
// option lines, EXIT STATUS from its Exit: line, SEE ALSO the commands its usage names.
// `node scripts/generate-cli-man.mjs` writes them; packages/cli/man-pages.test.mjs fails when stale.

import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toMan } from '@portable-doc/text';
import { loadCommands } from '../packages/cli/registry.js';
import { mainUsage } from '../packages/cli/index.js';

export const MAN_DIR = new URL('../packages/cli/man/', import.meta.url);
export const PACKAGE = new URL('../packages/cli/package.json', import.meta.url);

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const heading = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const para = (value) => ({ type: 'paragraph', content: [t(value)] });
const code = (value) => ({ type: 'code', value });
const item = (head, rest) => ({ content: rest ? [t(head, ['bold']), t(` ${rest}`)] : [t(head, ['bold'])] });
const indent = (line) => line.length - line.trimStart().length;
const isOption = (line) => indent(line) > 0 && line.trimStart().startsWith('-');

/** The man page file name for a command, or for the top-level page with no name. */
export const pageName = (name) => (name ? `portable-doc-${name}.1` : 'portable-doc.1');

/** A command's usage text in its parts: the Usage: forms, the description blocks, the options and the exit line. */
export function usageParts(usage) {
  const lines = usage.split('\n');
  const blank = lines.findIndex((l) => l.trim() === '');
  const head = blank === -1 ? lines : lines.slice(0, blank);
  const rest = blank === -1 ? [] : lines.slice(blank + 1);
  const exitAt = rest.findIndex((l) => l.startsWith('Exit:'));
  const body = exitAt === -1 ? rest : rest.slice(0, exitAt);
  const exit = exitAt === -1 ? '' : rest.slice(exitAt).join('\n').replace(/^Exit:\s*/, '').trim();
  const synopsis = head.map((l) => l.replace(/^Usage: /, '').replace(/^ {7}/, '')).join('\n');
  const description = [];
  const options = [];
  // Unindented lines are prose, an indented line opening with - starts an option and the deeper
  // lines under it are its text; other indented lines (lists, columns) are kept as written.
  let open = null;
  for (const line of body) {
    if (line.trim() === '') continue;
    if (isOption(line)) {
      const [, flag, text] = /^(\S.*?)(?: {2,}(.*))?$/.exec(line.trim());
      open = { flag, text: text ? [text] : [], at: indent(line) };
      options.push(open);
      continue;
    }
    if (open && indent(line) > open.at) {
      open.text.push(line.trim());
      continue;
    }
    open = null;
    const kind = indent(line) === 0 ? 'prose' : 'kept';
    const last = description.at(-1);
    if (last?.kind === kind) last.lines.push(line);
    else description.push({ kind, lines: [line] });
  }
  return { synopsis, description, options, exit };
}

/** The other commands a usage text names: "portable-doc <name>", "<name> --flag" or "<name> ..." in quotes. */
export function related(name, usage, names) {
  return names.filter((other) => other !== name && new RegExp(`portable-doc ${other}\\b|(?:^|[\\s'"\`(])${other} --[a-z]|"${other}[ "]`, 'm').test(usage));
}

const seeAlso = (names) => para(names.map((n) => `${pageName(n).slice(0, -2)}(1)`).join(', '));

function commandDoc(command, names) {
  const { synopsis, description, options, exit } = usageParts(command.usage);
  return [
    heading(1, `portable-doc-${command.name}`),
    para(command.summary),
    heading(2, 'SYNOPSIS'),
    code(synopsis),
    heading(2, 'DESCRIPTION'),
    ...description.map((d) => (d.kind === 'prose' ? para(d.lines.join('\n')) : code(d.lines.join('\n')))),
    heading(2, 'OPTIONS'),
    { type: 'list', items: [...options.map((o) => item(o.flag, o.text.join('\n'))), item('--help, -h', 'print this usage and exit 0')] },
    heading(2, 'EXIT STATUS'),
    para(exit || '0 done, 2 usage error.'),
    heading(2, 'SEE ALSO'),
    seeAlso(['', ...related(command.name, command.usage, names)]),
  ];
}

function topDoc(commands) {
  const usage = mainUsage(commands).split('\n');
  const tail = usage.slice(usage.findLastIndex((l) => l.trim() === '') + 1).filter((l) => !l.startsWith('Options:'));
  return [
    heading(1, 'portable-doc'),
    para('validate, lint, convert, render and publish PortableDoc documents'),
    heading(2, 'SYNOPSIS'),
    code(`${usage[0].replace(/^Usage: /, '')}\nportable-doc help <command>\nportable-doc --version`),
    heading(2, 'DESCRIPTION'),
    para(tail.join('\n')),
    heading(2, 'COMMANDS'),
    { type: 'list', items: [...commands.values()].map((c) => item(`${c.name} ${c.synopsis}`, c.summary)) },
    heading(2, 'OPTIONS'),
    { type: 'list', items: [item('--help, -h', 'print this usage; with a command, that command\'s usage'), item('--version, -v', 'print the version')] },
    heading(2, 'EXIT STATUS'),
    para('0 for --help and --version, 2 for no command or an unknown one; otherwise the exit status of the command run, given on its own page.'),
    heading(2, 'SEE ALSO'),
    seeAlso([...commands.keys()]),
  ];
}

// The header comment goes after a '\" t line, which man reads only as the first line.
function marked(page, source) {
  const note = `.\\" Generated from ${source} by node scripts/generate-cli-man.mjs; do not edit.\n`;
  return page.startsWith("'\\\" t\n") ? page.replace("'\\\" t\n", `'\\" t\n${note}`) : note + page;
}

/** Every man page as a Map from file name to its text, built from `commands` (loadCommands' Map). */
export async function manPages(commands) {
  const all = commands ?? (await loadCommands());
  const names = [...all.keys()];
  const pages = new Map([[pageName(), marked(toMan(topDoc(all)), 'the top-level usage in packages/cli/index.js')]]);
  for (const c of all.values()) pages.set(pageName(c.name), marked(toMan(commandDoc(c, names)), `packages/cli/commands/${c.name}.js`));
  return pages;
}

/** package.json's man field for `pages`: the top-level page first, then the rest by name. */
export const manField = (pages) => [...pages.keys()].sort((a, b) => (a === pageName() ? -1 : b === pageName() ? 1 : a < b ? -1 : 1)).map((f) => `./man/${f}`);

/** The page files under `dir` that differ from `pages`, are missing or are not a page any more. */
export function stale(pages, dir = MAN_DIR) {
  const there = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.1')) : [];
  const read = (f) => (there.includes(f) ? fs.readFileSync(new URL(f, dir), 'utf8') : null);
  return [...[...pages].filter(([f, text]) => read(f) !== text).map(([f]) => f), ...there.filter((f) => !pages.has(f))].sort();
}

/** packages/cli/package.json with its man field set to `field`, the rest as written. */
export function withManField(text, field) {
  const block = `  "man": [\n${field.map((f) => `    ${JSON.stringify(f)}`).join(',\n')}\n  ],\n`;
  if (/^ {2}"man": \[[^\]]*\],\n/m.test(text)) return text.replace(/^ {2}"man": \[[^\]]*\],\n/m, block);
  return text.replace(/^( {2}"bin": .*\n)/m, `$1${block}`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const pages = await manPages();
  fs.mkdirSync(MAN_DIR, { recursive: true });
  for (const f of stale(pages)) {
    if (pages.has(f)) fs.writeFileSync(new URL(f, MAN_DIR), pages.get(f));
    else fs.unlinkSync(new URL(f, MAN_DIR));
  }
  fs.writeFileSync(PACKAGE, withManField(fs.readFileSync(PACKAGE, 'utf8'), manField(pages)));
  console.log(`wrote ${pages.size} man pages to packages/cli/man/ and their list to packages/cli/package.json`);
}

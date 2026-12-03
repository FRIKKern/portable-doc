// Writes packages/cli/man/: a man page for `portable-doc` and one per command, portable-doc-<name>.1,
// built from the usage texts (index.js mainUsage, commands/*.js usage) with toMan, so `man portable-doc`
// and `man portable-doc-check` work once the package is installed (package.json's man field lists them).
// `node scripts/generate-cli-man.mjs` writes them; packages/cli/man-pages.test.mjs fails when one is stale.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toMan } from '@portable-doc/text';
import { mainUsage } from '../packages/cli/index.js';
import { BUILT_IN, loadCommands } from '../packages/cli/registry.js';

export const MAN_DIR = fileURLToPath(new URL('../packages/cli/man/', import.meta.url));

const t = (value, bold = false) => ({ type: 'text', value, ...(bold ? { marks: ['bold'] } : {}) });
const h = (level, value) => ({ type: 'heading', level, content: [t(value)] });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });
const code = (lines) => ({ type: 'code', value: lines.join('\n') });
// An option as a list item: its flags in bold, what it does indented under them.
const option = (head, said) => ({ content: [t(head, true)], children: said ? [p(said)] : [] });
const list = (items) => ({ type: 'list', ordered: false, items });
const pageOf = (name) => (name === 'portable-doc' ? 'portable-doc.1' : `portable-doc-${name}.1`);
const seeAlso = (names) => p(names.map((n) => `${n === 'portable-doc' ? n : `portable-doc-${n}`}(1)`).join(', '));
const indent = (line) => /^ */.exec(line)[0].length;
// An option line: indented at most 4, then a dash and a letter or a dash.
const isOption = (line) => /^ {1,4}-{1,2}[A-Za-z]/.test(line);
// Its flags, then what it does: split at the first gap of two spaces, else after the flags and
// their <value> ("--github print each problem", "--skip, --ignore and --no-config work as").
const FLAG = String.raw`-{1,2}[A-Za-z][\w-]*(?:[= ]<[^>]+>)?`;
const FLAGS = new RegExp(String.raw`^(${FLAG}(?:(?:, | and )${FLAG})*) (.*)$`);
function optionLine(line) {
  const [head, ...said] = line.trim().split(/ {2,}/);
  if (said.length) return [head, said.join(' ')];
  const m = FLAGS.exec(head);
  return m ? [m[1], m[2]] : [head, ''];
}

/** A usage text's parts: synopsis lines, description blocks, options as [head, said], and its Exit: words. */
export function usageParts(usage) {
  const lines = usage.split('\n');
  const blank = lines.findIndex((l) => l.trim() === '');
  const synopsis = (blank === -1 ? lines : lines.slice(0, blank)).map((l, i) => (i === 0 ? l.replace(/^Usage: /, '') : l.trim()));
  const rest = blank === -1 ? [] : lines.slice(blank + 1);
  const exitAt = rest.findIndex((l) => l.startsWith('Exit:'));
  const exit = exitAt === -1 ? '' : rest.slice(exitAt).join(' ').replace(/^Exit:\s*/, '').replace(/\s+/g, ' ').trim();
  const body = exitAt === -1 ? rest : rest.slice(0, exitAt);
  const description = [];
  const options = [];
  let run = null; // the description lines being gathered, and whether they are indented
  const flush = () => {
    if (run) description.push(run.indented ? code(run.lines) : p(run.lines.join(' ')));
    run = null;
  };
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (isOption(line)) {
      flush();
      const [head, said] = optionLine(line);
      const words = said ? [said] : [];
      while (i + 1 < body.length && body[i + 1].trim() !== '' && indent(body[i + 1]) > indent(line) && !isOption(body[i + 1])) words.push(body[++i].trim());
      options.push([head, words.join(' ')]);
    } else if (line.trim() === '') flush();
    else {
      const indented = /^\s/.test(line);
      if (run && run.indented !== indented) flush();
      run ??= { indented, lines: [] };
      run.lines.push(indented ? line.replace(/^ {2}/, '') : line);
    }
  }
  flush();
  return { synopsis, description, options, exit };
}

// The other commands a usage names: "portable-doc <name>" or "<name> --<flag>".
const related = (name, usage, names) => names.filter((n) => n !== name && new RegExp(`(?:portable-doc |(?<![\\w-]))${n} (?:--[a-z]|<)`).test(usage));

/** One command's page as a PortableDoc document. */
export function commandDoc(command, names) {
  const { synopsis, description, options, exit } = usageParts(command.usage);
  return [
    h(1, `portable-doc-${command.name}`),
    p(command.summary),
    h(2, 'SYNOPSIS'),
    code(synopsis),
    h(2, 'DESCRIPTION'),
    ...(description.length ? description : [p(command.summary)]),
    h(2, 'OPTIONS'),
    list([...options.map(([head, said]) => option(head, said)), option('-h, --help', 'print this usage and exit 0')]),
    h(2, 'EXIT STATUS'),
    p(exit),
    h(2, 'SEE ALSO'),
    seeAlso(['portable-doc', ...related(command.name, command.usage, names)]),
  ];
}

/** The top-level page: the usage's synopsis, each command and its page, the built-in options. */
export function mainDoc(commands) {
  const [synopsis, , , ...rest] = mainUsage(commands).split('\n');
  const notes = rest.slice(rest.findIndex((l) => l.trim() === '') + 1).filter((l) => !l.startsWith('Options:'));
  return [
    h(1, 'portable-doc'),
    p('check, render, convert and edit PortableDoc documents in a terminal, a git hook or CI'),
    h(2, 'SYNOPSIS'),
    code([synopsis.replace(/^Usage: /, '')]),
    h(2, 'DESCRIPTION'),
    p(notes.join(' ')),
    h(2, 'COMMANDS'),
    list([...commands.values()].map((c) => option(`${c.name} ${c.synopsis}`, `${c.summary}; see ${pageOf(c.name).replace(/\.1$/, '(1)')}`))),
    h(2, 'OPTIONS'),
    list([option(BUILT_IN.usage.slice(1).reverse().join(', '), 'print this usage and exit 0'), option(BUILT_IN.version.slice().reverse().join(', '), 'print the version and exit 0')]),
    h(2, 'EXIT STATUS'),
    p("the command's own exit status; 2 with no command, an unknown command or options put before the command"),
    h(2, 'SEE ALSO'),
    seeAlso([...commands.keys()]),
  ];
}

const HEADER = (from) => `.\\" Generated by scripts/generate-cli-man.mjs from ${from}; do not edit. Run node scripts/generate-cli-man.mjs after a usage change.`;
// The header comment after the tbl line toMan opens a page with a table with, which must stay first.
const marked = (page, from) => page.replace(/^('\\" t\n)?/, (tbl) => `${tbl}${HEADER(from)}\n`);

/** Every page, as a Map from file name to its text. */
export async function manPages(commands) {
  commands ??= await loadCommands();
  const names = [...commands.keys()];
  const pages = new Map([['portable-doc.1', marked(toMan(mainDoc(commands), { name: 'portable-doc' }), 'packages/cli/index.js')]]);
  for (const c of commands.values()) pages.set(pageOf(c.name), marked(toMan(commandDoc(c, names), { name: `portable-doc-${c.name}` }), `packages/cli/commands/${c.name}.js`));
  return pages;
}

/** The files in `dir` that differ from `pages`: missing, changed or not a page any more. */
export function staleFiles(pages, dir = MAN_DIR) {
  const onDisk = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.1')) : [];
  const read = (f) => (onDisk.includes(f) ? fs.readFileSync(`${dir}${f}`, 'utf8') : null);
  return [...new Set([...pages.keys(), ...onDisk])].sort().filter((f) => read(f) !== (pages.get(f) ?? null));
}

export const PACKAGE = fileURLToPath(new URL('../packages/cli/package.json', import.meta.url));
const MAN_FIELD = /"man": \[[^\]]*\]/;

/** package.json's man field for `pages`: each page under ./man/, one a line. */
export const manField = (pages) => `"man": [\n${[...pages.keys()].sort().map((f) => `    "./man/${f}"`).join(',\n')}\n  ]`;

/** packages/cli/package.json with its man field listing `pages` (added after bin when it has none). */
export function withManField(text, pages) {
  return MAN_FIELD.test(text) ? text.replace(MAN_FIELD, manField(pages)) : text.replace(/^( *"bin": .*,)$/m, `$1\n  ${manField(pages)},`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const pages = await manPages();
  fs.mkdirSync(MAN_DIR, { recursive: true });
  for (const f of staleFiles(pages)) {
    if (pages.has(f)) fs.writeFileSync(`${MAN_DIR}${f}`, pages.get(f));
    else fs.unlinkSync(`${MAN_DIR}${f}`);
  }
  fs.writeFileSync(PACKAGE, withManField(fs.readFileSync(PACKAGE, 'utf8'), pages));
  console.log(`wrote ${pages.size} pages to packages/cli/man/ and listed them in packages/cli/package.json`);
}

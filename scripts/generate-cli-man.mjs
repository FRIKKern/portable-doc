// Writes packages/cli/man/: portable-doc.1 from the top-level usage and portable-doc-<command>.1
// from each command's usage (commands/*.js), each through toMan, and lists them in
// packages/cli/package.json's man field, so `man portable-doc-check` works after an install.
// `node scripts/generate-cli-man.mjs` writes them; packages/cli/man-pages.test.mjs fails when one is stale.
//
// A usage is read as its --help shows it: the lines up to the first blank one are the SYNOPSIS
// ("Usage: " taken off); then the DESCRIPTION up to the first option line (two spaces or more,
// then a dash; else the first indented line); from there to the Exit: line the OPTIONS; the
// Exit: line and the rest are the EXIT STATUS. Indented lines stay as written (an example block); the others are paragraphs.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toMan } from '../packages/text/index.js';
import { mainUsage } from '../packages/cli/index.js';
import { loadCommands } from '../packages/cli/registry.js';

const CLI = new URL('../packages/cli/', import.meta.url);
export const MAN_DIR = new URL('man/', CLI);
export const PACKAGE = new URL('package.json', CLI);
export const pageName = (name) => (name === '' ? 'portable-doc.1' : `portable-doc-${name}.1`);

const text = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const heading = (level, words) => ({ type: 'heading', level, content: [text(words)] });
const paragraph = (content) => ({ type: 'paragraph', content: typeof content === 'string' ? [text(content)] : content });
const isOption = (line) => /^ {2,}-/.test(line);

/** Lines as blocks: each run of indented lines one code block as written, each run of other lines one paragraph. */
function chunks(lines) {
  const out = [];
  let run = [];
  let indented = false;
  const flush = () => {
    if (run.length) out.push(indented ? { type: 'code', value: run.join('\n') } : paragraph(run.join(' ')));
    run = [];
  };
  for (const line of lines) {
    if (line.trim() === '') flush();
    else {
      if (run.length && /^\s/.test(line) !== indented) flush();
      indented = /^\s/.test(line);
      run.push(line);
    }
  }
  flush();
  return out;
}

/** The other commands a usage names (as "portable-doc name", "name --flag" or "name <arg>"), in command order. */
function related(self, usage, names) {
  const named = (n) => new RegExp(`portable-doc ${n}\\b|(?<![\\w-])${n} (?:--?[a-z]|<)`).test(usage);
  return names.filter((n) => n !== self && named(n));
}

// Each page's name in bold, then (1); '' is the top-level page.
const seeAlso = (names) => paragraph(names.flatMap((n, i) => [...(i ? [text(', ')] : []), text(pageName(n).slice(0, -2), ['bold']), text('(1)')]));

/** The man page of a command ({ name, summary, usage }), its SEE ALSO from `names`, the commands' names. */
export function commandPage({ name, summary, usage }, names) {
  const lines = usage.split('\n');
  const blank = lines.findIndex((l) => l.trim() === '');
  const exit = lines.findIndex((l) => l.startsWith('Exit: '));
  if (!lines[0].startsWith('Usage: ') || blank === -1 || exit === -1) throw new Error(`commands/${name}.js: its usage needs a Usage: line, a blank line and an Exit: line`);
  const body = lines.slice(blank + 1, exit);
  // A usage with no option line (completion) has its arguments, indented, as its options.
  const first = [body.findIndex(isOption), body.findIndex((l) => /^ {2,}\S/.test(l))].find((i) => i !== -1) ?? body.length;
  const options = chunks(body.slice(first));
  const blocks = [
    heading(1, `portable-doc-${name}`),
    paragraph(summary),
    heading(2, 'SYNOPSIS'),
    { type: 'code', value: lines.slice(0, blank).map((l) => l.slice('Usage: '.length)).join('\n') },
    ...(first > 0 ? [heading(2, 'DESCRIPTION'), ...chunks(body.slice(0, first))] : []),
    heading(2, 'OPTIONS'),
    ...(options.length ? options : [paragraph('None.')]),
    heading(2, 'EXIT STATUS'),
    paragraph(lines.slice(exit).map((l) => l.trim()).join(' ').slice('Exit: '.length)),
    heading(2, 'SEE ALSO'),
    seeAlso(['', ...related(name, usage, names)]),
  ];
  return marked(toMan({ blocks }, { name: `portable-doc-${name}` }), `packages/cli/commands/${name}.js`);
}

/** The top-level page, from the usage `portable-doc --help` prints and the commands ({ name, synopsis, summary }), one list item each. */
export function mainPage(usage, commands) {
  const lines = usage.split('\n');
  const options = lines.findIndex((l) => l.startsWith('Options: '));
  const item = (c) => ({ content: [text(`${c.name} ${c.synopsis}`, ['bold']), text(`: ${c.summary}`)] });
  const blocks = [
    heading(1, 'portable-doc'),
    paragraph('read, check and write PortableDoc files in a terminal, a git hook or CI'),
    heading(2, 'SYNOPSIS'),
    { type: 'code', value: [lines[0].slice('Usage: '.length), 'portable-doc help <command>', 'portable-doc <command> --help'].join('\n') },
    heading(2, 'DESCRIPTION'),
    paragraph('Commands:'),
    { type: 'list', items: [...commands.values()].map(item) },
    // The usage's own lines after its command list.
    ...chunks(lines.slice(2, options).filter((l) => !/^\s/.test(l) && l !== 'Commands:')),
    heading(2, 'OPTIONS'),
    paragraph(lines[options].slice('Options: '.length)),
    heading(2, 'EXIT STATUS'),
    paragraph("0 the usage or the version printed, else the command's own exit status (its page lists them); 2 no command, an unknown command or options before the command."),
    heading(2, 'SEE ALSO'),
    seeAlso([...commands.keys()]),
  ];
  return marked(toMan({ blocks }, { name: 'portable-doc' }), 'the top-level usage in packages/cli/index.js');
}

// The generated mark, after the tbl line when the page opens with one.
const marked = (page, from) => {
  const note = `.\\" Generated from ${from} by node scripts/generate-cli-man.mjs; do not edit.\n`;
  return page.startsWith("'\\\" t\n") ? page.replace("\n", `\n${note}`) : note + page;
};

/** Every page as the generator writes it today: a Map from file name to its text, sorted by name. */
export async function manPages() {
  const commands = await loadCommands();
  const names = [...commands.keys()];
  const pages = [[pageName(''), mainPage(mainUsage(commands), commands)], ...names.map((n) => [pageName(n), commandPage(commands.get(n), names)])];
  return new Map(pages.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The pages of `pages` (a Map from manPages) that `dir` holds with other text or not at all, and the .1 files it holds that are not pages. */
export function stalePages(pages, dir = MAN_DIR) {
  const held = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.1')) : [];
  const differ = [...pages].filter(([file, page]) => !held.includes(file) || fs.readFileSync(new URL(file, dir), 'utf8') !== page).map(([file]) => file);
  return [...differ, ...held.filter((f) => !pages.has(f))].sort();
}

/** package.json's text with its man field listing `files`, after bin when it has none yet. */
export function withManField(json, files) {
  const field = `"man": [\n${files.map((f) => `    "./man/${f}"`).join(',\n')}\n  ]`;
  if (/"man": \[[^\]]*\]/.test(json)) return json.replace(/"man": \[[^\]]*\]/, field);
  return json.replace(/("bin": \{[^}]*\},\n)/, `$1  ${field},\n`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const pages = await manPages();
  fs.mkdirSync(MAN_DIR, { recursive: true });
  for (const old of fs.readdirSync(MAN_DIR)) if (old.endsWith('.1') && !pages.has(old)) fs.unlinkSync(new URL(old, MAN_DIR));
  for (const [file, page] of pages) fs.writeFileSync(new URL(file, MAN_DIR), page);
  fs.writeFileSync(PACKAGE, withManField(fs.readFileSync(PACKAGE, 'utf8'), [...pages.keys()]));
  console.log(`wrote ${pages.size} pages to packages/cli/man/ and their list to packages/cli/package.json`);
}

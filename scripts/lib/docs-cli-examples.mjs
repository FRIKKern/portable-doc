// SPDX-License-Identifier: Apache-2.0
// The Command line page's example runs: for each command, the first `$ npx portable-doc ...` line
// of its README section, run through the CLI's own main() in-process at build time, in a fresh
// copy of a small synthetic sample folder in a temp dir, with colours off, no network and the site's
// fixed day as today (docs-site-clock.mjs). The page shows the command and what it printed (stdout
// and stderr, in order), cut at MAX_LINES lines with a note. A command whose example needs git, a terminal or a long-running session, or that
// has no example line, shows its usage only and says why (NO_RUN). The build is synchronous and
// main() answers with a promise, so generate-docs-site.mjs runs this file as a child and puts the
// rows it prints under each command's heading (insertRuns).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../packages/cli/index.js';
import { loadCommands } from '../../packages/cli/registry.js';
import { withSiteClock } from './docs-site-clock.mjs';

export const MAX_LINES = 30;

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

/** The commands whose example cannot run in a sample folder at build time, and why. */
export const NO_RUN = {
  blame: 'it reads the git history of the doc, and the sample folder is no git checkout',
  changelog: 'it reads the git history of the folder, and the sample folder is no git checkout',
  history: 'it reads the git history of the doc, and the sample folder is no git checkout',
  hook: 'it writes a git pre-commit hook, and the sample folder is no git checkout',
  init: 'it installs a git pre-commit hook, and the sample folder is no git checkout',
  'merge-file': 'git runs it as a merge driver on three versions of a doc, and the sample folder is no git checkout',
  doctor: "it reports this machine's Node and the repo's git hook, and the sample folder is no git checkout",
  preview: 'it serves the doc, opens a browser and runs until stopped',
  watch: 'it rechecks docs as they are saved and runs until stopped',
  lsp: 'it talks to an editor over stdio, a session rather than one run',
};

const words = (value) => [{ type: 'text', value }];
const heading = (id, level, text) => ({ id, type: 'heading', level, content: words(text) });
const para = (id, text) => ({ id, type: 'paragraph', content: words(text) });
const link = (href, text) => ({ type: 'link', href, children: words(text) });
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

const GUIDE = {
  title: 'Harbour guide',
  meta: { date: '2026-11-02' },
  blocks: [
    heading('harbour-guide', 1, 'Harbour guide'),
    { id: 'welcome', type: 'paragraph', content: [...words('Welcome to the harbour. The fuel dock opens at six; see the '), link('./notes.json', 'harbour notes'), ...words('.')] },
    heading('install', 2, 'Install'),
    para('install-cli', 'Install the CLI with npm, then run check on your docs.'),
    heading('berths', 2, 'Berths'),
    { id: 'piers', type: 'section', blocks: [para('north', 'Tie up at the north pier.'), para('south', 'The south pier is for ferries.')] },
  ],
};
const TODO = { id: 'todo', type: 'list', ordered: false, task: true, items: [{ checked: false, text: 'Book a berth' }, { checked: true, text: 'Pay the harbour fee' }] };
const NOTES = {
  title: 'Harbour notes',
  blocks: [
    heading('notes', 1, 'Harbour notes'),
    { id: 'tides', type: 'paragraph', content: [...words('Check the '), link('https://example.com/tides', 'tide tables'), ...words(' before you sail. The Harbor office opens at nine.')] },
    TODO,
  ],
};
const TIDES = { title: 'Tides', blocks: [heading('tides', 1, 'Tides'), para('turn', 'Tides turn twice a day.')] };
const CONTENT_NOTES = { ...NOTES, blocks: [...NOTES.blocks, { id: 'more', type: 'paragraph', content: [...words('More in '), link('./tides.json', 'the tide guide'), ...words('.')] }] };

/** The sample folder each example runs in, as { relative path: file text }. Synthetic. */
export const SAMPLE = {
  'guide.json': json(GUIDE),
  'notes.json': json(NOTES),
  'notes.md': '---\ntitle: Tides\n---\n\n## High water\n\nTides turn **twice** a day.\n',
  'broken.json': json({ blocks: [{ type: 'paragraf', content: words('Tides turn twice a day.') }] }),
  'old.json': json({ blocks: [{ id: 'tides', type: 'heading', level: 2, text: 'Tides' }, para('turn', 'Tides turn twice a day.')] }),
  'new.json': json({ blocks: [heading('tides', 2, 'Tides'), para('turn', 'Tides turn twice a day, at about six and six.'), para('moon', 'The moon sets their height.')] }),
  'prices.json': json({ title: 'Prices', blocks: [para('shop', 'What the shop sells.'), { id: 'prices', type: 'table', cols: [{}, { type: 'num' }], head: [words('Item'), words('Price')], rows: [[words('Rope'), words('12')], [words('Anchor'), words('140')], [words('Buoy'), words('9.5')]] }] }),
  'papers/intro.json': json({ blocks: [{ type: 'paragraph', content: [...words('As in '), { type: 'code', value: '[@knuth1984]' }] }] }),
  'papers/method.json': json({ blocks: [{ type: 'paragraph', content: [{ type: 'code', value: '[@knuth1984; @lamprt1994]' }] }] }),
  'refs.json': json({ title: 'References', blocks: ['knuth1984', 'lamport1994', 'unused2001'].map((id) => para(id, id)) }),
  'ops.json': json([{ op: 'patch-block', id: 'north', patch: { content: words('Tie up at the south pier.') } }]),
  'intro.json': json({ title: 'Intro', blocks: [heading('intro', 2, 'Intro'), para('hello', 'Welcome aboard.')] }),
  'usage.json': json({ blocks: [heading('usage', 2, 'Usage'), para('run', 'Run check before you sail.')] }),
  'faq.csv': 'question,answer\nHow do I book a berth?,Use the [booking page](https://example.com/berths).\nWhen is the fuel dock open?,Weekdays 8 to 18.\n',
  'words.txt': '# words the harbour docs may use\nharbour\nthe\ntides\n',
  'guide/setup.json': json({ title: 'Setup', blocks: [para('setup', 'Install the CLI.')] }),
  'content/guide.json': json(GUIDE),
  'content/notes.json': json(CONTENT_NOTES),
  'content/tides.json': json(TIDES),
  'docs/guide.json': json(GUIDE),
  'docs/notes.json': json(NOTES),
  'notes/todo.json': json({ blocks: [heading('week', 2, 'This week'), TODO] }),
  'posts/welcome.json': json({ title: 'Welcome aboard', meta: { date: '2026-11-02' }, blocks: [para('hello', 'The harbour opens for the season.')] }),
  'posts/winter.json': json({ title: 'Winter berths', meta: { date: '2026-11-20' }, blocks: [para('winter', 'Winter berths are open for booking.')] }),
};

/** The first `$ npx portable-doc ...` line of a command's README section, as { line, argv }, or { why } when it cannot run. */
export function exampleOf(command) {
  if (Object.hasOwn(NO_RUN, command.name)) return { why: NO_RUN[command.name] };
  const line = /^\$ (?:npx )?portable-doc (.+)$/m.exec(command.readme)?.[1]?.trim();
  if (!line) return { why: 'its README section shows no command line to run' };
  const argv = [];
  for (const [, single, double, bare] of line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)) {
    if (bare !== undefined && /[|<>;&$`*?]/.test(bare)) return { why: 'its example needs a shell' };
    argv.push(single ?? double ?? bare);
  }
  return { line, argv };
}

/** Run `argv` through the CLI's main() in a fresh sample folder: { output, code }, the folder's own path shown as ".". */
export async function runExample(argv) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-cli-example-'));
  const was = process.cwd();
  const env = { NO_COLOR: process.env.NO_COLOR, PORTABLE_DOC_WEBHOOK: process.env.PORTABLE_DOC_WEBHOOK };
  let output = '';
  try {
    for (const [file, text] of Object.entries(SAMPLE)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    process.chdir(dir);
    process.env.NO_COLOR = '1';
    delete process.env.PORTABLE_DOC_WEBHOOK;
    const write = (text) => { output += text; };
    const refuse = () => Promise.reject(new Error('no network while the docs site builds'));
    const code = await withSiteClock(() => main(argv, { stdout: write, stderr: write, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false, fetch: refuse }));
    for (const own of new Set([fs.realpathSync(dir), dir])) output = output.split(own).join('.');
    return { output: output.replace(/\n+$/, ''), code };
  } finally {
    process.chdir(was);
    for (const [key, value] of Object.entries(env)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** `text` cut at MAX_LINES lines, with a note saying how many were cut. */
export function cut(text) {
  const lines = String(text).split('\n');
  return lines.length > MAX_LINES ? `${lines.slice(0, MAX_LINES).join('\n')}\n… (${lines.length - MAX_LINES} more lines cut)` : lines.join('\n');
}

/** What the page shows for one run: the command line, then its output cut, then its exit code when not 0. */
export const shownRun = (line, { output, code }) => `$ portable-doc ${line}\n${cut(output || '(no output)')}${code === 0 ? '' : `\n(exit ${code})`}`;

/** The page part for one command: its run, or why it has none. */
export function runHtml(name, example, run) {
  const id = `run-${escapeHtml(name)}`;
  if (example.why) return `<div class="cli-run" id="${id}"><p class="cli-no-run">Usage only: no output is shown here, as ${escapeHtml(example.why)}.</p></div>`;
  return `<div class="cli-run" id="${id}"><p>Run when this site was built, in a sample folder:</p><pre class="source cli-output"><code>${escapeHtml(shownRun(example.line, run))}</code></pre></div>`;
}

/** [{ name, title, html }] for every command, in usage order. */
export async function cliRuns() {
  const rows = [];
  for (const command of (await loadCommands()).values()) {
    const example = exampleOf(command);
    let run;
    if (!example.why) {
      try {
        run = await runExample(example.argv);
      } catch (error) {
        throw new Error(`commands/${command.name}.js: its example "${example.line}" threw: ${error?.message ?? String(error)}`, { cause: error });
      }
    }
    rows.push({ name: command.name, title: command.readme.split('\n')[0].slice(3).trim(), html: runHtml(command.name, example, run) });
  }
  return rows;
}

/** The rendered README `html` with each row's part put right under its command's heading. Throws naming a command with no heading. */
export function insertRuns(html, rows) {
  let out = html;
  for (const row of rows) {
    const title = escapeHtml(row.title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const found = new RegExp(`<h3 id="[^"]+">${title}<a class="anchor"[^>]*>#</a></h3>`).exec(out);
    if (!found) throw new Error(`packages/cli/README.md: no "## ${row.title}" heading to put the ${row.name} example under`);
    const at = found.index + found[0].length;
    out = out.slice(0, at) + row.html + out.slice(at);
  }
  return out;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.stdout.write(JSON.stringify(await cliRuns()));
  } catch (error) {
    process.stderr.write(`${String(error?.message ?? error).split('\n')[0]}\n`);
    process.exitCode = 1;
  }
}

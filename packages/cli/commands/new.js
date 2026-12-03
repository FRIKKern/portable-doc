// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc, one of each common block, to try the other commands on,
// or with --template a starter shaped for one job (a team's own from portable-doc.json's templates folder,
// team-templates.js, then the built-ins, templates.js), or with --from an existing doc's
// headings with empty sections (skeleton.js), or with --like its outline, toc, callouts and checklists (like.js).

import fs from 'node:fs';
import path from 'node:path';
import { UsageError, closest, jsonText, load, parseArgs, writeWords } from '../shared.js';
import { like } from '../like.js';
import { skeleton } from '../skeleton.js';
import { TEMPLATES } from '../templates.js';
import { NAME, fromTemplateFile } from '../template-file.js';
import { allTemplatesList, teamTemplates, tooBig } from '../team-templates.js';
import { shown } from '../words.js';

export const order = 1.2;
export const synopsis = '[file] [--title T] [--template NAME [--set name=value]...] [--list] [--force]';
export const summary = 'write a starter doc that validates, to try the other commands on';
export const usage = `Usage: portable-doc new [file] [--title T] [--template ${[...Object.keys(TEMPLATES), 'list'].join('|')} | --from DOC | --like DOC [--keep-text]] [--force]
       portable-doc new --list

Writes a small doc, { "title", "blocks" } with a heading, a paragraph, a list and a
callout, to the file, or to stdout for no file or "-". The doc passes validate.
  --title <T>          the doc's title and its heading (default "Untitled")
  --template <NAME>    a starter shaped for the job: NAME.json in the folder
                       portable-doc.json's "templates" names, else a built-in:
                       guide, changelog or meeting; "list" is --list; a value
                       ending .json or holding a / is a template file; in a team
                       or file template {{title}} and {{date}} (today, YYYY-MM-DD)
                       are filled and the doc must validate
  --set <name=value>   with --template: fill each {{name}} in a team or file
                       template with value, as text; give it once per name; a
                       {{name}} left unfilled is a usage error naming it
  --keep-placeholders  with --template: keep each unfilled {{name}} as written
  --list               print every template name, where it comes from (its file,
                       or built-in), its meta.description or first heading, and
                       the names it needs from --set
  --from <DOC>         copy DOC's headings (level and text, not ids), each with one
                       empty paragraph to fill in; keeps DOC's title unless --title
  --like <DOC>         start from DOC's shape: each heading (level and text), each toc,
                       each callout and checklist with placeholder words, every other
                       block left out, every block a new id (headings a slug, as ids
                       gives); DOC's title unless --title, which also replaces a
                       heading reading DOC's title
  --keep-text          with --like: keep paragraphs, and callout and checklist words
  --force              overwrite the file when it exists
Exit: 0 written, 2 usage error, unknown template (with the closest name), a template
file that cannot be read, is over 32 MiB, has a {{name}} no --set fills (without
--keep-placeholders) or does not validate once filled, a templates
folder that cannot be read or holds over 200 templates, a --from or
--like doc that cannot be read or has no headings, the file exists (without --force) or
cannot be written.`;

export const flags = { '--title': 'title=', '--template': 'template=', '--from': 'from=', '--like': 'like=', '--keep-text': 'keepText', '--set': 'set=', '--keep-placeholders': 'keep', '--list': 'list', '--force': 'force' };

/** `args` with each --set name=value taken out: { args, set }, set an object of name → value. */
function takeSets(args) {
  const rest = [];
  const set = new Map();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return { args: rest.concat(args.slice(i)), set: Object.fromEntries(set) };
    if (arg !== '--set' && !arg.startsWith('--set=')) {
      rest.push(arg);
      continue;
    }
    const pair = arg === '--set' ? args[++i] : arg.slice('--set='.length);
    const eq = pair === undefined ? -1 : pair.indexOf('=');
    const name = eq === -1 ? '' : pair.slice(0, eq);
    if (!NAME.test(name)) throw new UsageError(`--set needs name=value, a name of letters, digits, _ or -${pair === undefined ? '' : `, got ${shown(pair)}`}`);
    if (name === 'title') throw new UsageError('give the title with --title, not --set title=');
    if (set.has(name)) throw new UsageError(`--set ${shown(name)} given twice`);
    set.set(name, pair.slice(eq + 1));
  }
  return { args: rest, set: Object.fromEntries(set) };
}

const text = (value) => [{ type: 'text', value }];

/** The starter doc, titled `title`. */
export function starter(title = 'Untitled') {
  return {
    title,
    blocks: [
      { type: 'heading', level: 1, content: text(title) },
      { type: 'paragraph', content: text('A PortableDoc is JSON: a title and a list of blocks. Edit this file, then preview it.') },
      { type: 'list', ordered: false, items: [text('validate checks it'), text('render prints it as html, markdown or text'), text('preview serves it and reloads as you save')] },
      { type: 'callout', tone: 'info', content: text('Run portable-doc types to see every block type.') },
    ],
  };
}

/** The template `name` (a file, a team's own, or built-in), titled `title`, its {{name}}s filled from `fill`: { doc }, { error }, or a UsageError. */
function shaped(name, title = 'Untitled', fill = {}) {
  const filled = (file) => {
    const made = fromTemplateFile(file, { title, ...fill });
    if (!made.missing) return made;
    const flags = made.missing.map((word) => `--set ${word}=VALUE`).join(' ');
    throw new UsageError(`template ${shown(name)} needs ${made.missing.map((word) => `{{${word}}}`).join(', ')}; give ${flags}, or --keep-placeholders`);
  };
  if (name.endsWith('.json') || /[/\\]/.test(name)) return filled(name);
  const team = teamTemplates();
  if (team.error) return team;
  const file = team.templates.get(name);
  if (file !== undefined) return tooBig(file) ? { error: tooBig(file) } : filled(path.relative(process.cwd(), file));
  if (Object.hasOwn(TEMPLATES, name)) return { doc: TEMPLATES[name].make(title) };
  const near = closest(name, [...team.templates.keys(), ...Object.keys(TEMPLATES)]);
  throw new UsageError(`unknown template ${shown(name)}${near === undefined ? '' : `\nDid you mean ${near}?`}`);
}

export async function run(args, io) {
  const taken = takeSets(args);
  const { files, opts } = parseArgs(flags, taken.args);
  if ((Object.keys(taken.set).length || opts.keep) && opts.template === undefined) throw new UsageError('--set and --keep-placeholders are for --template');
  if (files.length > 1) throw new UsageError('new takes one file');
  if (opts.from !== undefined && opts.template !== undefined) throw new UsageError('give --from or --template, not both');
  if (opts.like !== undefined && (opts.from !== undefined || opts.template !== undefined)) throw new UsageError('give --like, --from or --template, one of them');
  if (opts.keepText && opts.like === undefined) throw new UsageError('--keep-text is for --like');
  if (opts.list && (files.length || opts.title !== undefined || opts.template !== undefined || opts.from !== undefined || opts.like !== undefined || opts.force)) throw new UsageError('--list takes nothing else');
  if (opts.list || opts.template === 'list') {
    const team = teamTemplates();
    if (team.error) return io.stderr(`${team.error}\n`), 2;
    return io.stdout(allTemplatesList(team.templates)), 0;
  }
  const output = files[0] === '-' ? undefined : files[0];
  let made;
  if (opts.like !== undefined) {
    const input = await load(opts.like, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    made = like(input.doc, { title: opts.title, keepText: opts.keepText === true });
    if (made === null) return io.stderr(`${input.name}: no headings to copy; --like keeps a doc's headings, toc, callouts and checklists\n`), 2;
  } else if (opts.from !== undefined) {
    const input = await load(opts.from, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    made = skeleton(input.doc, opts.title);
    if (made === null) return io.stderr(`${input.name}: no headings to copy; --from keeps a doc's headings and empties their sections\n`), 2;
  } else if (opts.template === undefined) made = starter(opts.title);
  else {
    const shape = shaped(opts.template, opts.title, { set: taken.set, keep: opts.keep === true });
    if (shape.error) return io.stderr(`${shape.error}\n`), 2;
    made = shape.doc;
  }
  const doc = jsonText(made);
  if (output === undefined) return io.stdout(doc), 0;
  try {
    fs.writeFileSync(output, doc, { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${shown(output)}: already exists; give --force to overwrite it\n`), 2;
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return 0;
}

export const readme = `## New

\`\`\`console
$ npx portable-doc new my-doc.json --title "My doc"
\`\`\`

Writes a small doc to start from: \`{ "title", "blocks" }\` with a heading, a
paragraph, a list and a callout. It passes \`validate\`. With no file, or \`-\`,
it prints the doc. It refuses a file that exists, naming it and exiting 2, unless
\`--force\` is given.

\`\`\`console
$ npx portable-doc new notes.json --template meeting --title "Weekly"
\`\`\`

\`--template\` writes a starter shaped for the job instead: \`guide\` (intro,
contents, two sections with steps and a code block), \`changelog\` (a heading per
version with added and fixed lists) or \`meeting\` (date, attendees, agenda,
decisions and actions to check off). \`--template list\` prints the names. An
unknown name exits 2 with the closest one.

\`\`\`console
$ npx portable-doc new notes.json --template templates/meeting.json --title "Weekly sync"
\`\`\`

A \`--template\` value ending \`.json\` or holding a \`/\` is a template file a
team keeps itself: a doc whose strings may hold \`{{title}}\` and \`{{date}}\`
(today, \`YYYY-MM-DD\`), each filled. The filled doc must pass \`validate\`, or
the first error is printed, nothing is written and it exits 2; so does a file
that cannot be read.

A template may ask for more than a title: a runbook's \`{{service}}\` or
\`{{owner}}\`. \`--set service=billing --set owner=ada\`, once per name, fills
each, with the value as text, never read as JSON or Markdown. A \`{{name}}\` no
\`--set\` fills is a usage error naming each one and the template, and nothing
is written, unless \`--keep-placeholders\` keeps them as written. \`--list\`
shows the names a team template needs from \`--set\`.

\`\`\`console
$ npx portable-doc new failover.json --template runbook --title "DB failover"
\`\`\`

A team with page shapes of its own (a runbook, an RFC, a postmortem) keeps
them in one folder and names it in \`portable-doc.json\`, from that file's
folder: \`{ "templates": "templates" }\`. Then \`--template runbook\` uses
\`templates/runbook.json\`, filled and checked as a template file is; a team's
name wins over a built-in one. \`--list\` prints every name with where it
comes from, its file or \`built-in\`, and its \`meta.description\` or first
heading. An unknown name exits 2 with the closest one, a team's own too. A
folder that cannot be read or holds over 200 templates, or a template over 32
MiB, exits 2 naming it.

\`\`\`console
$ npx portable-doc new release-2.json --from release-1.json --title "Release 2"
\`\`\`

\`--from\` starts from an existing doc's shape instead: each of its headings,
nested ones too, in order, with its level and text but not its id, and under
each one paragraph, \`Write this section.\`. The title is the source's unless
\`--title\` is given; meta is not copied. The result passes \`validate\`. A
source with no headings exits 2 and says so; \`--from\` with \`--template\` is
a usage error.

\`\`\`console
$ npx portable-doc new release-2.json --like release-1.json --title "Release 2"
\`\`\`

\`--like\` starts from a page shape a team writes again and again (a runbook,
an RFC, a release note) with no template to keep: each of the source's
headings at its level with its text, each \`toc\` block, and each callout and
checklist with placeholder words (\`Write this note.\`, one open \`Write this
step.\` per item). Every other block is left out, and every block gets a new
id, headings a slug of their text as \`ids\` gives. The title is the source's
unless \`--title\` is given, which also replaces a heading reading the
source's title. \`--keep-text\` keeps paragraphs, and callout and checklist
words, as a starting point. The result passes \`validate\`, and its
placeholders are words, so \`lint\` finds no empty paragraph. A source with no
headings exits 2; \`--like\` with \`--from\` or \`--template\` is a usage error.`;

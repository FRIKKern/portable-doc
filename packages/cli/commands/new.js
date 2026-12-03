// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc, one of each common block, to try the other commands on,
// or with --template a starter shaped for one job (a team's own, team-templates.js, or templates.js), or with --from an existing doc's
// headings with empty sections (skeleton.js), or with --like its outline, toc, callouts and checklists (like.js).

import fs from 'node:fs';
import { UsageError, jsonText, load, parseArgs, writeWords } from '../shared.js';
import { readConfig } from '../config.js';
import { like } from '../like.js';
import { skeleton } from '../skeleton.js';
import { TEMPLATES } from '../templates.js';
import { fromTemplateFile } from '../template-file.js';
import { listTemplates, MAX_TEMPLATES, namedTemplate, teamTemplates } from '../team-templates.js';
import { shown } from '../words.js';

export const order = 1.2;
export const synopsis = '[file] [--title T] [--force]';
export const summary = 'write a starter doc that validates, to try the other commands on';
export const usage = `Usage: portable-doc new [file] [--title T] [--template ${[...Object.keys(TEMPLATES), 'list'].join('|')} | --list | --from DOC | --like DOC [--keep-text]] [--force]

Writes a small doc, { "title", "blocks" } with a heading, a paragraph, a list and a
callout, to the file, or to stdout for no file or "-". The doc passes validate.
  --title <T>          the doc's title and its heading (default "Untitled")
  --template <NAME>    a starter shaped for the job: NAME.json in the folder
                       "templates" in portable-doc.json names, else a built-in:
                       guide, changelog or meeting; "list" is --list; a value
                       ending .json or holding a / is a template file. A team
                       template or file has its {{title}} and {{date}} (today,
                       YYYY-MM-DD) filled, and it must validate
  --list               print every template's name, where it comes from (the
                       team's folder or built-in) and its meta.description, else
                       its first heading; the team's hide a built-in of one name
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
file that cannot be read or does not validate once filled, a templates folder that
cannot be read or holds over ${MAX_TEMPLATES} templates, a --from or
--like doc that cannot be read or has no headings, the file exists (without --force) or
cannot be written.`;

export const flags = { '--title': 'title=', '--template': 'template=', '--list': 'list', '--from': 'from=', '--like': 'like=', '--keep-text': 'keepText', '--force': 'force' };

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

/** The template `name` (or file), titled `title`: { doc }, { error }, or a UsageError naming the closest template. */
function shaped(name, title = 'Untitled') {
  if (name.endsWith('.json') || /[/\\]/.test(name)) return fromTemplateFile(name, { title });
  return namedTemplate(name, teamTemplates(readConfig()), title);
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('new takes one file');
  if (opts.from !== undefined && opts.template !== undefined) throw new UsageError('give --from or --template, not both');
  if (opts.like !== undefined && (opts.from !== undefined || opts.template !== undefined)) throw new UsageError('give --like, --from or --template, one of them');
  if (opts.keepText && opts.like === undefined) throw new UsageError('--keep-text is for --like');
  if (opts.list && (opts.template ?? 'list') !== 'list') throw new UsageError('give --list or --template, not both');
  if (opts.list && (opts.from !== undefined || opts.like !== undefined)) throw new UsageError('--list takes no --from or --like');
  if (opts.list || opts.template === 'list') return io.stdout(listTemplates(teamTemplates(readConfig()))), 0;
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
    const shape = shaped(opts.template, opts.title);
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
decisions and actions to check off). An unknown name exits 2 with the closest one.

\`\`\`console
$ npx portable-doc new --list
\`\`\`

A team with its own page shapes (a runbook, an RFC, a postmortem) keeps them in
a folder and names it in \`portable-doc.json\`, from that file's folder:
\`{ "templates": "templates" }\`. Then \`--template runbook --title "DB failover"\` uses
\`templates/runbook.json\`, filled as a template file is (below), before any
built-in of that name; an unknown name exits 2 with the closest of both kinds.
\`--list\` (or \`--template list\`) prints every name, where it comes from (the
file, or \`built-in\`) and its \`meta.description\`, else its first heading. The
folder may hold at most 200 templates; one that cannot be read, or holds more,
exits 2.

\`\`\`console
$ npx portable-doc new notes.json --template templates/meeting.json --title "Weekly sync"
\`\`\`

A \`--template\` value ending \`.json\` or holding a \`/\` is a template file a
team keeps itself: a doc whose strings may hold \`{{title}}\` and \`{{date}}\`
(today, \`YYYY-MM-DD\`), each filled. The filled doc must pass \`validate\`, or
the first error is printed, nothing is written and it exits 2; so does a file
that cannot be read.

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

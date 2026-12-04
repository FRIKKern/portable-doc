// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc, one of each common block, to try the other commands on,
// or with --template a starter shaped for one job (a team's own from portable-doc.json's templates folder,
// team-templates.js, then the built-ins, templates.js), or with --from an existing doc's
// headings with empty sections (skeleton.js), or with --like its outline, toc, callouts and checklists (like.js).
// --set name=value fills a template's {{name}}s (templates.js fillTemplate). --daily writes the day's note
// into a journal folder, linking the latest earlier note and carrying its open checklist items (daily.js).
// --save-template NAME --from DOC turns a doc into a team template in the templates folder (save-template.js).

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { UsageError, closest, errorLine, jsonText, load, parseArgs, parseDoc, readUtf8, readWords, writeWords } from '../shared.js';
import { readConfig } from '../config.js';
import { placeholderValues, savedLine, toTemplate } from '../save-template.js';
import { NOTE, dailyStarter, dailyTitle, openItems, previousDay, withPrevious } from '../daily.js';
import { isDay } from './tasks.js';
import { like } from '../like.js';
import { skeleton } from '../skeleton.js';
import { PLACEHOLDER_NAME, TEMPLATES, fillTemplate } from '../templates.js';
import { fromTemplateFile, today } from '../template-file.js';
import { allTemplatesList, relative, teamTemplates, tooBig } from '../team-templates.js';
import { shown } from '../words.js';

export const order = 1.2;
export const synopsis = '[file] [--title T] [--template NAME] [--list] [--force]';
export const summary = 'write a starter doc that validates, to try the other commands on';
export const usage = `Usage: portable-doc new [file] [--title T] [--template ${[...Object.keys(TEMPLATES), 'list'].join('|')} | --from DOC | --like DOC [--keep-text]]
                          [--set NAME=VALUE]... [--keep-placeholders] [--force]
       portable-doc new --list
       portable-doc new --daily [--date <day>] [--dir <folder>] [--title T] [--no-carry]

Writes a small doc, { "title", "blocks" } with a heading, a paragraph, a list and a
callout, to the file, or to stdout for no file or "-". The doc passes validate.
  --title <T>          the doc's title and its heading (default "Untitled"); with
                       --daily, its {{date}} and {{weekday}} are filled (default
                       "{{date}}")
  --template <NAME>    a starter shaped for the job: NAME.json in the folder
                       portable-doc.json's "templates" names, else a built-in:
                       guide, changelog or meeting; "list" is --list; a value
                       ending .json or holding a / is a template file; in a team
                       or file template {{title}} and {{date}} (today, YYYY-MM-DD)
                       are filled and the doc must validate
  --set <NAME=VALUE>   fill each {{NAME}} in the template (or --like doc) with VALUE,
                       as text; give it once per name; it wins over --title and
                       today's date; a template {{NAME}} left unfilled is a usage
                       error naming it
  --keep-placeholders  leave unfilled {{NAME}}s in the doc instead
  --list               print every template name, where it comes from (its file,
                       or built-in) and its meta.description or first heading,
                       then the names a team template needs from --set
  --from <DOC>         copy DOC's headings (level and text, not ids), each with one
                       empty paragraph to fill in; keeps DOC's title unless --title
  --like <DOC>         start from DOC's shape: each heading (level and text), each toc,
                       each callout and checklist with placeholder words, every other
                       block left out, every block a new id (headings a slug, as ids
                       gives); DOC's title unless --title, which also replaces a
                       heading reading DOC's title
  --keep-text          with --like: keep paragraphs, and callout and checklist words
  --force              overwrite the file when it exists
  --daily              write the day's note, YYYY-MM-DD.json, into the journal folder
                       (portable-doc.json's "journal", else journal) from daily.json
                       in the templates folder, else a built-in with Notes and Tasks
                       headings; it links the latest earlier note there and copies
                       that note's open checklist items under Tasks, after a
                       "Carried from" line; prints the note's path; a note that
                       exists is never overwritten, only its path printed
  --date <day>         with --daily: the day, YYYY-MM-DD (default today, local time)
  --dir <folder>       with --daily: the journal folder, winning over portable-doc.json's
  --no-carry           with --daily: copy no open items
  --save-template <NAME>
                       with --from DOC (and only --keep-words, --placeholders and
                       --force): save DOC as NAME.json in the templates folder
                       portable-doc.json names, for --template NAME: headings kept,
                       every other block's words a hint ([Write the problem here]
                       when meta.lang is en, else empty), block ids, meta.date,
                       meta.author and checked marks removed; prints one line of
                       what was kept and removed; an existing template only with --force
  --keep-words         with --save-template: keep the blocks' words
  --placeholders <a,b> with --save-template: write {{a}} where the title (for title)
                       or meta.a appeared, in the title, meta and headings
Exit: 0 written (or the day's note exists), 2 usage error, unknown template (with the
closest name), a template {{NAME}} no --set fills, a doc --set leaves failing validate, a template
file that cannot be read, is over 32 MiB or does not validate once filled, a templates
folder that cannot be read or holds over 200 templates, a --from or
--like doc that cannot be read or has no headings, the file exists (without --force) or
cannot be written, a previous note that cannot be read (give --no-carry), --save-template with
no templates folder set, a placeholder the doc has no value for, or a template that exists (without --force).`;

export const flags = {
  '--title': 'title=', '--template': 'template=', '--from': 'from=', '--like': 'like=', '--keep-text': 'keepText', '--list': 'list', '--force': 'force',
  '--set': 'set=', '--keep-placeholders': 'keepPlaceholders', '--daily': 'daily', '--date': 'date=', '--dir': 'dir=', '--no-carry': 'noCarry',
  '--save-template': 'saveTemplate=', '--keep-words': 'keepWords', '--placeholders': 'placeholders=',
};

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

/** The template `name` (a file, a team's own, or built-in), titled `title`, `set` filled: { doc, missing }, { error }, or a UsageError naming the closest template. */
function shaped(name, title = 'Untitled', set = {}) {
  if (name.endsWith('.json') || /[/\\]/.test(name)) return fromTemplateFile(name, { title, set });
  const team = teamTemplates();
  if (team.error) return team;
  const file = team.templates.get(name);
  if (file !== undefined) return tooBig(file) ? { error: tooBig(file) } : fromTemplateFile(path.relative(process.cwd(), file), { title, set });
  if (Object.hasOwn(TEMPLATES, name)) return fillTemplate(TEMPLATES[name].make(title), set);
  const near = closest(name, [...team.templates.keys(), ...Object.keys(TEMPLATES)]);
  throw new UsageError(`unknown template ${shown(name)}${near === undefined ? '' : `\nDid you mean ${near}?`}`);
}

// Each --set, which may be given once per name, out of the arguments as { name: value }; the rest as they
// were. It stays in flags only so a near miss such as --sett is named.
function takeSets(args) {
  const sets = new Map();
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') return { sets, rest: [...rest, ...args.slice(i)] };
    if (a !== '--set' && !a.startsWith('--set=')) {
      rest.push(a);
      continue;
    }
    const pair = a === '--set' ? args[++i] : a.slice('--set='.length);
    const eq = pair?.indexOf('=') ?? -1;
    const name = eq > 0 ? pair.slice(0, eq) : '';
    if (!PLACEHOLDER_NAME.test(name)) throw new UsageError(`--set needs NAME=VALUE, NAME a letter or _ then letters, digits, _ or -; got ${shown(pair ?? '')}`);
    if (sets.has(name)) throw new UsageError(`--set ${name} given twice`);
    sets.set(name, pair.slice(eq + 1));
  }
  return { sets, rest };
}

/** The made doc with `sets` filled, `label` naming it: the doc, or a UsageError naming each {{name}} left; { error } when it no longer validates. */
function filledDoc({ doc, missing }, { keep, label }) {
  if (missing.length && !keep) {
    throw new UsageError(`${label} needs ${missing.map((n) => `{{${n}}}`).join(', ')}: give ${missing.map((n) => `--set ${n}=VALUE`).join(' ')}, or --keep-placeholders`);
  }
  const result = validate(doc);
  return result.ok ? { doc } : { error: `${errorLine(label, result.errors[0])}\n${label}: the filled doc does not pass validate; nothing written` };
}

/** The journal note's daily template, titled `title` for `day`: the templates folder's daily.json, else the built-in one; { doc } or { error }. */
function dailyTemplate(title, day) {
  const team = teamTemplates();
  if (team.error) return team;
  const file = team.templates.get('daily');
  if (file === undefined) return { doc: dailyStarter(title) };
  if (tooBig(file)) return { error: tooBig(file) };
  const shape = fromTemplateFile(path.relative(process.cwd(), file), { title, date: day });
  return shape.error ? shape : filledDoc(shape, { keep: false, label: 'template "daily"' });
}

/** new --daily: the day's note into the journal folder, its path printed; one that exists is left as it is. */
function daily(opts, io) {
  const day = opts.date ?? today();
  if (!isDay(day)) throw new UsageError(`--date takes a day as YYYY-MM-DD, not ${shown(day)}`);
  const folder = opts.dir ?? readConfig()?.journal ?? 'journal';
  const file = path.join(folder, `${day}.json`);
  if (fs.existsSync(file)) return io.stdout(`${relative(file)}\n`), 0;
  const shape = dailyTemplate(dailyTitle(opts.title ?? '{{date}}', day), day);
  if (shape.error) return io.stderr(`${shape.error}\n`), 2;
  let names = [];
  try {
    names = fs.readdirSync(folder).filter((name) => NOTE.test(name));
  } catch (error) {
    if (error?.code !== 'ENOENT') return io.stderr(`${relative(folder)}: cannot read the journal folder: ${readWords(error)}\n`), 2;
  }
  const previous = previousDay(names, day);
  let carried = [];
  if (previous !== undefined && !opts.noCarry) {
    const from = path.join(folder, `${previous}.json`);
    let parsed;
    try {
      parsed = parseDoc(relative(from), readUtf8(from).replace(/^\uFEFF/, ''));
    } catch (error) {
      parsed = { failure: { message: `cannot read: ${readWords(error)}` } };
    }
    if (parsed.failure) return io.stderr(`${relative(from)}: ${parsed.failure.message}\n${relative(from)}: the open items cannot be carried; give --no-carry to write the note without them\n`), 2;
    carried = openItems(parsed.doc);
  }
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, jsonText(withPrevious(shape.doc, previous, carried)), { flag: 'wx' });
  } catch (error) {
    if (error?.code !== 'EEXIST') return io.stderr(`${relative(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return io.stdout(`${relative(file)}\n`), 0;
}

/** new --save-template NAME --from DOC: DOC as a team template, NAME.json in the templates folder. */
async function saveTemplate(name, opts, io) {
  if (!PLACEHOLDER_NAME.test(name) || name === 'list') throw new UsageError(`--save-template takes a name of letters, digits, _ or -, not ${shown(name)}`);
  const folder = readConfig()?.templates;
  if (!folder) throw new UsageError('--save-template needs a templates folder: set "templates" in portable-doc.json');
  const names = opts.placeholders === undefined ? [] : opts.placeholders.split(',').map((n) => n.trim());
  const bad = names.find((n) => !PLACEHOLDER_NAME.test(n));
  if (bad !== undefined) throw new UsageError(`--placeholders takes names split by commas, each a letter or _ then letters, digits, _ or -; got ${shown(bad)}`);
  const input = await load(opts.from, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const found = placeholderValues(input.doc, names);
  if (found.missing !== undefined) throw new UsageError(`--placeholders ${found.missing}: ${input.name} has no ${found.missing === 'title' ? 'title' : `meta.${found.missing}`} to replace`);
  const lang = input.doc?.meta?.lang;
  const made = toTemplate(input.doc, { keepWords: opts.keepWords === true, placeholders: found.values, english: typeof lang === 'string' && /^en(-|$)/i.test(lang) });
  const result = validate(made.doc);
  if (!result.ok) return io.stderr(`${errorLine(input.name, result.errors[0])}\n${input.name}: the template does not pass validate; nothing written\n`), 2;
  const file = path.join(folder, `${name}.json`);
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, jsonText(made.doc), { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${relative(file)}: the template already exists; give --force to overwrite it\n`), 2;
    return io.stderr(`${relative(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return io.stdout(savedLine(relative(file), made, { keepWords: opts.keepWords === true, names })), 0;
}

export async function run(args, io) {
  const taken = takeSets(args);
  const set = Object.fromEntries(taken.sets);
  const { files, opts } = parseArgs(flags, taken.rest);
  if ((opts.keepWords || opts.placeholders !== undefined) && opts.saveTemplate === undefined) throw new UsageError(`--${opts.keepWords ? 'keep-words' : 'placeholders'} is for --save-template`);
  if (opts.saveTemplate !== undefined) {
    if (opts.from === undefined) throw new UsageError('--save-template needs --from DOC, the doc to save as a template');
    if (files.length || taken.sets.size || opts.keepPlaceholders || opts.title !== undefined || opts.template !== undefined || opts.like !== undefined || opts.keepText || opts.list || opts.daily || opts.date !== undefined || opts.dir !== undefined || opts.noCarry) {
      throw new UsageError('--save-template takes only --from, --keep-words, --placeholders and --force');
    }
    return saveTemplate(opts.saveTemplate, opts, io);
  }
  const dailyOnly = ['date', 'dir', 'noCarry'].find((name) => opts[name] !== undefined);
  if (dailyOnly !== undefined && !opts.daily) throw new UsageError(`--${dailyOnly === 'noCarry' ? 'no-carry' : dailyOnly} is for --daily`);
  if (opts.daily) {
    if (files.length || taken.sets.size || opts.keepPlaceholders || opts.template !== undefined || opts.from !== undefined || opts.like !== undefined || opts.keepText || opts.list || opts.force) {
      throw new UsageError('--daily takes only --date, --dir, --title and --no-carry; it never overwrites a note');
    }
    return daily(opts, io);
  }
  if (files.length > 1) throw new UsageError('new takes one file');
  if (opts.from !== undefined && opts.template !== undefined) throw new UsageError('give --from or --template, not both');
  if (opts.like !== undefined && (opts.from !== undefined || opts.template !== undefined)) throw new UsageError('give --like, --from or --template, one of them');
  if (opts.keepText && opts.like === undefined) throw new UsageError('--keep-text is for --like');
  if (opts.list && (files.length || taken.sets.size || opts.keepPlaceholders || opts.title !== undefined || opts.template !== undefined || opts.from !== undefined || opts.like !== undefined || opts.force)) throw new UsageError('--list takes nothing else');
  if ((taken.sets.size || opts.keepPlaceholders) && opts.template === undefined && opts.like === undefined) throw new UsageError('--set and --keep-placeholders are for --template or --like');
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
    if (taken.sets.size) {
      const fill = filledDoc(fillTemplate(made, set), { keep: opts.keepPlaceholders, label: input.name });
      if (fill.error) return io.stderr(`${fill.error}\n`), 2;
      made = fill.doc;
    }
  } else if (opts.from !== undefined) {
    const input = await load(opts.from, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    made = skeleton(input.doc, opts.title);
    if (made === null) return io.stderr(`${input.name}: no headings to copy; --from keeps a doc's headings and empties their sections\n`), 2;
  } else if (opts.template === undefined) made = starter(opts.title);
  else {
    const shape = shaped(opts.template, opts.title, set);
    if (shape.error) return io.stderr(`${shape.error}\n`), 2;
    const fill = filledDoc(shape, { keep: opts.keepPlaceholders, label: `template ${shown(opts.template)}` });
    if (fill.error) return io.stderr(`${fill.error}\n`), 2;
    made = fill.doc;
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

A team or file template may ask for any \`{{name}}\`, such as \`{{service}}\`
or \`{{owner}}\`; \`--set name=value\`, once per name, fills each:
\`--template runbook --set service=billing --set owner=ada\`. A value is
put in as text, never read as JSON or Markdown, and \`--set\` wins over
\`--title\` and today's date. A name no \`--set\` fills is a usage error naming
each one and the template, and nothing is written, unless
\`--keep-placeholders\` leaves them in. \`--list\` shows the names each team
template needs (\`set: owner, service\`). \`--set\` also fills a \`--like\`
doc's \`{{name}}\`s, such as one kept by \`--keep-text\`. The filled doc must
pass \`validate\`.

\`--save-template rfc --from rfc-12.json\` turns a doc a team got right into
\`rfc.json\` in that templates folder, so the next one starts from its shape
without stray words or old ids: every heading kept with its words, every
other block kept as its type with its words a hint (\`[Write the problem
here]\`, from the heading above it, when \`meta.lang\` is \`en\`, else empty),
table cells emptied and checklist items unchecked. Block ids, \`meta.date\`
and \`meta.author\` are removed; links to other docs stay. \`--keep-words\`
keeps the words. \`--placeholders title,owner\` writes \`{{title}}\` where
the title appeared and \`{{owner}}\` where \`meta.owner\`'s value did, in the
title, meta and headings, for \`--set\` to fill. It prints one line of what it
kept and removed. With no templates folder set it is a usage error, and a
template that exists is kept unless \`--force\`.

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
headings exits 2; \`--like\` with \`--from\` or \`--template\` is a usage error.

\`\`\`console
$ npx portable-doc new --daily --date 2026-12-03
journal/2026-12-03.json
\`\`\`

\`--daily\` writes the day's note for a stand-up or a work log:
\`YYYY-MM-DD.json\` in the journal folder, the one \`portable-doc.json\`'s
\`"journal"\` names from its folder, or \`--dir\`, else \`journal\`, made when
missing. The day is \`--date\`, else today in local time. The note comes from
\`daily.json\` in the templates folder, filled as a team template is, else a
built-in one with Notes and Tasks headings; its title is \`--title\` with
\`{{date}}\` and \`{{weekday}}\` filled (\`--title "{{weekday}} {{date}}"\`), else
the date. It links the latest earlier note in the folder under its first
heading, and copies that note's open checklist items (as \`tasks\` reads them)
under its Tasks heading after a \`Carried from\` line; \`--no-carry\` copies none,
and a previous note that cannot be read exits 2. It prints the note's path. A
note for that day that exists is never overwritten: its path is printed and
it exits 0.`;

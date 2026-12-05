// SPDX-License-Identifier: Apache-2.0
// `portable-doc new`: write a small starter doc, one of each common block, to try the other commands on,
// or with --template a starter shaped for one job (a team's own from portable-doc.json's templates folder,
// team-templates.js, then the built-ins, templates.js), or with --from an existing doc's
// headings with empty sections (skeleton.js), or with --like its outline, toc, callouts and checklists (like.js).
// --set name=value fills a template's {{name}}s (templates.js fillTemplate). --daily writes the day's note
// into a journal folder, linking the latest earlier note and carrying its open checklist items (daily.js).
// --save-template NAME --from DOC saves a doc into the templates folder as a team template (save-template.js).
// --outline FILE builds a doc skeleton from an indented plain-text outline (outline-doc.js).
// --kind NAME builds one from a portable-doc.json kind's sections, in order (kind-starter.js).

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { UsageError, closest, errorLine, jsonText, load, number, parseArgs, parseDoc, readUtf8, readWords, writeWords } from '../shared.js';
import { readConfig } from '../config.js';
import { NOTE, dailyStarter, dailyTitle, openItems, previousDay, withPrevious } from '../daily.js';
import { isDay } from './tasks.js';
import { fromKind } from '../kind-starter.js';
import { like } from '../like.js';
import { MAX_OUTLINE_BYTES, fromOutline } from '../outline-doc.js';
import { skeleton } from '../skeleton.js';
import { PLACEHOLDER_NAME, TEMPLATES, fillTemplate } from '../templates.js';
import { fromTemplateFile, today } from '../template-file.js';
import { allTemplatesList, relative, teamTemplates, tooBig } from '../team-templates.js';
import { saveTemplate, summaryLine } from '../save-template.js';
import { shown } from '../words.js';

export const order = 1.2;
export const synopsis = '[file] [--title T] [--template NAME] [--list] [--force]';
export const summary = 'write a starter doc that validates, to try the other commands on';
export const usage = `Usage: portable-doc new [file] [--title T] [--template ${[...Object.keys(TEMPLATES), 'list'].join('|')} | --from DOC | --like DOC [--keep-text]]
                          [--set NAME=VALUE]... [--keep-placeholders] [--force]
                          [--outline FILE [--level N] [--hints] [--ids]]
                          [--kind NAME [--hints] [--required-only] [--template NAME]]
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
  --outline <file>     build the doc from a plain-text outline ("-" reads stdin): each
                       line a heading whose level is its indent (two spaces or one tab
                       a level), a "- " or "* " line an item of one list under the
                       heading above it, an empty paragraph under each heading with no
                       items; the first line is the title unless --title is given; an
                       indent that jumps a level is kept and noted on stderr as
                       heading-jump; at most 5,000 lines and 1 MB
  --level <N>          with --outline: the first level's heading level, 1 to 6 (default 2)
  --hints              with --outline: write "[Write about <heading>]" for each
                       empty paragraph; with --kind: "[Write the <heading> section]",
                       naming its minWords when the kind sets one
  --ids                with --outline: give each heading an id from its words, as ids does
  --kind <NAME>        build the doc from portable-doc.json's kind NAME: each of its
                       sections, in order, a heading at its level (default 2) with
                       its heading text and an empty paragraph, an optional one's
                       reading "[optional]"; meta.kind is NAME and the title
                       --title, else NAME, so the doc passes check's structure
                       presence and order rules (minWords is the writer's to meet);
                       with --template the template's blocks fill each section
                       whose heading (or an alias) it has; an unknown kind is a
                       usage error listing the kinds
  --required-only      with --kind: leave the optional sections out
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
                       with --from: save DOC as NAME.json in the templates folder
                       portable-doc.json names, for --template NAME: each heading
                       kept with its words, every other block kept as its type
                       with its words replaced by a hint ("[Write the problem
                       here]" under a Problem heading when meta.lang is en, else
                       nothing), block ids, meta.date, meta.author and checklist
                       ticks removed, links to other docs kept; prints one line
                       of what was kept and removed; an existing template needs
                       --force
  --keep-words         with --save-template: keep every block's words
  --placeholders <a,b> with --save-template: write {{a}} for the value of the title
                       (title) or meta.a, wherever it appears in the title, meta
                       and headings; a name the doc has no value for is a usage
                       error
Exit: 0 written (or the day's note exists), 2 usage error, unknown template (with the
closest name), --save-template with no templates folder set, a template {{NAME}} no --set fills, a doc --set leaves failing validate, a template
file that cannot be read, is over 32 MiB or does not validate once filled, a templates
folder that cannot be read or holds over 200 templates, a --from or
--like doc that cannot be read or has no headings, an outline that cannot be read, is empty,
is over 5,000 lines or 1 MB, or indents a heading past h6, the file exists (without --force) or
cannot be written, an unknown --kind or no kinds in portable-doc.json, a previous note that cannot be read (give --no-carry), a template --save-template would overwrite without --force.`;

export const flags = {
  '--title': 'title=', '--template': 'template=', '--from': 'from=', '--like': 'like=', '--keep-text': 'keepText', '--list': 'list', '--force': 'force',
  '--set': 'set=', '--keep-placeholders': 'keepPlaceholders', '--daily': 'daily', '--date': 'date=', '--dir': 'dir=', '--no-carry': 'noCarry',
  '--save-template': 'saveTemplate=', '--keep-words': 'keepWords', '--placeholders': 'placeholders=',
  '--outline': 'outline=', '--level': 'level=', '--hints': 'hints', '--ids': 'ids', '--kind': 'kind=', '--required-only': 'requiredOnly',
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
export function shaped(name, title = 'Untitled', set = {}) {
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
export function takeSets(args) {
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
export function filledDoc({ doc, missing }, { keep, label }) {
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

const TEMPLATE_NAME = /^[A-Za-z0-9_][\w-]*$/;

/** new --save-template: the --from doc as a team template in the templates folder, one summary line printed. */
async function saveAsTemplate(opts, io) {
  const name = opts.saveTemplate;
  if (!TEMPLATE_NAME.test(name)) throw new UsageError(`--save-template takes a name of letters, digits, _ and -, not ${shown(name)}`);
  if (opts.from === undefined) throw new UsageError('--save-template needs --from DOC, the doc to make the template from');
  const names = opts.placeholders === undefined ? [] : opts.placeholders.split(',').map((p) => p.trim());
  for (const p of names) if (!PLACEHOLDER_NAME.test(p)) throw new UsageError(`--placeholders takes names separated by commas, each a letter or _ then letters, digits, _ or -; got ${shown(p)}`);
  if (new Set(names).size !== names.length) throw new UsageError('--placeholders names a placeholder twice');
  const folder = readConfig()?.templates;
  if (!folder) throw new UsageError('--save-template needs a templates folder: set "templates" in portable-doc.json');
  const input = await load(opts.from, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const saved = saveTemplate(input.doc, { keepWords: opts.keepWords === true, placeholders: names });
  if (saved.missing !== undefined) throw new UsageError(`--placeholders ${saved.missing}: ${input.name} has no ${saved.missing === 'title' ? 'title' : `meta.${saved.missing}`} to replace`);
  const file = path.join(folder, `${name}.json`);
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(file, jsonText(saved.template), { flag: opts.force ? 'w' : 'wx' });
  } catch (error) {
    if (error?.code === 'EEXIST') return io.stderr(`${relative(file)}: the template already exists; give --force to overwrite it\n`), 2;
    return io.stderr(`${relative(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return io.stdout(`${summaryLine(relative(file), saved, opts.keepWords === true)}\n`), 0;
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

/** The --outline text, from `file` or stdin for "-": { name, text } or { name, error }. */
async function outlineText(file, io) {
  if (file === '-') {
    if (io.stdinIsTTY) throw new UsageError('--outline - reads the outline from stdin; pipe one in');
    return { name: '<stdin>', text: await io.readStdin() };
  }
  const name = shown(file);
  try {
    if (fs.statSync(file).size > MAX_OUTLINE_BYTES) return { name, error: 'is over 1 MB, the most an outline may be' };
    return { name, text: readUtf8(file) };
  } catch (error) {
    return { name, error: `cannot read: ${readWords(error)}` };
  }
}

export async function run(args, io) {
  const taken = takeSets(args);
  const set = Object.fromEntries(taken.sets);
  const { files, opts } = parseArgs(flags, taken.rest);
  if ((opts.keepWords || opts.placeholders !== undefined) && opts.saveTemplate === undefined) throw new UsageError(`--${opts.keepWords ? 'keep-words' : 'placeholders'} is for --save-template`);
  if (opts.saveTemplate !== undefined) {
    const other = ['title', 'template', 'like', 'keepText', 'list', 'keepPlaceholders', 'daily', 'date', 'dir', 'noCarry', 'outline', 'level', 'hints', 'ids', 'kind', 'requiredOnly'].some((k) => opts[k] !== undefined);
    if (files.length || taken.sets.size || other) throw new UsageError('--save-template takes only --from, --keep-words, --placeholders and --force; it writes into the templates folder');
    return saveAsTemplate(opts, io);
  }
  if (opts.requiredOnly && opts.kind === undefined) throw new UsageError('--required-only is for --kind');
  const outlineOnly = ['level', 'hints', 'ids'].find((name) => opts[name] !== undefined && !(name === 'hints' && opts.kind !== undefined));
  if (outlineOnly !== undefined && opts.outline === undefined) throw new UsageError(`--${outlineOnly} is for --outline`);
  const dailyOnly = ['date', 'dir', 'noCarry'].find((name) => opts[name] !== undefined);
  if (dailyOnly !== undefined && !opts.daily) throw new UsageError(`--${dailyOnly === 'noCarry' ? 'no-carry' : dailyOnly} is for --daily`);
  if (opts.daily) {
    if (files.length || taken.sets.size || opts.keepPlaceholders || opts.template !== undefined || opts.from !== undefined || opts.like !== undefined || opts.keepText || opts.list || opts.force || opts.outline !== undefined || opts.kind !== undefined) {
      throw new UsageError('--daily takes only --date, --dir, --title and --no-carry; it never overwrites a note');
    }
    return daily(opts, io);
  }
  if (files.length > 1) throw new UsageError('new takes one file');
  if (opts.outline !== undefined) {
    if (opts.from !== undefined || opts.like !== undefined || opts.template !== undefined || opts.list || taken.sets.size || opts.keepPlaceholders || opts.keepText) {
      throw new UsageError('--outline takes only --title, --level, --hints, --ids and --force');
    }
    opts.level = number('--level', opts.level, { max: 6, fallback: 2 });
  }
  if (opts.kind !== undefined && (opts.outline !== undefined || opts.from !== undefined || opts.like !== undefined || opts.list || opts.template === 'list')) {
    throw new UsageError('--kind takes only --title, --hints, --required-only, --template with its --set, and --force');
  }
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
  if (opts.kind !== undefined) {
    const kinds = readConfig()?.kinds;
    if (!kinds || !Object.keys(kinds).length) throw new UsageError(`--kind ${shown(opts.kind)}: portable-doc.json defines no kinds; set "kinds" with each kind's sections`);
    if (!Object.hasOwn(kinds, opts.kind)) {
      const near = closest(opts.kind, Object.keys(kinds));
      throw new UsageError(`unknown kind ${shown(opts.kind)}; the kinds: ${Object.keys(kinds).join(', ')}${near === undefined ? '' : `\nDid you mean ${near}?`}`);
    }
    let template;
    if (opts.template !== undefined) {
      const shape = shaped(opts.template, opts.title ?? opts.kind, set);
      if (shape.error) return io.stderr(`${shape.error}\n`), 2;
      const fill = filledDoc(shape, { keep: opts.keepPlaceholders, label: `template ${shown(opts.template)}` });
      if (fill.error) return io.stderr(`${fill.error}\n`), 2;
      template = fill.doc;
    }
    made = fromKind(kinds, opts.kind, { title: opts.title ?? opts.kind, hints: opts.hints === true, requiredOnly: opts.requiredOnly === true, template });
    const result = validate(made);
    if (!result.ok) return io.stderr(`${errorLine(`kind ${shown(opts.kind)}`, result.errors[0])}\nkind ${shown(opts.kind)}: the doc does not pass validate; nothing written\n`), 2;
  } else if (opts.like !== undefined) {
    const input = await load(opts.like, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    made = like(input.doc, { title: opts.title, keepText: opts.keepText === true });
    if (made === null) return io.stderr(`${input.name}: no headings to copy; --like keeps a doc's headings, toc, callouts and checklists\n`), 2;
    if (taken.sets.size) {
      const fill = filledDoc(fillTemplate(made, set), { keep: opts.keepPlaceholders, label: input.name });
      if (fill.error) return io.stderr(`${fill.error}\n`), 2;
      made = fill.doc;
    }
  } else if (opts.outline !== undefined) {
    const read = await outlineText(opts.outline, io);
    if (read.error) return io.stderr(`${read.name}: ${read.error}\n`), 2;
    const built = fromOutline(read.text, { title: opts.title, level: opts.level, hints: opts.hints === true, ids: opts.ids === true });
    if (built.error) return io.stderr(`${read.name}: ${built.error}\n`), 2;
    for (const note of built.notes) io.stderr(`${read.name}: ${note}\n`);
    const result = validate(built.doc);
    if (!result.ok) return io.stderr(`${errorLine(read.name, result.errors[0])}\n${read.name}: the outline does not make a valid doc; nothing written\n`), 2;
    made = built.doc;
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

A team's best runbook or RFC becomes its next template with
\`--save-template rfc --from docs/rfc-12.json\`: it writes \`rfc.json\` into the
templates folder \`portable-doc.json\` names (a usage error when none is set),
for \`--template rfc\`. Each heading keeps its words; every other block keeps its
type, its words replaced by a hint (\`[Write the problem here]\` under a
Problem heading when \`meta.lang\` is \`en\`, else nothing) unless
\`--keep-words\`; links to other docs stay. Block ids, \`meta.date\`,
\`meta.author\` and checklist ticks go. \`--placeholders title,owner\` writes
\`{{title}}\` and \`{{owner}}\` where the doc's title and \`meta.owner\` appear in
the title, meta and headings, for \`--set\` to fill. It prints one line of what
was kept and removed, and refuses a template that exists unless \`--force\`.

A plan kept as an indented outline in a note or a ticket becomes a doc with
\`--outline plan.txt\` (\`-\` reads stdin): each line a heading whose level is its
indent, two spaces or one tab a level, the first level \`--level\` (default 2);
a \`- \` or \`* \` line an item of one list under the heading above it; and under
each heading with no items an empty paragraph to write in, or with \`--hints\` a
\`[Write about <heading>]\` hint. The first line is the title unless \`--title\` is
given. \`--ids\` gives each heading an id from its words, as \`ids\` does. An indent
that jumps a level is kept and noted on stderr as \`heading-jump\`, lint's rule.
The doc must pass \`validate\` and is written as \`new\` writes, refusing a file
that exists. An outline over 5,000 lines or 1 MB, an empty one, or a heading
indented past h6 exits 2.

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

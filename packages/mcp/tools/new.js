// SPDX-License-Identifier: Apache-2.0
// The new MCP tool. tools.js lists this file as the tool new, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { starter } from '../../cli/commands/new.js';
import { like } from '../../cli/like.js';
import { closest } from '../../cli/shared.js';
import { validate } from '@portable-doc/validate';
import { PLACEHOLDER_NAME, TEMPLATES, fillTemplate } from '../../cli/templates.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';
import { clip } from '../../cli/doc-section.js';

export const order = 260;
export const help = 'start a doc from the guide, changelog or meeting starter, or shaped like a doc, titled';
export const flow = 'portable-doc new --template | --like ─► { doc }';
export const readme = '| `new` | `template?` (`guide`, `changelog`, `meeting` or `starter`, the default), `title?` (default `Untitled`), `date?` (`YYYY-MM-DD`) | `{ doc }`, the starter doc `portable-doc new --template <name> --title <title>` writes (`starter`: `portable-doc new --title <title>`), which passes `validate`; `date` fills the meeting\'s `YYYY-MM-DD` placeholder; an unknown template is `InvalidParams` naming the closest; `like?` (a doc) instead gives what `portable-doc new --like` writes: its headings at their levels, its `toc`, its callouts and checklists with placeholder words, every block a new id, its title unless `title` is given; `keep_text?` (default `false`) keeps paragraphs and callout and checklist words, as `--keep-text`; `like` with `template`, or a `like` doc with no headings, is `InvalidParams`; `set?` (`{ name: value }`, string values) fills each `{{name}}` in the doc as text, as `portable-doc new --set name=value` does, and a `{{name}}` it leaves unfilled, or a filled doc that fails `validate`, is `InvalidParams` naming it |';

const NAMES = ['starter', ...Object.keys(TEMPLATES)];
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const schema = {
  annotations: LOCAL,
  description:
    'Start a PortableDoc from a starter, as portable-doc new does: guide (intro, contents, two sections with steps and a code block), changelog (a heading per version with added and fixed lists), meeting (date, attendees, agenda, decisions and actions to check off) or starter (a heading, a paragraph, a list and a callout, the default). ' +
    'The title is the doc title and its first heading. A date (YYYY-MM-DD) fills the YYYY-MM-DD placeholder the meeting starter holds. ' +
    'like, a doc, starts from that doc\'s shape instead, as portable-doc new --like does: each heading at its level with its text, each toc, each callout and checklist with placeholder words, every other block left out and every block a new id; the title is the like doc\'s unless title is given, which also replaces a heading reading its title. keep_text: true keeps paragraphs and callout and checklist words. like with template is refused. ' +
    'set, { name: value }, fills each {{name}} in the doc (a like doc\'s kept words, say) with its value as plain text, as portable-doc new --set does; a {{name}} set leaves unfilled is refused, naming it. ' +
    'Gives { doc }, which passes validate; edit it with apply_ops and set_doc.',
  inputSchema: {
    type: 'object',
    properties: {
      template: { description: 'The starter: guide, changelog, meeting or starter (the default)', type: 'string' },
      title: { description: 'The doc title and its first heading (default "Untitled")', type: 'string' },
      date: { description: 'A date, YYYY-MM-DD, for the starter\'s date placeholder', type: 'string' },
      like: { ...DOC, description: 'A doc whose outline the new doc copies: headings, toc, callouts and checklists emptied, new ids (not with template)' },
      keep_text: { type: 'boolean', default: false, description: 'With like: true keeps paragraphs, and callout and checklist words' },
      set: { type: 'object', additionalProperties: { type: 'string' }, description: 'Values for the doc\'s {{name}} placeholders, { "service": "billing" }, each put in as text' },
    },
    required: [],
    additionalProperties: false,
  },
};

const dated = (value, date) => {
  if (typeof value === 'string') return value.replaceAll('YYYY-MM-DD', date);
  if (Array.isArray(value)) return value.map((item) => dated(item, date));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, dated(item, date)]));
};

/** The doc new --like writes for `args.like`, or undefined without like; InvalidParams for a bad like or with template. */
function shapedLike(args, size, title) {
  const keepText = args.keep_text ?? false;
  if (typeof keepText !== 'boolean') throw bad('keep_text must be true or false');
  if (args.like === undefined) return undefined;
  if (args.template !== undefined) throw bad('give like or template, not both');
  checkDoc(args.like, size, 'like');
  const made = like(args.like, { title, keepText });
  if (made === null) throw bad('like has no headings to copy; new with like keeps a doc\'s headings, toc, callouts and checklists');
  return made;
}

export function handler(args, size) {
  if (args.title !== undefined && typeof args.title !== 'string') throw bad(`title must be a string, got ${JSON.stringify(args.title)}`);
  if (args.date !== undefined && (typeof args.date !== 'string' || !DATE.test(args.date))) throw bad(`date must be YYYY-MM-DD, got ${JSON.stringify(typeof args.date === 'string' ? clip(args.date) : args.date)}`);
  const shaped = shapedLike(args, size, args.title);
  const made = shaped ?? template(args);
  const doc = args.date === undefined ? made : { ...made, blocks: dated(made.blocks, args.date) };
  return result({ doc: args.set === undefined ? doc : filled(doc, args.set) }, false, 'new');
}

/** `doc` with each {{name}} in `set` filled as text, as new --set fills it; InvalidParams for a bad set, a name left or a doc that fails validate. */
function filled(doc, set) {
  if (typeof set !== 'object' || set === null || Array.isArray(set)) throw bad('set must be an object of names to text values, { "service": "billing" }');
  for (const [name, value] of Object.entries(set)) {
    if (!PLACEHOLDER_NAME.test(name)) throw bad(`set: ${JSON.stringify(clip(name))} is no placeholder name; a name is a letter or _ then letters, digits, _ or -`);
    if (typeof value !== 'string') throw bad(`set.${name} must be a string, got ${JSON.stringify(value)}`);
  }
  const fill = fillTemplate(doc, set);
  if (fill.missing.length) throw bad(`set leaves ${fill.missing.map((n) => `{{${n}}}`).join(', ')} unfilled; give set a value for each`);
  const check = validate(fill.doc);
  if (!check.ok) throw bad(`set: the filled doc does not pass validate: ${check.errors[0].code} at ${check.errors[0].path || '(root)'}: ${check.errors[0].message}`);
  return fill.doc;
}

/** The starter or template doc args names, titled. */
function template(args) {
  const { template: name = 'starter' } = args;
  if (typeof name !== 'string') throw bad(`template must be a string, one of ${NAMES.join(', ')}`);
  if (!NAMES.includes(name)) {
    const near = closest(clip(name), NAMES);
    throw bad(`unknown template ${JSON.stringify(clip(name))}; templates: ${NAMES.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}`);
  }
  const title = args.title ?? 'Untitled';
  return name === 'starter' ? starter(title) : TEMPLATES[name].make(title);
}

// SPDX-License-Identifier: Apache-2.0
// The new MCP tool. tools.js lists this file as the tool new, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { starter } from '../../cli/commands/new.js';
import { like } from '../../cli/like.js';
import { closest } from '../../cli/shared.js';
import { TEMPLATES } from '../../cli/templates.js';
import { LOCAL, bad, checkDoc, result } from '../tool-kit.js';
import { clip } from '../section.js';

export const order = 260;
export const help = 'start a doc from the guide, changelog or meeting starter, titled';
export const flow = 'portable-doc new --template | --like ─► { doc }';
export const readme = '| `new` | `template?` (`guide`, `changelog`, `meeting` or `starter`, the default), `title?` (default `Untitled`), `date?` (`YYYY-MM-DD`), `like?` (a doc to copy the shape of), `keep_text?` (with `like`, default `false`) | `{ doc }`, the starter doc `portable-doc new --template <name> --title <title>` writes (`starter`: `portable-doc new --title <title>`), which passes `validate`; `date` fills the meeting\'s `YYYY-MM-DD` placeholder; an unknown template is `InvalidParams` naming the closest; with `like`, the doc `portable-doc new --like <doc> --title <title>` writes: its headings at their levels, its toc, and its callouts and checklists with placeholder words, every block a new id, valid and lint-clean, `keep_text: true` keeping paragraphs and callout and checklist words as `--keep-text` does; `like` with `template` or `date`, `keep_text` without `like`, and a `like` with no headings are `InvalidParams` |';

const NAMES = ['starter', ...Object.keys(TEMPLATES)];
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const schema = {
  annotations: LOCAL,
  description:
    'Start a PortableDoc from a starter, as portable-doc new does: guide (intro, contents, two sections with steps and a code block), changelog (a heading per version with added and fixed lists), meeting (date, attendees, agenda, decisions and actions to check off) or starter (a heading, a paragraph, a list and a callout, the default). ' +
    'The title is the doc title and its first heading. A date (YYYY-MM-DD) fills the YYYY-MM-DD placeholder the meeting starter holds. Gives { doc }, which passes validate; edit it with apply_ops and set_doc. ' +
    'like (a doc) starts instead from that doc\'s shape, as portable-doc new --like does: each heading at its level, each toc, each callout and checklist with placeholder words, every block a new id; its title unless title is given. keep_text: true keeps paragraphs and callout and checklist words, as --keep-text. like with template or date is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      template: { description: 'The starter: guide, changelog, meeting or starter (the default)', type: 'string' },
      title: { description: 'The doc title and its first heading (default "Untitled")', type: 'string' },
      date: { description: 'A date, YYYY-MM-DD, for the starter\'s date placeholder', type: 'string' },
      like: { description: 'A PortableDoc whose headings, toc, callouts and checklists the new doc copies, as portable-doc new --like', type: ['object', 'array'] },
      keep_text: { description: 'With like: true keeps paragraphs and callout and checklist words, as --keep-text (default false)', type: 'boolean', default: false },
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

/** { doc } shaped like args.like, as portable-doc new --like (with --keep-text) writes it. */
function likeDoc(args, size) {
  if (args.template !== undefined || args.date !== undefined) throw bad('give like or template (and date), not both');
  checkDoc(args.like, size, 'like');
  if (args.title !== undefined && typeof args.title !== 'string') throw bad(`title must be a string, got ${JSON.stringify(args.title)}`);
  if (args.keep_text !== undefined && typeof args.keep_text !== 'boolean') throw bad('keep_text must be true or false');
  const doc = like(args.like, { title: args.title, keepText: args.keep_text === true });
  if (doc === null) throw bad("like has no headings to copy; like keeps a doc's headings, toc, callouts and checklists");
  return result({ doc }, false, 'new');
}

export function handler(args, size) {
  if (args.like !== undefined) return likeDoc(args, size);
  if (args.keep_text !== undefined) throw bad('keep_text is for like');
  const name = args.template ?? 'starter';
  if (typeof name !== 'string') throw bad(`template must be a string, one of ${NAMES.join(', ')}`);
  if (!NAMES.includes(name)) {
    const near = closest(clip(name), NAMES);
    throw bad(`unknown template ${JSON.stringify(clip(name))}; templates: ${NAMES.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}`);
  }
  const title = args.title ?? 'Untitled';
  if (typeof title !== 'string') throw bad(`title must be a string, got ${JSON.stringify(title)}`);
  if (args.date !== undefined && (typeof args.date !== 'string' || !DATE.test(args.date))) throw bad(`date must be YYYY-MM-DD, got ${JSON.stringify(typeof args.date === 'string' ? clip(args.date) : args.date)}`);
  const made = name === 'starter' ? starter(title) : TEMPLATES[name].make(title);
  const doc = args.date === undefined ? made : { ...made, blocks: dated(made.blocks, args.date) };
  return result({ doc }, false, 'new');
}

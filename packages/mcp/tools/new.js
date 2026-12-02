// SPDX-License-Identifier: Apache-2.0
// The new MCP tool. tools.js lists this file as the tool new, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { starter } from '../../cli/commands/new.js';
import { closest } from '../../cli/shared.js';
import { TEMPLATES } from '../../cli/templates.js';
import { LOCAL, bad, result } from '../tool-kit.js';
import { clip } from '../section.js';

export const order = 260;
export const help = 'start a doc from the guide, changelog or meeting starter, titled';
export const flow = 'portable-doc new --template ─► { doc }';
export const readme = '| `new` | `template?` (`guide`, `changelog`, `meeting` or `starter`, the default), `title?` (default `Untitled`), `date?` (`YYYY-MM-DD`) | `{ doc }`, the starter doc `portable-doc new --template <name> --title <title>` writes (`starter`: `portable-doc new --title <title>`), which passes `validate`; `date` fills the meeting\'s `YYYY-MM-DD` placeholder; an unknown template is `InvalidParams` naming the closest |';

const NAMES = ['starter', ...Object.keys(TEMPLATES)];
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const schema = {
  annotations: LOCAL,
  description:
    'Start a PortableDoc from a starter, as portable-doc new does: guide (intro, contents, two sections with steps and a code block), changelog (a heading per version with added and fixed lists), meeting (date, attendees, agenda, decisions and actions to check off) or starter (a heading, a paragraph, a list and a callout, the default). ' +
    'The title is the doc title and its first heading. A date (YYYY-MM-DD) fills the YYYY-MM-DD placeholder the meeting starter holds. Gives { doc }, which passes validate; edit it with apply_ops and set_doc.',
  inputSchema: {
    type: 'object',
    properties: {
      template: { description: 'The starter: guide, changelog, meeting or starter (the default)', type: 'string' },
      title: { description: 'The doc title and its first heading (default "Untitled")', type: 'string' },
      date: { description: 'A date, YYYY-MM-DD, for the starter\'s date placeholder', type: 'string' },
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

export function handler(args) {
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

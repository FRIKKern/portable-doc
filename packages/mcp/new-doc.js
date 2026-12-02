// SPDX-License-Identifier: Apache-2.0
// The new tool: a starter doc, plain or shaped for a job, as portable-doc new writes it.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { starter } from '../cli/commands/new.js';
import { TEMPLATES } from '../cli/templates.js';
import { closest } from '../cli/shared.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

// The plain starter first, then each template portable-doc new --template knows, in its order.
const PLAIN = 'starter';
const MAKERS = { [PLAIN]: starter, ...Object.fromEntries(Object.entries(TEMPLATES).map(([name, { make }]) => [name, make])) };
export const NEW_TEMPLATES = Object.keys(MAKERS);
const DEFAULT_TITLE = 'Untitled';
const PLACEHOLDER = 'YYYY-MM-DD';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const newTool = (annotations) => ({
  name: 'new',
  annotations,
  description:
    `Start a new PortableDoc from a starter, as portable-doc new writes it: the plain ${PLAIN} (a heading, a paragraph, a list and a callout) or a template shaped for the job: ${Object.keys(TEMPLATES).join(', ')}. ` +
    `Gives { doc }, a doc that passes validate, its title and first heading the title given (default ${DEFAULT_TITLE}): the same doc portable-doc new --template <name> --title <title> writes, so an agent need not fill the templates/<name> resource itself. ` +
    `date (${PLACEHOLDER}) fills the meeting starter's date line; without it the line keeps ${PLACEHOLDER}, as the command writes it. ` +
    'Blocks have no ids, as the command writes them; ids adds them. An unknown template is InvalidParams naming the closest. Edit the doc next with apply_ops, and its title and meta with set_doc.',
  inputSchema: {
    type: 'object',
    properties: {
      template: { type: 'string', enum: NEW_TEMPLATES, default: PLAIN, description: `${PLAIN} (the plain starter) or a template: ${Object.keys(TEMPLATES).join(', ')}` },
      title: { type: 'string', default: DEFAULT_TITLE, description: "The doc's title, also its first heading" },
      date: { type: 'string', description: `A day as ${PLACEHOLDER}, put in place of the ${PLACEHOLDER} a starter holds (the meeting's date line)` },
    },
    required: [],
    additionalProperties: false,
  },
});

// Each string in `value` but the title itself, with the placeholder swapped for `date`.
function fill(value, date, title) {
  if (typeof value === 'string') return value === title ? value : value.replaceAll(PLACEHOLDER, date);
  if (Array.isArray(value)) return value.map((v) => fill(v, date, title));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, v] of Object.entries(value)) out[key] = fill(v, date, title);
    return out;
  }
  return value;
}

/** The new reply for checked `args`: { doc }, the starter portable-doc new writes. */
export function newReply(args) {
  const name = Object.hasOwn(args, 'template') ? args.template : PLAIN;
  if (typeof name !== 'string') throw bad(`template must be one of ${NEW_TEMPLATES.join(', ')}`);
  if (!Object.hasOwn(MAKERS, name)) {
    const near = closest(name.slice(0, 100), NEW_TEMPLATES);
    throw bad(`unknown template ${JSON.stringify(name.slice(0, 100))}; templates: ${NEW_TEMPLATES.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}`);
  }
  const title = Object.hasOwn(args, 'title') ? args.title : DEFAULT_TITLE;
  if (typeof title !== 'string') throw bad(`title must be a string, got ${JSON.stringify(title)?.slice(0, 100)}`);
  let doc = MAKERS[name](title);
  if (Object.hasOwn(args, 'date')) {
    const { date } = args;
    const real = typeof date === 'string' && DATE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);
    if (!real) throw bad(`date must be a day as ${PLACEHOLDER}, such as 2026-12-02, got ${JSON.stringify(date)?.slice(0, 100)}`);
    doc = fill(doc, date, title);
  }
  return { doc };
}

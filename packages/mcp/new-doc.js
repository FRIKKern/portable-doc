// SPDX-License-Identifier: Apache-2.0
// The new tool: a starter doc, plain or shaped for a job, as portable-doc new --template writes it.

import { validate } from '@portable-doc/validate';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { starter } from '../cli/commands/new.js';
import { closest } from '../cli/shared.js';
import { TEMPLATES } from '../cli/templates.js';
import { filled, today } from '../cli/template-file.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const NAMES = ['starter', ...Object.keys(TEMPLATES)];
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const newTool = (annotations) => ({
  name: 'new',
  annotations,
  description:
    `Start a PortableDoc, as portable-doc new does: template ${NAMES.join(', ')} (default starter, the small doc portable-doc new writes with no --template), titled title (default Untitled). ` +
    'Gives { doc }, exactly the doc portable-doc new --template <template> --title <title> writes, which passes validate; the same starters are the portable-doc://templates/<name> resources, here with the title filled. ' +
    "template may instead be a team's own template doc, as portable-doc new --template FILE takes it: {{title}} and {{date}} are filled in every string (date YYYY-MM-DD, default today), and a filled doc that would not validate is a tool error with the validator's errors. " +
    'An unknown template name is InvalidParams naming the closest; date applies only to a template doc, as the named starters hold no {{date}}.',
  inputSchema: {
    type: 'object',
    properties: {
      template: { type: ['string', 'object', 'array'], default: 'starter', description: `${NAMES.join(', ')}, or a template doc whose strings may hold {{title}} and {{date}}` },
      title: { type: 'string', default: 'Untitled', description: "the doc's title and its first heading" },
      date: { type: 'string', description: 'a template doc only: the YYYY-MM-DD that fills {{date}} (default today)' },
    },
    required: [],
    additionalProperties: false,
  },
});

/** The new reply for `args`: { ok, value }; checkDoc refuses a template doc that is not a doc. */
export function newReply(args, checkDoc) {
  const title = Object.hasOwn(args, 'title') ? args.title : 'Untitled';
  if (typeof title !== 'string') throw bad('title must be a string');
  const template = Object.hasOwn(args, 'template') ? args.template : 'starter';
  if (Object.hasOwn(args, 'date') && (typeof args.date !== 'string' || !DATE.test(args.date))) throw bad('date must be YYYY-MM-DD, such as 2026-05-01');
  if (typeof template === 'string') {
    if (Object.hasOwn(args, 'date')) throw bad('date applies only to a template doc; the named starters hold no {{date}}');
    if (template === 'starter') return { ok: true, value: { doc: starter(title) } };
    if (Object.hasOwn(TEMPLATES, template)) return { ok: true, value: { doc: TEMPLATES[template].make(title) } };
    const near = closest(template, NAMES);
    throw bad(`no template ${JSON.stringify(template.slice(0, 100))}; ${near === undefined ? `templates: ${NAMES.join(', ')}` : `Did you mean ${near}?`}`);
  }
  checkDoc(template, 'template');
  const doc = filled(template, { title, date: Object.hasOwn(args, 'date') ? args.date : today() });
  const checked = validate(doc);
  if (checked.ok) return { ok: true, value: { doc } };
  const more = checked.more ? { more: checked.more } : {};
  return { ok: false, value: { error: 'the filled template does not validate; explain turns the errors into words', errors: checked.errors, ...more } };
}

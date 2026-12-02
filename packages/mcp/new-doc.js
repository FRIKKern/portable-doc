// SPDX-License-Identifier: Apache-2.0
// The new tool: a starter doc, plain or shaped as a guide, changelog or meeting, as portable-doc new --template writes it.

import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { starter } from '../cli/commands/new.js';
import { closest } from '../cli/shared.js';
import { TEMPLATES } from '../cli/templates.js';
import { clip } from './section.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const PLAIN = 'starter';
export const NEW_TEMPLATES = [PLAIN, ...Object.keys(TEMPLATES)];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PLACEHOLDER = 'YYYY-MM-DD';

export const newTool = (annotations) => ({
  name: 'new',
  annotations,
  description:
    'Start a PortableDoc from a starter, as portable-doc new --template writes it. ' +
    `template is one of ${NEW_TEMPLATES.join(', ')} (default ${PLAIN}: a heading, a paragraph, a list and a callout; the others a how-to, a changelog and meeting notes), ` +
    'title the doc\'s title and its first heading (default "Untitled"), and date (YYYY-MM-DD) fills the meeting\'s Date line, which is left as YYYY-MM-DD without it; the other starters have no date. ' +
    'Gives { doc }, the doc portable-doc new writes, valid; set_doc then sets its meta, apply_ops edits its blocks and ids gives them ids. An unknown template is InvalidParams naming the closest.',
  inputSchema: {
    type: 'object',
    properties: {
      template: { type: 'string', enum: NEW_TEMPLATES, default: PLAIN, description: `the starter: ${NEW_TEMPLATES.join(', ')}, as portable-doc new --template` },
      title: { type: 'string', default: 'Untitled', description: 'the doc\'s title and its first heading, as portable-doc new --title' },
      date: { type: 'string', pattern: DATE.source, description: 'a date as YYYY-MM-DD for the meeting\'s Date line' },
    },
    required: [],
    additionalProperties: false,
  },
});

// The meeting's Date line with the date; the title and every other block are left as made.
const LINE = `Date: ${PLACEHOLDER}`;
const isDateLine = (block) => block.type === 'paragraph' && block.content.length === 1 && block.content[0].value === LINE;
const dated = (blocks, date) => blocks.map((block) => (isDateLine(block) ? { ...block, content: [{ ...block.content[0], value: `Date: ${date}` }] } : block));

/** The new reply for `args`: { doc }, or InvalidParams for an unknown template, a title that is no string or a date not YYYY-MM-DD. */
export function newReply(args) {
  const template = Object.hasOwn(args, 'template') ? args.template : PLAIN;
  if (typeof template !== 'string') throw bad(`template must be one of ${NEW_TEMPLATES.join(', ')}`);
  if (!NEW_TEMPLATES.includes(template)) {
    const near = closest(template, NEW_TEMPLATES);
    throw bad(`unknown template ${JSON.stringify(clip(template))}; templates: ${NEW_TEMPLATES.join(', ')}${near === undefined ? '' : `. Did you mean ${near}?`}`);
  }
  if (Object.hasOwn(args, 'title') && typeof args.title !== 'string') throw bad('title must be a string');
  const title = Object.hasOwn(args, 'title') ? args.title : 'Untitled';
  if (Object.hasOwn(args, 'date') && (typeof args.date !== 'string' || !DATE.test(args.date))) throw bad('date must be a date as YYYY-MM-DD');
  const doc = template === PLAIN ? starter(title) : TEMPLATES[template].make(title);
  if (!Object.hasOwn(args, 'date')) return { doc };
  return { doc: { ...doc, blocks: dated(doc.blocks, args.date) } };
}

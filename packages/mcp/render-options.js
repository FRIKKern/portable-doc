// render's text options: links, heading_offset and omit_types, checked for the format and mode they
// apply to, as toMarkdown and toPlainText take them, and section, the doc cut to one heading's part.
// A wrong one is InvalidParams naming it.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { blockSchema } from '@portable-doc/validate';
import { nearestType } from './explain-words.js';
import { section } from './section.js';

export const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
export const MAX_HEADING_OFFSET = 5;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The toMarkdown or toPlainText options that args ask for: { links?, headingOffset?, omitTypes? }. */
export function textOptions(args, format, mode) {
  const options = {};
  if (Object.hasOwn(args, 'links')) {
    if (!LINKS[format]) throw bad(`links applies only to format markdown or text, not ${format}`);
    if (mode === 'round-trip') throw bad('links applies only to mode readable, not round-trip');
    if (!LINKS[format].includes(args.links)) throw bad(`links for format ${format} must be ${LINKS[format].map((v) => `'${v}'`).join(' or ')}`);
    options.links = args.links;
  }
  if (Object.hasOwn(args, 'heading_offset')) {
    const n = args.heading_offset;
    if (format !== 'markdown') throw bad(`heading_offset applies only to format markdown, not ${format}`);
    if (mode === 'round-trip') throw bad('heading_offset applies only to mode readable, not round-trip');
    if (!Number.isInteger(n) || n < 0 || n > MAX_HEADING_OFFSET) throw bad(`heading_offset must be a whole number from 0 to ${MAX_HEADING_OFFSET}`);
    options.headingOffset = n;
  }
  if (Object.hasOwn(args, 'omit_types')) {
    const types = args.omit_types;
    if (!LINKS[format]) throw bad(`omit_types applies only to format markdown or text, not ${format}`);
    if (mode === 'round-trip') throw bad('omit_types applies only to mode readable, not round-trip');
    if (!Array.isArray(types) || !types.every((t) => typeof t === 'string')) throw bad('omit_types must be an array of block types');
    const unknown = types.find((t) => !blockSchema.properties.type.enum.includes(t));
    const near = nearestType(unknown);
    if (unknown !== undefined) throw bad(`omit_types entry ${JSON.stringify(unknown.slice(0, 100))} is not a block type${near ? `; did you mean ${near}?` : '; call blocks for the list'}`);
    options.omitTypes = types;
  }
  return options;
}

/** The doc render draws: args.doc, or with section only that heading and the blocks under it, as the section tool reads it. */
export function sectionDoc(args, mode) {
  if (!Object.hasOwn(args, 'section')) return args.doc;
  const id = args.section;
  if (typeof id !== 'string' || id === '') throw bad("section must be a heading's id, its anchor such as #install, or its JSON pointer");
  if (mode === 'round-trip') throw bad('section applies only to mode readable, not round-trip');
  const got = section(Array.isArray(args.doc) ? args.doc : args.doc.blocks, id);
  const named = JSON.stringify(id.slice(0, 100));
  if (!got.ok) throw bad(got.type === undefined ? `section: no block ${named}; section takes a heading's id, anchor or JSON pointer` : `section: ${named} is a block of type ${JSON.stringify(got.type.slice(0, 100))}, not a heading`);
  return Array.isArray(args.doc) ? got.value.blocks : { ...args.doc, blocks: got.value.blocks };
}

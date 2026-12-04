// render's options: links, heading_offset, omit_types, callouts, body (latex) and name and man_section (man), checked for the
// format and mode they apply to, as toMarkdown and toPlainText take them, and section, cutting the doc before it is
// rendered. A wrong one is InvalidParams naming it.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { blockSchema } from '@portable-doc/validate';
import { nearestType } from './explain-words.js';
import { clip, missed, section } from '../cli/doc-section.js';

export const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
export const MAX_HEADING_OFFSET = 5;
export const CALLOUTS = ['label', 'github', 'mkdocs', 'docusaurus'];
// A man page's section, as render --man-section takes it: 1 to 9, a letter or two after it such as 3p.
export const MAN_SECTION = /^[1-9][a-z]*$/;
// The formats omit_types applies to: each writes the doc's blocks as text, or docx as a Word file.
export const OMIT_FORMATS = ['markdown', 'text', 'latex', 'confluence', 'docx'];

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The toMarkdown, toPlainText or toLatex options that args ask for: { links?, headingOffset?, omitTypes?, callouts?, body? }. */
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
    if (!OMIT_FORMATS.includes(format)) throw bad(`omit_types applies only to format markdown, text, latex, confluence or docx, not ${format}`);
    if (mode === 'round-trip') throw bad('omit_types applies only to mode readable, not round-trip');
    if (!Array.isArray(types) || !types.every((t) => typeof t === 'string')) throw bad('omit_types must be an array of block types, such as ["code"]');
    const unknown = types.find((t) => !blockSchema.properties.type.enum.includes(t));
    const near = unknown === undefined ? undefined : nearestType(unknown);
    if (unknown !== undefined) throw bad(`omit_types holds ${JSON.stringify(clip(unknown))}, not a block type${near === undefined ? '' : `; Did you mean ${near}?`}`);
    options.omitTypes = types;
  }
  if (Object.hasOwn(args, 'callouts')) {
    if (format !== 'markdown') throw bad(`callouts applies only to format markdown, not ${format}`);
    if (mode === 'round-trip') throw bad('callouts applies only to mode readable, not round-trip');
    if (!CALLOUTS.includes(args.callouts)) throw bad(`callouts must be ${CALLOUTS.map((v) => `'${v}'`).join(', ')}`);
    options.callouts = args.callouts;
  }
  if (Object.hasOwn(args, 'body')) {
    if (typeof args.body !== 'boolean') throw bad('body must be true or false');
    if (args.body && format !== 'latex') throw bad(`body applies only to format latex, not ${format}`);
    if (format === 'latex') options.body = args.body;
  }
  return options;
}

/** The toMan options args ask for, as row.write takes them: { name?, manSection? }, as --name and --man-section give them. */
export function manOptions(args, format) {
  const options = {};
  for (const key of ['name', 'man_section']) if (Object.hasOwn(args, key) && format !== 'man') throw bad(`${key} applies only to format man, not ${format}`);
  if (Object.hasOwn(args, 'name')) {
    if (typeof args.name !== 'string' || args.name.trim() === '') throw bad("name must be the page's name, such as portable-doc");
    options.name = args.name;
  }
  if (Object.hasOwn(args, 'man_section')) {
    const section = String(args.man_section);
    if ((typeof args.man_section !== 'string' && !Number.isInteger(args.man_section)) || !MAN_SECTION.test(section)) throw bad(`man_section must be 1 to 9, as 1 or '3p', not ${JSON.stringify(clip(section))}`);
    options.manSection = section;
  }
  return options;
}

/** The doc render writes: args.doc, or with section only that heading and the blocks under it, cut as the section tool cuts it. */
export function docOf(args, mode) {
  if (!Object.hasOwn(args, 'section')) return args.doc;
  if (mode === 'round-trip') throw bad('section applies only to mode readable, not round-trip');
  if (typeof args.section !== 'string' || args.section === '') throw bad('section must be a heading id, an anchor such as #install or a JSON pointer such as /blocks/3');
  const got = section(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.section);
  if (!got.ok) throw bad(missed(args.section, got.type));
  return Array.isArray(args.doc) ? got.value.blocks : { ...args.doc, blocks: got.value.blocks };
}

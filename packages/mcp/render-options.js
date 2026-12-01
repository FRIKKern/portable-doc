// render's text options: links, heading_offset and omit_types, checked for the format and mode they
// apply to, as toMarkdown and toPlainText take them, and its section cut. A wrong one is InvalidParams naming it.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { BLOCK_TYPES } from '@portable-doc/text';
import { closest } from '../cli/shared.js';
import { section } from './section.js';

export const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
export const MAX_HEADING_OFFSET = 5;
// An echoed name stops at 100 UTF-16 units, one less where that would split a surrogate pair, so no half emoji is shown.
export const clip = (text) => text.slice(0, text.length > 100 && /[\ud800-\udbff]/.test(text[99]) && /[\udc00-\udfff]/.test(text[100]) ? 99 : 100);

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The section tool's InvalidParams for an id that names no heading, as section's `got` says why. */
export function noSection(id, got) {
  const named = JSON.stringify(clip(id));
  return bad(got.type === undefined ? `no top-level block ${named}; section takes a top-level heading's id, anchor or /blocks/<n>` : `${named} is a block of type ${JSON.stringify(clip(got.type))}, not a heading; section takes a top-level heading`);
}

/** The doc render sends on: args.doc, or with args.section only that heading and the blocks under it, the doc's own keys kept. */
export function sectionDoc(args, mode) {
  if (!Object.hasOwn(args, 'section')) return args.doc;
  if (typeof args.section !== 'string' || args.section === '') throw bad('section must be a heading id, an anchor such as #install or a JSON pointer such as /blocks/3');
  if (mode === 'round-trip') throw bad('section applies only to mode readable, not round-trip');
  const got = section(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.section);
  if (!got.ok) throw noSection(args.section, got);
  return Array.isArray(args.doc) ? got.value.blocks : { ...args.doc, blocks: got.value.blocks };
}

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
    if (!Array.isArray(types) || !types.every((t) => typeof t === 'string')) throw bad('omit_types must be an array of block types such as code');
    const wrong = types.find((t) => !BLOCK_TYPES.includes(t));
    const near = wrong === undefined ? undefined : closest(wrong, BLOCK_TYPES);
    if (wrong !== undefined) throw bad(`omit_types: no block type ${JSON.stringify(clip(wrong))}; ${near === undefined ? 'call blocks for the list' : `Did you mean ${JSON.stringify(near)}?`}`);
    options.omitTypes = types;
  }
  return options;
}

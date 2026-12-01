// render's text options: links and heading_offset, checked for the format and mode they
// apply to, as toMarkdown and toPlainText take them. A wrong one is InvalidParams naming it.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';

export const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
export const MAX_HEADING_OFFSET = 5;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The toMarkdown or toPlainText options that args ask for: { links?, headingOffset? }. */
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
  return options;
}

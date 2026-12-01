import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';

// The render tool's text writer options, as toMarkdown and toPlainText take them:
// links for markdown ('inline' or 'reference') and text ('inline' or 'notes'), and
// heading_offset for markdown only, a whole number of levels from 0 to 5.
export const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
export const MAX_HEADING_OFFSET = 5;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** Checks render's links and heading_offset against format and mode; gives the writer's options. */
export function textOptions(args, format, mode) {
  const options = {};
  if (Object.hasOwn(args, 'links')) {
    const allowed = LINKS[format];
    if (!allowed) throw bad(`links applies only to format markdown or text, not ${format}`);
    if (mode === 'round-trip') throw bad('links does not apply with mode round-trip');
    if (!allowed.includes(args.links)) throw bad(`links for format ${format} must be ${allowed.map((v) => `'${v}'`).join(' or ')}`);
    options.links = args.links;
  }
  if (Object.hasOwn(args, 'heading_offset')) {
    if (format !== 'markdown') throw bad(`heading_offset applies only to format markdown, not ${format}`);
    if (mode === 'round-trip') throw bad('heading_offset does not apply with mode round-trip');
    const n = args.heading_offset;
    if (!Number.isInteger(n) || n < 0 || n > MAX_HEADING_OFFSET) throw bad(`heading_offset must be a whole number from 0 to ${MAX_HEADING_OFFSET}`);
    options.headingOffset = n;
  }
  return options;
}

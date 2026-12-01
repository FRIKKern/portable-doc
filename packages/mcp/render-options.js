import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';

// render's links and heading_offset, the options toMarkdown and toPlainText take.
export const LINKS = ['inline', 'reference', 'notes'];
const LINKS_OF = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
export const MAX_HEADING_OFFSET = 5;

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** Checks render's links and heading_offset for this format and mode; gives the writer's options. */
export function textOptions(args, format, mode) {
  const options = {};
  if (Object.hasOwn(args, 'links')) {
    const links = args.links;
    if (!LINKS.includes(links)) throw bad(`links must be one of ${LINKS.join(', ')}`);
    if (!LINKS_OF[format]) throw bad(`links applies only to format markdown or text, not ${format}`);
    if (mode === 'round-trip') throw bad('links does not apply with mode round-trip');
    if (!LINKS_OF[format].includes(links)) throw bad(`links ${links} does not apply to format ${format}; it takes ${LINKS_OF[format].join(' or ')}`);
    options.links = links;
  }
  if (Object.hasOwn(args, 'heading_offset')) {
    const n = args.heading_offset;
    if (!Number.isInteger(n) || n < 0 || n > MAX_HEADING_OFFSET) throw bad(`heading_offset must be a whole number from 0 to ${MAX_HEADING_OFFSET}`);
    if (format !== 'markdown') throw bad(`heading_offset applies only to format markdown, not ${format}`);
    if (mode === 'round-trip') throw bad('heading_offset does not apply with mode round-trip');
    options.headingOffset = n;
  }
  return options;
}

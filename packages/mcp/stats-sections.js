// The stats tool's reply: the counts portable-doc stats --json prints, and with sections: true each top-level section's size.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { stats } from '../cli/commands/stats.js';
import { sectionStats } from '../cli/section-stats.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// The id of the heading at a section's path (/blocks/<n>), or null: the intro has no heading, a heading may have no id.
function idAt(blocks, row) {
  if (row.heading === null) return null;
  const b = blocks[Number(row.path.slice('/blocks/'.length))];
  return isMap(b) && typeof b.id === 'string' ? b.id : null;
}

/**
 * The stats reply for a checked doc: { blocks, types, words, headings, links, images, minutes }, and with sections: true also
 * sections: [{ heading, id, path, words, minutes, blocks }], one per top-level section as portable-doc stats --sections counts them,
 * path the JSON pointer the section tool takes. A sections that is not true or false is InvalidParams.
 */
export function statsReply(args) {
  if (Object.hasOwn(args, 'sections') && typeof args.sections !== 'boolean') throw bad('sections must be true or false');
  const counts = stats(args.doc);
  // types has no prototype in the CLI; the reply carries a plain object, as JSON would.
  const reply = { ...counts, types: { ...counts.types } };
  if (args.sections !== true) return reply;
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  reply.sections = sectionStats(blocks).map((s) => ({ heading: s.heading, id: idAt(blocks, s), path: s.path, words: s.words, minutes: s.minutes, blocks: s.blocks }));
  return reply;
}

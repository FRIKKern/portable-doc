// The stats tool's reply: the counts portable-doc stats --json prints, with sections: true each top-level section's size,
// and with readability: true how hard the prose is to read, as portable-doc stats --readability scores it.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { stats } from '../cli/commands/stats.js';
import { readability } from '../cli/readability.js';
import { sectionStats } from '../cli/section-stats.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// The id of the heading at a section's path (/blocks/<n>), or null: the intro has no heading, a heading may have no id.
function idAt(blocks, row) {
  if (row.heading === null) return null;
  const b = blocks[Number(row.path.slice('/blocks/'.length))];
  return isMap(b) && typeof b.id === 'string' ? b.id : null;
}

// The CLI's readability as the tool gives it: the longest sentence as { words, path }, scale 'flesch' or 'lix'.
function readable(blocks, lang, at = 0) {
  const r = readability(blocks, lang, at);
  return { sentences: r.sentences, averageWords: r.averageWords, longest: { words: r.longestWords, path: r.longestPath }, score: r.score, scale: r.measure.toLowerCase() };
}

/**
 * The stats reply for a checked doc: { blocks, types, words, headings, links, images, minutes }, and with sections: true also
 * sections: [{ heading, id, path, words, minutes, blocks }], one per top-level section as portable-doc stats --sections counts them,
 * path the JSON pointer the section tool takes. With readability: true the doc, and each section, also gets
 * readability: { sentences, averageWords, longest: { words, path }, score, scale }, scale 'flesch' for an English
 * meta.lang (or none), else 'lix'. A sections or readability that is not true or false is InvalidParams.
 */
export function statsReply(args) {
  for (const key of ['sections', 'readability']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  const counts = stats(args.doc);
  // types has no prototype in the CLI; the reply carries a plain object, as JSON would.
  const reply = { ...counts, types: { ...counts.types } };
  const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
  const lang = Array.isArray(args.doc) ? undefined : args.doc.meta?.lang;
  const more = args.readability === true;
  if (more) reply.readability = readable(blocks, lang);
  if (args.sections !== true) return reply;
  // Each section is scored on its own blocks, its longest path pointing into the whole doc, as --sections --readability does.
  const rows = sectionStats(blocks, more ? (part, at) => ({ readability: readable(part, lang, at) }) : undefined);
  reply.sections = rows.map((s) => ({ heading: s.heading, id: idAt(blocks, s), path: s.path, words: s.words, minutes: s.minutes, blocks: s.blocks, ...(more ? { readability: s.readability } : {}) }));
  return reply;
}

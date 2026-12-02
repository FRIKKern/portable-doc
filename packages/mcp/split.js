// The split tool: one doc per top-level heading of a level, named and relinked as portable-doc split writes them.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { isHeading, levelOf } from '../cli/block-walk.js';
import { namedParts } from '../cli/commands/split.js';
import { indexDoc } from '../cli/split-index.js';
import { relinkParts } from '../cli/split-links.js';

// portable-doc split's --level default.
export const DEFAULT_LEVEL = 2;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

export const SPLIT_TOOL = {
  name: 'split',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  description:
    `Cut a long PortableDoc into pages, one doc per top-level heading of level (1 to 6, default ${DEFAULT_LEVEL}), as portable-doc split does. ` +
    "Gives { parts: [{ name, title, doc }] } in document order: name the file portable-doc split would write (01-install.json, NN-<slug of the heading>, 00-intro.json for the blocks before the first heading), title the heading's plain text (null for the intro), " +
    "doc the part: the doc's title and the heading's text as its title, the doc's other keys such as meta, and its blocks, so each part validates when the doc does. " +
    'A #link whose heading or block went to another part becomes ./NN-<slug>.json#<its anchor there>, and one whose anchor changes in its own part follows it; keep_links: true leaves every address as it was. ' +
    'With index: true it also gives index, the index.json doc portable-doc split --index writes: the doc\'s title and a list linking each part. ' +
    'A doc with no top-level heading of that level is InvalidParams; a reply too big for one message is a tool error naming the part count, never cut short.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] },
      level: { type: 'integer', minimum: 1, maximum: 6, default: DEFAULT_LEVEL, description: 'the heading level to cut at, as portable-doc split --level' },
      keep_links: { type: 'boolean', default: false, description: 'true leaves every address as it was, as portable-doc split --keep-links' },
      index: { type: 'boolean', default: false, description: 'true adds index, the doc portable-doc split --index writes' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

/** The split reply for checked args: { parts: [{ name, title, doc }], index? }; the doc sent is left as it was. */
export function split(args) {
  const level = Object.hasOwn(args, 'level') ? args.level : DEFAULT_LEVEL;
  if (!Number.isInteger(level) || level < 1 || level > 6) throw bad('level must be a whole number from 1 to 6');
  for (const key of ['keep_links', 'index']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  // A copy, cut and relinked in place: relinkParts finds each part's blocks among the whole doc's by identity.
  const { title, blocks, ...rest } = structuredClone(Array.isArray(args.doc) ? { blocks: args.doc } : args.doc);
  const named = namedParts(title, rest, blocks, level);
  if (!named.some((p) => p.heading)) {
    const levels = [...new Set(blocks.filter((b) => isMap(b) && typeof b.type === 'string' && isHeading(b)).map(levelOf))].sort((a, b) => a - b);
    throw bad(`the doc has no top-level heading of level ${level} to split at${levels.length ? `; its top-level headings are level ${levels.join(', ')}` : ''}`);
  }
  const out = named.map((p) => ({ file: p.name, words: p.words, doc: p.doc }));
  if (args.keep_links !== true) relinkParts(blocks, out);
  const parts = named.map((p) => ({ name: p.name, title: p.heading ? p.text : null, doc: p.doc }));
  if (args.index !== true) return { parts };
  return { parts, index: indexDoc(typeof title === 'string' ? title.trim() : '', out) };
}

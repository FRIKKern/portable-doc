// The split tool: a doc cut at each top-level heading of one level, one doc per part, as portable-doc split cuts it.
import { partFiles } from '../cli/commands/split.js';
import { indexDoc } from '../cli/split-index.js';
import { relinkParts } from '../cli/split-links.js';

// portable-doc split's own --level default.
export const LEVEL = 2;

export const SPLIT = {
  name: 'split',
  description:
    'Cut a PortableDoc into one doc per top-level heading of level (1 to 6, default 2), as portable-doc split does, so a long guide becomes pages. ' +
    'Gives { parts: [{ name, title, doc }] }, in order: name the file portable-doc split would write (01-install.json, 02-setup.json; 00-intro.json for the blocks before the first heading), title the heading\'s words (Introduction for the intro), ' +
    "doc the part with the doc's other keys (meta) and its title joined to the heading's (Guide — Install). Every block lands in exactly one part, so each part validates when the doc does. " +
    'A #link whose heading or block went to another part becomes ./02-setup.json#setup, and one whose anchor changes in its own part follows it; keep_links: true leaves every address as it was. ' +
    'index: true adds index, the doc portable-doc split --index writes: the title and a list linking each part. A doc with no heading of that level is InvalidParams; a reply too big to send is a tool error naming the part count.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] },
      level: { type: 'integer', minimum: 1, maximum: 6, default: LEVEL, description: 'the heading level to cut at, as portable-doc split --level' },
      keep_links: { type: 'boolean', default: false, description: 'true leaves every address as it was, as portable-doc split --keep-links' },
      index: { type: 'boolean', default: false, description: 'true adds index, the doc portable-doc split --index writes' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

/** The split reply for a doc tools.js has checked; bad makes an InvalidParams, result the reply it sends. */
export function splitTool(args, bad, result) {
  const level = Object.hasOwn(args, 'level') ? args.level : LEVEL;
  if (!Number.isInteger(level) || level < 1 || level > 6) throw bad('level must be a whole number from 1 to 6');
  for (const key of ['keep_links', 'index']) if (Object.hasOwn(args, key) && typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
  // relinkParts rewrites the parts in place and finds each block by identity, so all of it works on one copy.
  const doc = structuredClone(args.doc);
  const out = partFiles(doc, level);
  // Only the intro's number is all zeros: the parts cut at a heading count from 1.
  if (out.every((o) => /^0+-/.test(o.file))) throw bad(`the doc has no heading of level ${level} to split at; outline lists its headings`);
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  if (args.keep_links !== true) relinkParts(blocks, out);
  const reply = { parts: out.map((o) => ({ name: o.file, title: o.words, doc: o.doc })) };
  if (args.index === true) reply.index = indexDoc(!Array.isArray(doc) && typeof doc.title === 'string' ? doc.title.trim() : '', out);
  const sent = result(reply, false, 'split');
  if (!sent.isError) return sent;
  // result's words up to its own advice: the reply would be N bytes, over the limit.
  const over = sent.structuredContent.error.split(';')[0];
  return result({ error: `${over}: it holds ${out.length} parts; split at a deeper level, or send each part's section on its own` }, true, 'split');
}

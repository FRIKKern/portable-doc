// SPDX-License-Identifier: Apache-2.0
// The feed MCP tool. tools.js lists this file as the tool feed, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { EXT, LEFT_OUT, feedEntry, feedRoot, feedText } from '../../cli/commands/feed.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_FEED_DOCS = 200;

export const order = 320;
export const help = 'write the Atom feed or JSON Feed of the dated docs sent, newest first';
export const flow = 'packages/cli/commands/feed.js feedEntry + feedText ─► { feed, format, entries, left_out }';
export const readme = `| \`feed\` | \`docs\` (1 to ${MAX_FEED_DOCS} \`{ name, doc }\`, \`name\` the relative \`.json\` path the post would have in the folder), \`base_url\` (http or https), optional \`format\` (\`atom\`, the default, or \`json\`), \`title\` (default \`Feed\`), \`author\` (default the title), \`limit\`, \`ext\` (default \`.html\`, or \`/\`) and \`content\` (default \`false\`) | \`{ feed, format, entries, left_out: [{ name, reason }] }\`: \`feed\` the text \`portable-doc feed\` writes for the same docs written as files under those names, newest first and then by name, \`entries\` how many it holds; a draft (\`meta.draft\` true) and a doc with no ISO \`meta.date\` or \`meta.published\` are in \`left_out\` with the reason; \`base_url\` is only written into links and ids, never fetched; a \`base_url\` that is not http or https, a duplicate \`name\` or one that is not a relative \`.json\` path is \`InvalidParams\` naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Write the Atom 1.0 feed (format atom, the default) or JSON Feed 1.1 (format json) of posts held as docs, exactly as portable-doc feed writes it for the same docs saved as files under their names in a folder. ' +
    `docs is 1 to ${MAX_FEED_DOCS} { name, doc }, name the relative .json path the post has in that folder (posts/hello.json); its link is base_url plus that path with .json replaced by ext (.html by default, or / for folder-style addresses). ` +
    'Each entry takes its date from meta.date or meta.published (an ISO date), meta.updated as when it changed, its title (else its first heading, else its file name) and a 160-character excerpt; content: true adds the rendered HTML. Entries are newest first, then by name; limit keeps the newest that many. ' +
    'A draft (meta.draft true) and a doc with no ISO date are left out, listed in left_out with the reason. base_url is only written into links and ids, never fetched: this tool asks no network. ' +
    'Gives { feed, format, entries, left_out: [{ name, reason }] }, entries the number in the feed. A base_url that is not http or https, a duplicate name or a name that is not a relative .json path is InvalidParams naming it.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_FEED_DOCS,
        description: 'The posts: each its relative .json path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative .json path, such as posts/hello.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      base_url: { type: 'string', description: 'The http or https address the pages live under; written into links and ids, never fetched' },
      format: { type: 'string', enum: ['atom', 'json'], default: 'atom', description: 'atom (Atom 1.0) or json (JSON Feed 1.1)' },
      title: { type: 'string', description: "The feed's title (Feed when not given)" },
      author: { type: 'string', description: "The feed's author (the title when not given)" },
      limit: { type: 'integer', minimum: 1, description: 'At most this many entries, the newest' },
      ext: { type: 'string', default: '.html', description: 'What replaces .json in each link: .html, another .ext, or /' },
      content: { type: 'boolean', default: false, description: "true adds each entry's rendered HTML as its content" },
    },
    required: ['docs', 'base_url'],
    additionalProperties: false,
  },
};

const quoted = (v) => JSON.stringify(String(v).slice(0, 200));

/** Why `name` is not a path portable-doc feed would read under a folder, or null. */
function nameProblem(name) {
  if (typeof name !== 'string' || !name.endsWith('.json')) return 'is not a .json path';
  const parts = name.split('/');
  if (name.includes('\\') || name.includes('\0') || parts.some((p) => p === '' || p === '.' || p === '..')) return 'is not a relative path such as posts/hello.json';
  if (parts.slice(0, -1).some((p) => p.startsWith('.') || p === 'node_modules')) return 'is under a folder portable-doc feed does not read';
  if (parts.at(-1) === 'portable-doc.json') return 'is the config file portable-doc feed does not read as a doc';
  return null;
}

export async function handler(args, size) {
  if (!Array.isArray(args.docs) || args.docs.length < 1 || args.docs.length > MAX_FEED_DOCS) throw bad(`docs must hold 1 to ${MAX_FEED_DOCS} { name, doc } entries`);
  const root = typeof args.base_url === 'string' ? feedRoot(args.base_url) : null;
  if (!root) throw bad(`base_url must be an http or https address, not ${quoted(args.base_url)}`);
  const format = args.format ?? 'atom';
  if (!['atom', 'json'].includes(format)) throw bad(`format is atom or json, not ${quoted(format)}`);
  if (args.title !== undefined && typeof args.title !== 'string') throw bad('title must be a string');
  if (args.author !== undefined && typeof args.author !== 'string') throw bad('author must be a string');
  if (args.limit !== undefined && !(Number.isInteger(args.limit) && args.limit >= 1)) throw bad(`limit must be a whole number, 1 or more, not ${quoted(args.limit)}`);
  const ext = args.ext ?? '.html';
  if (typeof ext !== 'string' || !EXT.test(ext)) throw bad(`ext is an extension such as .html, or /, not ${quoted(ext)}`);
  if (args.content !== undefined && typeof args.content !== 'boolean') throw bad('content must be true or false');

  const seen = new Set();
  const entries = [];
  const leftOut = [];
  args.docs.forEach((item, i) => {
    if (!isMap(item)) throw bad(`docs[${i}] must be { name, doc }`);
    const why = nameProblem(item.name);
    if (why) throw bad(`docs[${i}].name ${quoted(item.name)} ${why}`);
    if (seen.has(item.name)) throw bad(`docs[${i}].name ${quoted(item.name)} is a duplicate; each doc has its own name`);
    seen.add(item.name);
    checkDoc(item.doc, size, `docs[${i}].doc`);
    const made = feedEntry(item.doc, item.name, root, ext);
    if (made.entry) entries.push(made.entry);
    else leftOut.push({ name: item.name, reason: LEFT_OUT[made.left] });
  });

  const written = await feedText(entries, { root, format, limit: args.limit ?? Infinity, title: args.title ?? 'Feed', author: args.author, content: args.content === true });
  if (written.missing) return result({ error: written.missing }, true, 'feed');
  return result({ feed: written.out, format, entries: written.kept.length, left_out: leftOut }, false, 'feed');
}

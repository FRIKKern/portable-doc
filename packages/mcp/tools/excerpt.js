// SPDX-License-Identifier: Apache-2.0
// The excerpt MCP tool. tools.js lists this file as the tool excerpt, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { toExcerpt } from '@portable-doc/text';
import { sectionKey } from '../../cli/commands/excerpt.js';
import { MAX_EXCERPT_DOCS, excerptSets } from '../excerpt-sets.js';
import { DOC, LOCAL, bad, checkDoc, result } from '../tool-kit.js';

export const order = 310;
export const help = "give a doc's first words on one line, for a meta description, feed or search snippet";
export const flow = 'packages/cli/commands/excerpt.js + toExcerpt ─► { excerpt }';
export const readme = `| \`excerpt\` | \`doc\`, optional \`words\` (1 to 500; 40 when neither \`words\` nor \`chars\` is given), optional \`chars\` (20 to 1000), optional \`section\` (a top-level heading's id or anchor, \`#install\` too) | \`{ excerpt }\`, the line \`portable-doc excerpt --json\` writes for the doc: the first words of its readable text on one line, ending in \`…\` when it cut, code, tables, the toc, images and dividers left out, a link keeping its words and a list its items' words; \`chars\` counts \`…\` and graphemes and cuts after a whole word, never inside an emoji, and given both the shorter cut wins; \`section\` excerpts only the blocks under that heading; a doc with no words gives \`''\`; \`docs\` (1 to ${MAX_EXCERPT_DOCS} \`{ name, doc }\`, names relative file names such as \`posts/hello.json\`) instead of \`doc\` gives \`{ items: [{ path, title, excerpt, date, updated, tags, words, minutes, draft }] }\`, one listing for an index or tag page, newest first (undated docs last, ties by path): \`title\` the doc's title, else its first heading, else its name, \`date\` \`meta.date\` or \`meta.published\` and \`updated\` \`meta.updated\` as ISO times or \`null\`, \`tags\` \`meta.tags\`, \`words\` and \`minutes\` as \`stats\` counts them, the excerpt cut by \`words\` and \`chars\`; a draft (\`meta.draft\` true) is left out unless \`drafts\` is \`true\`, and \`by_tag: true\` adds \`tags\`, each tag to its docs' paths; \`doc\` and \`docs\` together, neither, \`section\` with \`docs\`, or \`drafts\` or \`by_tag\` with \`doc\` is \`InvalidParams\`; a \`words\` or \`chars\` out of range or not a whole number, or a \`section\` the doc has not (naming the closest and every section), is \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    "Give a PortableDoc's first words on one line, as portable-doc excerpt --json does, for a meta description, a feed item or a search snippet, without reading the whole doc. " +
    "Gives { excerpt }: the first words of the doc's readable text, ending in … when it cut; code, tables, the toc, images and dividers are left out, a link keeps its words and a list its items' words. " +
    'words (1 to 500) sets how many words, 40 when neither words nor chars is given; chars (20 to 1000) caps the characters, … included, cut after a whole word and never inside an emoji; given both, the shorter cut wins. ' +
    "section (a top-level heading's id or anchor, #install too) excerpts only the blocks under that heading. A doc with no words gives ''. " +
    `Send docs, 1 to ${MAX_EXCERPT_DOCS} { name, doc } entries named by relative file names such as posts/hello.json, instead of doc to list a set of docs for an index or tag page: it gives { items: [{ path, title, excerpt, date, updated, tags, words, minutes, draft }] }, newest first, undated docs after the dated ones, ties by path. ` +
    "title is the doc's title, else its first heading, else its name; date is meta.date or meta.published and updated meta.updated, as ISO times or null; tags is meta.tags; words and minutes are counted as stats counts them; excerpt is cut by words and chars. " +
    'A draft (meta.draft true) is left out unless drafts is true; by_tag: true adds tags, each tag (sorted) to the paths of its docs in listing order. doc and docs together, neither, section with docs, or drafts or by_tag with doc is InvalidParams.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      words: { type: 'integer', minimum: 1, maximum: 500, description: 'at most this many words (40 when neither words nor chars is given)' },
      chars: { type: 'integer', minimum: 20, maximum: 1000, description: 'at most this many characters, … included, cut after a whole word' },
      section: { type: 'string', description: "only the blocks under the top-level heading with this id or anchor, such as install or #install" },
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_EXCERPT_DOCS,
        description: 'Instead of doc: the docs to list together, for an index or tag page',
        items: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, description: "The doc's relative file name, such as posts/hello.json; its path and fallback title come from it" }, doc: DOC },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
      },
      drafts: { type: 'boolean', default: false, description: 'with docs: true lists drafts (meta.draft true) too' },
      by_tag: { type: 'boolean', default: false, description: 'with docs: true adds tags, each tag to the paths of its docs' },
    },
    required: [],
    additionalProperties: false,
  },
};

export function handler(args, size) {
  const [one, many] = [Object.hasOwn(args, 'doc'), Object.hasOwn(args, 'docs')];
  if (one && many) throw bad('doc and docs cannot be used together: send one doc, or the docs as { name, doc } entries');
  if (!one && !many) throw bad('excerpt needs doc, or docs');
  for (const key of ['drafts', 'by_tag']) {
    if (!Object.hasOwn(args, key)) continue;
    if (typeof args[key] !== 'boolean') throw bad(`${key} must be true or false`);
    if (one) throw bad(`${key} goes with docs, not doc`);
  }
  if (many && Object.hasOwn(args, 'section')) throw bad('section goes with doc, not docs');
  if (one) checkDoc(args.doc, size);
  const words = Object.hasOwn(args, 'words') ? args.words : Object.hasOwn(args, 'chars') ? undefined : 40;
  const want = { ...(words === undefined ? {} : { words }), ...(Object.hasOwn(args, 'chars') ? { chars: args.chars } : {}) };
  if (Object.hasOwn(args, 'section') && typeof args.section !== 'string') throw bad('section must be a heading id or anchor, such as install');
  try {
    toExcerpt([], want);
  } catch (error) {
    if (error instanceof TypeError) throw bad(`${error.message.replace(/^toExcerpt: /, '')}, not ${JSON.stringify(error.message.includes('chars') ? args.chars : args.words)}`);
    throw error;
  }
  if (many) return result(excerptSets(args.docs, size, { want, drafts: args.drafts === true, byTag: args.by_tag === true }), false, 'excerpt');
  let options = want;
  if (Object.hasOwn(args, 'section')) {
    const cut = sectionKey(args.doc, args.section);
    if (cut.missing) throw bad(cut.missing);
    options = { ...want, section: cut.key };
  }
  return result({ excerpt: toExcerpt(args.doc, options) }, false, 'excerpt');
}

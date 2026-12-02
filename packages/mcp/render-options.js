// render's options: links, heading_offset, omit_types, callouts and body, checked for the format and mode
// they apply to, as toMarkdown, toPlainText and toLatex take them, and section, cutting the doc before
// it is rendered. A wrong one is InvalidParams naming it.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { blockSchema } from '@portable-doc/validate';
import { eachBlock } from '../cli/block-walk.js';
import { nearestType } from './explain-words.js';
import { clip, missed, section } from './section.js';

export const LINKS = { markdown: ['inline', 'reference'], text: ['inline', 'notes'] };
export const MAX_HEADING_OFFSET = 5;
export const CALLOUTS = ['label', 'github', 'mkdocs', 'docusaurus'];
// The formats omit_types applies to: toMarkdown and toPlainText leave the blocks out, and for LaTeX and Confluence omitBlocks does.
export const OMIT_FORMATS = ['markdown', 'text', 'latex', 'confluence'];

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The toMarkdown, toPlainText or toLatex options that args ask for: { links?, headingOffset?, omitTypes?, callouts?, body? }. */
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
    if (!OMIT_FORMATS.includes(format)) throw bad(`omit_types applies only to format markdown, text, latex or confluence, not ${format}`);
    if (mode === 'round-trip') throw bad('omit_types applies only to mode readable, not round-trip');
    if (!Array.isArray(types) || !types.every((t) => typeof t === 'string')) throw bad('omit_types must be an array of block types, such as ["code"]');
    const unknown = types.find((t) => !blockSchema.properties.type.enum.includes(t));
    const near = unknown === undefined ? undefined : nearestType(unknown);
    if (unknown !== undefined) throw bad(`omit_types holds ${JSON.stringify(clip(unknown))}, not a block type${near === undefined ? '' : `; Did you mean ${near}?`}`);
    options.omitTypes = types;
  }
  if (Object.hasOwn(args, 'callouts')) {
    if (format !== 'markdown') throw bad(`callouts applies only to format markdown, not ${format}`);
    if (mode === 'round-trip') throw bad('callouts applies only to mode readable, not round-trip');
    if (!CALLOUTS.includes(args.callouts)) throw bad(`callouts must be ${CALLOUTS.map((v) => `'${v}'`).join(', ')}`);
    options.callouts = args.callouts;
  }
  if (Object.hasOwn(args, 'body')) {
    if (format !== 'latex') throw bad(`body applies only to format latex, not ${format}`);
    if (typeof args.body !== 'boolean') throw bad('body must be true or false');
    options.body = args.body;
  }
  return options;
}

// One JSON Pointer step read back: ~1 is /, ~0 is ~.
const unstep = (key) => key.replace(/~1/g, '/').replace(/~0/g, '~');

/** `doc` with every block of a type in `types` left out, at any depth where the schema says blocks sit; `doc` itself when there are none to leave out. */
export function omitBlocks(doc, types) {
  if (!Array.isArray(types) || !types.length) return doc;
  const omit = new Set(types);
  const copy = structuredClone(Array.isArray(doc) ? { blocks: doc } : doc);
  const paths = [];
  eachBlock(copy.blocks, (b, path) => omit.has(b.type) && paths.push(path.split('/').slice(1).map(unstep)));
  // Last first, so a removal never moves a block still to remove; one inside a removed block goes with it.
  for (const path of paths.reverse()) {
    const parent = path.slice(0, -1).reduce((n, k) => n?.[k], copy);
    const key = path.at(-1);
    if (Array.isArray(parent)) parent.splice(Number(key), 1);
    else if (parent !== null && typeof parent === 'object') delete parent[key];
  }
  return Array.isArray(doc) ? copy.blocks : copy;
}

/** The doc render writes: args.doc, or with section only that heading and the blocks under it, cut as the section tool cuts it. */
export function docOf(args, mode) {
  if (!Object.hasOwn(args, 'section')) return args.doc;
  if (mode === 'round-trip') throw bad('section applies only to mode readable, not round-trip');
  if (typeof args.section !== 'string' || args.section === '') throw bad('section must be a heading id, an anchor such as #install or a JSON pointer such as /blocks/3');
  const got = section(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.section);
  if (!got.ok) throw bad(missed(args.section, got.type));
  return Array.isArray(args.doc) ? got.value.blocks : { ...args.doc, blocks: got.value.blocks };
}

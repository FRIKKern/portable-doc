// render's format latex: the doc as toLatex writes it, as portable-doc render --format latex prints it,
// with body (the blocks alone, for a team's own preamble) and omit_types (blocks of those types left
// out at any depth, as toMarkdown's omitTypes leaves them out). Kept apart so tools.js stays small.
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { toLatex } from '@portable-doc/text';
import { eachBlock } from '../cli/block-walk.js';

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);

/** The body option args ask for: true or false, for format latex only. The other text options are checked in render-options.js. */
export function latexOptions(args, format) {
  if (!Object.hasOwn(args, 'body')) return {};
  if (typeof args.body !== 'boolean') throw bad('body must be true or false');
  if (format !== 'latex') throw bad(`body applies only to format latex, not ${format}`);
  return { body: args.body };
}

/** A copy of the doc's blocks with each block of an omitted type taken out, wherever it sits. */
function omit(doc, types) {
  const copy = structuredClone(doc);
  const blocks = Array.isArray(copy) ? copy : copy.blocks;
  const paths = [];
  eachBlock(blocks, (b, path) => {
    if (types.has(b.type)) paths.push(path);
  });
  // Last first, so taking a block out moves no index still to be taken out.
  for (const path of paths.reverse()) {
    const steps = path.split('/').slice(2).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
    const last = steps.pop();
    const parent = steps.reduce((node, key) => node?.[key], blocks);
    if (parent === undefined) continue; // inside a block already taken out
    if (Array.isArray(parent)) parent.splice(Number(last), 1);
    else delete parent[last];
  }
  return copy;
}

/** { latex }: toLatex of the doc, its omitTypes left out first, the body alone when body is true. */
export function latexOf(doc, { body, omitTypes } = {}) {
  const kept = omitTypes?.length ? omit(doc, new Set(omitTypes)) : doc;
  return { latex: toLatex(kept, body === undefined ? undefined : { body }) };
}
